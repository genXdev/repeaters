import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import type { IMapDomOverlay, IMapLayerOverlay, MapLayerDrawContext } from "../shared/RepeaterMapContext.js";
import type {
  AprsPosition,
  AprsStationListEvent,
  AprsStationUpdateEvent,
  AprsTrackedStation,
  AprsTrackUpdateEvent,
  EchoLinkReceivingEvent
} from "../shared/RepeaterModels.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryAudioSource, RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import { translateAprsPosition } from "./PluginHelpers.js";
import { getRepeaterThemeColor, RepeaterThemeEventName } from "../RepeaterTheme.js";

const stationsStyles: string = `
:host {
    position: absolute;
    top: 8.5em;
    right: 0.6em;
    z-index: 3600;
    display: none;
}

.stationsC {
    box-sizing: border-box;
    max-height: calc(100vh - var(--repeater-timeline-height, 0em) - 10em);
    overflow-y: auto;
    overflow-x: hidden;
    width: 8em;
    padding: 0.45em 0.5em;
    background-color: var(--repeater-color-stations-bg);
    border: 1px solid var(--repeater-color-stations-border-light);
    border-radius: 0.375em;
    box-shadow: 0 0.125em 0.75em var(--repeater-color-panel-shadow);
    font-family: var(--repeater-font-family);
    font-size: 1em;
}

.station {
    color: var(--repeater-color-stations-text);
    white-space: nowrap;
    margin: 0.1em 0;
    padding: 0.2em 0.35em;
    border-radius: 0.2em;
    display: flex;
    align-items: center;
    gap: 0.35em;
}

.station:hover {
    background-color: var(--repeater-color-menu-item-hover-bg);
}

.echolinkstation.active,
.echolinkstation.active:hover {
    background-color: var(--repeater-color-stations-active-bg);
}

.station-icon {
    width: 1em;
    height: 1em;
    display: block;
    flex: 0 0 auto;
    background-color: var(--repeater-color-stations-text);
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-position: center;
    mask-position: center;
    -webkit-mask-size: contain;
    mask-size: contain;
}

.station a,
.station a:visited {
    text-decoration: none;
    font-weight: normal;
    color: var(--repeater-color-stations-text);
}

.station a:hover {
    text-decoration: underline;
    text-underline-offset: 0.15em;
}

.station a:focus-visible {
    outline: 0.125em solid var(--repeater-color-stations-text);
    outline-offset: 0.06em;
    border-radius: 0.15em;
}
`;

interface TrackedUi {
  station: AprsTrackedStation;
  overlay: IMapDomOverlay;
  element: HTMLElement;
  iconElement: HTMLElement;
  iconWrapper: HTMLElement;
  linkElement: HTMLAnchorElement;
  lineElement: SVGPolylineElement;
  path: AprsPosition[];
}

interface AprsIconInfo {
  name: string;
  sizeEm: number;
  scale: number;
}

interface StationEntry {
  call: string;
  kind: "echolink" | "qrv";
  icon: string;
  active: boolean;
}

const emptyPixel: string = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const svgNamespace: string = "http://www.w3.org/2000/svg";

const iconFiles: ReadonlyArray<string> = [
  "aprsAircraftNoMore", "aprsCrashedBalloon", "aprsJoker", "aprsAircraft", "aprsBalloon", "aprsBicycle",
  "aprsBus", "aprsCampsite", "aprsCanoe", "aprsCar", "aprsDog", "aprsFiretruck",
  "aprsLorry", "aprsMotorboat", "aprsMotorcycle", "aprsPolicecar", "aprsPortophone",
  "aprsQth", "aprsRedcross", "aprsSailboat", "aprsScouting", "aprsSnowscooter",
  "aprsTrain", "aprsUnknown", "aprsWalking", "echolink", "echolinkwhite", "jet"
];

const aprsMapVisualScale: number = 0.7;
const trackedLabelTextShadowColor: string = "var(--repeater-color-stations-label-shadow)";
const trackedLabelTextShadow: string = "-1px -1px 0px " + trackedLabelTextShadowColor + ", 1px 1px 0px " + trackedLabelTextShadowColor + ", 0px 1px 0px " + trackedLabelTextShadowColor + ", 0px -1px 0px " + trackedLabelTextShadowColor + ", 1px 0px 0px " + trackedLabelTextShadowColor + ", -1px 0px 0px " + trackedLabelTextShadowColor + ", -2px -2px 2px " + trackedLabelTextShadowColor + ", 2px 2px 2px " + trackedLabelTextShadowColor + ", 0px 2px 2px " + trackedLabelTextShadowColor + ", 0px -2px 2px " + trackedLabelTextShadowColor + ", 2px 0px 2px " + trackedLabelTextShadowColor + ", -2px 0px 2px " + trackedLabelTextShadowColor;

export class RepeaterStationsPlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [stationsStyles];
  }

  private readonly tracked: Map<string, TrackedUi> = new Map<string, TrackedUi>();
  private readonly qrvCalls: Map<string, string> = new Map<string, string>();
  private echolinkClients: string[] = [];
  private recentEchoLinkClient: string | null = null;
  private activeEchoLinkClient: string | null = null;
  private historicalActiveEchoLinkClient: string | null = null;
  private historicalAudioSource: RepeaterHistoryAudioSource | null = null;
  private historical: boolean = false;
  private listElement: HTMLElement | null = null;
  private iconUrls: Record<string, string> = {};
  private attached: boolean = false;
  private pendingStationList: AprsStationListEvent | null = null;
  private pendingUpdates: Array<{ kind: "qrv" | "track"; payload: unknown }> = [];
  private trackLayer: IMapLayerOverlay | null = null;
  private trackLayerGroup: SVGGElement | null = null;
  private trackDrawContext: MapLayerDrawContext | null = null;

  protected render(): void {
    const list: HTMLElement = h("div", { className: "stationsC" });
    this.listElement = list;
    this.Shadow.replaceChildren(list);
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    for (const name of iconFiles) {
      this.iconUrls[name] = context.profile.images.resolveRootImage(name + ".png", false);
    }

    window.addEventListener(RepeaterThemeEventName, this.onThemeChanged);
    window.addEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    this.attached = true;

    if (this.pendingStationList !== null) {
      const stationList: AprsStationListEvent = this.pendingStationList;
      this.pendingStationList = null;
      this.applyStationList(stationList);
    }

    const pendingUpdates = this.pendingUpdates;
    this.pendingUpdates = [];
    for (const update of pendingUpdates) {
      if (update.kind === "qrv") {
        this.applyQrvQrt(update.payload);
      } else {
        this.applyTrackUpdate(update.payload);
      }
    }

    this.refreshTrackedVisuals();
    this.refreshList();
  }

  protected onPluginDetached(): void {
    window.removeEventListener(RepeaterThemeEventName, this.onThemeChanged);
    window.removeEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    this.attached = false;
    for (const item of this.tracked.values()) {
      item.overlay.remove();
      item.lineElement.remove();
    }
    this.trackLayer?.remove();
    this.trackLayer = null;
    this.trackLayerGroup = null;
    this.trackDrawContext = null;

    this.tracked.clear();
    this.qrvCalls.clear();
    this.echolinkClients = [];
    this.recentEchoLinkClient = null;
    this.activeEchoLinkClient = null;
    this.historicalActiveEchoLinkClient = null;
    this.historicalAudioSource = null;
    this.historical = false;
    this.pendingStationList = null;
    this.pendingUpdates = [];
    this.refreshList();
  }

  private onThemeChanged = (): void => {
    this.refreshTrackedVisuals();
    this.refreshList();
  };

  protected onEchoLinkReceiving(repeaterId: string, payload: EchoLinkReceivingEvent): void {
    if (payload.client) {
      this.recentEchoLinkClient = payload.client;
    }

    if (String(payload.rx) === "1") {
      this.activeEchoLinkClient = payload.client ?? null;
    } else {
      this.activeEchoLinkClient = null;
    }

    this.refreshList();
  }

  private onHistoryState = (event: Event): void => {
    const detail: RepeaterHistoryStateDetail = (event as CustomEvent<RepeaterHistoryStateDetail>).detail;
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    if (detail.active && !detail.parrotActive) {
      this.historical = true;
      this.historicalAudioSource = detail.audioSource;
      const events = detail.state?.available ? detail.state.events : null;
      const echoLinkEvent = events?.["EchoLink:is_receiving"] as EchoLinkReceivingEvent | undefined;
      this.historicalActiveEchoLinkClient = detail.audioSource === "echolink" &&
        echoLinkEvent && String(echoLinkEvent.rx) === "1" && echoLinkEvent.client
        ? echoLinkEvent.client
        : null;
      if (echoLinkEvent?.client) {
        this.recentEchoLinkClient = echoLinkEvent.client;
      }
    } else {
      this.historical = false;
      this.historicalAudioSource = null;
      this.historicalActiveEchoLinkClient = null;
    }

    this.refreshList();
  };

  protected onEchoLinkClients(repeaterId: string, payload: unknown): void {
    const clients = (payload as { clients?: unknown })?.clients;
    if (!Array.isArray(clients)) return;
    this.echolinkClients = clients.filter((client): client is string => typeof client === "string");
    this.refreshList();
  }

  protected onAprsStationList(repeaterId: string, payload: unknown): void {
    const event = payload as AprsStationListEvent;
    if (!this.attached) {
      this.pendingStationList = event;
      this.pendingUpdates = [];
      return;
    }

    this.applyStationList(event);
  }

  private applyStationList(event: AprsStationListEvent): void {
    this.echolinkClients = event.echolinkList ?? [];
    this.qrvCalls.clear();

    for (const qrv of event.aprsQrvList ?? []) {
      this.qrvCalls.set(baseCall(qrv.call), qrv.call);
    }

    const presentKeys: Set<string> = new Set<string>();
    for (const tracked of event.aprsTrackedList ?? []) {
      if (tracked.pos.length === 0) continue;
      presentKeys.add(stationTrackedKey(tracked));
      this.upsertTrackedStation(tracked);
    }

    for (const [key, item] of this.tracked.entries()) {
      if (presentKeys.has(key)) continue;
      item.overlay.remove();
      item.lineElement.remove();
      this.tracked.delete(key);
    }

    this.refreshTrackedVisuals();
    this.refreshList();
  }

  protected onAprsQrvQrt(repeaterId: string, payload: unknown): void {
    const event = payload as AprsStationUpdateEvent;
    if (!event?.station) return;

    if (!this.attached) {
      this.pendingUpdates.push({ kind: "qrv", payload: event });
      return;
    }

    this.applyQrvQrt(event);
  }

  private applyQrvQrt(payload: unknown): void {
    const event = payload as AprsStationUpdateEvent;
    if (!event?.station) return;

    if (event.event === "Proxy:qrtStation") {
      this.qrvCalls.delete(baseCall(event.station));
    } else {
      this.qrvCalls.set(baseCall(event.station), event.station);
    }

    this.refreshTrackedVisuals();
    this.refreshList();
  }

  protected onAprsTrackUpdate(repeaterId: string, payload: unknown): void {
    const event = payload as AprsTrackUpdateEvent;
    if (!event?.station || !event.pos) return;

    if (!this.attached) {
      this.pendingUpdates.push({ kind: "track", payload: event });
      return;
    }

    this.applyTrackUpdate(event);
  }

  private applyTrackUpdate(payload: unknown): void {
    const event = payload as AprsTrackUpdateEvent;
    if (!event?.station || !event.pos) return;

    const position: AprsPosition = event.pos as AprsPosition;
    const translated: AprsPosition = translateAprsPosition(this.resolvedProfile, position);
    const key: string = trackedStationKey(event.station, position);
    const existing = this.tracked.get(key);
    const station: AprsTrackedStation = existing?.station ?? {
      call: event.station,
      mom: translated.mom,
      mom0: translated.mom,
      pos: []
    };

    if (event.reset) {
      station.pos = [position];
    } else if (position.repl && station.pos.length > 0) {
      station.pos[station.pos.length - 1] = position;
    } else {
      if (station.pos.length > 1) {
        const previous: AprsPosition = translateAprsPosition(this.resolvedProfile, station.pos[station.pos.length - 1]);
        if (distanceMeters(previous, translated) >= 15000) {
          station.pos = [];
        }
      }
      station.pos.push(position);
    }

    station.mom = translated.mom;
    this.upsertTrackedStation(station);
    this.refreshTrackedVisuals();
    this.refreshList();
  }

  private upsertTrackedStation(station: AprsTrackedStation): void {
    if (!this.attached || station.pos.length === 0) return;

    const translatedPath: AprsPosition[] = station.pos.map((position: AprsPosition): AprsPosition =>
      translateAprsPosition(this.resolvedProfile, position));
    const latest: AprsPosition = translatedPath[translatedPath.length - 1];
    const key: string = stationTrackedKey(station);
    const existing = this.tracked.get(key);

    if (existing) {
      existing.station = station;
      existing.path = translatedPath;
      existing.overlay.setPosition(latest.lat, latest.lon);
      this.updateTrackedLabel(existing, station, latest);
      return;
    }

    const computedStyle: CSSStyleDeclaration = getComputedStyle(this);
    const baseFontSize: number = parseFloat(computedStyle.fontSize);
    const element: HTMLElement = h("div", null);
    element.style.whiteSpace = "nowrap";
    element.style.width = "0";
    element.style.height = "0";
    element.style.position = "relative";
    element.style.zIndex = "1";
    element.style.fontFamily = computedStyle.fontFamily || '"Segoe UI", Frutiger, "Frutiger Linotype", "Helvetica", sans-serif';
    element.style.fontSize = (Number.isFinite(baseFontSize) && baseFontSize > 0 ? baseFontSize : 16) * aprsMapVisualScale + "px";
    element.style.lineHeight = "1";

    const iconWrapper: HTMLElement = h("div", null);
    iconWrapper.style.position = "absolute";
    iconWrapper.style.left = "0";
    iconWrapper.style.top = "0";
    iconWrapper.style.transform = "translate(-50%, -50%)";
    iconWrapper.style.backgroundColor = "var(--repeater-color-stations-icon-bg)";
    iconWrapper.style.padding = (2 * aprsMapVisualScale) + "px";
    iconWrapper.style.fontSize = "120%";
    iconWrapper.style.lineHeight = "0";

    const iconElement: HTMLElement = h("span", { className: "tracked-icon" }) as HTMLElement;
    iconElement.style.display = "block";
    iconElement.style.backgroundColor = "var(--repeater-color-stations-icon-color)";
    iconElement.style.setProperty("-webkit-mask-repeat", "no-repeat");
    iconElement.style.setProperty("mask-repeat", "no-repeat");
    iconElement.style.setProperty("-webkit-mask-position", "center");
    iconElement.style.setProperty("mask-position", "center");
    iconElement.style.setProperty("-webkit-mask-size", "contain");
    iconElement.style.setProperty("mask-size", "contain");
    iconWrapper.appendChild(iconElement);

    const linkElement: HTMLAnchorElement = h("a", { target: "_blank", rel: "noopener" }) as HTMLAnchorElement;
    linkElement.style.textDecoration = "none";
    linkElement.style.color = "var(--repeater-color-stations-text)";
    linkElement.style.fontWeight = "normal";
    linkElement.style.whiteSpace = "nowrap";
    linkElement.style.textShadow = trackedLabelTextShadow;
    linkElement.style.position = "absolute";
    linkElement.style.left = "0";
    linkElement.style.top = "0";
    linkElement.style.transform = "translateY(-50%)";

    element.appendChild(iconWrapper);
    element.appendChild(linkElement);

    const overlay: IMapDomOverlay = this.mapContext.createDomOverlay(element, {
      lat: latest.lat,
      lon: latest.lon,
      belowVectors: true
    });

    const group: SVGGElement = this.ensureTrackLayer();
    const lineElement: SVGPolylineElement = document.createElementNS(svgNamespace, "polyline") as SVGPolylineElement;
    lineElement.setAttribute("fill", "none");
    lineElement.setAttribute("stroke-width", "3");
    lineElement.setAttribute("stroke-opacity", "1");
    lineElement.setAttribute("stroke-linecap", "round");
    lineElement.setAttribute("stroke-linejoin", "round");
    lineElement.setAttribute("pointer-events", "none");
    group.appendChild(lineElement);

    const item: TrackedUi = {
      station: station,
      overlay: overlay,
      element: element,
      iconElement: iconElement,
      iconWrapper: iconWrapper,
      linkElement: linkElement,
      lineElement: lineElement,
      path: translatedPath
    };
    this.updateTrackedLabel(item, station, latest);
    this.tracked.set(key, item);
  }

  private updateTrackedLabel(item: TrackedUi, station: AprsTrackedStation, position: AprsPosition): void {
    const iconInfo: AprsIconInfo = getAprsIconInfo(position);
    const iconUrl: string = this.iconUrls[iconInfo.name] ?? this.iconUrls["aprsUnknown"] ?? emptyPixel;
    const maskImage: string = "url(\"" + iconUrl.replace(/"/g, "\\\"") + "\")";
    item.iconElement.style.setProperty("-webkit-mask-image", maskImage);
    item.iconElement.style.setProperty("mask-image", maskImage);
    item.iconElement.style.width = iconInfo.sizeEm + "em";
    item.iconElement.style.height = iconInfo.sizeEm + "em";
    item.iconElement.style.transform = iconInfo.scale !== 1 ? "scale(" + iconInfo.scale + ")" : "";
    item.linkElement.style.left = "calc(" + (iconInfo.sizeEm * 0.6) + "em + " + (2 * aprsMapVisualScale) + "px + 0.18em)";

    const call: string = baseCall(station.call).toUpperCase();
    item.linkElement.href = "https://www.qrz.com/db/" + encodeURIComponent(call);
    item.linkElement.title = call;

    const labelText: string = getStationLabelText(station, position, iconInfo);
    item.linkElement.replaceChildren(document.createTextNode(labelText));
  }

  private stationIsQrv(station: AprsTrackedStation): boolean {
    return this.qrvCalls.has(baseCall(station.call));
  }

  private lineColor(station: AprsTrackedStation): string {
    const isQrv: boolean = this.stationIsQrv(station);
    return isQrv
      ? getRepeaterThemeColor("--repeater-color-stations-track-qrv", "#FF0000")
      : getRepeaterThemeColor("--repeater-color-stations-track", "#85C78A");
  }

  private shouldShow(station: AprsTrackedStation): boolean {
    return station.pos.length > 0;
  }

  private ensureTrackLayer(): SVGGElement {
    if (this.trackLayerGroup !== null) return this.trackLayerGroup;

    const svg: SVGSVGElement = document.createElementNS(svgNamespace, "svg") as SVGSVGElement;
    svg.style.overflow = "visible";
    svg.style.pointerEvents = "none";
    const group: SVGGElement = document.createElementNS(svgNamespace, "g") as SVGGElement;
    svg.appendChild(group);
    this.trackLayerGroup = group;
    this.trackLayer = this.mapContext.createLayerOverlay(svg, {
      zIndex: 0,
      draw: (context: MapLayerDrawContext): void => {
        this.trackDrawContext = context;
        svg.setAttribute("width", String(context.width));
        svg.setAttribute("height", String(context.height));
        this.renderTrackedLines();
      }
    });
    return group;
  }

  private renderTrackedLines(): void {
    const context: MapLayerDrawContext | null = this.trackDrawContext;
    if (context === null) return;

    for (const item of this.tracked.values()) {
      const show: boolean = this.shouldShow(item.station);
      item.lineElement.style.display = show ? "" : "none";
      if (!show) continue;

      item.lineElement.setAttribute("stroke", this.lineColor(item.station));
      const points: string[] = [];
      for (const position of item.path) {
        const pixel = context.project(position.lat, position.lon);
        if (pixel) points.push(pixel.x.toFixed(2) + "," + pixel.y.toFixed(2));
      }
      item.lineElement.setAttribute("points", points.join(" "));
    }
  }

  private refreshTrackedVisuals(): void {
    for (const item of this.tracked.values()) {
      item.overlay.setVisible(this.shouldShow(item.station));
    }
    this.trackLayer?.redraw();
  }

  private iconNameForCall(call: string): string | null {
    const target: string = baseCall(call).toLowerCase();

    for (const tracked of this.tracked.values()) {
      if (baseCall(tracked.station.call).toLowerCase() !== target) continue;
      const lastPosition: AprsPosition | undefined = tracked.station.pos[tracked.station.pos.length - 1];
      if (lastPosition && isMobileStation(lastPosition)) {
        return getAprsIconInfo(lastPosition).name;
      }
    }

    for (const tracked of this.tracked.values()) {
      if (baseCall(tracked.station.call).toLowerCase() !== target) continue;
      const lastPosition: AprsPosition | undefined = tracked.station.pos[tracked.station.pos.length - 1];
      if (lastPosition) return getAprsIconInfo(lastPosition).name;
    }

    return null;
  }

  private refreshList(): void {
    if (!this.listElement) return;

    const entries: StationEntry[] = [];

    if (this.historical) {
      if (this.historicalAudioSource === "echolink" && this.historicalActiveEchoLinkClient) {
        entries.push({
          call: this.historicalActiveEchoLinkClient,
          kind: "echolink",
          icon: this.iconUrls["echolinkwhite"] ?? emptyPixel,
          active: true
        });
      }
    } else {
      const added: string[] = [];
      const echoLinkClients: string[] = [...this.echolinkClients];

      if (this.recentEchoLinkClient && !echoLinkClients.some((client: string): boolean =>
        client.toUpperCase() === this.recentEchoLinkClient!.toUpperCase())) {
        echoLinkClients.push(this.recentEchoLinkClient);
      }

      const activeEchoLinkKey: string | null = this.activeEchoLinkClient
        ? this.activeEchoLinkClient.trim().toUpperCase()
        : null;

      for (const station of echoLinkClients) {
        entries.push({
          call: station,
          kind: "echolink",
          icon: this.iconUrls["echolinkwhite"] ?? emptyPixel,
          active: activeEchoLinkKey !== null && station.trim().toUpperCase() === activeEchoLinkKey
        });
      }

      for (const stationCall of this.qrvCalls.values()) {
        const stationNoSsid: string = baseCall(stationCall);
        if (added.includes(stationNoSsid)) continue;

        const iconName: string | null = this.iconNameForCall(stationCall);
        if (iconName === null || iconName === "aprsUnknown" || !this.iconUrls[iconName]) continue;

        added.push(stationNoSsid);
        entries.push({
          call: stationNoSsid,
          kind: "qrv",
          icon: this.iconUrls[iconName],
          active: false
        });
      }
    }

    const rows: HTMLElement[] = entries.map((entry: StationEntry): HTMLElement => {
      const icon: HTMLElement = h("span", { className: "station-icon", "aria-hidden": "true" }) as HTMLElement;
      const maskImage: string = "url(\"" + entry.icon.replace(/"/g, "\\\"") + "\")";
      icon.style.setProperty("-webkit-mask-image", maskImage);
      icon.style.setProperty("mask-image", maskImage);
      return h("div", { className: "station " + (entry.kind === "echolink" ? "echolinkstation" : "") + (entry.active ? " active" : "") },
        icon,
        h("a", {
          href: "https://www.qrz.com/db/" + encodeURIComponent(entry.call),
          target: "_blank",
          rel: "noopener"
        }, entry.call)
      );
    });

    this.listElement.replaceChildren(...rows);
    this.style.display = rows.length > 0 ? "block" : "none";
  }
}

function baseCall(call: string): string {
  return call.split("-")[0];
}

function aprsSymbolTypeKey(position: AprsPosition): string {
  return (position.symA ? "A" : "P") + "|" + String(position.symC) + "|" + String(position.symO ?? "");
}

function trackedStationKey(call: string, position: AprsPosition): string {
  return call + "|" + aprsSymbolTypeKey(position);
}

function stationTrackedKey(station: AprsTrackedStation): string {
  return trackedStationKey(station.call, station.pos[station.pos.length - 1]);
}

function distanceMeters(a: AprsPosition, b: AprsPosition): number {
  const toRadians: (value: number) => number = (value: number): number => value * Math.PI / 180;
  const dLat: number = toRadians(b.lat - a.lat);
  const dLon: number = toRadians(b.lon - a.lon);
  const lat1: number = toRadians(a.lat);
  const lat2: number = toRadians(b.lat);
  const h: number = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

const alternateMobileSymbols: ReadonlyArray<number> = [29, 45, 49, 50, 72, 73, 82, 83];
const primaryMobileSymbols: ReadonlyArray<number> = [0, 6, 7, 8, 9, 10, 11, 26, 27, 28, 29, 31, 33, 36, 46, 51, 54, 55, 57, 58, 63, 64, 66, 68, 72, 73, 81, 83, 84];

function isMobileStation(position: AprsPosition): boolean {
  return (Boolean(position.symA) && alternateMobileSymbols.includes(position.symC)) ||
    (!position.symA && primaryMobileSymbols.includes(position.symC));
}

function getStationLabelText(station: AprsTrackedStation, position: AprsPosition, iconInfo: AprsIconInfo): string {
  const call: string = baseCall(station.call).toUpperCase();
  let additional: string = "";
  const isAircraftLike: boolean = iconInfo.name === "aprsBalloon"
    || iconInfo.name === "aprsAircraft"
    || iconInfo.name === "aprsAircraftNoMore"
    || iconInfo.name === "aprsCrashedBalloon"
    || iconInfo.name === "jet";

  if (isAircraftLike) {
    if (position.alt) additional = Math.round(position.alt) + "m";
    if (position.spd) additional += (additional !== "" ? "/" : "") + Math.round(position.spd) + "Kmh";
  }

  return call + (additional !== "" ? " " + additional : "");
}

function iconInfo(name: string, sizeEm: number = 1, scale: number = 1): AprsIconInfo {
  return { name: name, sizeEm: sizeEm, scale: scale };
}

function getAprsIconInfo(position: AprsPosition): AprsIconInfo {
  if (position.symA) {
    switch (position.symC) {
      case 1234: return iconInfo("jet", 1.5);
      case 1235: return iconInfo("aprsCrashedBalloon");
      case 61: return iconInfo("aprsAircraft");
      case 84:
      case 85: return iconInfo("aprsCar");
      case 74:
      case 52: return iconInfo("aprsBus");
      case 58: return iconInfo("aprsWalking");
      case 5:
      case 62:
      case 64:
      case 81:
      case 12: return iconInfo("aprsQth");
      case 11: return iconInfo("aprsScouting");
      default: return iconInfo("aprsUnknown");
    }
  }

  switch (position.symC) {
    case 79: return iconInfo("aprsDog");
    case 47:
    case 0: return iconInfo("aprsPolicecar");
    case 3: return iconInfo("aprsPortophone");
    case 6:
    case 55:
    case 61:
    case 71:
    case 77: return iconInfo("aprsAircraft");
    case 7:
    case 29:
    case 37:
    case 73:
    case 74:
    case 85: return iconInfo("aprsCar");
    case 46: return iconInfo("aprsBalloon");
    case 52: return iconInfo("aprsBus");
    case 84: return iconInfo("aprsLorry");
    case 67:
    case 69:
    case 25: return iconInfo("aprsFiretruck");
    case 64:
    case 10: return iconInfo("aprsRedcross");
    case 68:
    case 58: return iconInfo("aprsWalking");
    case 56: return iconInfo("aprsSailboat");
    case 82: return iconInfo("aprsMotorboat");
    case 9: return iconInfo("aprsSnowscooter");
    case 34: return iconInfo("aprsCanoe");
    case 28: return iconInfo("aprsTrain");
    case 27: return iconInfo("aprsMotorcycle");
    case 26: return iconInfo("aprsCampsite");
    case 81:
    case 88:
    case 89:
    case 78:
    case 42:
    case 12: return iconInfo("aprsQth");
    case 999: return iconInfo("aprsJoker", 2);
    case 11: return iconInfo("aprsScouting");
    case 31:
    case 62:
    case 65: return iconInfo("aprsBicycle");
    default: return iconInfo("aprsUnknown");
  }
}

customElements.define("repeater-stations-plugin", RepeaterStationsPlugin);
