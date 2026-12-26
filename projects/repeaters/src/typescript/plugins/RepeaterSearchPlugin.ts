import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { RepeaterMapPluginComponentBase, RepeaterPluginSettingChangedEventName } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { searchPluginStyles } from "./RepeaterMapPluginStyles.js";
import { translateRepeater } from "../RepeaterTranslations.js";
import { PluginEnablementService } from "../PluginEnablementService.js";
import { buildRepeaterEndpointUrl } from "../shared/RepeaterUrlBuilder.js";
import { getApplicationRoot } from "../shared/RepeaterProfileService.js";
import {
  filterHamnetFeatures,
  getLineAnchor,
  getLinePath,
  getPointAnchor,
  parseHamnetGeoJson
} from "../shared/HamnetGeoJson.js";
import type {
  HamnetFeatureCollection,
  HamnetLocationSource
} from "../shared/HamnetGeoJson.js";
import type {
  AprsPosition,
  AprsStationListEvent,
  AprsTrackUpdateEvent
} from "../shared/RepeaterModels.js";
import {
  getReceiverDisplayLocation,
  getTransmitterDisplayLocation,
  translateRelocatedLocation
} from "./PluginHelpers.js";

interface SearchEntry {
  label: string;
  lat: number;
  lon: number;
}

interface AprsSearchStation {
  call: string;
  lat: number;
  lon: number;
}

interface HamnetSearchEntry {
  callsign: string;
  lat: number;
  lon: number;
}

function aprsStationKey(call: string, position: AprsPosition): string {
  return call + "|" + (position.symA ? "A" : "P") + "|" + String(position.symC) + "|" + String(position.symO ?? "");
}

const SearchPluginId: string = "searchLayerProvider";
const HamnetPluginId: string = "hamnetLayerProvider";
const HamnetShowAllSettingKey: string = "showAll";
const HamnetFetchTimeoutMilliseconds: number = 15000;

export class RepeaterSearchPlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [searchPluginStyles];
  }

  private entries: SearchEntry[] = [];
  private readonly aprsStations: Map<string, AprsSearchStation> = new Map<string, AprsSearchStation>();
  private hamnetCollection: HamnetFeatureCollection | null = null;
  private hamnetEntries: HamnetSearchEntry[] = [];
  private hamnetFetchController: AbortController | null = null;
  private showAllHamnet: boolean = false;
  private resultsElement: HTMLElement | null = null;
  private inputElement: HTMLInputElement | null = null;

  protected render(): void {
    if (this.inputElement !== null) return;

    const input: HTMLInputElement = h("input", {
      type: "search",
      className: "search-input",
      placeholder: translateRepeater("searchPlaceholder", "Search receiver, location..."),
      onInput: (): void => this.updateResults(),
      onKeyDown: (event: KeyboardEvent): void => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          this.updateResults();
        }
      }
    }) as HTMLInputElement;
    const searchButton: HTMLButtonElement = h("button", {
      type: "button",
      className: "search-button",
      title: translateRepeater("search", "Search"),
      "aria-label": translateRepeater("search", "Search"),
      onClick: (): void => {
        this.inputElement?.focus();
        this.updateResults();
      }
    }, "🔍") as HTMLButtonElement;
    const closeButton: HTMLButtonElement = h("button", {
      type: "button",
      className: "close-button",
      title: translateRepeater("close", "Close"),
      "aria-label": translateRepeater("close", "Close"),
      onClick: (): void => this.closePanel()
    }, "×") as HTMLButtonElement;

    const results: HTMLElement = h("div", { className: "results" });
    const title: HTMLElement = h("div", { className: "panel-title" }, translateRepeater("search.title", "Search"));
    this.inputElement = input;
    this.resultsElement = results;
    this.titleElement = title;

    this.Shadow.replaceChildren(h(
      "div",
      { className: "panel" },
      title,
      h("div", { className: "search-row" }, searchButton, input, closeButton),
      results
    ));
  }

  private titleElement: HTMLElement | null = null;
  private profileContext: RepeaterMapPluginContext | null = null;

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.profileContext = context;
    this.showAllHamnet = PluginEnablementService.getSetting<boolean>(
      HamnetPluginId, HamnetShowAllSettingKey, false) === true;
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    window.addEventListener(RepeaterPluginSettingChangedEventName, this.onPluginSettingChanged);
    this.buildEntries(context);
    this.updateResults();
    this.inputElement?.focus();
    void this.loadHamnet(context);
  }

  protected onPluginDetached(): void {
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);
    window.removeEventListener(RepeaterPluginSettingChangedEventName, this.onPluginSettingChanged);
    this.hamnetFetchController?.abort();
    this.hamnetFetchController = null;
    this.hamnetCollection = null;
    this.entries = [];
    this.aprsStations.clear();
    this.hamnetEntries = [];
    this.profileContext = null;
    this.resultsElement?.replaceChildren();
  }

  private onPluginSettingChanged = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    if (!detail || detail.pluginId !== HamnetPluginId || detail.key !== HamnetShowAllSettingKey) return;

    const nextValue: boolean = Boolean(detail.value);
    if (nextValue === this.showAllHamnet) return;

    this.showAllHamnet = nextValue;
    this.updateHamnetEntries();
    this.rebuildEntries();
  };

  protected onAprsStationList(repeaterId: string, payload: unknown): void {
    const event = payload as AprsStationListEvent;
    this.aprsStations.clear();

    for (const station of event?.aprsTrackedList ?? []) {
      const position: AprsPosition | undefined = station.pos?.[station.pos.length - 1];
      if (!position) continue;
      this.aprsStations.set(aprsStationKey(station.call, position), {
        call: station.call,
        lat: position.lat,
        lon: position.lon
      });
    }

    this.rebuildEntries();
  }

  protected onAprsTrackUpdate(repeaterId: string, payload: unknown): void {
    const event = payload as AprsTrackUpdateEvent;
    if (!event?.station || !event.pos) return;

    const position: AprsPosition = event.pos;
    this.aprsStations.set(aprsStationKey(event.station, position), {
      call: event.station,
      lat: position.lat,
      lon: position.lon
    });
    this.rebuildEntries();
  }

  private rebuildEntries(): void {
    if (!this.profileContext) return;
    this.buildEntries(this.profileContext);
    this.updateResults();
  }

  private async loadHamnet(context: RepeaterMapPluginContext): Promise<void> {
    if (!context.entry.endpoints.hamnet) return;

    this.hamnetFetchController?.abort();
    const controller: AbortController = new AbortController();
    this.hamnetFetchController = controller;
    const timeout: number = window.setTimeout((): void => controller.abort(), HamnetFetchTimeoutMilliseconds);

    try {
      const url: string = buildRepeaterEndpointUrl(getApplicationRoot(), context.entry, "hamnet");
      const response: Response = await fetch(url, { signal: controller.signal, cache: "no-cache" });
      if (!response.ok) return;
      const collection: HamnetFeatureCollection = parseHamnetGeoJson(await response.json());
      if (!this.isPluginAttached || this.hamnetFetchController !== controller) return;
      this.hamnetCollection = collection;
      this.updateHamnetEntries();
      this.rebuildEntries();
    } catch (error) {
      // HAMNET search data is optional; leave the HAMNET entries empty on failure.
    } finally {
      window.clearTimeout(timeout);
      if (this.hamnetFetchController === controller) this.hamnetFetchController = null;
    }
  }

  private updateHamnetEntries(): void {
    this.hamnetEntries = [];
    if (!this.hamnetCollection || !this.profileContext) return;

    const rawProfile = this.profileContext.profile.raw;
    const info = this.profileContext.info;
    const source: HamnetLocationSource = {
      rxlist: rawProfile.rxlist ?? info.rxlist,
      rx: rawProfile.rx ?? info.rx,
      location: rawProfile.location ?? info.location
    };
    const filtered = filterHamnetFeatures(this.hamnetCollection, source, this.showAllHamnet);

    for (const feature of filtered.features) {
      const callsign: string = String(feature.properties?.callsign ?? "").trim();
      if (callsign.length === 0) continue;

      const anchor = feature.geometry.type === "Point"
        ? getPointAnchor(feature)
        : feature.geometry.type === "LineString"
          ? getLineAnchor(getLinePath(feature))
          : null;
      if (!anchor) continue;

      this.hamnetEntries.push({ callsign: callsign, lat: anchor.lat, lon: anchor.lon });
    }
  }

  private closePanel(): void {
    this.mapContext.resetView();
    PluginEnablementService.setEnabled(SearchPluginId, false);
    window.dispatchEvent(new CustomEvent("repeater-plugin-toggle", {
      detail: { pluginId: SearchPluginId, enabled: false }
    }));
  }

  private onLanguageChanged = (): void => {
    if (this.titleElement) this.titleElement.textContent = translateRepeater("search.title", "Search");
    if (this.inputElement) this.inputElement.placeholder = translateRepeater("searchPlaceholder", "Search receiver, location...");
    if (this.profileContext) this.buildEntries(this.profileContext);
    this.updateResults();
  };

  private buildEntries(context: RepeaterMapPluginContext): void {
    this.entries = [];
    const locationLabel: string = translateRepeater("search.location", "Location");
    const receiverLabel: string = translateRepeater("search.receiver", "Receiver");
    const transmitterLabel: string = translateRepeater("search.transmitter", "Transmitter");
    const aprsLabel: string = translateRepeater("search.aprs", "APRS");
    const hamnetLabel: string = translateRepeater("search.hamnet", "HAMNET");

    for (const [name, location] of Object.entries(context.profile.raw.location ?? {})) {
      this.entries.push({ label: locationLabel + ": " + (location.name || name), lat: location.lat, lon: location.lon });
    }

    for (const receiverId of Object.keys(context.profile.raw.rx ?? {})) {
      const location = getReceiverDisplayLocation(context.profile, context.info, receiverId);
      const name = context.profile.raw.rx[receiverId]?.name ?? receiverId;
      if (location) {
        this.entries.push({ label: receiverLabel + ": " + name, lat: location.lat, lon: location.lon });
      }
    }

    for (const transmitterId of Object.keys(context.profile.raw.tx ?? {})) {
      const location = getTransmitterDisplayLocation(context.profile, context.info, transmitterId);
      const name = context.profile.raw.tx[transmitterId]?.name ?? transmitterId;
      if (location) {
        this.entries.push({ label: transmitterLabel + ": " + name, lat: location.lat, lon: location.lon });
      }
    }

    for (const station of this.aprsStations.values()) {
      const position = translateRelocatedLocation(context.profile, { lat: station.lat, lon: station.lon });
      this.entries.push({ label: aprsLabel + ": " + station.call.toUpperCase(), lat: position.lat, lon: position.lon });
    }

    for (const hamnetEntry of this.hamnetEntries) {
      const callsign: string = hamnetEntry.callsign.replaceAll(":", " ↔ ").toUpperCase();
      this.entries.push({ label: hamnetLabel + ": " + callsign, lat: hamnetEntry.lat, lon: hamnetEntry.lon });
    }
  }

  private updateResults(): void {
    if (!this.resultsElement || !this.inputElement) return;

    const query: string = this.inputElement.value.trim().toLowerCase();
    const matches: SearchEntry[] = query.length === 0
      ? []
      : this.entries
          .filter((entry: SearchEntry): boolean => entry.label.toLowerCase().includes(query))
          .slice(0, 30);

    const buttons: HTMLElement[] = matches.map((entry: SearchEntry): HTMLElement => h("button", {
      type: "button",
      className: "result",
      onClick: (): void => {
        this.mapContext.setCenter(entry.lat, entry.lon);
        this.mapContext.setZoom(12);
      }
    }, entry.label));

    this.resultsElement.replaceChildren(...buttons);
  }
}

customElements.define("repeater-search-plugin", RepeaterSearchPlugin);
