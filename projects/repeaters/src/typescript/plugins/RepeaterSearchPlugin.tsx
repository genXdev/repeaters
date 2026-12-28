import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { classNames } from "../../../../../shared/typescript/AppComponents/classNames.js";
import { RepeaterMapPluginComponentBase } from "../core/RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../core/RepeaterMapPlugin.js";
import {
  dispatchRepeaterEvent,
  RepeaterLanguageChangedEventName,
  RepeaterPluginSettingChangedEventName,
  RepeaterPluginToggleEventName
} from "../shared/RepeaterEvents.js";
import type {
  RepeaterPluginSettingChangedDetail,
  RepeaterPluginToggleDetail
} from "../shared/RepeaterEvents.js";
import {
  isRepeaterPluginEnabledForEntry,
  RepeaterMapPlugins,
  setRepeaterPluginEnabled
} from "../core/RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginDefinition } from "../core/RepeaterMapPluginRegistry.js";
import { searchPluginStyles } from "./support/RepeaterMapPluginStyles.js";
import { translateRepeater } from "../shared/RepeaterTranslations.js";
import { PluginEnablementService } from "../core/PluginEnablementService.js";
import { getRepeaterLayoutOrientation } from "../shared/RepeaterPlatform.js";
import { normalizeAprsCallsign, stationTrackedKey, trackedStationKey } from "../shared/RepeaterAprs.js";
import type { RepeaterLayoutOrientation } from "../shared/RepeaterPlatform.js";
import type { RepeaterFeedId } from "../shared/RepeaterWorkerProtocol.js";
import {
  createHamnetLocationSource,
  filterHamnetFeatures,
  getLineAnchor,
  getLinePath,
  getPointAnchor
} from "../shared/HamnetGeoJson.js";
import type {
  HamnetFeatureCollection,
  HamnetLocationSource
} from "../shared/HamnetGeoJson.js";
import type {
  AprsPosition,
  AprsStationListEvent,
  AprsStationUpdateEvent,
  AprsTrackedStation,
  AprsTrackUpdateEvent
} from "../shared/RepeaterModels.js";
import {
  applyAprsTrackUpdatePosition,
  getReceiverDisplayLocation,
  getTransmitterDisplayLocation,
  translateRelocatedLocation
} from "./support/PluginHelpers.js";

interface SearchEntry {
  label: string;
  lat: number;
  lon: number;
  rank: number;
}

interface HamnetSearchEntry {
  callsign: string;
  lat: number;
  lon: number;
}

const SearchPluginId: string = "searchLayerProvider";
const StationsPluginId: string = "stationsLayerProvider";
const HamnetPluginId: string = "hamnetLayerProvider";
const PersistenceSource: string = "search";
const HamnetShowAllSettingKey: string = "showAll";
const StationsShowOnlyTracksSettingKey: string = "showOnlyTracks";
const ResultSelectionDebounceMilliseconds: number = 500;
const SearchRankAprsP: number = 0;
const SearchRankTransmitter: number = 1;
const SearchRankReceiver: number = 2;
const SearchRankLocation: number = 3;
const SearchRankHamnet: number = 4;
const SearchRankAprs: number = 5;

export class RepeaterSearchPlugin extends RepeaterMapPluginComponentBase {

  protected get subscribedTopics(): string[] {
    return this.isStationsPluginEnabled()
      ? ["Proxy:stationList", "Proxy:trackUpdate", "Proxy:qrvStation", "Proxy:qrtStation"]
      : [];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    const feeds: RepeaterFeedId[] = [];
    if (this.isStationsPluginEnabled()) feeds.push("aprs");
    if (this.isHamnetPluginEnabled()) feeds.push("hamnet");
    return feeds;
  }

  protected static get ownStyles(): ReadonlyArray<string> {
    return [searchPluginStyles];
  }

  private entries: SearchEntry[] = [];
  private readonly aprsStations: Map<string, AprsTrackedStation> = new Map<string, AprsTrackedStation>();
  private readonly qrvCalls: Map<string, string> = new Map<string, string>();
  private hamnetCollection: HamnetFeatureCollection | null = null;
  private hamnetEntries: HamnetSearchEntry[] = [];
  private showAllHamnet: boolean = false;
  private showOnlyTracks: boolean = false;
  private layoutOrientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
  private resultsElement: HTMLElement | null = null;
  private inputElement: HTMLInputElement | null = null;
  private searchIconElement: HTMLElement | null = null;
  private resultEntries: SearchEntry[] = [];
  private activeResultIndex: number = -1;
  private resultSelectionTimer: number = 0;

  protected render(): void {
    if (this.inputElement !== null) return;

    const input: HTMLInputElement = (
      <input
        type="search"
        className="search-input"
        placeholder={translateRepeater("searchPlaceholder", "Search receiver, location...")}
        onInput={(): void => this.updateResults(true)}
        onKeyDown={(event: KeyboardEvent): void => this.onInputKeyDown(event)}
      />
    ) as HTMLInputElement;
    const searchIcon: HTMLElement = <span className="search-icon" aria-hidden="true" />;
    const searchButton: HTMLButtonElement = (
      <button
        type="button"
        className="search-button"
        title={translateRepeater("search", "Search")}
        aria-label={translateRepeater("search", "Search")}
        onClick={(): void => {
          this.inputElement?.focus();
          this.updateResults();
        }}
      >
        {searchIcon}
      </button>
    ) as HTMLButtonElement;
    const closeButton: HTMLButtonElement = (
      <button
        type="button"
        className="close-button"
        title={translateRepeater("close", "Close")}
        aria-label={translateRepeater("close", "Close")}
        onClick={(): void => this.closePanel()}
      >
        <span className="close-symbol" aria-hidden="true">×</span>
      </button>
    ) as HTMLButtonElement;

    const results: HTMLElement = (
      <div
        className="results"
        role="listbox"
        onKeyDown={(event: KeyboardEvent): void => this.onResultsKeyDown(event)}
      />
    );
    const title: HTMLElement = <div className="panel-title">{translateRepeater("search.title", "Search")}</div>;
    this.inputElement = input;
    this.searchIconElement = searchIcon;
    this.resultsElement = results;
    this.titleElement = title;

    this.Shadow.replaceChildren(
      <div className="panel">
        {title}
        <div className="search-row">
          {searchButton}
          {input}
          {closeButton}
        </div>
        {results}
      </div>
    );
  }

  private titleElement: HTMLElement | null = null;
  private profileContext: RepeaterMapPluginContext | null = null;

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.profileContext = context;
    if (this.searchIconElement) {
      const iconUrl: string = context.profile.images.resolveRootImage("magnify.png", false);
      const maskImage: string = "url(\"" + iconUrl.replace(/"/g, "\\\"") + "\")";
      this.searchIconElement.style.setProperty("-webkit-mask-image", maskImage);
      this.searchIconElement.style.setProperty("mask-image", maskImage);
    }
    this.layoutOrientation = getRepeaterLayoutOrientation();
    this.showAllHamnet = PluginEnablementService.getSetting<boolean>(
      HamnetPluginId, HamnetShowAllSettingKey, false) === true;
    this.showOnlyTracks = PluginEnablementService.getSettingForOrientation<boolean>(
      StationsPluginId, StationsShowOnlyTracksSettingKey, this.layoutOrientation, false) === true;
    this.onRepeaterWindowEvent(RepeaterLanguageChangedEventName, this.onLanguageChanged);
    this.onRepeaterWindowEvent(RepeaterPluginSettingChangedEventName, this.onPluginSettingChanged);
    this.onRepeaterWindowEvent(RepeaterPluginToggleEventName, this.onPluginToggle);
    this.onWindow("resize", this.onLayoutChanged);
    this.onWindow("orientationchange", this.onLayoutChanged);
    this.refreshRepeaterSubscription();
    this.buildEntries(context);
    this.updateResults();
    this.inputElement?.focus();
  }

  protected onPluginDetached(): void {
    this.cancelPendingResultSelection();
    this.hamnetCollection = null;
    this.entries = [];
    this.resultEntries = [];
    this.activeResultIndex = -1;
    this.aprsStations.clear();
    this.qrvCalls.clear();
    this.hamnetEntries = [];
    this.showOnlyTracks = false;
    this.profileContext = null;
    this.resultsElement?.replaceChildren();
  }

  private onPluginSettingChanged = (detail: RepeaterPluginSettingChangedDetail | undefined): void => {
    if (!detail) return;

    if (detail.pluginId === StationsPluginId && detail.key === StationsShowOnlyTracksSettingKey) {
      const nextValue: boolean = Boolean(detail.value);
      if (nextValue === this.showOnlyTracks) return;
      this.showOnlyTracks = nextValue;
      this.rebuildEntries();
      return;
    }

    if (detail.pluginId !== HamnetPluginId || detail.key !== HamnetShowAllSettingKey) return;

    const nextValue: boolean = Boolean(detail.value);
    if (nextValue === this.showAllHamnet) return;

    this.showAllHamnet = nextValue;
    this.updateHamnetEntries();
    this.rebuildEntries();
  };

  private onPluginToggle = (detail: RepeaterPluginToggleDetail | undefined): void => {
    if (!detail) return;

    if (detail.pluginId === StationsPluginId) {
      if (!this.isStationsPluginEnabled()) {
        this.aprsStations.clear();
        this.qrvCalls.clear();
      }
    } else if (detail.pluginId === HamnetPluginId) {
      if (!this.isHamnetPluginEnabled()) {
        this.hamnetCollection = null;
        this.hamnetEntries = [];
      }
    } else {
      return;
    }

    this.refreshRepeaterSubscription();
    this.rebuildEntries();
  };

  private onLayoutChanged = (): void => {
    const orientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
    if (orientation === this.layoutOrientation) return;
    this.layoutOrientation = orientation;
    this.showOnlyTracks = PluginEnablementService.getSettingForOrientation<boolean>(
      StationsPluginId, StationsShowOnlyTracksSettingKey, orientation, false) === true;

    if (!this.isStationsPluginEnabled()) {
      this.aprsStations.clear();
      this.qrvCalls.clear();
    }
    if (!this.isHamnetPluginEnabled()) {
      this.hamnetCollection = null;
      this.hamnetEntries = [];
    }

    this.refreshRepeaterSubscription();
    this.rebuildEntries();
  };

  private isPluginEnabled(pluginId: string): boolean {
    if (!this.profileContext) return false;
    const definition: RepeaterMapPluginDefinition | undefined = RepeaterMapPlugins.find(
      (candidate: RepeaterMapPluginDefinition): boolean => candidate.id === pluginId);
    if (!definition) return false;
    return isRepeaterPluginEnabledForEntry(definition, this.profileContext.entry);
  }

  private isStationsPluginEnabled(): boolean {
    return this.isPluginEnabled(StationsPluginId);
  }

  private isHamnetPluginEnabled(): boolean {
    return this.isPluginEnabled(HamnetPluginId);
  }

  protected onAprsStationList(repeaterId: string, payload: AprsStationListEvent): void {
    if (!this.isStationsPluginEnabled()) return;
    const event: AprsStationListEvent = payload;
    this.aprsStations.clear();
    this.qrvCalls.clear();

    for (const qrv of event?.aprsQrvList ?? []) {
      this.qrvCalls.set(normalizeAprsCallsign(qrv.call), qrv.call);
    }

    for (const station of event?.aprsTrackedList ?? []) {
      if (!station || station.pos.length === 0) continue;
      this.aprsStations.set(stationTrackedKey(station), {
        call: station.call,
        mom: station.mom,
        mom0: station.mom0,
        pos: station.pos.slice()
      });
    }

    this.rebuildEntries();
  }

  protected onAprsQrvQrt(repeaterId: string, payload: AprsStationUpdateEvent): void {
    if (!this.isStationsPluginEnabled()) return;
    const event: AprsStationUpdateEvent = payload;
    if (!event?.station) return;

    if (event.event === "Proxy:qrtStation") {
      this.qrvCalls.delete(normalizeAprsCallsign(event.station));
    } else {
      this.qrvCalls.set(normalizeAprsCallsign(event.station), event.station);
    }

    this.rebuildEntries();
  }

  protected onAprsTrackUpdate(repeaterId: string, payload: AprsTrackUpdateEvent): void {
    if (!this.isStationsPluginEnabled() || !this.profileContext) return;
    const event: AprsTrackUpdateEvent = payload;
    if (!event?.station || !event.pos) return;

    const position: AprsPosition = event.pos;
    const key: string = trackedStationKey(event.station, position);
    const existing: AprsTrackedStation | undefined = this.aprsStations.get(key);
    const station: AprsTrackedStation = existing ?? {
      call: event.station,
      mom: position.mom,
      mom0: position.mom,
      pos: []
    };

    applyAprsTrackUpdatePosition(this.profileContext.profile, station, position, event.reset);
    this.aprsStations.set(key, station);
    this.rebuildEntries();
  }

  private rebuildEntries(): void {
    if (!this.profileContext) return;
    this.buildEntries(this.profileContext);
    this.updateResults();
  }

  protected onHamnetData(repeaterId: string, collection: HamnetFeatureCollection, receivedAt: number): void {
    if (!this.isPluginAttached || !this.profileContext || !this.isHamnetPluginEnabled()) return;
    this.hamnetCollection = collection;
    this.updateHamnetEntries();
    this.rebuildEntries();
  }

  private updateHamnetEntries(): void {
    this.hamnetEntries = [];
    if (!this.hamnetCollection || !this.profileContext) return;

    const source: HamnetLocationSource = createHamnetLocationSource(
      this.profileContext.profile.raw,
      this.profileContext.info);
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
    const definition: RepeaterMapPluginDefinition | undefined = RepeaterMapPlugins.find(
      (candidate: RepeaterMapPluginDefinition): boolean => candidate.id === SearchPluginId);
    if (definition) setRepeaterPluginEnabled(definition, false);
    dispatchRepeaterEvent(RepeaterPluginToggleEventName, { pluginId: SearchPluginId, enabled: false });
  }

  private onLanguageChanged = (): void => {
    if (this.titleElement) this.titleElement.textContent = translateRepeater("search.title", "Search");
    if (this.inputElement) this.inputElement.placeholder = translateRepeater("searchPlaceholder", "Search receiver, location...");
    if (this.profileContext) this.buildEntries(this.profileContext);
    this.updateResults();
  };

  private isAprsStationVisibleOnMap(station: AprsTrackedStation): boolean {
    if (station.pos.length === 0) return false;
    if (!this.showOnlyTracks) return true;
    return station.pos.length > 1 || this.isQrvStation(station);
  }

  private isQrvStation(station: AprsTrackedStation): boolean {
    return this.qrvCalls.has(normalizeAprsCallsign(station.call));
  }

  private buildEntries(context: RepeaterMapPluginContext): void {
    this.entries = [];
    const locationLabel: string = translateRepeater("search.location", "Location");
    const receiverLabel: string = translateRepeater("search.receiver", "Receiver");
    const transmitterLabel: string = translateRepeater("search.transmitter", "Transmitter");
    const aprsLabel: string = translateRepeater("search.aprs", "APRS");
    const hamnetLabel: string = translateRepeater("search.hamnet", "HAMNET");

    for (const [name, location] of Object.entries(context.profile.raw.location ?? {})) {
      const position = translateRelocatedLocation(context.profile, { lat: location.lat, lon: location.lon });
      this.entries.push({
        label: locationLabel + ": " + (location.name || name),
        lat: position.lat,
        lon: position.lon,
        rank: SearchRankLocation
      });
    }

    for (const receiverId of Object.keys(context.profile.raw.rx ?? {})) {
      const location = getReceiverDisplayLocation(context.profile, context.info, receiverId);
      const name = context.profile.raw.rx[receiverId]?.name ?? receiverId;
      if (location) {
        this.entries.push({
          label: receiverLabel + ": " + name,
          lat: location.lat,
          lon: location.lon,
          rank: SearchRankReceiver
        });
      }
    }

    for (const transmitterId of Object.keys(context.profile.raw.tx ?? {})) {
      const location = getTransmitterDisplayLocation(context.profile, context.info, transmitterId);
      const name = context.profile.raw.tx[transmitterId]?.name ?? transmitterId;
      if (location) {
        this.entries.push({
          label: transmitterLabel + ": " + name,
          lat: location.lat,
          lon: location.lon,
          rank: SearchRankTransmitter
        });
      }
    }

    if (this.isStationsPluginEnabled()) {
      for (const station of this.aprsStations.values()) {
        if (!this.isAprsStationVisibleOnMap(station)) continue;
        const lastPosition: AprsPosition = station.pos[station.pos.length - 1];
        const position = translateRelocatedLocation(context.profile, { lat: lastPosition.lat, lon: lastPosition.lon });
        const call: string = normalizeAprsCallsign(station.call);
        const priority: boolean = call.startsWith("P") || this.isQrvStation(station);
        this.entries.push({
          label: aprsLabel + ": " + call,
          lat: position.lat,
          lon: position.lon,
          rank: priority ? SearchRankAprsP : SearchRankAprs
        });
      }
    }

    if (this.isHamnetPluginEnabled()) {
      for (const hamnetEntry of this.hamnetEntries) {
        const callsign: string = hamnetEntry.callsign.replaceAll(":", " ↔ ").toUpperCase();
        this.entries.push({
          label: hamnetLabel + ": " + callsign,
          lat: hamnetEntry.lat,
          lon: hamnetEntry.lon,
          rank: SearchRankHamnet
        });
      }
    }

    this.entries.sort((left: SearchEntry, right: SearchEntry): number => left.rank - right.rank);
  }

  private onInputKeyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.moveResultSelection(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      this.moveResultSelection(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.cancelPendingResultSelection();
      this.selectActiveResult();
      this.closePanel();
    }
  }

  private onResultsKeyDown(event: KeyboardEvent): void {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    event.stopPropagation();
    this.inputElement?.focus();
    this.moveResultSelection(event.key === "ArrowDown" ? 1 : -1);
  }

  private moveResultSelection(direction: 1 | -1): void {
    if (this.resultEntries.length === 0) return;

    if (this.activeResultIndex < 0) {
      this.activeResultIndex = direction > 0 ? 0 : this.resultEntries.length - 1;
    } else {
      this.activeResultIndex =
        (this.activeResultIndex + direction + this.resultEntries.length) % this.resultEntries.length;
    }
    this.updateActiveResultElement();
    this.scheduleResultSelection();
  }

  private scheduleResultSelection(): void {
    this.cancelPendingResultSelection();
    if (this.activeResultIndex < 0 || this.activeResultIndex >= this.resultEntries.length) return;

    this.resultSelectionTimer = window.setTimeout((): void => {
      this.resultSelectionTimer = 0;
      this.selectActiveResult();
    }, ResultSelectionDebounceMilliseconds);
  }

  private cancelPendingResultSelection(): void {
    if (this.resultSelectionTimer === 0) return;
    window.clearTimeout(this.resultSelectionTimer);
    this.resultSelectionTimer = 0;
  }

  private selectActiveResult(): void {
    const entry: SearchEntry | undefined = this.activeResultIndex >= 0
      ? this.resultEntries[this.activeResultIndex]
      : undefined;
    if (!entry) return;
    this.selectResult(entry);
  }

  private selectResult(entry: SearchEntry): void {
    this.cancelPendingResultSelection();
    this.setMapViewPersistencePaused(true, PersistenceSource);
    this.mapContext.setCenter(entry.lat, entry.lon);
    this.mapContext.setZoom(12);
  }

  private updateActiveResultElement(): void {
    if (!this.resultsElement) return;

    const buttons: Array<HTMLElement> = Array.from(
      this.resultsElement.querySelectorAll<HTMLElement>(".result"));
    buttons.forEach((button: HTMLElement, index: number): void => {
      const active: boolean = index === this.activeResultIndex;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      if (active) button.scrollIntoView({ block: "nearest" });
    });
  }

  private updateResults(resetSelection: boolean = false): void {
    if (!this.resultsElement || !this.inputElement) return;
    if (resetSelection) this.cancelPendingResultSelection();

    const query: string = this.inputElement.value.trim().toLowerCase();
    const matches: SearchEntry[] = query.length === 0
      ? this.entries.slice()
      : this.entries
          .filter((entry: SearchEntry): boolean => entry.label.toLowerCase().includes(query))
          .slice(0, 30);

    const previousLabel: string | undefined = !resetSelection && this.activeResultIndex >= 0
      ? this.resultEntries[this.activeResultIndex]?.label
      : undefined;
    this.resultEntries = matches;
    this.activeResultIndex = previousLabel !== undefined
      ? matches.findIndex((entry: SearchEntry): boolean => entry.label === previousLabel)
      : -1;

    const buttons: HTMLElement[] = matches.map((entry: SearchEntry, index: number): HTMLElement => (
      <button
        type="button"
        className={classNames("result", index === this.activeResultIndex && "active")}
        role="option"
        aria-selected={String(index === this.activeResultIndex)}
        onClick={(): void => {
          this.activeResultIndex = index;
          this.updateActiveResultElement();
          this.selectResult(entry);
          this.inputElement?.focus();
        }}
      >
        {entry.label}
      </button>
    ));

    this.resultsElement.replaceChildren(...buttons);
  }
}

customElements.define("repeater-search-plugin", RepeaterSearchPlugin);
