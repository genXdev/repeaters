import { h } from "../../../../shared/typescript/AppComponents/jsxRuntime.js";
import {
  ServiceWorkerIsReloading,
  ServiceWorkerIsUpdating,
  ServiceWorkerUpdateStateEventName
} from "../../../../shared/typescript/AppHelpers/ServiceWorkerHelper.js";
import { getRepeaterMapProvider } from "./MapProviders.js";
import type { IRepeaterMapProvider } from "./shared/RepeaterMapProvider.js";
import { getRepeaterTheme } from "./RepeaterTheme.js";
import {
  getRepeaterLayoutOrientation,
  getRepeaterSiteInfoWidthEm,
  isRepeaterMobilePlatform
} from "./RepeaterPlatform.js";
import type { RepeaterLayoutOrientation } from "./RepeaterPlatform.js";
import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import { RepeaterAudioService } from "./RepeaterAudioService.js";
import {
  getRepeaterOfflineServices,
  RepeaterEndpointStatusChangedEventName,
  resetRepeaterClientEndpointStatuses
} from "./RepeaterEndpointStatus.js";
import type { RepeaterServiceKey } from "./RepeaterEndpointStatus.js";
import { translateRepeater } from "./RepeaterTranslations.js";
import {
  isRepeaterPluginEnabledForEntry,
  RepeaterMapPlugins,
  setRepeaterPluginEnabled
} from "./RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginDefinition } from "./RepeaterMapPluginRegistry.js";
import { RepeaterMapViewPersistenceChangedEventName } from "./RepeaterMapPlugin.js";
import type {
  RepeaterMapPluginComponentBase,
  RepeaterMapPluginContext,
  RepeaterMapViewPersistenceDetail
} from "./RepeaterMapPlugin.js";
import type { IMapContext, IMapImageOverlay } from "./shared/RepeaterMapContext.js";
import type {
  MapBounds,
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterMapProviderId,
  RepeaterProfile
} from "./shared/RepeaterModels.js";
import { getApplicationRoot } from "./shared/RepeaterApplicationRoot.js";
import { RepeaterProfileService } from "./shared/RepeaterProfileService.js";
import type { ResolvedRepeaterProfile } from "./shared/RepeaterProfileService.js";
import { loadRepeaterImageManifest } from "./shared/RepeaterImageManifest.js";
import { loadRepeaterKmlPolygons } from "./shared/RepeaterKml.js";
import type { RepeaterKmlPolygon } from "./shared/RepeaterKml.js";
import { computeRepeaterDefaultBounds } from "./shared/RepeaterMapDefaults.js";
import { Pj2NosBrandingChangedEventName, Pj2NosRepeaterId } from "./shared/pj2nosHelper.js";
import {
  isRepeaterAudioStreamEnabled,
  RepeaterAudioStreamToggleEventName
} from "./RepeaterAudioStream.js";

interface MountedPlugin {
  definition: RepeaterMapPluginDefinition;
  element: RepeaterMapPluginComponentBase;
}

interface PersistedMapView {
  key: string;
  lat: number;
  lon: number;
  zoom: number;
  lastUsed: number;
}

interface PersistedMapViewStore {
  version: number;
  mapType: string;
  views: PersistedMapView[];
}

interface PersistedMapViewPersistenceState {
  sources: string[];
  restorePending: boolean;
  restoreView: PersistedMapView | null;
  pausedView: PersistedMapView | null;
}

function parsePersistedMapView(value: any): PersistedMapView | null {
  if (!value || typeof value !== "object") return null;
  if (typeof value.key !== "string" || value.key.length === 0) return null;
  if (typeof value.lat !== "number" || !Number.isFinite(value.lat)) return null;
  if (typeof value.lon !== "number" || !Number.isFinite(value.lon)) return null;
  if (typeof value.zoom !== "number" || !Number.isFinite(value.zoom)) return null;

  return {
    key: value.key,
    lat: value.lat,
    lon: value.lon,
    zoom: value.zoom,
    lastUsed: typeof value.lastUsed === "number" && Number.isFinite(value.lastUsed)
      ? value.lastUsed
      : 0
  };
}

const CountryHighlightKmlPath: string = "assets/data/nederland013.kml";
export const RepeaterMapViewStoragePrefix: string = "repeaters.mapAreaView.";
const MapViewPersistenceStoragePrefix: string = "repeaters.mapViewPersistence.v2.";
const MapViewStoreVersion: number = 2;
const MaxPersistedMapViews: number = 50;
const ViewportRestoreDelayMilliseconds: number = 500;
const LayoutViewportRestoreDelayMilliseconds: number = 100;
const MapViewPersistDelayMilliseconds: number = 1000;

const statusServiceTitleFallbacks: Record<RepeaterServiceKey, string> = {
  aprs: "APRS endpoints: api/aprs/events (SSE), api/aprs/stations",
  signal: "Signal endpoint: api/events (SSE)",
  timeline: "Timeline endpoints: history/index.json, history/ buckets, api/history, api/telemetry/history, api/recordings/{id}",
  audio: "Live audio endpoints: api/live/whep (WHEP), api/live/flv (HTTP-FLV)",
  audiolevel: "Audio-level telemetry: Audio:level event on api/events (SSE)",
  hamnet: "HAMNET endpoint: metadata/hamnet.json",
  profile: "Repeater profile endpoint: repeater-info.json",
  info: "Repeater info endpoint: api/info",
  config: "API config endpoint: api/config"
};

const mapViewStyles: string = `
:host {
    display: block;
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: var(--repeater-color-map-background);
}

.map,
.map.maplibregl-map {
    position: absolute;
    left: var(--repeater-site-info-width, 0em);
    top: 0;
    right: 0;
    bottom: var(--repeater-timeline-height, 0em);
}

.map.maplibregl-map {
    font-size: var(--repeater-font-size);
}

.map-top-overlay {
    position: absolute;
    left: var(--repeater-site-info-width, 0em);
    top: 0;
    right: 0;
    bottom: var(--repeater-timeline-height, 0em);
    z-index: 4500;
    pointer-events: none;
}

.plugin-layer {
    position: absolute;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 1000;
    pointer-events: none;
}

.plugin-layer > * {
    pointer-events: auto;
}

.map-loading {
    position: absolute;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 900;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: var(--repeater-color-map-background);
    color: var(--repeater-color-map-loading);
    font-family: var(--repeater-font-family);
    font-size: clamp(5em, 22vw, 10em);
    line-height: 1;
    pointer-events: none;
    user-select: none;
}

.map-loading.hidden {
    display: none;
}

.map-error {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    z-index: 5000;
    padding: 12px 16px;
    background-color: var(--repeater-color-map-error-bg);
    border: 1px solid var(--repeater-color-map-error-border);
    border-radius: 4px;
    color: var(--repeater-color-map-error-text);
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}

.map-fullscreen-button,
.map-center-button {
    position: absolute;
    top: 0.6em;
    width: 2.4em;
    height: 2.4em;
    padding: 0.2em;
    box-sizing: border-box;
    border-left: 1px solid var(--repeater-color-button-border-light);
    border-top: 1px solid var(--repeater-color-button-border-light);
    border-right: 1px solid var(--repeater-color-button-border-dark);
    border-bottom: 1px solid var(--repeater-color-button-border-dark);
    background-color: var(--repeater-color-map-button-bg);
    cursor: pointer;
    z-index: 4000;
}

.map-fullscreen-button {
    right: 5.8em;
}

.map-center-button {
    right: 8.4em;
}

.map-fullscreen-button:hover,
.map-center-button:hover {
    background-image: linear-gradient(
        var(--repeater-color-button-hover-bg),
        var(--repeater-color-button-hover-bg));
}

.map-fullscreen-button img,
.map-center-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}

@keyframes map-center-button-persistence-flash {
    0% {
        filter: none;
    }
    50% {
        filter: brightness(0) saturate(100%) invert(17%) sepia(96%) saturate(7500%) hue-rotate(358deg) brightness(103%) contrast(118%);
    }
    100% {
        filter: none;
    }
}

.map-center-button.persistence-paused img {
    animation: map-center-button-persistence-flash 2s steps(1, end) infinite;
}

.map-status {
    position: absolute;
    left: calc(var(--repeater-site-info-width, 0em) + 0.6em);
    top: var(--repeater-map-status-top, 0.6em);
    z-index: 3800;
    max-width: calc(100% - var(--repeater-site-info-width, 0em) - 10.8em);
    pointer-events: none;
}

/* Mobile label below the top buttons clears the zoom controls: 1em gap on OpenFreeMap, 4em on Google Maps. */
:host(.map-mobile.map-status-below-buttons) .map-status {
    max-width: calc(100% - var(--repeater-site-info-width, 0em) - 4.6em);
}

:host(.map-mobile.map-status-below-buttons.map-provider-google) .map-status {
    max-width: calc(100% - var(--repeater-site-info-width, 0em) - 8.6em);
}

:host(.map-mobile) .map-status-label {
    font-size: 0.9em;
}

.map-status-label {
    padding: 0.35em 0.65em;
    box-sizing: border-box;
    border: 1px solid var(--repeater-color-status-border);
    border-left: 0.2em solid var(--repeater-color-status-border);
    border-radius: 0.35em;
    background-color: var(--repeater-color-status-bg);
    color: var(--repeater-color-status-text);
    box-shadow: 0 1px 4px var(--repeater-color-panel-shadow);
    font-family: var(--repeater-font-family);
    font-size: 0.8em;
    line-height: 1.2;
    white-space: normal;
    overflow-wrap: break-word;
    pointer-events: none;
    user-select: none;
}

.map-status-label.updating {
    border-color: var(--repeater-color-status-updating-accent);
    color: var(--repeater-color-status-updating-accent);
}

.map-status-label.offline {
    border-color: var(--repeater-color-status-offline-accent);
    color: var(--repeater-color-status-offline-accent);
}

.map-status-services {
    margin-top: 0.2em;
    color: var(--repeater-color-status-text);
    font-size: 0.9em;
    opacity: 0.85;
}

.map-status-services span {
    pointer-events: auto;
    cursor: help;
}

.map-status-label.hidden,
.map-status-services.hidden {
    display: none;
}

.map .maplibregl-ctrl-top-right .maplibregl-ctrl {
    margin: 0.6em 0.6em 0 0;
}

.map .maplibregl-ctrl-top-right .maplibregl-ctrl-group {
    border-radius: 0.125em;
}

.map .maplibregl-ctrl-top-right .maplibregl-ctrl-group button {
    width: 2.4em;
    height: 2.4em;
}
`;

export class RepeaterMapView extends RepeaterSignalComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [mapViewStyles];
  }

  private mapElement: HTMLElement | null = null;
  private topOverlayLayer: HTMLElement | null = null;
  private pluginLayer: HTMLElement | null = null;
  private loadingElement: HTMLElement | null = null;
  private statusElement: HTMLElement | null = null;
  private statusMessageElement: HTMLElement | null = null;
  private statusServicesElement: HTMLElement | null = null;
  private fullscreenImage: HTMLImageElement | null = null;
  private centerImage: HTMLImageElement | null = null;
  private centerButton: HTMLElement | null = null;
  private audioService: RepeaterAudioService | null = null;
  private audioLive: boolean = false;
  private hamnetResizeObserver: ResizeObserver | null = null;

  private initializationComplete: boolean = false;
  private mapContextValue: IMapContext | null = null;
  private resolvedProfileValue: ResolvedRepeaterProfile | null = null;
  private repeaterInfoValue: RepeaterInfoResponse | null = null;
  private pluginContextValue: RepeaterMapPluginContext | null = null;
  private readonly mountedPlugins: Map<string, MountedPlugin> = new Map<string, MountedPlugin>();
  private readonly imageOverlays: IMapImageOverlay[] = [];
  private generation: number = 0;
  private layoutOrientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
  private activeViewportKey: string = "";
  private viewportRestoreTimer: number = 0;
  private mapViewPersistTimer: number = 0;
  private mapViewPersistencePaused: boolean = false;
  private readonly mapViewPersistenceSources: Set<string> = new Set<string>();
  private restorePersistedViewOnCenterMap: boolean = false;
  private persistedViewBeforeSearch: PersistedMapView | null = null;
  private persistenceRepeaterId: string | null = null;
  private tearingDownMap: boolean = false;
  private pageIsUnloading: boolean = false;

  protected onConnected(): void {
    super.onConnected();
    this.classList.toggle("map-mobile", isRepeaterMobilePlatform());
    this.pageIsUnloading = false;
    window.addEventListener("repeater-plugin-toggle", this.onPluginToggle);
    window.addEventListener("repeater-map-type-change", this.onMapTypeChange);
    window.addEventListener(RepeaterAudioStreamToggleEventName, this.onAudioStreamToggle);
    window.addEventListener("repeater-highlight-country-toggle", this.onHighlightCountryToggle);
    window.addEventListener("repeater-fullscreen-toggle", this.onFullscreenToggle);
    window.addEventListener("repeater-theme-changed", this.onThemeChanged);
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    window.addEventListener(ServiceWorkerUpdateStateEventName, this.onServiceWorkerUpdateState);
    window.addEventListener(RepeaterEndpointStatusChangedEventName, this.onEndpointStatusChanged);
    window.addEventListener("resize", this.onWindowResize);
    window.addEventListener("orientationchange", this.onWindowResize);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("beforeunload", this.onPageHide);
    window.addEventListener(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    window.addEventListener(RepeaterMapViewPersistenceChangedEventName, this.onMapViewPersistenceChanged);
    void this.setupMap();
  }

  protected onDisconnected(): void {
    super.onDisconnected();
    window.removeEventListener("repeater-plugin-toggle", this.onPluginToggle);
    window.removeEventListener("repeater-map-type-change", this.onMapTypeChange);
    window.removeEventListener(RepeaterAudioStreamToggleEventName, this.onAudioStreamToggle);
    window.removeEventListener("repeater-highlight-country-toggle", this.onHighlightCountryToggle);
    window.removeEventListener("repeater-fullscreen-toggle", this.onFullscreenToggle);
    window.removeEventListener("repeater-theme-changed", this.onThemeChanged);
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);
    window.removeEventListener(ServiceWorkerUpdateStateEventName, this.onServiceWorkerUpdateState);
    window.removeEventListener(RepeaterEndpointStatusChangedEventName, this.onEndpointStatusChanged);
    window.removeEventListener("resize", this.onWindowResize);
    window.removeEventListener("orientationchange", this.onWindowResize);
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("beforeunload", this.onPageHide);
    window.removeEventListener(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    window.removeEventListener(RepeaterMapViewPersistenceChangedEventName, this.onMapViewPersistenceChanged);
    this.teardownMap();
  }

  protected onAttributeChanged(name: string, oldValue: string | null, newValue: string | null): void {
    super.onAttributeChanged(name, oldValue, newValue);

    if (name === "repeater-id") {
      this.teardownMap();
      void this.setupMap();
    }
  }

  protected render(): void {
    const mapElement: HTMLElement = h("div", { className: "map" });
    const topOverlayLayer: HTMLElement = h("div", { className: "map-top-overlay" });
    const pluginLayer: HTMLElement = h("div", { className: "plugin-layer" });
    const loadingElement: HTMLElement = h("div", {
      className: "map-loading",
      role: "status",
      "aria-label": "Loading map"
    }, "⌛︎");
    const statusMessageElement: HTMLElement = h("div", { className: "map-status-message" });
    const statusServicesElement: HTMLElement = h("div", { className: "map-status-services hidden" });
    const statusElement: HTMLElement = h("div", {
      className: "map-status-label hidden",
      role: "status",
      "aria-live": "polite"
    }, statusMessageElement, statusServicesElement);
    const statusContainer: HTMLElement = h("div", { className: "map-status" }, statusElement);
    const centerImage: HTMLImageElement = h("img", { alt: "" }) as HTMLImageElement;
    const centerButton: HTMLElement = h("button", {
      type: "button",
      className: "map-center-button",
      title: "Center map",
      onClick: (): void => this.onCenterMap()
    }, centerImage);
    const fullscreenImage: HTMLImageElement = h("img", { alt: "" }) as HTMLImageElement;
    const fullscreenButton: HTMLElement = h("button", {
      type: "button",
      className: "map-fullscreen-button",
      title: "Toggle fullscreen",
      onClick: (): void => this.onFullscreenToggle()
    }, fullscreenImage);

    this.mapElement = mapElement;
    this.topOverlayLayer = topOverlayLayer;
    this.pluginLayer = pluginLayer;
    this.loadingElement = loadingElement;
    this.statusElement = statusElement;
    this.statusMessageElement = statusMessageElement;
    this.statusServicesElement = statusServicesElement;
    this.centerImage = centerImage;
    this.centerButton = centerButton;
    this.fullscreenImage = fullscreenImage;

    this.Shadow.replaceChildren(
      mapElement, topOverlayLayer, pluginLayer, loadingElement, centerButton, fullscreenButton, statusContainer);
    this.updateStatusLabel();
  }

  private showLoading(): void {
    this.loadingElement?.classList.remove("hidden");
  }

  private hideLoading(): void {
    this.loadingElement?.classList.add("hidden");
  }

  private async setupMap(): Promise<void> {
    const repeaterId: string | null = this.repeaterId;
    if (repeaterId === null) return;

    this.initializationComplete = false;
    this.updateStatusLabel();
    this.showLoading();
    const generation: number = ++this.generation;

    try {
      const repeaters: RepeaterConfigEntry[] = await this.getSupportedRepeaters();
      const entry: RepeaterConfigEntry | undefined = repeaters.find((candidate: RepeaterConfigEntry): boolean =>
        candidate.id === repeaterId);
      if (!entry) throw new Error("Unknown repeater '" + repeaterId + "'");
      if (this.isSetupStale(generation)) return;

      const providerId: RepeaterMapProviderId = await this.getMapProvider();
      this.classList.toggle("map-provider-google", providerId === "google");
      this.classList.toggle("map-provider-openfreemap", providerId === "openfreemap");
      const provider: IRepeaterMapProvider = getRepeaterMapProvider(providerId);
      if (this.isSetupStale(generation)) return;

      const profilePromise: Promise<RepeaterProfile> = this.requestRepeaterProfile(repeaterId);
      const infoPromise: Promise<RepeaterInfoResponse> = this.requestRepeaterInfo(repeaterId);
      const manifestPromise = loadRepeaterImageManifest(getApplicationRoot());

      this.pluginContextValue = this.createPluginContext(entry, providerId);
      this.mountEnabledPlugins(entry);

      const infoTask: Promise<void> = this.observeRepeaterInfo(entry, generation, infoPromise);
      const highlightCountry: boolean = this.readHighlightCountry();
      const profileResultPromise = this.resolveProfile(entry, profilePromise, manifestPromise);
      const kmlPromise: Promise<RepeaterKmlPolygon[]> = loadRepeaterKmlPolygons(
        new URL(CountryHighlightKmlPath, getApplicationRoot()).href)
        .catch((): RepeaterKmlPolygon[] => []);

      const [profileResult, countryPolygons] = await Promise.all([profileResultPromise, kmlPromise]);
      if (this.isSetupStale(generation)) return;

      this.applyProfileResult(profileResult, generation);
      const mapElement: HTMLElement = this.mapElement!;
      const defaultBounds: MapBounds | null = computeRepeaterDefaultBounds(
        countryPolygons,
        profileResult.resolved?.overlays ?? []);
      const context: IMapContext = await provider.createMap({
        container: mapElement,
        topOverlayContainer: this.topOverlayLayer ?? undefined,
        apiKey: entry.googleMapsApiKey,
        theme: getRepeaterTheme(),
        countryPolygons: countryPolygons,
        defaultBounds: defaultBounds,
        highlightCountry: highlightCountry
      });
      if (this.isSetupStale(generation)) {
        context.destroy();
        return;
      }
      this.mapContextValue = context;
      this.activateMapContext(entry, repeaterId, context);

      await infoTask;
    } catch (error) {
      if (generation !== this.generation) return;
      this.hideLoading();
      this.showError(error instanceof Error ? error.message : String(error));
    }
  }

  private isSetupStale(generation: number): boolean {
    return generation !== this.generation || !this.isConnected || !this.mapElement;
  }

  private createPluginContext(
    entry: RepeaterConfigEntry,
    providerId: RepeaterMapProviderId
  ): RepeaterMapPluginContext {
    const view: RepeaterMapView = this;
    return {
      entry: entry,
      providerId: providerId,
      get map(): IMapContext {
        if (view.mapContextValue === null) throw new Error("Repeater map is not ready");
        return view.mapContextValue;
      },
      get profile(): ResolvedRepeaterProfile {
        if (view.resolvedProfileValue === null) throw new Error("Repeater profile is not ready");
        return view.resolvedProfileValue;
      },
      get info(): RepeaterInfoResponse {
        if (view.repeaterInfoValue === null) throw new Error("Repeater info is not ready");
        return view.repeaterInfoValue;
      }
    };
  }

  private observeRepeaterInfo(
    entry: RepeaterConfigEntry,
    generation: number,
    infoPromise: Promise<RepeaterInfoResponse>
  ): Promise<void> {
    return infoPromise
      .then((info: RepeaterInfoResponse): void => {
        if (generation !== this.generation || !this.isConnected) return;
        this.repeaterInfoValue = info;
        this.mountEnabledPlugins(entry);
      })
      .catch((error: unknown): void => {
        this.reportSetupError(generation, error);
      });
  }

  private readHighlightCountry(): boolean {
    try {
      return window.localStorage.getItem("repeaters.mapnl") !== "false";
    } catch (error) {
      return true;
    }
  }

  private resolveProfile(
    entry: RepeaterConfigEntry,
    profilePromise: Promise<RepeaterProfile>,
    manifestPromise: Promise<unknown>
  ): Promise<{ resolved: ResolvedRepeaterProfile | null; error: unknown }> {
    return profilePromise
      .then(async (profile: RepeaterProfile): Promise<{ resolved: ResolvedRepeaterProfile | null; error: unknown }> => {
        await manifestPromise;
        const resolvedProfile: ResolvedRepeaterProfile = await RepeaterProfileService.resolve(entry, profile, null);
        return { resolved: resolvedProfile, error: null };
      })
      .catch((error: unknown): { resolved: ResolvedRepeaterProfile | null; error: unknown } => ({
        resolved: null,
        error: error
      }));
  }

  private applyProfileResult(
    profileResult: { resolved: ResolvedRepeaterProfile | null; error: unknown },
    generation: number
  ): void {
    if (profileResult.resolved !== null) {
      this.resolvedProfileValue = profileResult.resolved;
      if (this.centerImage) {
        this.centerImage.src = profileResult.resolved.images.resolveRootImage("centermap.png", false);
      }
      if (this.fullscreenImage) {
        this.fullscreenImage.src = profileResult.resolved.images.resolveRootImage("fullscreen.png", false);
      }
    } else if (profileResult.error !== null) {
      this.reportSetupError(generation, profileResult.error);
    }
  }

  private activateMapContext(entry: RepeaterConfigEntry, repeaterId: string, context: IMapContext): void {
    this.audioService?.stop();
    this.audioService = new RepeaterAudioService(entry);
    this.audioLive = false;
    this.persistenceRepeaterId = repeaterId;

    const persistenceState: PersistedMapViewPersistenceState | null =
      this.readMapViewPersistenceState(repeaterId);
    const restored: boolean = this.restoreMapView(repeaterId, context);
    const pausedView: PersistedMapView | null = persistenceState?.pausedView ?? null;
    const restoredPausedView: boolean = pausedView !== null &&
      pausedView.key === this.getViewportKey() &&
      persistenceState !== null &&
      persistenceState.sources.length > 0;
    if (restoredPausedView && pausedView) {
      context.setCenter(pausedView.lat, pausedView.lon);
      context.setZoom(pausedView.zoom);
    } else if (!restored) {
      context.resetView();
    }
    this.restoreMapViewPersistenceState(persistenceState);
    if (this.resolvedProfileValue !== null) {
      this.addOverlays(context, this.resolvedProfileValue);
    }
    if (isRepeaterAudioStreamEnabled()) {
      this.startLiveAudio();
    }
    this.listenForMapViewChanges(repeaterId, context);
    this.hideLoading();
    this.mountEnabledPlugins(entry);
    this.applyViewportMapView();
    this.initializationComplete = true;
    this.updateStatusLabel();
  }

  private reportSetupError(generation: number, error: unknown): void {
    if (generation !== this.generation || !this.isConnected) return;
    this.showError(error instanceof Error ? error.message : String(error));
  }

  private teardownMap(): void {
    this.generation++;
    this.classList.remove("map-provider-google", "map-provider-openfreemap", "map-status-below-buttons");
    this.initializationComplete = false;
    resetRepeaterClientEndpointStatuses();
    this.updateStatusLabel();

    if (this.viewportRestoreTimer) {
      window.clearTimeout(this.viewportRestoreTimer);
      this.viewportRestoreTimer = 0;
    }
    if (this.mapViewPersistTimer) {
      window.clearTimeout(this.mapViewPersistTimer);
      this.mapViewPersistTimer = 0;
    }
    this.tearingDownMap = true;
    this.activeViewportKey = "";
    const persistenceRepeaterId: string | null = this.persistenceRepeaterId;
    this.clearMapViewPersistencePause(false);
    if (!this.pageIsUnloading) {
      this.removeMapViewPersistenceState(persistenceRepeaterId);
    }
    this.persistenceRepeaterId = null;

    this.hamnetResizeObserver?.disconnect();
    this.hamnetResizeObserver = null;
    for (const mounted of this.mountedPlugins.values()) {
      mounted.element.detachPlugin();
      mounted.element.remove();
    }

    this.mountedPlugins.clear();
    this.updateTimelineHeight();

    for (const overlay of this.imageOverlays) overlay.remove();
    this.imageOverlays.length = 0;

    this.audioService?.stop();
    this.audioService = null;
    this.audioLive = false;

    this.mapContextValue?.destroy();
    this.mapContextValue = null;
    this.topOverlayLayer?.replaceChildren();
    this.resolvedProfileValue = null;
    this.repeaterInfoValue = null;
    this.pluginContextValue = null;
    this.tearingDownMap = false;
  }

  private onPj2NosBrandingChanged = (): void => {
    if (this.repeaterId?.toLowerCase() !== Pj2NosRepeaterId ||
        this.mapContextValue === null || this.resolvedProfileValue === null) {
      return;
    }

    RepeaterProfileService.applyOverlayBranding(this.resolvedProfileValue);
    for (const overlay of this.imageOverlays) overlay.remove();
    this.imageOverlays.length = 0;
    this.addOverlays(this.mapContextValue, this.resolvedProfileValue);
  };

  private addOverlays(context: IMapContext, profile: ResolvedRepeaterProfile): void {
    RepeaterProfileService.applyOverlayBranding(profile);
    for (const overlay of profile.overlays) {
      const mapTypes: string[] | undefined = overlay.mapType
        ? overlay.mapType.split(";").map((value: string): string => value.trim()).filter(Boolean)
        : undefined;

      this.imageOverlays.push(context.createImageOverlay({
        bounds: overlay.bounds,
        imageUrl: overlay.resolvedImageUrl,
        opacity: 0.75,
        mapTypes: mapTypes,
        frame: overlay.frame
      }));
    }
  }

  private isPluginEnabled(entry: RepeaterConfigEntry, definition: RepeaterMapPluginDefinition): boolean {
    return isRepeaterPluginEnabledForEntry(definition, entry);
  }

  private isPluginReady(definition: RepeaterMapPluginDefinition): boolean {
    for (const dependency of definition.requires) {
      if (dependency === "map" && this.mapContextValue === null) return false;
      if (dependency === "profile" && this.resolvedProfileValue === null) return false;
      if (dependency === "info" && this.repeaterInfoValue === null) return false;
    }

    return true;
  }

  private mountEnabledPlugins(entry: RepeaterConfigEntry): void {
    const barsDefinition = RepeaterMapPlugins.find((definition) => definition.id === "barsRxStatusPresenter");
    const circlesDefinition = RepeaterMapPlugins.find((definition) => definition.id === "circlesRxStatusPresenter");
    if (barsDefinition && circlesDefinition &&
        this.isPluginReady(barsDefinition) &&
        this.isPluginReady(circlesDefinition) &&
        this.isPluginEnabled(entry, barsDefinition) &&
        this.isPluginEnabled(entry, circlesDefinition)) {
      setRepeaterPluginEnabled(circlesDefinition, false);
    }

    for (const definition of RepeaterMapPlugins) {
      if (!this.isPluginReady(definition)) continue;
      if (this.isPluginEnabled(entry, definition)) {
        this.mountPlugin(definition);
      }
    }
  }

  private updateOrientationPlugins(): void {
    const entry: RepeaterConfigEntry | null = this.pluginContextValue?.entry ?? null;
    if (!entry) return;

    for (const definition of RepeaterMapPlugins) {
      if (!definition.orientationKeyed) continue;
      if (this.isPluginEnabled(entry, definition)) {
        this.mountPlugin(definition);
      } else {
        this.unmountPlugin(definition.id);
      }
    }
  }

  private mountPlugin(definition: RepeaterMapPluginDefinition): void {
    if (this.mountedPlugins.has(definition.id) || !this.pluginLayer || !this.pluginContextValue ||
        !this.isPluginReady(definition)) return;

    const exclusivePluginId: string | null = definition.id === "barsRxStatusPresenter"
      ? "circlesRxStatusPresenter"
      : definition.id === "circlesRxStatusPresenter"
        ? "barsRxStatusPresenter"
        : null;
    if (exclusivePluginId && this.mountedPlugins.has(exclusivePluginId)) {
      this.unmountPlugin(exclusivePluginId);
    }

    const element: RepeaterMapPluginComponentBase = definition.create();
    element.setAttribute("repeater-id", this.repeaterId ?? "");
    this.pluginLayer.appendChild(element);
    element.attachPlugin(this.pluginContextValue);

    this.mountedPlugins.set(definition.id, { definition: definition, element: element });
    if (definition.id === "hamnetLayerProvider") {
      this.observeHamnetPanelHeight(element);
    }
    this.updateTimelineHeight();
  }

  private unmountPlugin(pluginId: string): void {
    const mounted: MountedPlugin | undefined = this.mountedPlugins.get(pluginId);
    if (!mounted) return;

    if (pluginId === "hamnetLayerProvider") {
      this.hamnetResizeObserver?.disconnect();
      this.hamnetResizeObserver = null;
    }
    mounted.element.detachPlugin();
    mounted.element.remove();
    this.mountedPlugins.delete(pluginId);
    this.updateTimelineHeight();
  }

  private observeHamnetPanelHeight(element: RepeaterMapPluginComponentBase): void {
    this.hamnetResizeObserver?.disconnect();
    this.hamnetResizeObserver = null;
    if (typeof ResizeObserver === "undefined") return;

    this.hamnetResizeObserver = new ResizeObserver((): void => {
      if (this.mountedPlugins.get("hamnetLayerProvider")?.element !== element) return;
      this.updateHamnetReservedHeight();
    });
    this.hamnetResizeObserver.observe(element);
  }

  private updateHamnetReservedHeight(): void {
    const hamnet: MountedPlugin | undefined = this.mountedPlugins.get("hamnetLayerProvider");
    let reservedHeight: string = "0em";
    if (hamnet && hamnet.element.isConnected) {
      const hostRect: DOMRect = hamnet.element.getBoundingClientRect();
      if (hostRect.height > 0) {
        const distanceFromBottom: number = Math.max(
          0,
          Math.round(this.getBoundingClientRect().bottom - hostRect.top));
        reservedHeight = "calc(" + distanceFromBottom + "px + 0.5em)";
      }
    }

    this.style.setProperty("--repeater-hamnet-reserved-height", reservedHeight);
    for (const mounted of this.mountedPlugins.values()) {
      mounted.element.style.setProperty("--repeater-hamnet-reserved-height", reservedHeight);
    }
  }

  private updateTimelineHeight(): void {
    const timelineVisible: boolean = this.mountedPlugins.has("timelineLayerProvider");
    const siteInfoVisible: boolean = this.mountedPlugins.has("siteInfoOverlayProvider");
    const audioLevelsVisible: boolean = this.mountedPlugins.has("audioLevelsLayerProvider");
    const landscapeAudio: boolean = audioLevelsVisible && timelineVisible &&
      getRepeaterLayoutOrientation() === "landscape";
    const audioSideWidth: string = "clamp(15em, 28vw, 22em)";
    const timelineHeight: string = timelineVisible
      ? (audioLevelsVisible ? (landscapeAudio ? "5em" : "8em") : "5em")
      : (audioLevelsVisible ? "3em" : "0em");
    const timelineAudioInset: string = audioLevelsVisible && timelineVisible && !landscapeAudio ? "3em" : "0em";
    const timelineAudioRight: string = landscapeAudio ? audioSideWidth : "0em";
    const siteInfoWidth: string = siteInfoVisible ? getRepeaterSiteInfoWidthEm() + "em" : "0em";
    const mobileSiteInfo: boolean = siteInfoVisible && isRepeaterMobilePlatform();
    const statusBelowButtons: boolean = siteInfoVisible &&
      isRepeaterMobilePlatform() &&
      getRepeaterLayoutOrientation() === "portrait";
    const statusTop: string = statusBelowButtons ? "3.5em" : "0.6em";

    const applyLayout = (target: HTMLElement, toggleVisibilityClass: boolean): void => {
      target.style.setProperty("--repeater-timeline-height", timelineHeight);
      target.style.setProperty("--repeater-site-info-width", siteInfoWidth);
      target.style.setProperty("--repeater-timeline-audio-inset", timelineAudioInset);
      target.style.setProperty("--repeater-timeline-audio-right", timelineAudioRight);
      target.style.setProperty("--repeater-audio-levels-side-width", audioSideWidth);
      if (toggleVisibilityClass) {
        target.classList.toggle("timeline-visible", timelineVisible);
        target.classList.toggle("site-info-mobile", mobileSiteInfo);
      }
    };

    applyLayout(this, false);
    this.classList.toggle("map-status-below-buttons", statusBelowButtons);
    this.style.setProperty("--repeater-map-status-top", statusTop);
    for (const [pluginId, mounted] of this.mountedPlugins) {
      applyLayout(mounted.element, true);
      if (pluginId === "audioLevelsLayerProvider") {
        mounted.element.classList.toggle("audio-side", landscapeAudio);
      }
    }
    this.updateHamnetReservedHeight();

    requestAnimationFrame((): void => {
      this.mapContextValue?.resize();
    });

    if (!this.tearingDownMap && this.mapContextValue !== null &&
        this.getViewportKey() !== this.activeViewportKey) {
      this.scheduleViewportMapRestore(LayoutViewportRestoreDelayMilliseconds);
    }
  }

  private onPluginToggle = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    const pluginId: string | undefined = detail?.pluginId;
    const enabled: boolean = Boolean(detail?.enabled);

    if (!pluginId) return;

    const definition: RepeaterMapPluginDefinition | undefined = RepeaterMapPlugins.find(
      (candidate: RepeaterMapPluginDefinition): boolean => candidate.id === pluginId);

    if (!definition) return;

    if (enabled) {
      this.mountPlugin(definition);
    } else {
      this.unmountPlugin(pluginId);
    }
  };

  private onMapTypeChange = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    const mapType: string | undefined = detail?.mapType;
    if (!mapType || !this.mapContextValue) return;

    this.mapContextValue.setMapTypeId(mapType);
    this.persistMapView(mapType);
    window.dispatchEvent(new CustomEvent("repeater-map-type-changed", { detail: { mapType: mapType } }));
  };

  private onAudioStreamToggle = (event: Event): void => {
    const enabled: boolean = Boolean((event as CustomEvent).detail?.enabled);
    if (!this.audioService) return;

    if (!enabled) {
      this.audioService.stop();
      this.audioLive = false;
      return;
    }

    this.startLiveAudio();
  };

  private startLiveAudio(): void {
    if (!this.audioService) return;

    this.audioLive = true;
    void this.audioService.startLive((_: string): void => undefined).catch((): void => {
      this.audioLive = false;
    });
  }

  private onHighlightCountryToggle = (event: Event): void => {
    const enabled: boolean = Boolean((event as CustomEvent).detail?.enabled);
    this.mapContextValue?.setHighlightCountry(enabled);
  };

  private onThemeChanged = (): void => {
    this.mapContextValue?.refreshTheme();
  };

  private onLanguageChanged = (): void => {
    this.updateStatusLabel();
  };

  private onServiceWorkerUpdateState = (): void => {
    this.updateStatusLabel();
  };

  private onEndpointStatusChanged = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    if (!detail || detail.repeaterId !== this.repeaterId) return;
    this.updateStatusLabel();
  };

  private updateStatusLabel(): void {
    const statusElement: HTMLElement | null = this.statusElement;
    const statusMessageElement: HTMLElement | null = this.statusMessageElement;
    const statusServicesElement: HTMLElement | null = this.statusServicesElement;
    if (!statusElement || !statusMessageElement || !statusServicesElement) return;

    if (!this.initializationComplete) {
      this.hideStatusLabel();
      return;
    }

    const offlineServices: RepeaterServiceKey[] = this.repeaterId === null
      ? []
      : getRepeaterOfflineServices(this.repeaterId);
    const updating: boolean = ServiceWorkerIsUpdating();
    const reloading: boolean = ServiceWorkerIsReloading();
    const applicationUpdating: boolean = updating || reloading;
    let message: string = "";
    let servicesToShow: RepeaterServiceKey[] = [];

    if (reloading) {
      message = translateRepeater("status.reloadingApplication", "Application will now reload");
    } else if (updating) {
      message = translateRepeater("status.updatingApplication", "Updating application..");
    } else if (offlineServices.length > 0) {
      message = translateRepeater("status.servicesOffline", "Some services are currently offline");
      servicesToShow = offlineServices;
    }

    statusMessageElement.textContent = message;
    this.renderStatusServices(statusServicesElement, servicesToShow);
    statusServicesElement.classList.toggle("hidden", servicesToShow.length === 0);
    statusElement.classList.toggle("hidden", message.length === 0);
    statusElement.classList.toggle("updating", applicationUpdating);
    statusElement.classList.toggle("offline", !applicationUpdating && message.length > 0);
  }

  private hideStatusLabel(): void {
    if (!this.statusElement || !this.statusMessageElement || !this.statusServicesElement) return;
    this.statusMessageElement.textContent = "";
    this.statusServicesElement.replaceChildren();
    this.statusServicesElement.classList.add("hidden");
    this.statusElement.classList.add("hidden");
    this.statusElement.classList.remove("updating", "offline");
  }

  private renderStatusServices(container: HTMLElement, services: RepeaterServiceKey[]): void {
    if (services.length === 0) {
      container.replaceChildren();
      return;
    }

    const nodes: Array<Node> = [document.createTextNode("[")];
    for (let index: number = 0; index < services.length; index++) {
      const service: RepeaterServiceKey = services[index];
      if (index > 0) nodes.push(document.createTextNode(", "));
      const label: string = translateRepeater("status.service." + service, service);
      const title: string = translateRepeater(
        "status.service." + service + ".title",
        statusServiceTitleFallbacks[service]);
      nodes.push(h("span", { title: title }, label));
    }
    nodes.push(document.createTextNode("]"));
    container.replaceChildren(...nodes);
  }

  private onWindowResize = (): void => {
    const orientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
    if (orientation !== this.layoutOrientation) {
      this.layoutOrientation = orientation;
      this.updateOrientationPlugins();
    }
    this.updateTimelineHeight();
    this.scheduleViewportMapRestore();
  };

  private onCenterMap = (): void => {
    const repeaterId: string | null = this.repeaterId;
    const context: IMapContext | null = this.mapContextValue;
    if (!repeaterId || !context) return;

    if (this.viewportRestoreTimer) {
      window.clearTimeout(this.viewportRestoreTimer);
      this.viewportRestoreTimer = 0;
    }
    this.activeViewportKey = this.getViewportKey();
    if (this.mapViewPersistencePaused || this.restorePersistedViewOnCenterMap) {
      const saved: PersistedMapView | null = this.persistedViewBeforeSearch;
      this.clearMapViewPersistencePause();
      if (saved) {
        context.setCenter(saved.lat, saved.lon);
        context.setZoom(saved.zoom);
      } else if (!this.restoreMapView(repeaterId, context)) {
        context.resetView();
      }
      return;
    }
    context.resetView();
    this.persistMapView(context.getMapTypeId());
  };

  private onMapViewPersistenceChanged = (event: Event): void => {
    if (this.tearingDownMap) return;
    const detail: RepeaterMapViewPersistenceDetail | undefined =
      (event as CustomEvent<RepeaterMapViewPersistenceDetail>).detail;
    if (!detail) return;

    const source: string = detail.source ?? "default";
    if (detail.paused) {
      if (this.mapViewPersistTimer) {
        window.clearTimeout(this.mapViewPersistTimer);
        this.mapViewPersistTimer = 0;
      }
      if (!this.restorePersistedViewOnCenterMap) {
        this.persistedViewBeforeSearch = this.readPersistedViewForCurrentViewport();
      }
      this.mapViewPersistenceSources.add(source);
      this.updateMapViewPersistenceState();
      this.restorePersistedViewOnCenterMap = true;
    } else {
      this.mapViewPersistenceSources.delete(source);
      this.updateMapViewPersistenceState();
    }
    this.persistMapViewPersistenceState();
  };

  private clearMapViewPersistencePause(removeStoredState: boolean = true): void {
    this.mapViewPersistenceSources.clear();
    this.updateMapViewPersistenceState();
    this.restorePersistedViewOnCenterMap = false;
    this.persistedViewBeforeSearch = null;
    if (removeStoredState) this.removeMapViewPersistenceState(this.persistenceRepeaterId);
  }

  private updateMapViewPersistenceState(): void {
    this.mapViewPersistencePaused = this.mapViewPersistenceSources.size > 0;
    this.centerButton?.classList.toggle("persistence-paused", this.mapViewPersistencePaused);
  }

  private onPageHide = (): void => {
    this.pageIsUnloading = true;
    this.persistMapViewPersistenceState();
  };

  private readMapViewPersistenceState(repeaterId: string): PersistedMapViewPersistenceState | null {
    try {
      const raw: string | null = window.sessionStorage.getItem(MapViewPersistenceStoragePrefix + repeaterId);
      if (!raw) return null;

      const parsed: any = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;

      const sources: string[] = Array.isArray(parsed.sources)
        ? parsed.sources.filter((source: any): source is string => typeof source === "string" && source.length > 0)
        : [];
      const restorePending: boolean = parsed.restorePending === true;
      if (sources.length === 0 && !restorePending) return null;

      return {
        sources: sources,
        restorePending: restorePending,
        restoreView: parsePersistedMapView(parsed.restoreView),
        pausedView: parsePersistedMapView(parsed.pausedView)
      };
    } catch (error) {
      return null;
    }
  }

  private restoreMapViewPersistenceState(state: PersistedMapViewPersistenceState | null): void {
    if (!state) return;

    for (const source of state.sources) {
      this.mapViewPersistenceSources.add(source);
    }
    this.restorePersistedViewOnCenterMap = state.restorePending || state.sources.length > 0;
    this.persistedViewBeforeSearch = state.restoreView;
    this.updateMapViewPersistenceState();
  }

  private persistMapViewPersistenceState(): void {
    if (this.tearingDownMap) return;
    const repeaterId: string | null = this.persistenceRepeaterId;
    if (!repeaterId) return;

    const sources: string[] = Array.from(this.mapViewPersistenceSources);
    const restorePending: boolean = this.restorePersistedViewOnCenterMap;
    if (sources.length === 0 && !restorePending) {
      this.removeMapViewPersistenceState(repeaterId);
      return;
    }

    const context: IMapContext | null = this.mapContextValue;
    const state: PersistedMapViewPersistenceState = {
      sources: sources,
      restorePending: restorePending,
      restoreView: this.persistedViewBeforeSearch,
      pausedView: sources.length > 0 && context ? this.captureCurrentMapView(context) : null
    };

    try {
      window.sessionStorage.setItem(MapViewPersistenceStoragePrefix + repeaterId, JSON.stringify(state));
    } catch (error) {
      // session storage may be unavailable
    }
  }

  private removeMapViewPersistenceState(repeaterId: string | null): void {
    if (!repeaterId) return;
    try {
      window.sessionStorage.removeItem(MapViewPersistenceStoragePrefix + repeaterId);
    } catch (error) {
      // session storage may be unavailable
    }
  }

  private captureCurrentMapView(context: IMapContext): PersistedMapView {
    const center = context.getCenter();
    return {
      key: this.getViewportKey(),
      lat: center.lat,
      lon: center.lon,
      zoom: context.getZoom(),
      lastUsed: Date.now()
    };
  }

  private readPersistedViewForCurrentViewport(): PersistedMapView | null {
    const repeaterId: string | null = this.repeaterId;
    if (!repeaterId) return null;
    try {
      const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);
      const key: string = this.getViewportKey();
      return store.views.find((view: PersistedMapView): boolean => view.key === key) ?? null;
    } catch (error) {
      return null;
    }
  }

  private onFullscreenToggle = (): void => {
    const element: any = document.documentElement;
    if (!document.fullscreenElement) {
      void element.requestFullscreen?.().catch((): void => undefined);
    } else {
      void document.exitFullscreen?.().catch((): void => undefined);
    }
  };

  private getViewportKey(): string {
    const mapElement: HTMLElement | null = this.mapElement;
    const width: number = mapElement && mapElement.clientWidth > 0
      ? mapElement.clientWidth
      : Math.round(window.innerWidth);
    const height: number = mapElement && mapElement.clientHeight > 0
      ? mapElement.clientHeight
      : Math.round(window.innerHeight);
    return "map:" + width + "x" + height;
  }

  private readMapViewStore(repeaterId: string): PersistedMapViewStore {
    const empty: PersistedMapViewStore = {
      version: MapViewStoreVersion,
      mapType: "terrain",
      views: []
    };

    try {
      const raw: string | null = window.localStorage.getItem(RepeaterMapViewStoragePrefix + repeaterId);
      if (!raw) return empty;

      const parsed: any = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return empty;

      if (Array.isArray(parsed.views)) {
        const views: PersistedMapView[] = [];
        for (const item of parsed.views) {
          const view: PersistedMapView | null = parsePersistedMapView(item);
          if (view) views.push(view);
        }

        return {
          version: MapViewStoreVersion,
          mapType: typeof parsed.mapType === "string" ? parsed.mapType : "terrain",
          views: views
        };
      }

      if (typeof parsed.lat === "number" && Number.isFinite(parsed.lat) &&
          typeof parsed.lon === "number" && Number.isFinite(parsed.lon) &&
          typeof parsed.zoom === "number" && Number.isFinite(parsed.zoom)) {
        return {
          version: MapViewStoreVersion,
          mapType: typeof parsed.mapType === "string" ? parsed.mapType : "terrain",
          views: [{
            key: this.getViewportKey(),
            lat: parsed.lat,
            lon: parsed.lon,
            zoom: parsed.zoom,
            lastUsed: Date.now()
          }]
        };
      }
    } catch (error) {
      // ignore invalid stored settings
    }

    return empty;
  }

  private writeMapViewStore(repeaterId: string, store: PersistedMapViewStore): void {
    try {
      window.localStorage.setItem(RepeaterMapViewStoragePrefix + repeaterId, JSON.stringify(store));
    } catch (error) {
      // storage may be unavailable
    }
  }

  private upsertMapViewEntry(store: PersistedMapViewStore, key: string, context: IMapContext): void {
    const center = context.getCenter();
    const now: number = Date.now();
    const existing: PersistedMapView | undefined = store.views.find(
      (view: PersistedMapView): boolean => view.key === key);

    if (existing) {
      existing.lat = center.lat;
      existing.lon = center.lon;
      existing.zoom = context.getZoom();
      existing.lastUsed = now;
      return;
    }

    store.views.push({
      key: key,
      lat: center.lat,
      lon: center.lon,
      zoom: context.getZoom(),
      lastUsed: now
    });
  }

  private pruneMapViewStore(store: PersistedMapViewStore): void {
    store.views.sort((a: PersistedMapView, b: PersistedMapView): number => b.lastUsed - a.lastUsed);
    if (store.views.length > MaxPersistedMapViews) {
      store.views.splice(MaxPersistedMapViews);
    }
  }

  private restoreMapView(repeaterId: string, context: IMapContext): boolean {
    const key: string = this.getViewportKey();
    this.activeViewportKey = key;

    try {
      const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);

      if (store.mapType) {
        context.setMapTypeId(store.mapType);
      }

      const saved: PersistedMapView | undefined = store.views.find(
        (view: PersistedMapView): boolean => view.key === key);
      if (!saved) return false;

      context.setCenter(saved.lat, saved.lon);
      context.setZoom(saved.zoom);
      saved.lastUsed = Date.now();
      this.pruneMapViewStore(store);
      this.writeMapViewStore(repeaterId, store);
      return true;
    } catch (error) {
      return false;
    }
  }

  private scheduleViewportMapRestore(delayMilliseconds: number = ViewportRestoreDelayMilliseconds): void {
    if (this.viewportRestoreTimer) {
      window.clearTimeout(this.viewportRestoreTimer);
      this.viewportRestoreTimer = 0;
    }

    this.viewportRestoreTimer = window.setTimeout((): void => {
      this.viewportRestoreTimer = 0;
      this.applyViewportMapView();
    }, delayMilliseconds);
  }

  private applyViewportMapView(): void {
    const repeaterId: string | null = this.repeaterId;
    const context: IMapContext | null = this.mapContextValue;
    if (!repeaterId || !context) return;

    const key: string = this.getViewportKey();
    if (key === this.activeViewportKey) return;
    this.activeViewportKey = key;

    try {
      const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);
      const saved: PersistedMapView | undefined = store.views.find(
        (view: PersistedMapView): boolean => view.key === key);

      if (saved) {
        context.setCenter(saved.lat, saved.lon);
        context.setZoom(saved.zoom);
        saved.lastUsed = Date.now();
        this.pruneMapViewStore(store);
        this.writeMapViewStore(repeaterId, store);
        return;
      }
    } catch (error) {
      // ignore invalid stored settings
    }

    context.resetView();
  }

  private listenForMapViewChanges(repeaterId: string, context: IMapContext): void {
    const schedule = (): void => {
      if (this.repeaterId !== repeaterId || this.mapContextValue !== context) return;
      this.scheduleMapViewPersist(repeaterId, context);
    };

    context.onMapEvent("bounds_changed", schedule);
    context.onMapEvent("zoom_changed", schedule);
    context.onMapEvent("user_view_changed", (payload?: { kind?: string }): void => {
      if (this.repeaterId !== repeaterId || this.mapContextValue !== context) return;
      if (payload?.kind === "move") {
        this.clearMapViewPersistencePause();
      }
      this.scheduleMapViewPersist(repeaterId, context);
    });
    this.scheduleMapViewPersist(repeaterId, context);
  }

  private scheduleMapViewPersist(repeaterId: string, context: IMapContext): void {
    if (this.repeaterId !== repeaterId || this.mapContextValue !== context) return;
    if (this.mapViewPersistTimer) {
      window.clearTimeout(this.mapViewPersistTimer);
      this.mapViewPersistTimer = 0;
    }

    this.mapViewPersistTimer = window.setTimeout((): void => {
      this.mapViewPersistTimer = 0;
      if (this.repeaterId !== repeaterId || this.mapContextValue !== context) return;
      if (this.mapViewPersistencePaused) {
        this.persistMapViewPersistenceState();
        return;
      }

      const key: string = this.getViewportKey();
      if (key !== this.activeViewportKey) return;

      const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);
      store.mapType = context.getMapTypeId();
      this.upsertMapViewEntry(store, key, context);
      this.pruneMapViewStore(store);
      this.writeMapViewStore(repeaterId, store);

      window.dispatchEvent(new CustomEvent("repeater-map-type-changed", { detail: { mapType: context.getMapTypeId() } }));
    }, MapViewPersistDelayMilliseconds);
  }

  private persistMapView(mapType: string): void {
    const repeaterId: string | null = this.repeaterId;
    const context: IMapContext | null = this.mapContextValue;
    if (!repeaterId || !context) return;

    const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);
    store.mapType = mapType;
    const key: string = this.getViewportKey();
    if (!this.mapViewPersistencePaused && key === this.activeViewportKey) {
      this.upsertMapViewEntry(store, key, context);
    }
    this.pruneMapViewStore(store);
    this.writeMapViewStore(repeaterId, store);
  }

  private showError(message: string): void {
    if (!this.pluginLayer) return;

    const errorElement: HTMLElement = h("div", { className: "map-error" }, message);
    this.pluginLayer.appendChild(errorElement);
  }
}

customElements.define("repeater-map-view", RepeaterMapView);
