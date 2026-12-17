import type {
  IMapBoundsOverlay,
  IMapCircle,
  IMapPolyline,
  IMapRectangle,
  LatLon
} from "../shared/RepeaterMapContext.js";
import type {
  BarOffset,
  MapBounds,
  ReceiverInfo,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import { RepeaterThemeEventName } from "../RepeaterTheme.js";
import {
  applyBarOffset,
  computeSphericalDistanceMeters,
  computeSphericalHeading,
  computeSphericalOffset,
  getReceiverLocation
} from "./PluginHelpers.js";
import {
  clampSignalLevel,
  createRxLabelElements,
  getRxStatusColors,
  normalizeRxSqlStatus,
  RepeaterReceiverClickEventName,
  RepeaterReceiverHoverEventName
} from "./RepeaterRxPresenterHelpers.js";
import type { RepeaterReceiverEventDetail } from "./RepeaterRxPresenterHelpers.js";

const DrawThrottleMilliseconds: number = 500;
const IdleCollapseMilliseconds: number = 2000;

interface BarEntry {
  receiverId: string;
  receiver: ReceiverInfo;
  rawLocation: LatLon;
  location: LatLon;
  offset: BarOffset | null;
  innerBar: IMapRectangle;
  outerBar: IMapRectangle;
  offsetCircle: IMapCircle | null;
  offsetLine: IMapPolyline | null;
  labelContainer: HTMLElement;
  labelSpan: HTMLElement;
  labelOverlay: IMapBoundsOverlay;
}

interface RxBarStatus {
  sql: string;
  lvl: number;
}

interface BarProperties {
  widthOuter: number;
  widthInner: number;
  radius: number;
  showrectangle: boolean;
  blockSize15: number;
  blockSize25: number;
}

function boundsAround(point: LatLon, delta: number): MapBounds {
  return {
    southWest: { lat: point.lat - delta, lon: point.lon - delta },
    northEast: { lat: point.lat + delta, lon: point.lon + delta }
  };
}

export class RepeaterBarsPlugin extends RepeaterMapPluginComponentBase {

  private readonly entries: Map<string, BarEntry> = new Map<string, BarEntry>();
  private receiverOrder: string[] = [];
  private liveState: VoterSqlStateEvent | null = null;
  private historicalState: VoterSqlStateEvent | null = null;
  private historical: boolean = false;
  private disallowLvlNoActive: boolean = false;
  private drawTimer: number = 0;
  private idleTimer: number = 0;
  private lastDrawAt: number = 0;
  private mapUnsubscribes: Array<() => void> = [];
  private hoveredReceiverId: string | null = null;
  private hoverClearTimer: number = 0;

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    const profile = context.profile.raw;
    const declaredOrder: string[] = profile.rxlist ?? context.info.rxlist ?? [];
    const allIds: Set<string> = new Set<string>([
      ...declaredOrder,
      ...Object.keys(profile.rx ?? {}),
      ...Object.keys(context.info.rx ?? {})
    ]);
    const ordered: string[] = declaredOrder.filter((id: string): boolean => allIds.has(id));
    const remaining: string[] = Array.from(allIds).filter((id: string): boolean => !ordered.includes(id)).sort();
    this.receiverOrder = ordered.concat(remaining);

    for (const receiverId of this.receiverOrder) {
      const receiver: ReceiverInfo | undefined = profile.rx?.[receiverId] ?? context.info.rx?.[receiverId];
      if (!receiver) continue;

      const rawLocation: LatLon | null = getReceiverLocation(context.profile, context.info, receiverId);
      if (!rawLocation) continue;

      const offset: BarOffset | null = profile.antenna?.[receiver.antenna]?.map?.barOffset
        ?? profile.location?.[receiver.location]?.map?.barOffset
        ?? null;
      const moveIt: boolean = Boolean(offset?.moveIt);
      const location: LatLon = moveIt && offset ? applyBarOffset(rawLocation, offset) : rawLocation;
      const initialBounds: MapBounds = boundsAround(location, 0.001);

      const innerBar: IMapRectangle = context.map.createRectangle({
        bounds: initialBounds,
        strokeColor: "#FFFFFF",
        strokeOpacity: 0,
        strokeWeight: 2,
        fillColor: "#808080",
        fillOpacity: 0,
        zIndex: 100,
        visible: false
      });
      const outerBar: IMapRectangle = context.map.createRectangle({
        bounds: initialBounds,
        strokeColor: "#FFFFFF",
        strokeOpacity: 0,
        strokeWeight: 2,
        fillColor: "#808080",
        fillOpacity: 0,
        zIndex: 101,
        visible: false
      });

      let offsetCircle: IMapCircle | null = null;
      let offsetLine: IMapPolyline | null = null;
      if (offset && offset.distanceMeters > 0 && !moveIt) {
        offsetCircle = context.map.createCircle({
          lat: rawLocation.lat,
          lon: rawLocation.lon,
          radiusMeters: 30,
          strokeColor: "#FFFFFF",
          strokeOpacity: 0,
          strokeWeight: 2,
          fillColor: "#FFFFFF",
          fillOpacity: 0,
          zIndex: 10,
          visible: false
        });
        offsetLine = context.map.createPolyline({
          path: [rawLocation, rawLocation],
          strokeColor: "#FFFFFF",
          strokeOpacity: 0,
          strokeWeight: 2,
          zIndex: 10
        });
        offsetLine.setVisible(false);
      }

      const labelElements = createRxLabelElements(true);
      const labelOverlay: IMapBoundsOverlay = context.map.createBoundsOverlay(
        labelElements.container,
        boundsAround(location, 0.001),
        (heightPixels: number): void => {
          labelElements.container.style.fontSize = (Math.max(0, heightPixels) * 0.8) + "px";
        }
      );
      labelOverlay.setVisible(false);

      const entry: BarEntry = {
        receiverId: receiverId,
        receiver: receiver,
        rawLocation: rawLocation,
        location: location,
        offset: offset,
        innerBar: innerBar,
        outerBar: outerBar,
        offsetCircle: offsetCircle,
        offsetLine: offsetLine,
        labelContainer: labelElements.container,
        labelSpan: labelElements.span,
        labelOverlay: labelOverlay
      };
      this.entries.set(receiverId, entry);
      this.bindEntryEvents(entry);
    }

    window.addEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.addEventListener(RepeaterThemeEventName, this.onThemeChanged);
    this.mapUnsubscribes.push(context.map.onMapEvent("zoom_changed", this.onMapGeometryChanged));
    this.mapUnsubscribes.push(context.map.onMapEvent("maptype_changed", this.onMapGeometryChanged));

    if (this.liveState !== null) {
      this.disallowLvlNoActive = false;
      this.drawNow();
    }
  }

  protected onPluginDetached(): void {
    window.removeEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.removeEventListener(RepeaterThemeEventName, this.onThemeChanged);
    for (const unsubscribe of this.mapUnsubscribes) unsubscribe();
    this.mapUnsubscribes = [];

    if (this.drawTimer !== 0) {
      window.clearTimeout(this.drawTimer);
      this.drawTimer = 0;
    }
    if (this.idleTimer !== 0) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = 0;
    }
    if (this.hoverClearTimer !== 0) {
      window.clearTimeout(this.hoverClearTimer);
      this.hoverClearTimer = 0;
    }
    if (this.hoveredReceiverId !== null) {
      this.dispatchReceiverHover(null);
      this.hoveredReceiverId = null;
    }

    for (const entry of this.entries.values()) {
      entry.innerBar.remove();
      entry.outerBar.remove();
      entry.offsetCircle?.remove();
      entry.offsetLine?.remove();
      entry.labelOverlay.remove();
    }
    this.entries.clear();
    this.receiverOrder = [];
  }

  protected onRepeaterSnapshot(repeaterId: string, state: any): void {
    const event: VoterSqlStateEvent | undefined = state?.live?.events?.["Voter:sql_state"]
      ?? state?.live?.events?.["Voter_sql_state"];
    if (!event) return;
    this.liveState = event;
    if (this.isPluginAttached && !this.historical) this.onStateChanged();
  }

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
    this.liveState = payload;
    if (this.isPluginAttached && !this.historical) this.onStateChanged();
  }

  private onHistoryState = (event: Event): void => {
    const detail: RepeaterHistoryStateDetail = (event as CustomEvent<RepeaterHistoryStateDetail>).detail;
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    if (detail.active) {
      this.historical = true;
      const events = detail.state?.available ? detail.state.events : null;
      this.historicalState = ((events?.["Voter:sql_state"] ?? events?.["Voter_sql_state"]) as VoterSqlStateEvent | undefined) ?? null;
      if (this.isPluginAttached) this.onStateChanged();
      return;
    }

    if (this.historical) {
      this.historical = false;
      this.historicalState = null;
      if (this.isPluginAttached) this.onStateChanged();
    }
  };

  private onThemeChanged = (): void => {
    if (this.isPluginAttached) this.drawNow();
  };

  private onMapGeometryChanged = (): void => {
    if (this.isPluginAttached) this.drawNow();
  };

  private bindEntryEvents(entry: BarEntry): void {
    const over = (): void => this.setHoveredReceiver(entry.receiverId);
    const out = (): void => this.clearHoveredReceiver(entry.receiverId);
    const click = (): void => this.dispatchReceiverClick(entry.receiverId);

    entry.innerBar.addListener("mouseover", over);
    entry.innerBar.addListener("mouseout", out);
    entry.innerBar.addListener("click", click);
    entry.outerBar.addListener("mouseover", over);
    entry.outerBar.addListener("mouseout", out);
    entry.outerBar.addListener("click", click);
    entry.offsetCircle?.addListener("mouseover", over);
    entry.offsetCircle?.addListener("mouseout", out);
    entry.offsetCircle?.addListener("click", click);
    entry.labelContainer.style.cursor = "pointer";
    entry.labelContainer.addEventListener("mouseenter", over);
    entry.labelContainer.addEventListener("mouseleave", out);
    entry.labelContainer.addEventListener("click", click);
  }

  private setHoveredReceiver(receiverId: string): void {
    if (this.hoverClearTimer !== 0) {
      window.clearTimeout(this.hoverClearTimer);
      this.hoverClearTimer = 0;
    }
    if (this.hoveredReceiverId === receiverId) return;
    this.hoveredReceiverId = receiverId;
    this.dispatchReceiverHover(receiverId);
  }

  private clearHoveredReceiver(receiverId: string): void {
    if (this.hoveredReceiverId !== receiverId) return;
    if (this.hoverClearTimer !== 0) window.clearTimeout(this.hoverClearTimer);
    this.hoverClearTimer = window.setTimeout((): void => {
      this.hoverClearTimer = 0;
      if (this.hoveredReceiverId !== receiverId) return;
      this.hoveredReceiverId = null;
      this.dispatchReceiverHover(null);
    }, 50);
  }

  private dispatchReceiverHover(receiverId: string | null): void {
    const detail: RepeaterReceiverEventDetail = {
      repeaterId: this.repeaterId ?? "",
      receiverId: receiverId
    };
    window.dispatchEvent(new CustomEvent(RepeaterReceiverHoverEventName, { detail: detail }));
  }

  private dispatchReceiverClick(receiverId: string): void {
    const detail: RepeaterReceiverEventDetail = {
      repeaterId: this.repeaterId ?? "",
      receiverId: receiverId
    };
    window.dispatchEvent(new CustomEvent(RepeaterReceiverClickEventName, { detail: detail }));
  }

  private onStateChanged(): void {
    this.disallowLvlNoActive = false;
    this.scheduleDraw();
  }

  private scheduleDraw(): void {
    const elapsed: number = Date.now() - this.lastDrawAt;

    if (elapsed >= DrawThrottleMilliseconds) {
      this.drawNow();
      return;
    }

    if (this.drawTimer !== 0) return;

    this.drawTimer = window.setTimeout((): void => {
      this.drawTimer = 0;
      this.drawNow();
    }, DrawThrottleMilliseconds - elapsed);
  }

  private drawNow(fromIdleTimer: boolean = false): void {
    this.lastDrawAt = Date.now();
    this.performDraw();

    if (fromIdleTimer) return;
    if (this.idleTimer !== 0) window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout((): void => {
      this.idleTimer = 0;
      this.disallowLvlNoActive = true;
      this.drawNow(true);
    }, IdleCollapseMilliseconds);
  }

  private hideEntry(entry: BarEntry): void {
    entry.innerBar.setVisible(false);
    entry.outerBar.setVisible(false);
    entry.offsetCircle?.setVisible(false);
    entry.offsetLine?.setVisible(false);
    entry.labelOverlay.setVisible(false);
  }

  private hideAllEntries(): void {
    for (const entry of this.entries.values()) this.hideEntry(entry);
  }

  private getBarProperties(
    entry: BarEntry,
    status: RxBarStatus,
    haveActiveReceiver: boolean,
    disallowLevelWithoutActive: boolean,
    profileCallsign: string,
    zoom: number
  ): BarProperties {
    const isInetLink: boolean = entry.receiver.type === "virtual";
    const virtuallevel: number = clampSignalLevel(status.lvl);
    let virtualrange: number = isInetLink ? 25 : 150;
    if (profileCallsign === "PI2NON") virtualrange = 27;

    const clampedZoom: number = Math.max(8, Math.min(16, zoom));
    const maxInnerWidth2: number = Math.max(30, 500 - (62.5 * (clampedZoom - 8))) / 500;
    const radius: number = Math.max(30, 2000 - (250 * (clampedZoom - 8)));
    const widthOuterRaw: number = 350 * (isInetLink ? virtualrange : virtualrange * (virtuallevel / 100));
    let widthInner: number = maxInnerWidth2;
    let widthOuter: number = widthOuterRaw;

    if (isInetLink && status.sql !== "active") {
      widthInner = 0;
      widthOuter = 0;
    }

    return {
      widthOuter: haveActiveReceiver || !disallowLevelWithoutActive ? widthOuter : 0,
      widthInner: widthInner,
      radius: radius,
      showrectangle: widthInner > 0,
      blockSize15: 0.015 * widthInner,
      blockSize25: 0.025 * widthInner
    };
  }

  private getMapPoint(entry: BarEntry, lat: number, lon: number): LatLon {
    if (entry.offset && !entry.offset.moveIt && entry.offset.distanceMeters > 0) {
      return computeSphericalOffset(
        { lat: lat, lon: lon },
        entry.offset.distanceMeters,
        entry.offset.heading ?? 0);
    }

    return { lat: lat, lon: lon };
  }

  private performDraw(): void {
    if (!this.isPluginAttached) return;

    const context: RepeaterMapPluginContext = this.pluginContext;
    const state: VoterSqlStateEvent | null = this.historical ? this.historicalState : this.liveState;
    const zoom: number = context.map.getZoom();

    if (state === null || !state.rx || zoom >= 12) {
      this.hideAllEntries();
      return;
    }

    const profile = context.profile.raw;
    const isTerrain: boolean = context.map.getMapTypeId() === "terrain";
    const profileCallsign: string = String(profile.callsign ?? "").toUpperCase();
    const statusMap: Map<string, RxBarStatus> = new Map<string, RxBarStatus>();
    let haveActiveReceiver: boolean = false;
    for (const receiverId of this.receiverOrder) {
      const entry = this.entries.get(receiverId);
      const raw = state.rx?.[receiverId];
      if (!entry || !raw) continue;
      const status: RxBarStatus = {
        sql: normalizeRxSqlStatus(String(raw.sql ?? "closed"), Number(raw.lvl ?? 0)),
        lvl: Number(raw.lvl ?? 0)
      };
      statusMap.set(receiverId, status);
      if (status.sql === "active") haveActiveReceiver = true;
    }

    const representativeByLocation: Map<string, { receiverId: string; status: RxBarStatus }> = new Map<string, { receiverId: string; status: RxBarStatus }>();
    const statusRank = (sql: string): number => sql === "active" ? 2 : sql === "open" ? 1 : 0;

    for (const receiverId of this.receiverOrder) {
      const entry: BarEntry | undefined = this.entries.get(receiverId);
      const status: RxBarStatus | undefined = statusMap.get(receiverId);
      if (!entry || !status) continue;

      const locationKey: string = entry.receiver.location
        || (entry.location.lat.toFixed(5) + "," + entry.location.lon.toFixed(5));
      const current = representativeByLocation.get(locationKey);
      const candidateRank: number = statusRank(status.sql);
      const currentRank: number = current ? statusRank(current.status.sql) : -1;
      if (!current || candidateRank > currentRank ||
          (candidateRank === currentRank && status.lvl > current.status.lvl)) {
        representativeByLocation.set(locationKey, { receiverId: receiverId, status: status });
      }
    }

    const representativeIds: Set<string> = new Set<string>();
    for (const item of representativeByLocation.values()) representativeIds.add(item.receiverId);

    const drawOrder: Array<{ entry: BarEntry; status: RxBarStatus }> = [];
    for (const receiverId of this.receiverOrder) {
      if (!representativeIds.has(receiverId)) continue;
      const entry: BarEntry | undefined = this.entries.get(receiverId);
      const status: RxBarStatus | undefined = statusMap.get(receiverId);
      if (!entry || !status) continue;

      if (status.sql === "active") {
        drawOrder.push({ entry: entry, status: status });
      } else {
        drawOrder.unshift({ entry: entry, status: status });
      }
    }

    const drawn: Set<string> = new Set<string>();

    for (let index = 0; index < drawOrder.length; index++) {
      const item = drawOrder[index];
      const entry: BarEntry = item.entry;
      const status: RxBarStatus = item.status;
      drawn.add(entry.receiverId);

      const isRadio: boolean = entry.receiver.type === "radio";
      const colors = getRxStatusColors(
        status.sql,
        haveActiveReceiver,
        this.disallowLvlNoActive,
        isTerrain,
        isRadio,
        "bars");
      const props: BarProperties = this.getBarProperties(
        entry,
        status,
        haveActiveReceiver,
        this.disallowLvlNoActive,
        profileCallsign,
        zoom);

      const latOffset: number = entry.offset ? -props.blockSize15 * 2 : 0;
      const location: LatLon = entry.location;

      const innerSouthWest: LatLon = this.getMapPoint(
        entry,
        location.lat - (latOffset + props.blockSize15),
        location.lon - props.blockSize25);
      const innerNorthEast: LatLon = this.getMapPoint(
        entry,
        location.lat - latOffset + props.blockSize15,
        location.lon + props.blockSize25);
      const showInner: boolean = props.showrectangle && props.widthOuter <= 0;
      entry.innerBar.setOptions({
        strokeColor: colors.inner.color,
        strokeOpacity: showInner ? colors.inner.colorOpacity : 0,
        strokeWeight: 2,
        fillColor: colors.inner.backgroundColor,
        fillOpacity: showInner ? colors.inner.backgroundColorOpacity : 0,
        zIndex: 100 + (index * 2),
        visible: true
      });
      entry.innerBar.setBounds({ southWest: innerSouthWest, northEast: innerNorthEast });

      const outerSouthWest: LatLon = this.getMapPoint(
        entry,
        location.lat - (latOffset + props.blockSize15),
        location.lon - props.blockSize25);
      const outerNorthEast: LatLon = this.getMapPoint(
        entry,
        location.lat - latOffset + props.blockSize15 + (props.widthOuter / 80000),
        location.lon + props.blockSize25);
      const showOuter: boolean = props.showrectangle && props.widthOuter > 0;
      entry.outerBar.setOptions({
        strokeColor: colors.outer.color,
        strokeOpacity: showOuter ? colors.outer.colorOpacity : 0,
        strokeWeight: 2,
        fillColor: colors.outer.backgroundColor,
        fillOpacity: showOuter ? colors.outer.backgroundColorOpacity : 0,
        zIndex: 100 + (index * 2) + 1,
        visible: true
      });
      entry.outerBar.setBounds({ southWest: outerSouthWest, northEast: outerNorthEast });

      this.drawOffset(entry, props, colors, index);

      const labelLat: number = 0.06 * props.widthInner;
      const labelLon: number = 0.12 * props.widthInner;
      const labelLatOffset: number = entry.offset ? -props.blockSize15 : props.blockSize15;
      const labelSouthWest: LatLon = this.getMapPoint(
        entry,
        location.lat - (labelLatOffset + labelLat),
        location.lon - labelLon);
      const labelNorthEast: LatLon = this.getMapPoint(
        entry,
        location.lat - labelLatOffset,
        location.lon + labelLon);
      let virtualLevel: string = String(
        haveActiveReceiver || !this.disallowLvlNoActive ? clampSignalLevel(status.lvl) : 0);
      switch (status.sql) {
        case "open":
        case "active":
        case "closed":
        case "off":
          break;
        default:
          virtualLevel = status.sql;
          break;
      }
      entry.labelSpan.textContent = virtualLevel;
      entry.labelSpan.style.backgroundColor = colors.inner.color;
      entry.labelSpan.style.color = colors.labelColor;
      entry.labelOverlay.setBounds({ southWest: labelSouthWest, northEast: labelNorthEast });
      entry.labelOverlay.setVisible(props.widthInner > 0);
    }

    for (const [receiverId, entry] of this.entries) {
      if (!drawn.has(receiverId)) this.hideEntry(entry);
    }
  }

  private drawOffset(
    entry: BarEntry,
    props: BarProperties,
    colors: ReturnType<typeof getRxStatusColors>,
    index: number
  ): void {
    if (!entry.offsetCircle || !entry.offsetLine || !entry.offset || entry.offset.moveIt || entry.offset.distanceMeters <= 0) {
      entry.offsetCircle?.setVisible(false);
      entry.offsetLine?.setVisible(false);
      return;
    }

    const center: LatLon = entry.rawLocation;
    const heading: number = entry.offset.heading ?? 0;
    const offsetLocation: LatLon = computeSphericalOffset(center, entry.offset.distanceMeters, heading);
    let distance: number = computeSphericalDistanceMeters(center, offsetLocation) - props.radius;
    let lineHeading: number = computeSphericalHeading(offsetLocation, center);
    const toLocation: LatLon = computeSphericalOffset(offsetLocation, Math.max(0, distance), lineHeading);
    distance -= props.radius;
    lineHeading = computeSphericalHeading(center, offsetLocation);
    const fromLocation: LatLon = computeSphericalOffset(toLocation, Math.max(0, distance), lineHeading);

    entry.offsetCircle.setCenter(center.lat, center.lon);
    entry.offsetCircle.setRadius(props.radius);
    entry.offsetCircle.setOptions({
      strokeColor: colors.outer.color,
      strokeOpacity: colors.outer.colorOpacity,
      strokeWeight: 2,
      fillOpacity: 0,
      zIndex: 10 + (index * 2),
      visible: true
    });
    entry.offsetCircle.setVisible(true);

    entry.offsetLine.setPath([fromLocation, toLocation]);
    entry.offsetLine.setStrokeColor(colors.outer.color);
    entry.offsetLine.setStrokeOpacity(colors.outer.colorOpacity);
    entry.offsetLine.setVisible(true);
  }
}

customElements.define("repeater-bars-plugin", RepeaterBarsPlugin);
