import type {
  IMapBoundsOverlay,
  IMapCircle,
  LatLon
} from "../maps/RepeaterMapContext.js";
import type {
  MapBounds,
  ReceiverInfo,
  RepeaterCachedState,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import { RepeaterMapPluginComponentBase } from "../core/RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../core/RepeaterMapPlugin.js";
import type { RepeaterFeedId } from "../shared/RepeaterWorkerProtocol.js";
import {
  getAvailableHistoryEvents,
  getVoterSqlState
} from "../shared/HistoryReplay.js";
import {
  dispatchRepeaterEvent,
  RepeaterHistoryStateEventName,
  RepeaterReceiverClickEventName,
  RepeaterReceiverHoverEventName,
  RepeaterThemeEventName
} from "../shared/RepeaterEvents.js";
import type { RepeaterHistoryStateDetail } from "../shared/RepeaterEvents.js";
import { clamp } from "../shared/RepeaterMath.js";
import { ThrottledAction } from "../shared/ThrottledAction.js";
import { getReceiverMapLocation } from "./support/PluginHelpers.js";
import {
  clampSignalLevel,
  createRxLabelElements,
  getRxCircleThemeColor,
  getRxStatusColors,
  normalizeRxSqlStatus
} from "./support/RepeaterRxPresenterHelpers.js";

const DrawThrottleMilliseconds: number = 500;
const IdleCollapseMilliseconds: number = 2000;
const RxCircleZIndex: number = 2000;

interface CircleEntry {
  receiverId: string;
  receiver: ReceiverInfo;
  location: LatLon;
  innerCircle: IMapCircle;
  outerCircle: IMapCircle;
  labelContainer: HTMLElement;
  labelSpan: HTMLElement;
  labelOverlay: IMapBoundsOverlay;
}

interface RxCircleStatus {
  sql: string;
  lvl: number;
}

interface CircleProperties {
  widthOuter: number;
  widthInner: number;
  radiusOuter: number;
  radiusInner: number;
  blockSize15: number;
  blockSize25: number;
}

function boundsAround(point: LatLon, delta: number): MapBounds {
  return {
    southWest: { lat: point.lat - delta, lon: point.lon - delta },
    northEast: { lat: point.lat + delta, lon: point.lon + delta }
  };
}

export class RepeaterCirclesPlugin extends RepeaterMapPluginComponentBase {

  protected get subscribedTopics(): string[] {
    return ["Voter:sql_state"];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    return ["live"];
  }

  private readonly entries: Map<string, CircleEntry> = new Map<string, CircleEntry>();
  private receiverOrder: string[] = [];
  private liveState: VoterSqlStateEvent | null = null;
  private historicalState: VoterSqlStateEvent | null = null;
  private historical: boolean = false;
  private disallowLvlNoActive: boolean = false;
  private idleTimer: number = 0;
  private readonly drawScheduler: ThrottledAction =
    new ThrottledAction(DrawThrottleMilliseconds, (): void => this.drawAndScheduleIdle());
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

      const location: LatLon | null = getReceiverMapLocation(context.profile, context.info, receiverId);
      if (!location) continue;

      const innerCircle: IMapCircle = context.map.createCircle({
        lat: location.lat,
        lon: location.lon,
        radiusMeters: 0,
        strokeColor: "#FFFFFF",
        strokeOpacity: 0,
        strokeWeight: 3,
        fillColor: "#808080",
        fillOpacity: 0,
        zIndex: RxCircleZIndex,
        visible: false
      });
      const outerCircle: IMapCircle = context.map.createCircle({
        lat: location.lat,
        lon: location.lon,
        radiusMeters: 0,
        strokeColor: "#FFFFFF",
        strokeOpacity: 0,
        strokeWeight: 3,
        fillColor: "#808080",
        fillOpacity: 0,
        zIndex: RxCircleZIndex + 1,
        visible: false
      });

      const labelElements = createRxLabelElements(false);
      const labelOverlay: IMapBoundsOverlay = context.map.createBoundsOverlay(
        labelElements.container,
        boundsAround(location, 0.001),
        (heightPixels: number): void => {
          labelElements.container.style.fontSize = (Math.max(0, heightPixels) * 0.8) + "px";
        }
      );
      labelOverlay.setVisible(false);

      const entry: CircleEntry = {
        receiverId: receiverId,
        receiver: receiver,
        location: location,
        innerCircle: innerCircle,
        outerCircle: outerCircle,
        labelContainer: labelElements.container,
        labelSpan: labelElements.span,
        labelOverlay: labelOverlay
      };
      this.entries.set(receiverId, entry);
      this.bindEntryEvents(entry);
    }

    this.onRepeaterWindowEvent(RepeaterHistoryStateEventName, this.onHistoryState);
    this.onRepeaterWindowEvent(RepeaterThemeEventName, this.onThemeChanged);
    this.addPluginCleanup(context.map.onMapEvent("zoom_changed", this.onMapGeometryChanged));
    this.addPluginCleanup(context.map.onMapEvent("maptype_changed", this.onMapGeometryChanged));

    if (this.liveState !== null) {
      this.disallowLvlNoActive = false;
      this.drawNow();
    }
  }

  protected onPluginDetached(): void {
    this.drawScheduler.cancel();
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
      entry.innerCircle.remove();
      entry.outerCircle.remove();
      entry.labelOverlay.remove();
    }
    this.entries.clear();
    this.receiverOrder = [];
  }

  protected onRepeaterSnapshot(repeaterId: string, state: RepeaterCachedState): void {
    const event: VoterSqlStateEvent | undefined = getVoterSqlState(state?.live?.events);
    if (!event) return;
    this.liveState = event;
    if (this.isPluginAttached && !this.historical) this.onStateChanged();
  }

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
    this.liveState = payload;
    if (this.isPluginAttached && !this.historical) this.onStateChanged();
  }

  private onHistoryState = (detail: RepeaterHistoryStateDetail): void => {
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    if (detail.active) {
      this.historical = true;
      this.historicalState = getVoterSqlState(getAvailableHistoryEvents(detail)) ?? null;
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

  private bindEntryEvents(entry: CircleEntry): void {
    const over = (): void => this.setHoveredReceiver(entry.receiverId);
    const out = (): void => this.clearHoveredReceiver(entry.receiverId);
    const click = (): void => this.dispatchReceiverClick(entry.receiverId);

    entry.innerCircle.addListener("mouseover", over);
    entry.innerCircle.addListener("mouseout", out);
    entry.innerCircle.addListener("click", click);
    entry.outerCircle.addListener("mouseover", over);
    entry.outerCircle.addListener("mouseout", out);
    entry.outerCircle.addListener("click", click);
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
    dispatchRepeaterEvent(RepeaterReceiverHoverEventName, {
      repeaterId: this.repeaterId ?? "",
      receiverId: receiverId
    });
  }

  private dispatchReceiverClick(receiverId: string): void {
    dispatchRepeaterEvent(RepeaterReceiverClickEventName, {
      repeaterId: this.repeaterId ?? "",
      receiverId: receiverId
    });
  }

  private onStateChanged(): void {
    this.disallowLvlNoActive = false;
    this.drawScheduler.schedule();
  }

  private drawNow(fromIdleTimer: boolean = false): void {
    this.drawScheduler.markRun();
    this.drawAndScheduleIdle(fromIdleTimer);
  }

  private drawAndScheduleIdle(fromIdleTimer: boolean = false): void {
    this.performDraw();

    if (fromIdleTimer) return;
    if (this.idleTimer !== 0) window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout((): void => {
      this.idleTimer = 0;
      this.disallowLvlNoActive = true;
      this.drawNow(true);
    }, IdleCollapseMilliseconds);
  }

  private hideEntry(entry: CircleEntry): void {
    entry.innerCircle.setVisible(false);
    entry.outerCircle.setVisible(false);
    entry.labelOverlay.setVisible(false);
  }

  private hideAllEntries(): void {
    for (const entry of this.entries.values()) this.hideEntry(entry);
  }

  private getCircleProperties(
    entry: CircleEntry,
    status: RxCircleStatus,
    haveActiveReceiver: boolean,
    disallowLevelWithoutActive: boolean,
    profileCallsign: string,
    zoom: number
  ): CircleProperties {
    const isInetLink: boolean = entry.receiver.type === "virtual";
    const virtuallevel: number = clampSignalLevel(status.lvl);
    let virtualrange: number = isInetLink ? 25 : 150;
    if (profileCallsign === "PI2NON") virtualrange = 65;

    const clampedZoom: number = clamp(zoom, 8, 16);
    const maxInnerWidth2: number = Math.max(30, 500 - (62.5 * (clampedZoom - 8))) / 500;
    const maxInnerRadius1: number = Math.max(30, 2000 - (250 * (clampedZoom - 8)));
    const maxInnerRadius2: number = Math.max(30, 500 - (62.5 * (clampedZoom - 8)));
    const widthOuter: number = 350 * (isInetLink ? virtualrange : virtualrange * (virtuallevel / 100));
    const radiusOuterRaw: number = 350 * (isInetLink ? virtualrange : virtualrange * (virtuallevel / 100));
    let radiusInner: number = haveActiveReceiver || !disallowLevelWithoutActive
      ? Math.max(Math.min(radiusOuterRaw, 2000), maxInnerRadius2)
      : maxInnerRadius1;
    let radiusOuter: number = radiusOuterRaw;

    if (isInetLink && status.sql !== "active") {
      radiusInner = 0;
      radiusOuter = 0;
    }

    if (!haveActiveReceiver && disallowLevelWithoutActive) {
      radiusOuter = 0;
    }

    return {
      widthOuter: widthOuter,
      widthInner: maxInnerWidth2,
      radiusOuter: radiusOuter,
      radiusInner: radiusInner,
      blockSize15: 0.015 * maxInnerWidth2,
      blockSize25: 0.025 * maxInnerWidth2
    };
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
    const rxCircleColor: string = getRxCircleThemeColor();
    const profileCallsign: string = String(profile.callsign ?? "").toUpperCase();
    const statusMap: Map<string, RxCircleStatus> = new Map<string, RxCircleStatus>();
    let haveActiveReceiver: boolean = false;

    for (const receiverId of this.receiverOrder) {
      const entry = this.entries.get(receiverId);
      const raw = state.rx?.[receiverId];
      if (!entry || !raw) continue;
      const status: RxCircleStatus = {
        sql: normalizeRxSqlStatus(String(raw.sql ?? "closed"), Number(raw.lvl ?? 0)),
        lvl: Number(raw.lvl ?? 0)
      };
      statusMap.set(receiverId, status);
      if (status.sql === "active") haveActiveReceiver = true;
    }

    const representativeByLocation: Map<string, { receiverId: string; status: RxCircleStatus }> = new Map<string, { receiverId: string; status: RxCircleStatus }>();
    const statusRank = (sql: string): number => sql === "active" ? 2 : sql === "open" ? 1 : 0;

    for (const receiverId of this.receiverOrder) {
      const entry: CircleEntry | undefined = this.entries.get(receiverId);
      const status: RxCircleStatus | undefined = statusMap.get(receiverId);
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

    const drawOrder: Array<{ entry: CircleEntry; status: RxCircleStatus }> = [];
    for (const receiverId of this.receiverOrder) {
      if (!representativeIds.has(receiverId)) continue;
      const entry: CircleEntry | undefined = this.entries.get(receiverId);
      const status: RxCircleStatus | undefined = statusMap.get(receiverId);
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
      const entry: CircleEntry = item.entry;
      const status: RxCircleStatus = item.status;
      drawn.add(entry.receiverId);

      const isRadio: boolean = entry.receiver.type === "radio";
      const colors = getRxStatusColors(
        status.sql,
        haveActiveReceiver,
        this.disallowLvlNoActive,
        isTerrain,
        isRadio,
        "circles");
      const props: CircleProperties = this.getCircleProperties(
        entry,
        status,
        haveActiveReceiver,
        this.disallowLvlNoActive,
        profileCallsign,
        zoom);
      const location: LatLon = entry.location;

      entry.innerCircle.setCenter(location.lat, location.lon);
      entry.innerCircle.setRadius(props.radiusInner);
      entry.innerCircle.setOptions({
        strokeColor: rxCircleColor,
        strokeOpacity: props.radiusInner > 0 ? colors.inner.colorOpacity : 0,
        strokeWeight: 3,
        fillColor: colors.inner.backgroundColor,
        fillOpacity: props.radiusInner > 0 ? colors.inner.backgroundColorOpacity : 0,
        zIndex: RxCircleZIndex + (index * 2)
      });
      entry.innerCircle.setVisible(props.radiusInner > 0);

      entry.outerCircle.setCenter(location.lat, location.lon);
      entry.outerCircle.setRadius(props.radiusOuter);
      entry.outerCircle.setOptions({
        strokeColor: rxCircleColor,
        strokeOpacity: props.radiusOuter > 0 ? colors.outer.colorOpacity : 0,
        strokeWeight: 3,
        fillColor: colors.outer.backgroundColor,
        fillOpacity: props.radiusOuter > 0 ? colors.outer.backgroundColorOpacity : 0,
        zIndex: RxCircleZIndex + (index * 2) + 1
      });
      entry.outerCircle.setVisible(props.radiusOuter > 0);

      const labelLat: number = 0.06 * props.widthInner;
      const labelLon: number = 0.12 * props.widthInner;
      const labelLatOffset: number = props.blockSize15 * 2;
      const labelSouthWest: LatLon = {
        lat: location.lat - (labelLatOffset + labelLat),
        lon: location.lon - labelLon
      };
      const labelNorthEast: LatLon = {
        lat: location.lat - labelLatOffset,
        lon: location.lon + labelLon
      };

      let virtualLevel: string = String(
        haveActiveReceiver || !this.disallowLvlNoActive ? clampSignalLevel(status.lvl) : 0);
      switch (status.sql) {
        case "open":
        case "active":
          break;
        case "closed":
        case "off":
          virtualLevel = "";
          break;
        default:
          virtualLevel = status.sql;
          break;
      }

      entry.labelSpan.textContent = virtualLevel;
      entry.labelSpan.style.backgroundColor = colors.inner.color;
      entry.labelSpan.style.color = colors.labelColor;
      entry.labelOverlay.setBounds({ southWest: labelSouthWest, northEast: labelNorthEast });
      entry.labelOverlay.setVisible(virtualLevel.length > 0);
    }

    for (const [receiverId, entry] of this.entries) {
      if (!drawn.has(receiverId)) this.hideEntry(entry);
    }
  }
}

customElements.define("repeater-circles-plugin", RepeaterCirclesPlugin);
