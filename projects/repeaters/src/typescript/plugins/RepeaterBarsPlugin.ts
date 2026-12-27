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
import type { RepeaterFeedId } from "../shared/RepeaterWorkerProtocol.js";
import { RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import { getRepeaterTheme, RepeaterThemeEventName } from "../RepeaterTheme.js";
import {
  Wgs84EarthRadiusMeters,
  haversineDistanceMeters,
  normalizedBearingDegrees,
  wgs84DestinationPoint
} from "../shared/RepeaterGeo.js";
import {
  applyBarOffset,
  getReceiverDisplayLocation,
  getReceiverLocation,
  isRelocatedLocation
} from "./PluginHelpers.js";
import {
  clampSignalLevel,
  createRxLabelElements,
  getRxCircleThemeColor,
  normalizeRxSqlStatus,
  RepeaterReceiverClickEventName,
  RepeaterReceiverHoverEventName
} from "./RepeaterRxPresenterHelpers.js";
import type { RepeaterReceiverEventDetail } from "./RepeaterRxPresenterHelpers.js";
import { computeDistanceEstimate } from "./RepeaterMultilaterationMath.js";

const DrawThrottleMilliseconds: number = 500;
const IdleCollapseMilliseconds: number = 2000;
const DistanceCircleZIndex: number = 500;
const BarWidthDegrees: number = 0.0675;
const BarHeightDegrees: number = 0.2;
const LabelWidthPixels: number = 100;
const LabelHeightPixels: number = 11;
const LabelGapPixels: number = 2;
const LabelFontSizePixels: number = 10;
const LabelLineHeight: number = 1.1;

interface BarEntry {
  receiverId: string;
  receiver: ReceiverInfo;
  rawLocation: LatLon;
  location: LatLon;
  offset: BarOffset | null;
  fillBar: IMapRectangle;
  outlineBar: IMapRectangle;
  distanceCircle: IMapCircle;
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
  radius: number;
}

function getPi2nosBarColor(status: string, isPc7xBlueTheme: boolean): string {
  switch (status.toLowerCase()) {
    case "open":
      return isPc7xBlueTheme ? "#2E7D32" : "#1867c0";
    case "active":
      return "#B00020";
    default:
      return "#9E9E9E";
  }
}

function boundsAround(point: LatLon, delta: number): MapBounds {
  return {
    southWest: { lat: point.lat - delta, lon: point.lon - delta },
    northEast: { lat: point.lat + delta, lon: point.lon + delta }
  };
}

export class RepeaterBarsPlugin extends RepeaterMapPluginComponentBase {

  protected get subscribedTopics(): string[] {
    return ["Voter:sql_state"];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    return ["live"];
  }

  private readonly entries: Map<string, BarEntry> = new Map<string, BarEntry>();
  private receiverOrder: string[] = [];
  private liveState: VoterSqlStateEvent | null = null;
  private historicalState: VoterSqlStateEvent | null = null;
  private historical: boolean = false;
  private disallowLvlNoActive: boolean = false;
  private drawTimer: number = 0;
  private idleTimer: number = 0;
  private lastDrawAt: number = 0;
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

      const displayLocation: LatLon = getReceiverDisplayLocation(context.profile, context.info, receiverId) ?? rawLocation;
      const relocated: boolean = isRelocatedLocation(context.profile, rawLocation);
      const offset: BarOffset | null = relocated
        ? null
        : profile.antenna?.[receiver.antenna]?.map?.barOffset
          ?? profile.location?.[receiver.location]?.map?.barOffset
          ?? null;
      const moveIt: boolean = Boolean(offset?.moveIt);
      const location: LatLon = moveIt && offset ? applyBarOffset(displayLocation, offset) : displayLocation;
      const initialBounds: MapBounds = boundsAround(location, 0.001);

      const distanceCircle: IMapCircle = context.map.createCircle({
        lat: location.lat,
        lon: location.lon,
        radiusMeters: 0,
        strokeColor: getRxCircleThemeColor(),
        strokeOpacity: 0,
        strokeWeight: 3,
        fillColor: getRxCircleThemeColor(),
        fillOpacity: 0,
        zIndex: DistanceCircleZIndex,
        visible: false,
        clickable: false
      });

      const fillBar: IMapRectangle = context.map.createRectangle({
        bounds: initialBounds,
        strokeColor: "#9E9E9E",
        strokeOpacity: 0,
        strokeWeight: 1,
        fillColor: "#9E9E9E",
        fillOpacity: 0,
        zIndex: 100,
        visible: false
      });
      const outlineBar: IMapRectangle = context.map.createRectangle({
        bounds: initialBounds,
        strokeColor: "#9E9E9E",
        strokeOpacity: 1,
        strokeWeight: 1,
        fillColor: "#9E9E9E",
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
          strokeWeight: 3,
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

      const labelElements = createRxLabelElements(false);
      labelElements.container.style.fontSize = LabelFontSizePixels + "px";
      labelElements.container.style.lineHeight = String(LabelLineHeight);
      labelElements.container.style.pointerEvents = "none";
      labelElements.span.style.display = "inline-block";
      labelElements.span.style.whiteSpace = "nowrap";
      labelElements.span.style.pointerEvents = "auto";
      labelElements.span.style.cursor = "pointer";
      const labelOverlay: IMapBoundsOverlay = context.map.createBoundsOverlay(
        labelElements.container,
        boundsAround(location, 0.001)
      );
      labelOverlay.setVisible(false);

      const entry: BarEntry = {
        receiverId: receiverId,
        receiver: receiver,
        rawLocation: displayLocation,
        location: location,
        offset: offset,
        fillBar: fillBar,
        outlineBar: outlineBar,
        distanceCircle: distanceCircle,
        offsetCircle: offsetCircle,
        offsetLine: offsetLine,
        labelContainer: labelElements.container,
        labelSpan: labelElements.span,
        labelOverlay: labelOverlay
      };
      this.entries.set(receiverId, entry);
      this.bindEntryEvents(entry);
    }

    this.onWindow(RepeaterHistoryStateEventName, this.onHistoryState);
    this.onWindow(RepeaterThemeEventName, this.onThemeChanged);
    this.addPluginCleanup(context.map.onMapEvent("zoom_changed", this.onMapGeometryChanged));
    this.addPluginCleanup(context.map.onMapEvent("maptype_changed", this.onMapGeometryChanged));

    if (this.liveState !== null) {
      this.disallowLvlNoActive = false;
      this.drawNow();
    }
  }

  protected onPluginDetached(): void {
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
      entry.fillBar.remove();
      entry.outlineBar.remove();
      entry.distanceCircle.remove();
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

    entry.fillBar.addListener("mouseover", over);
    entry.fillBar.addListener("mouseout", out);
    entry.fillBar.addListener("click", click);
    entry.outlineBar.addListener("mouseover", over);
    entry.outlineBar.addListener("mouseout", out);
    entry.outlineBar.addListener("click", click);
    entry.offsetCircle?.addListener("mouseover", over);
    entry.offsetCircle?.addListener("mouseout", out);
    entry.offsetCircle?.addListener("click", click);
    entry.labelSpan.addEventListener("mouseenter", over);
    entry.labelSpan.addEventListener("mouseleave", out);
    entry.labelSpan.addEventListener("click", click);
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
    entry.fillBar.setVisible(false);
    entry.outlineBar.setVisible(false);
    entry.distanceCircle.setVisible(false);
    entry.offsetCircle?.setVisible(false);
    entry.offsetLine?.setVisible(false);
    entry.labelOverlay.setVisible(false);
  }

  private hideAllEntries(): void {
    for (const entry of this.entries.values()) this.hideEntry(entry);
  }

  private getBarProperties(zoom: number): BarProperties {
    const clampedZoom: number = Math.max(8, Math.min(16, zoom));
    return {
      radius: Math.max(30, 2000 - (250 * (clampedZoom - 8)))
    };
  }

  private getPixelsPerDegree(location: LatLon): { lon: number; lat: number } | null {
    const map = this.pluginContext.map;
    const centerPixels = map.project(location.lat, location.lon);
    const eastPixels = map.project(location.lat, location.lon + 0.01);
    const northPixels = map.project(location.lat + 0.01, location.lon);
    if (!centerPixels || !eastPixels || !northPixels) return null;

    const lon: number = Math.abs(eastPixels.x - centerPixels.x) / 0.01;
    const lat: number = Math.abs(northPixels.y - centerPixels.y) / 0.01;
    if (!(lon > 0) || !(lat > 0)) return null;

    return { lon: lon, lat: lat };
  }

  private getMapPoint(entry: BarEntry, lat: number, lon: number): LatLon {
    if (entry.offset && !entry.offset.moveIt && entry.offset.distanceMeters > 0) {
      return wgs84DestinationPoint(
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

    const statuses: { statusMap: Map<string, RxBarStatus>; haveActiveReceiver: boolean } =
      this.buildReceiverStatuses(state);
    const representativeIds: Set<string> = this.selectRepresentativeReceivers(statuses.statusMap);
    this.drawDistanceCircles(context, statuses.statusMap);

    const drawOrder: Array<{ entry: BarEntry; status: RxBarStatus }> =
      this.buildDrawOrder(representativeIds, statuses.statusMap);
    const drawn: Set<string> = new Set<string>();

    for (let index = 0; index < drawOrder.length; index++) {
      const item = drawOrder[index];
      drawn.add(item.entry.receiverId);
      this.drawBarEntry(item.entry, item.status, zoom, index, statuses.haveActiveReceiver);
    }

    for (const [receiverId, entry] of this.entries) {
      if (!drawn.has(receiverId)) this.hideEntry(entry);
    }
  }

  private buildReceiverStatuses(state: VoterSqlStateEvent): {
    statusMap: Map<string, RxBarStatus>;
    haveActiveReceiver: boolean;
  } {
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
    return { statusMap: statusMap, haveActiveReceiver: haveActiveReceiver };
  }

  private selectRepresentativeReceivers(statusMap: Map<string, RxBarStatus>): Set<string> {
    const representativeByLocation: Map<string, { receiverId: string; status: RxBarStatus }> =
      new Map<string, { receiverId: string; status: RxBarStatus }>();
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
    return representativeIds;
  }

  private drawDistanceCircles(context: RepeaterMapPluginContext, statusMap: Map<string, RxBarStatus>): void {
    const profile = context.profile.raw;
    for (const receiverId of this.receiverOrder) {
      const entry: BarEntry | undefined = this.entries.get(receiverId);
      const status: RxBarStatus | undefined = statusMap.get(receiverId);
      if (!entry || !status) continue;

      if (status.sql !== "open" && status.sql !== "active") {
        entry.distanceCircle.setVisible(false);
        continue;
      }

      const antenna = profile.antenna?.[entry.receiver.antenna] ?? context.info.antenna?.[entry.receiver.antenna];
      const radiusMeters: number | undefined = computeDistanceEstimate(antenna?.agl, status.lvl);
      if (radiusMeters === undefined || radiusMeters <= 0) {
        entry.distanceCircle.setVisible(false);
        continue;
      }

      const center: LatLon = this.getMapPoint(entry, entry.location.lat, entry.location.lon);
      const distanceCircleColor: string = getRxCircleThemeColor();
      entry.distanceCircle.setCenter(center.lat, center.lon);
      entry.distanceCircle.setRadius(radiusMeters);
      entry.distanceCircle.setOptions({
        strokeColor: distanceCircleColor,
        strokeOpacity: 1,
        strokeWeight: 3,
        fillColor: distanceCircleColor,
        fillOpacity: 0,
        zIndex: DistanceCircleZIndex
      });
      entry.distanceCircle.setVisible(true);
    }
  }

  private buildDrawOrder(
    representativeIds: Set<string>,
    statusMap: Map<string, RxBarStatus>
  ): Array<{ entry: BarEntry; status: RxBarStatus }> {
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
    return drawOrder;
  }

  private drawBarEntry(
    entry: BarEntry,
    status: RxBarStatus,
    zoom: number,
    index: number,
    haveActiveReceiver: boolean
  ): void {
    const props: BarProperties = this.getBarProperties(zoom);
    const location: LatLon = entry.location;
    const visualLocation: LatLon = this.getMapPoint(entry, location.lat, location.lon);
    const barColor: string = getPi2nosBarColor(status.sql, getRepeaterTheme() === "pc7x-blue");
    const displayLevel: number = haveActiveReceiver || !this.disallowLvlNoActive
      ? clampSignalLevel(status.lvl)
      : 0;

    this.drawBarLabel(entry, status, visualLocation, displayLevel);
    this.drawBarRects(entry, visualLocation, barColor, displayLevel, index);
    this.drawOffset(entry, props, barColor, index);
  }

  private drawBarLabel(
    entry: BarEntry,
    status: RxBarStatus,
    visualLocation: LatLon,
    displayLevel: number
  ): void {
    const labelLonCenter: number = visualLocation.lon + (BarWidthDegrees / 2);
    const pixelsPerDegree = this.getPixelsPerDegree(visualLocation);
    let labelNorthLat: number = visualLocation.lat - 0.01;
    let labelHeightDegrees: number = 0.02;
    let labelHalfWidthDegrees: number = 0.05;
    if (pixelsPerDegree) {
      labelNorthLat = visualLocation.lat - (LabelGapPixels / pixelsPerDegree.lat);
      labelHeightDegrees = LabelHeightPixels / pixelsPerDegree.lat;
      labelHalfWidthDegrees = (LabelWidthPixels / 2) / pixelsPerDegree.lon;
    }

    let virtualLevel: string = String(displayLevel);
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
    entry.labelSpan.style.backgroundColor = "#FFFFFF";
    entry.labelSpan.style.color = "#000000";
    entry.labelOverlay.setBounds({
      southWest: { lat: labelNorthLat - labelHeightDegrees, lon: labelLonCenter - labelHalfWidthDegrees },
      northEast: { lat: labelNorthLat, lon: labelLonCenter + labelHalfWidthDegrees }
    });
    entry.labelOverlay.setVisible(true);
  }

  private drawBarRects(
    entry: BarEntry,
    visualLocation: LatLon,
    barColor: string,
    displayLevel: number,
    index: number
  ): void {
    const barEastLon: number = visualLocation.lon + BarWidthDegrees;
    const fillNorthLat: number = visualLocation.lat + (BarHeightDegrees * (displayLevel / 100));
    const fillVisible: boolean = displayLevel > 0;
    entry.fillBar.setOptions({
      strokeColor: barColor,
      strokeOpacity: 0,
      strokeWeight: 1,
      fillColor: barColor,
      fillOpacity: fillVisible ? 1 : 0,
      zIndex: 100 + (index * 2),
      visible: true
    });
    entry.fillBar.setBounds({
      southWest: { lat: visualLocation.lat, lon: visualLocation.lon },
      northEast: { lat: fillNorthLat, lon: barEastLon }
    });

    entry.outlineBar.setOptions({
      strokeColor: barColor,
      strokeOpacity: 1,
      strokeWeight: 1,
      fillColor: barColor,
      fillOpacity: 0,
      zIndex: 100 + (index * 2) + 1,
      visible: true
    });
    entry.outlineBar.setBounds({
      southWest: { lat: visualLocation.lat, lon: visualLocation.lon },
      northEast: { lat: visualLocation.lat + BarHeightDegrees, lon: barEastLon }
    });
  }

  private drawOffset(
    entry: BarEntry,
    props: BarProperties,
    barColor: string,
    index: number
  ): void {
    if (!entry.offsetCircle || !entry.offsetLine || !entry.offset || entry.offset.moveIt || entry.offset.distanceMeters <= 0) {
      entry.offsetCircle?.setVisible(false);
      entry.offsetLine?.setVisible(false);
      return;
    }

    const center: LatLon = entry.rawLocation;
    const heading: number = entry.offset.heading ?? 0;
    const offsetLocation: LatLon = wgs84DestinationPoint(center, entry.offset.distanceMeters, heading);
    let distance: number = haversineDistanceMeters(center, offsetLocation, Wgs84EarthRadiusMeters) - props.radius;
    let lineHeading: number = normalizedBearingDegrees(offsetLocation, center);
    const toLocation: LatLon = wgs84DestinationPoint(offsetLocation, Math.max(0, distance), lineHeading);
    distance -= props.radius;
    lineHeading = normalizedBearingDegrees(center, offsetLocation);
    const fromLocation: LatLon = wgs84DestinationPoint(toLocation, Math.max(0, distance), lineHeading);

    entry.offsetCircle.setCenter(center.lat, center.lon);
    entry.offsetCircle.setRadius(props.radius);
    entry.offsetCircle.setOptions({
      strokeColor: barColor,
      strokeOpacity: 1,
      strokeWeight: 3,
      fillOpacity: 0,
      zIndex: 10 + (index * 2),
      visible: true
    });
    entry.offsetCircle.setVisible(true);

    entry.offsetLine.setPath([fromLocation, toLocation]);
    entry.offsetLine.setStrokeColor(barColor);
    entry.offsetLine.setStrokeOpacity(1);
    entry.offsetLine.setVisible(true);
  }
}

customElements.define("repeater-bars-plugin", RepeaterBarsPlugin);
