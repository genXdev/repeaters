import type {
  IMapDomOverlay,
  IMapMarker,
  IMapPolyline,
  LatLon
} from "../shared/RepeaterMapContext.js";
import { RepeaterMapPluginComponentBase, RepeaterPluginSettingChangedEventName } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { PluginEnablementService } from "../PluginEnablementService.js";
import { buildRepeaterEndpointUrl } from "../shared/RepeaterUrlBuilder.js";
import { getApplicationRoot } from "../shared/RepeaterProfileService.js";
import { translateRepeater } from "../RepeaterTranslations.js";
import { setRepeaterClientEndpointOffline } from "../RepeaterEndpointStatus.js";

const HamnetPluginId: string = "hamnetLayerProvider";
const HamnetShowAllSettingKey: string = "showAll";
const HamnetRefreshMilliseconds: number = 300000;
const HamnetStaleMilliseconds: number = 900000;
const HamnetFetchTimeoutMilliseconds: number = 15000;
const HamnetMaxMatchDistanceMeters: number = 1000;
const HamnetLineZIndex: number = 50;
const HamnetPointZIndex: number = 60;
const HamnetSiteRadiusPixels: number = 5;

interface HamnetFeatureProperties {
  callsign?: unknown;
  style?: unknown;
}

interface HamnetPointGeometry {
  type: "Point";
  coordinates: number[];
}

interface HamnetLineStringGeometry {
  type: "LineString";
  coordinates: number[][];
}

type HamnetGeometry = HamnetPointGeometry | HamnetLineStringGeometry;

interface HamnetFeature {
  type: "Feature";
  geometry: HamnetGeometry;
  properties?: HamnetFeatureProperties;
}

interface HamnetFeatureCollection {
  type: "FeatureCollection";
  features: HamnetFeature[];
  generatedAt?: string;
}

interface HamnetFilterResult extends HamnetFeatureCollection {
  matched: number;
  total: number;
}

interface HamnetLocationSource {
  rxlist?: string[];
  rx?: Record<string, { location?: string }>;
  location?: Record<string, { lat?: number; lon?: number }>;
}

interface HamnetRssiStyle {
  color: string;
  label: string;
}

const HamnetRssiStyles: Record<string, HamnetRssiStyle> = {
  hf1: { color: "#5dff00", label: "RSSI ≥ −65 dBm" },
  hf2: { color: "#a2ff00", label: "RSSI −70 to −65 dBm" },
  hf3: { color: "#f1ff00", label: "RSSI −75 to −70 dBm" },
  hf4: { color: "#ffde00", label: "RSSI −80 to −75 dBm" },
  hf5: { color: "#ffa700", label: "RSSI −85 to −80 dBm" },
  hf6: { color: "#ff000d", label: "RSSI < −85 dBm" },
  hf7: { color: "#ff000d", label: "RSSI: weak / unavailable" }
};

const HamnetLegendSwatches: ReadonlyArray<{ color: string; label: string }> = [
  { color: "#5dff00", label: " ≥ −65 " },
  { color: "#f1ff00", label: " −75…−70 " },
  { color: "#ff000d", label: " < −85 dBm" }
];

const hamnetStyles: string = `
:host {
    position: absolute;
    left: calc(var(--repeater-site-info-width, 0em) + 0.75em);
    bottom: calc(var(--repeater-timeline-height, 0em) + 2.625em);
    z-index: 4000;
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
    pointer-events: auto;
}

.hamnet-status {
    display: grid;
    gap: 0.182em;
    max-width: calc(100vw - var(--repeater-site-info-width, 0em) - 2.18em);
    box-sizing: border-box;
    padding: 0.545em 0.818em;
    border: 1px solid var(--repeater-color-status-border);
    border-radius: 0.364em;
    background-color: var(--repeater-color-status-bg);
    color: var(--repeater-color-status-text);
    font: 0.6875em/1.4 system-ui, sans-serif;
}

.hamnet-status[hidden],
.hamnet-status [hidden] {
    display: none;
}

.hamnet-legend {
    display: flex;
    align-items: center;
    gap: 0.455em;
}

.hamnet-legend i {
    display: inline-block;
    width: 1.09em;
    height: 0.273em;
}

.hamnet-status a {
    color: var(--repeater-color-status-text);
}
`;

function normalizeCallsign(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function isCoordinatePair(value: unknown): boolean {
  return Array.isArray(value) && value.length >= 2 &&
    value.slice(0, 2).every(Number.isFinite) &&
    Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
}

function toCoordinatePair(value: number[]): [number, number] {
  return [value[0], value[1]];
}

function parseHamnetGeoJson(data: any): HamnetFeatureCollection {
  if (data?.type !== "FeatureCollection" || !Array.isArray(data.features)) {
    throw new Error("Invalid HAMNET GeoJSON");
  }

  const features: HamnetFeature[] = data.features.filter((feature: any): boolean => {
    const geometry = feature?.geometry;
    return normalizeCallsign(feature?.properties?.callsign).length > 0 && (
      geometry?.type === "Point"
        ? isCoordinatePair(geometry.coordinates)
        : geometry?.type === "LineString" &&
          Array.isArray(geometry.coordinates) &&
          geometry.coordinates.length >= 2 &&
          geometry.coordinates.every(isCoordinatePair)
    );
  });

  if (features.length === 0) {
    throw new Error("Empty HAMNET GeoJSON");
  }

  return { ...data, features: features };
}

function hamnetDistanceMeters(a: [number, number], b: [number, number]): number {
  const radians: number = Math.PI / 180;
  const value: number = Math.sin((b[1] - a[1]) * radians / 2) ** 2 +
    Math.cos(a[1] * radians) * Math.cos(b[1] * radians) *
    Math.sin((b[0] - a[0]) * radians / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, value)));
}

function pairKey(first: string, second: string): string {
  return [first, second].sort().join(":");
}

function filterHamnetFeatures(
  collection: HamnetFeatureCollection,
  source: HamnetLocationSource,
  showAll: boolean
): HamnetFilterResult {
  const pointFeatures: Map<string, [number, number]> = new Map<string, [number, number]>();
  for (const feature of collection.features) {
    if (feature.geometry.type !== "Point") continue;
    const callsign: string = normalizeCallsign(feature.properties?.callsign);
    if (callsign.length === 0 || !isCoordinatePair(feature.geometry.coordinates)) continue;
    pointFeatures.set(callsign, toCoordinatePair(feature.geometry.coordinates));
  }

  const receiverLocations: Map<string, [number, number]> = new Map<string, [number, number]>();
  for (const receiverId of source.rxlist ?? []) {
    const locationName: string | undefined = source.rx?.[receiverId]?.location;
    if (locationName === undefined) continue;
    const location = source.location?.[locationName];
    if (!location) continue;
    const coordinates: [number, number] = [Number(location.lon), Number(location.lat)];
    if (!isCoordinatePair(coordinates)) continue;
    receiverLocations.set(locationName, coordinates);
  }

  const matchedPoints: Set<string> = new Set<string>();
  let matchedCount: number = 0;
  for (const location of receiverLocations.values()) {
    let nearestCallsign: string | undefined = undefined;
    let nearestDistance: number = HamnetMaxMatchDistanceMeters;
    for (const [callsign, coordinates] of pointFeatures) {
      const distance: number = hamnetDistanceMeters(location, coordinates);
      if (distance <= nearestDistance) {
        nearestCallsign = callsign;
        nearestDistance = distance;
      }
    }
    if (nearestCallsign !== undefined) {
      matchedPoints.add(nearestCallsign);
      matchedCount++;
    }
  }

  if (showAll) {
    return { ...collection, matched: matchedCount, total: receiverLocations.size };
  }

  const adjacency: Map<string, Set<string>> = new Map<string, Set<string>>();
  for (const callsign of Array.from(pointFeatures.keys()).sort()) {
    adjacency.set(callsign, new Set<string>());
  }

  const lineEdgeKeys: Map<HamnetFeature, string> = new Map<HamnetFeature, string>();
  for (const feature of collection.features) {
    if (feature.geometry.type !== "LineString") continue;
    const parts: string[] = normalizeCallsign(feature.properties?.callsign).split(":");
    const first: string | undefined = parts[0];
    const second: string | undefined = parts[1];
    const extra: string | undefined = parts[2];
    if (extra || !first || !second || first === second) continue;
    const firstNeighbors: Set<string> | undefined = adjacency.get(first);
    const secondNeighbors: Set<string> | undefined = adjacency.get(second);
    if (!firstNeighbors || !secondNeighbors) continue;
    firstNeighbors.add(second);
    secondNeighbors.add(first);
    lineEdgeKeys.set(feature, pairKey(first, second));
  }

  const keptPoints: Set<string> = new Set<string>(matchedPoints);
  const keptEdges: Set<string> = new Set<string>();
  const sortedMatched: string[] = Array.from(matchedPoints).sort();

  for (let index: number = 0; index < sortedMatched.length - 1; index++) {
    const start: string = sortedMatched[index];
    const parents: Map<string, string | null> = new Map<string, string | null>([[start, null]]);
    const queue: string[] = [start];

    for (let queueIndex: number = 0; queueIndex < queue.length; queueIndex++) {
      const current: string = queue[queueIndex];
      const neighbors: Set<string> | undefined = adjacency.get(current);
      if (!neighbors) continue;
      for (const neighbor of Array.from(neighbors).sort()) {
        if (!parents.has(neighbor)) {
          parents.set(neighbor, current);
          queue.push(neighbor);
        }
      }
    }

    for (const target of sortedMatched.slice(index + 1)) {
      if (!parents.has(target)) continue;
      let current: string = target;
      while (current !== start) {
        const parent: string | null | undefined = parents.get(current);
        if (parent === undefined || parent === null) break;
        keptPoints.add(current);
        keptEdges.add(pairKey(current, parent));
        current = parent;
      }
    }
  }

  const features: HamnetFeature[] = collection.features.filter((feature: HamnetFeature): boolean => {
    if (feature.geometry.type === "Point") {
      return keptPoints.has(normalizeCallsign(feature.properties?.callsign));
    }
    return keptEdges.has(lineEdgeKeys.get(feature) ?? "");
  });

  return { ...collection, matched: matchedCount, total: receiverLocations.size, features: features };
}

function getPointColor(styleValue: unknown): string {
  const style: string = String(styleValue ?? "");
  if (style.endsWith("-green")) return "#48bd42";
  if (style.endsWith("-blue")) return "#368ce9";
  if (style.endsWith("-red")) return "#e74242";
  return "#aeafb4";
}

function getLineStrokeStyle(styleValue: unknown): { color: string; weight: number; opacity: number } {
  const style: string = String(styleValue ?? "").toLowerCase();
  const rssi: HamnetRssiStyle | undefined = HamnetRssiStyles[style];
  return {
    color: rssi?.color ?? (style.includes("ism") ? "#ad00e1" : style.includes("radio") ? "#1d97ff" : "#808080"),
    weight: rssi ? 3 : 2,
    opacity: 0.8
  };
}

function getRssiLabel(styleValue: unknown): string {
  const style: string = String(styleValue ?? "").toLowerCase();
  return HamnetRssiStyles[style]?.label ?? "No RSSI measurement";
}

function getFeatureLabel(feature: HamnetFeature): string {
  const callsign: string = String(feature.properties?.callsign ?? "").replaceAll(":", " ↔ ").toUpperCase();
  if (feature.geometry.type === "LineString") {
    return callsign + " · " + getRssiLabel(feature.properties?.style);
  }
  return callsign;
}

function getPointAnchor(feature: HamnetFeature): LatLon | null {
  if (feature.geometry.type !== "Point" || !isCoordinatePair(feature.geometry.coordinates)) return null;
  return { lat: feature.geometry.coordinates[1], lon: feature.geometry.coordinates[0] };
}

function getLinePath(feature: HamnetFeature): LatLon[] {
  if (feature.geometry.type !== "LineString") return [];
  const path: LatLon[] = [];
  for (const coordinate of feature.geometry.coordinates) {
    if (!isCoordinatePair(coordinate)) continue;
    path.push({ lat: coordinate[1], lon: coordinate[0] });
  }
  return path;
}

function getLineAnchor(path: LatLon[]): LatLon | null {
  if (path.length === 0) return null;
  return path[Math.floor(path.length / 2)];
}

function createSiteCircleIcon(color: string): string {
  const diameter: number = HamnetSiteRadiusPixels * 2;
  const center: number = HamnetSiteRadiusPixels;
  const radius: number = HamnetSiteRadiusPixels - 1;
  const svg: string = "<svg xmlns='http://www.w3.org/2000/svg' width='" + diameter +
    "' height='" + diameter + "'><circle cx='" + center + "' cy='" + center + "' r='" + radius +
    "' fill='" + color + "' stroke='#334155' stroke-width='1'/></svg>";
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function formatTemplate(template: string, values: Record<string, string | number>): string {
  let result: string = template;
  for (const [key, value] of Object.entries(values)) {
    result = result.split("{" + key + "}").join(String(value));
  }
  return result;
}

export class RepeaterHamnetPlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [hamnetStyles];
  }

  private attachedRepeaterId: string | null = null;
  private collection: HamnetFeatureCollection | null = null;
  private filtered: HamnetFilterResult | null = null;
  private stale: boolean = false;
  private showAll: boolean = false;
  private disposed: boolean = false;
  private requestGeneration: number = 0;
  private fetchController: AbortController | null = null;
  private fetchTimeout: number = 0;
  private refreshTimer: number = 0;
  private hideSuppressTimer: number = 0;
  private suppressMapClickHide: boolean = false;
  private hoveredFeature: HamnetFeature | null = null;
  private lastCursor: LatLon | null = null;
  private mapMarkers: IMapMarker[] = [];
  private mapPolylines: IMapPolyline[] = [];
  private mapListeners: Array<() => void> = [];
  private mapEventUnsubscribes: Array<() => void> = [];
  private tooltipOverlay: IMapDomOverlay | null = null;
  private tooltipElement: HTMLElement | null = null;
  private tooltipTextElement: HTMLElement | null = null;
  private popupOverlay: IMapDomOverlay | null = null;
  private popupElement: HTMLElement | null = null;
  private popupContentElement: HTMLElement | null = null;
  private statusRoot: HTMLElement | null = null;
  private statusStatsElement: HTMLElement | null = null;
  private statusStaleElement: HTMLElement | null = null;
  private statusLegendElement: HTMLElement | null = null;

  protected render(): void {
    if (this.statusRoot !== null) return;

    const status: HTMLElement = document.createElement("div");
    status.className = "hamnet-status";
    status.setAttribute("role", "status");
    status.hidden = true;

    const stats: HTMLElement = document.createElement("span");
    stats.hidden = true;
    const stale: HTMLElement = document.createElement("span");
    stale.hidden = true;

    const legend: HTMLElement = document.createElement("span");
    legend.className = "hamnet-legend";
    legend.hidden = true;
    legend.appendChild(document.createTextNode("RSSI: "));
    for (const swatch of HamnetLegendSwatches) {
      const bar: HTMLElement = document.createElement("i");
      bar.style.backgroundColor = swatch.color;
      legend.appendChild(bar);
      legend.appendChild(document.createTextNode(swatch.label));
    }

    const attribution: HTMLElement = document.createElement("span");
    attribution.className = "hamnet-attribution";
    const hamnetDbLink: HTMLAnchorElement = document.createElement("a");
    hamnetDbLink.href = "https://www.hamnetdb.net/";
    hamnetDbLink.textContent = "HamnetDB";
    hamnetDbLink.target = "_blank";
    hamnetDbLink.rel = "noopener noreferrer";
    const licenseLink: HTMLAnchorElement = document.createElement("a");
    licenseLink.href = "https://creativecommons.org/licenses/by-nc-sa/3.0/";
    licenseLink.textContent = "CC BY-NC-SA 3.0";
    licenseLink.target = "_blank";
    licenseLink.rel = "noopener noreferrer";
    attribution.append(hamnetDbLink, document.createTextNode(" · "), licenseLink);

    status.append(stats, stale, legend, attribution);
    this.Shadow.replaceChildren(status);

    this.statusRoot = status;
    this.statusStatsElement = stats;
    this.statusStaleElement = stale;
    this.statusLegendElement = legend;
    this.updateStatus();
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.disposed = false;
    this.attachedRepeaterId = context.entry.id;
    this.showAll = PluginEnablementService.getSetting<boolean>(HamnetPluginId, HamnetShowAllSettingKey, false) === true;
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    window.addEventListener(RepeaterPluginSettingChangedEventName, this.onPluginSettingChanged);

    this.mapEventUnsubscribes.push(context.map.onMapEvent("mousemove", (payload?: { lat?: number; lon?: number }): void => {
      if (!payload || typeof payload.lat !== "number" || typeof payload.lon !== "number") return;
      this.lastCursor = { lat: payload.lat, lon: payload.lon };
      if (this.hoveredFeature !== null) {
        this.tooltipOverlay?.setPosition(payload.lat, payload.lon);
      }
    }));
    this.mapEventUnsubscribes.push(context.map.onMapEvent("click", (): void => {
      if (this.suppressMapClickHide) return;
      this.hidePopup();
    }));

    this.updateStatus();
    void this.fetchHamnet();
  }

  protected onPluginDetached(): void {
    this.disposed = true;
    this.requestGeneration++;
    this.fetchController?.abort();
    this.fetchController = null;
    if (this.fetchTimeout !== 0) {
      window.clearTimeout(this.fetchTimeout);
      this.fetchTimeout = 0;
    }
    if (this.refreshTimer !== 0) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = 0;
    }
    if (this.hideSuppressTimer !== 0) {
      window.clearTimeout(this.hideSuppressTimer);
      this.hideSuppressTimer = 0;
    }
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);
    window.removeEventListener(RepeaterPluginSettingChangedEventName, this.onPluginSettingChanged);

    for (const unsubscribe of this.mapEventUnsubscribes) unsubscribe();
    this.mapEventUnsubscribes = [];

    this.lastCursor = null;
    this.hideTooltip();
    this.hidePopup();
    this.tooltipOverlay?.remove();
    this.tooltipOverlay = null;
    this.tooltipElement = null;
    this.tooltipTextElement = null;
    this.popupOverlay?.remove();
    this.popupOverlay = null;
    this.popupElement = null;
    this.popupContentElement = null;

    this.clearMapFeatures();

    if (this.attachedRepeaterId !== null) {
      setRepeaterClientEndpointOffline(this.attachedRepeaterId, "hamnet", false);
      this.attachedRepeaterId = null;
    }
  }

  private onLanguageChanged = (): void => {
    this.updateStatus();
  };

  private onPluginSettingChanged = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    if (!detail || detail.pluginId !== HamnetPluginId || detail.key !== HamnetShowAllSettingKey) return;
    const nextValue: boolean = Boolean(detail.value);
    if (nextValue === this.showAll) return;
    this.showAll = nextValue;
    if (this.collection !== null && this.isPluginAttached) {
      this.filtered = filterHamnetFeatures(this.collection, this.getLocationSource(), this.showAll);
      this.renderFeatures();
      this.updateStatus();
    }
  };

  private getLocationSource(): HamnetLocationSource {
    const rawProfile = this.pluginContext.profile.raw;
    const info = this.pluginContext.info;
    return {
      rxlist: rawProfile.rxlist ?? info.rxlist,
      rx: rawProfile.rx ?? info.rx,
      location: rawProfile.location ?? info.location
    };
  }

  private reportEndpointHealth(offline: boolean): void {
    if (this.attachedRepeaterId !== null) {
      setRepeaterClientEndpointOffline(this.attachedRepeaterId, "hamnet", offline);
    }
  }

  private async fetchHamnet(): Promise<void> {
    if (this.disposed || !this.isPluginAttached) return;

    const generation: number = ++this.requestGeneration;
    if (this.refreshTimer !== 0) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = 0;
    }
    this.fetchController?.abort();
    const controller: AbortController = new AbortController();
    this.fetchController = controller;
    const timeout: number = window.setTimeout((): void => controller.abort(), HamnetFetchTimeoutMilliseconds);
    this.fetchTimeout = timeout;

    try {
      if (!this.pluginContext.entry.endpoints.hamnet) throw new Error("No HAMNET URL");
      const url: string = buildRepeaterEndpointUrl(getApplicationRoot(), this.pluginContext.entry, "hamnet");
      const response: Response = await fetch(url, { signal: controller.signal, cache: "no-cache" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data: HamnetFeatureCollection = parseHamnetGeoJson(await response.json());
      if (this.disposed || generation !== this.requestGeneration || !this.isPluginAttached) return;

      this.collection = data;
      this.filtered = filterHamnetFeatures(data, this.getLocationSource(), this.showAll);
      const generatedAt: number = Date.parse(data.generatedAt ?? "");
      this.stale = !Number.isFinite(generatedAt) || Date.now() - generatedAt > HamnetStaleMilliseconds;
      this.renderFeatures();
      this.updateStatus();
      this.reportEndpointHealth(false);
    } catch (error) {
      if (this.disposed || generation !== this.requestGeneration) return;
      this.updateStatus();
      this.reportEndpointHealth(true);
    } finally {
      window.clearTimeout(timeout);
      if (this.fetchTimeout === timeout) this.fetchTimeout = 0;
      if (this.fetchController === controller) this.fetchController = null;
      if (!this.disposed && generation === this.requestGeneration && this.isPluginAttached) {
        this.refreshTimer = window.setTimeout((): void => {
          this.refreshTimer = 0;
          void this.fetchHamnet();
        }, HamnetRefreshMilliseconds);
      }
    }
  }

  private updateStatus(): void {
    if (this.statusRoot === null) return;

    this.statusRoot.hidden = this.collection === null;

    if (this.filtered !== null) {
      this.statusStatsElement!.textContent = formatTemplate(
        translateRepeater(
          "hamnet.stats",
          "{matched}/{total} receiver locations matched · {count} map elements"),
        {
          matched: this.filtered.matched,
          total: this.filtered.total,
          count: this.filtered.features.length
        });
      this.statusStatsElement!.hidden = false;
    } else {
      this.statusStatsElement!.textContent = "";
      this.statusStatsElement!.hidden = true;
    }

    if (this.collection !== null && this.stale) {
      const time: string = new Date(this.collection.generatedAt ?? "").toLocaleString();
      this.statusStaleElement!.textContent = formatTemplate(
        translateRepeater("hamnet.lastSuccessfulUpdate", "Last successful update: {time}"),
        { time: time });
      this.statusStaleElement!.hidden = false;
    } else {
      this.statusStaleElement!.textContent = "";
      this.statusStaleElement!.hidden = true;
    }

    this.statusLegendElement!.hidden = this.collection === null;
  }

  private clearMapFeatures(): void {
    for (const unsubscribe of this.mapListeners) unsubscribe();
    this.mapListeners = [];
    for (const marker of this.mapMarkers) marker.remove();
    this.mapMarkers = [];
    for (const polyline of this.mapPolylines) polyline.remove();
    this.mapPolylines = [];
  }

  private renderFeatures(): void {
    this.clearMapFeatures();
    this.hideTooltip();
    this.hidePopup();
    if (this.filtered === null || !this.isPluginAttached) return;

    for (const feature of this.filtered.features) {
      if (feature.geometry.type === "Point") {
        this.renderPointFeature(feature);
      } else if (feature.geometry.type === "LineString") {
        this.renderLineFeature(feature);
      }
    }
  }

  private renderPointFeature(feature: HamnetFeature): void {
    const anchor: LatLon | null = getPointAnchor(feature);
    if (anchor === null) return;

    const marker: IMapMarker = this.mapContext.createMarker({
      lat: anchor.lat,
      lon: anchor.lon,
      icon: {
        url: createSiteCircleIcon(getPointColor(feature.properties?.style)),
        width: HamnetSiteRadiusPixels * 2,
        height: HamnetSiteRadiusPixels * 2
      },
      zIndex: HamnetPointZIndex
    });
    this.mapMarkers.push(marker);

    this.mapListeners.push(marker.addListener("mouseover", (): void => {
      this.showTooltip(feature, anchor);
    }));
    this.mapListeners.push(marker.addListener("mouseout", (): void => {
      this.hideTooltip();
    }));
    this.mapListeners.push(marker.addListener("click", (): void => {
      this.openPopup(feature, anchor);
    }));
  }

  private renderLineFeature(feature: HamnetFeature): void {
    const path: LatLon[] = getLinePath(feature);
    const anchor: LatLon | null = getLineAnchor(path);
    if (path.length < 2 || anchor === null) return;

    const stroke = getLineStrokeStyle(feature.properties?.style);
    const polyline: IMapPolyline = this.mapContext.createPolyline({
      path: path,
      strokeColor: stroke.color,
      strokeOpacity: stroke.opacity,
      strokeWeight: stroke.weight,
      zIndex: HamnetLineZIndex
    });
    this.mapPolylines.push(polyline);

    this.mapListeners.push(polyline.addListener("mouseover", (): void => {
      this.showTooltip(feature, anchor);
    }));
    this.mapListeners.push(polyline.addListener("mouseout", (): void => {
      this.hideTooltip();
    }));
    this.mapListeners.push(polyline.addListener("click", (): void => {
      this.openPopup(feature, anchor);
    }));
  }

  private ensureTooltip(): void {
    if (this.tooltipOverlay !== null) return;

    const anchor: HTMLElement = document.createElement("div");
    anchor.style.position = "relative";
    anchor.style.width = "0";
    anchor.style.height = "0";
    anchor.style.pointerEvents = "none";

    const tooltip: HTMLElement = document.createElement("div");
    tooltip.style.position = "absolute";
    tooltip.style.left = "0";
    tooltip.style.top = "0";
    tooltip.style.transform = "translate(0.91em, calc(-100% - 0.91em))";
    tooltip.style.padding = "0.273em 0.545em";
    tooltip.style.borderRadius = "0.364em";
    tooltip.style.border = "1px solid var(--repeater-color-panel-border)";
    tooltip.style.backgroundColor = "var(--repeater-color-panel-bg)";
    tooltip.style.color = "var(--repeater-color-panel-text)";
    tooltip.style.boxShadow = "0 0.091em 0.364em var(--repeater-color-panel-shadow)";
    tooltip.style.fontFamily = "var(--repeater-font-family)";
    tooltip.style.fontSize = "1.03125em";
    tooltip.style.lineHeight = "1.4";
    tooltip.style.whiteSpace = "nowrap";
    tooltip.style.pointerEvents = "none";
    tooltip.style.display = "none";

    const text: HTMLElement = document.createElement("span");
    tooltip.appendChild(text);
    anchor.appendChild(tooltip);

    this.tooltipElement = tooltip;
    this.tooltipTextElement = text;
    this.tooltipOverlay = this.mapContext.createDomOverlay(anchor, { lat: 0, lon: 0, clickable: false, abovePlugins: true });
  }

  private showTooltip(feature: HamnetFeature, anchor: LatLon): void {
    this.hoveredFeature = feature;
    this.ensureTooltip();
    if (this.tooltipTextElement) this.tooltipTextElement.textContent = getFeatureLabel(feature);
    const position: LatLon = this.lastCursor ?? anchor;
    this.tooltipOverlay?.setPosition(position.lat, position.lon);
    this.tooltipOverlay?.setVisible(true);
    if (this.tooltipElement) this.tooltipElement.style.display = "block";
  }

  private hideTooltip(): void {
    this.hoveredFeature = null;
    this.tooltipOverlay?.setVisible(false);
    if (this.tooltipElement) this.tooltipElement.style.display = "none";
  }

  private ensurePopup(): void {
    if (this.popupOverlay !== null) return;

    const anchor: HTMLElement = document.createElement("div");
    anchor.style.position = "relative";
    anchor.style.width = "0";
    anchor.style.height = "0";

    const popup: HTMLElement = document.createElement("div");
    popup.style.position = "absolute";
    popup.style.left = "0";
    popup.style.top = "0";
    popup.style.transform = "translate(-50%, calc(-100% - 1em))";
    popup.style.minWidth = "15em";
    popup.style.maxWidth = "25em";
    popup.style.padding = "0.833em 1em 0.667em";
    popup.style.borderRadius = "0.5em";
    popup.style.border = "1px solid var(--repeater-color-panel-border)";
    popup.style.backgroundColor = "var(--repeater-color-panel-bg)";
    popup.style.color = "var(--repeater-color-panel-text)";
    popup.style.boxShadow = "0 0.167em 0.833em var(--repeater-color-panel-shadow)";
    popup.style.fontFamily = "var(--repeater-font-family)";
    popup.style.fontSize = "1.125em";
    popup.style.lineHeight = "1.35";
    popup.style.display = "none";
    popup.style.pointerEvents = "auto";
    for (const eventName of ["click", "dblclick", "pointerdown", "mousedown", "wheel"]) {
      popup.addEventListener(eventName, (event: Event): void => event.stopPropagation());
    }

    const close: HTMLButtonElement = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close");
    close.style.position = "absolute";
    close.style.top = "0.125em";
    close.style.right = "0.25em";
    close.style.border = "0";
    close.style.background = "transparent";
    close.style.color = "inherit";
    close.style.fontSize = "1.333em";
    close.style.lineHeight = "1";
    close.style.cursor = "pointer";
    close.style.padding = "0 0.125em";
    close.addEventListener("click", (event: MouseEvent): void => {
      event.stopPropagation();
      this.hidePopup();
    });

    const content: HTMLElement = document.createElement("div");
    content.style.paddingRight = "1em";
    content.style.overflowWrap = "anywhere";

    popup.append(close, content);
    anchor.appendChild(popup);

    this.popupElement = popup;
    this.popupContentElement = content;
    this.popupOverlay = this.mapContext.createDomOverlay(anchor, { lat: 0, lon: 0, abovePlugins: true });
  }

  private openPopup(feature: HamnetFeature, anchor: LatLon): void {
    this.ensurePopup();
    if (!this.popupContentElement) return;

    const callsign: string = String(feature.properties?.callsign ?? "");
    const link: HTMLAnchorElement = document.createElement("a");
    link.href = "https://www.hamnetdb.net/?q=" + encodeURIComponent(callsign);
    link.textContent = translateRepeater("hamnet.detailsLink", "HamnetDB details / RSSI");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.color = "var(--repeater-color-link)";

    this.popupContentElement.replaceChildren(
      document.createTextNode(getFeatureLabel(feature)),
      document.createElement("br"),
      link);
    this.popupOverlay?.setPosition(anchor.lat, anchor.lon);
    this.popupOverlay?.setVisible(true);
    if (this.popupElement) this.popupElement.style.display = "block";

    this.suppressMapClickHide = true;
    if (this.hideSuppressTimer !== 0) window.clearTimeout(this.hideSuppressTimer);
    this.hideSuppressTimer = window.setTimeout((): void => {
      this.hideSuppressTimer = 0;
      this.suppressMapClickHide = false;
    }, 0);
  }

  private hidePopup(): void {
    this.popupOverlay?.setVisible(false);
    if (this.popupElement) this.popupElement.style.display = "none";
  }
}

customElements.define("repeater-hamnet-plugin", RepeaterHamnetPlugin);
