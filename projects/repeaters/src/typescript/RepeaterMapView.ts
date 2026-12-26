import { h } from "../../../../shared/typescript/AppComponents/jsxRuntime.js";
import {
  ServiceWorkerIsUpdating,
  ServiceWorkerUpdateStateEventName
} from "../../../../shared/typescript/AppHelpers/ServiceWorkerHelper.js";
import { getRepeaterMapProvider } from "./MapProviders.js";
import type { IRepeaterMapProvider } from "./shared/RepeaterMapProvider.js";
import { getRepeaterTheme } from "./RepeaterTheme.js";
import {
  getRepeaterLayoutOrientation,
  getRepeaterSiteInfoWidthEm,
  isRepeaterMobileStandalone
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
  isRepeaterPluginEnabled,
  RepeaterMapPlugins,
  setRepeaterPluginEnabled
} from "./RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginDefinition } from "./RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginComponentBase, RepeaterMapPluginContext } from "./RepeaterMapPlugin.js";
import type { IMapContext, IMapImageOverlay } from "./shared/RepeaterMapContext.js";
import type {
  MapBounds,
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterProfile
} from "./shared/RepeaterModels.js";
import { getApplicationRoot, RepeaterProfileService } from "./shared/RepeaterProfileService.js";
import type { ResolvedRepeaterProfile } from "./shared/RepeaterProfileService.js";
import { loadRepeaterImageManifest } from "./shared/RepeaterImageManifest.js";
import { loadRepeaterKmlPolygons } from "./shared/RepeaterKml.js";
import type { RepeaterKmlPolygon } from "./shared/RepeaterKml.js";
import { computeRepeaterDefaultBounds } from "./shared/RepeaterMapDefaults.js";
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

const CountryHighlightKmlPath: string = "assets/data/nederland013.kml";
const MapViewStoragePrefix: string = "repeaters.mapView.";
const MapViewStoreVersion: number = 2;
const MaxPersistedMapViews: number = 50;
const ViewportRestoreDelayMilliseconds: number = 500;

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
    background-color: transparent;
    cursor: pointer;
    z-index: 4000;
}

.map-fullscreen-button {
    right: 5.8em;
}

.map-center-button {
    right: 8.4em;
}

.map-center-button.at-fullscreen-position {
    right: 5.8em;
}

.map-fullscreen-button:hover,
.map-center-button:hover {
    background-color: var(--repeater-color-button-hover-bg);
}

.map-fullscreen-button img,
.map-center-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}

.map-status {
    position: absolute;
    left: calc(var(--repeater-site-info-width, 0em) + 0.6em);
    top: 0.6em;
    z-index: 3800;
    max-width: calc(100% - var(--repeater-site-info-width, 0em) - 10.8em);
    pointer-events: none;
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
  private audioService: RepeaterAudioService | null = null;
  private audioLive: boolean = false;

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

  protected onConnected(): void {
    super.onConnected();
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
    if (isRepeaterMobileStandalone()) {
      fullscreenButton.style.display = "none";
      centerButton.classList.add("at-fullscreen-position");
    }

    this.mapElement = mapElement;
    this.topOverlayLayer = topOverlayLayer;
    this.pluginLayer = pluginLayer;
    this.loadingElement = loadingElement;
    this.statusElement = statusElement;
    this.statusMessageElement = statusMessageElement;
    this.statusServicesElement = statusServicesElement;
    this.centerImage = centerImage;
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
      if (generation !== this.generation || !this.isConnected || !this.mapElement) return;

      const provider: IRepeaterMapProvider = getRepeaterMapProvider(await this.getMapProvider());
      if (generation !== this.generation || !this.isConnected || !this.mapElement) return;

      const profilePromise: Promise<RepeaterProfile> = this.requestRepeaterProfile(repeaterId);
      const infoPromise: Promise<RepeaterInfoResponse> = this.requestRepeaterInfo(repeaterId);
      const manifestPromise = loadRepeaterImageManifest(getApplicationRoot());

      const view: RepeaterMapView = this;
      this.pluginContextValue = {
        entry: entry,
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
      this.mountEnabledPlugins(entry);

      const infoTask: Promise<void> = infoPromise
        .then((info: RepeaterInfoResponse): void => {
          if (generation !== this.generation || !this.isConnected) return;
          this.repeaterInfoValue = info;
          this.mountEnabledPlugins(entry);
        })
        .catch((error: unknown): void => {
          this.reportSetupError(generation, error);
        });

      let highlightCountry: boolean = true;
      try {
        highlightCountry = window.localStorage.getItem("repeaters.mapnl") !== "false";
      } catch (error) {
        highlightCountry = true;
      }
      const kmlUrl: string = new URL(CountryHighlightKmlPath, new URL(".", document.baseURI).href).href;
      const profileResultPromise: Promise<{ resolved: ResolvedRepeaterProfile | null; error: unknown }> = profilePromise
        .then(async (profile: RepeaterProfile): Promise<{ resolved: ResolvedRepeaterProfile | null; error: unknown }> => {
          await manifestPromise;
          const resolvedProfile: ResolvedRepeaterProfile = await RepeaterProfileService.resolve(entry, profile, null);
          return { resolved: resolvedProfile, error: null };
        })
        .catch((error: unknown): { resolved: ResolvedRepeaterProfile | null; error: unknown } => ({
          resolved: null,
          error: error
        }));
      const kmlPromise: Promise<RepeaterKmlPolygon[]> = loadRepeaterKmlPolygons(kmlUrl)
        .catch((): RepeaterKmlPolygon[] => []);

      const [profileResult, countryPolygons] = await Promise.all([profileResultPromise, kmlPromise]);
      if (generation !== this.generation || !this.isConnected || !this.mapElement) return;

      if (profileResult.resolved !== null) {
        this.resolvedProfileValue = profileResult.resolved;
        if (this.centerImage) {
          this.centerImage.src = profileResult.resolved.images.resolveRootImage("center.png", false);
        }
        if (this.fullscreenImage) {
          this.fullscreenImage.src = profileResult.resolved.images.resolveRootImage("fullscreen.png", false);
        }
      } else if (profileResult.error !== null) {
        this.reportSetupError(generation, profileResult.error);
      }

      const defaultBounds: MapBounds | null = computeRepeaterDefaultBounds(
        countryPolygons,
        profileResult.resolved?.overlays ?? []);
      const context: IMapContext = await provider.createMap({
        container: this.mapElement,
        topOverlayContainer: this.topOverlayLayer ?? undefined,
        apiKey: entry.googleMapsApiKey,
        theme: getRepeaterTheme(),
        countryPolygons: countryPolygons,
        defaultBounds: defaultBounds,
        highlightCountry: highlightCountry
      });
      if (generation !== this.generation || !this.isConnected || !this.mapElement) {
        context.destroy();
        return;
      }
      this.mapContextValue = context;

      this.audioService?.stop();
      this.audioService = new RepeaterAudioService(entry);
      this.audioLive = false;

      const restored: boolean = this.restoreMapView(repeaterId, context);
      if (!restored) context.resetView();
      if (this.resolvedProfileValue !== null) {
        this.addOverlays(context, this.resolvedProfileValue);
      }
      if (isRepeaterAudioStreamEnabled()) {
        this.startLiveAudio();
      }
      this.persistMapViewOnIdle(repeaterId, context);
      this.hideLoading();
      this.mountEnabledPlugins(entry);
      this.initializationComplete = true;
      this.updateStatusLabel();

      await infoTask;
    } catch (error) {
      if (generation !== this.generation) return;
      this.hideLoading();
      this.showError(error instanceof Error ? error.message : String(error));
    }
  }

  private reportSetupError(generation: number, error: unknown): void {
    if (generation !== this.generation || !this.isConnected) return;
    this.showError(error instanceof Error ? error.message : String(error));
  }

  private teardownMap(): void {
    this.generation++;
    this.initializationComplete = false;
    resetRepeaterClientEndpointStatuses();
    this.updateStatusLabel();

    if (this.viewportRestoreTimer) {
      window.clearTimeout(this.viewportRestoreTimer);
      this.viewportRestoreTimer = 0;
    }
    this.activeViewportKey = "";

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
  }

  private addOverlays(context: IMapContext, profile: ResolvedRepeaterProfile): void {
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
    const configured = entry.pluginDefaults?.[definition.id];
    return isRepeaterPluginEnabled(definition, typeof configured === "boolean" ? configured : undefined);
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
    this.updateTimelineHeight();
  }

  private unmountPlugin(pluginId: string): void {
    const mounted: MountedPlugin | undefined = this.mountedPlugins.get(pluginId);
    if (!mounted) return;

    mounted.element.detachPlugin();
    mounted.element.remove();
    this.mountedPlugins.delete(pluginId);
    this.updateTimelineHeight();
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

    const applyLayout = (target: HTMLElement, toggleVisibilityClass: boolean): void => {
      target.style.setProperty("--repeater-timeline-height", timelineHeight);
      target.style.setProperty("--repeater-site-info-width", siteInfoWidth);
      target.style.setProperty("--repeater-timeline-audio-inset", timelineAudioInset);
      target.style.setProperty("--repeater-timeline-audio-right", timelineAudioRight);
      target.style.setProperty("--repeater-audio-levels-side-width", audioSideWidth);
      if (toggleVisibilityClass) target.classList.toggle("timeline-visible", timelineVisible);
    };

    applyLayout(this, false);
    for (const [pluginId, mounted] of this.mountedPlugins) {
      applyLayout(mounted.element, true);
      if (pluginId === "audioLevelsLayerProvider") {
        mounted.element.classList.toggle("audio-side", landscapeAudio);
      }
    }

    requestAnimationFrame((): void => {
      this.mapContextValue?.resize();
    });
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
      statusMessageElement.textContent = "";
      statusServicesElement.replaceChildren();
      statusServicesElement.classList.add("hidden");
      statusElement.classList.add("hidden");
      statusElement.classList.remove("updating", "offline");
      return;
    }

    const repeaterId: string | null = this.repeaterId;
    const offlineServices: RepeaterServiceKey[] = repeaterId === null ? [] : getRepeaterOfflineServices(repeaterId);
    const updating: boolean = ServiceWorkerIsUpdating();
    let message: string = "";
    let servicesToShow: RepeaterServiceKey[] = [];

    if (updating) {
      message = translateRepeater("status.updatingApplication", "Updating application..");
    } else if (offlineServices.length > 0) {
      message = translateRepeater("status.servicesOffline", "Some services are currently offline");
      servicesToShow = offlineServices;
    }

    statusMessageElement.textContent = message;
    if (servicesToShow.length === 0) {
      statusServicesElement.replaceChildren();
    } else {
      const nodes: Array<Node> = [document.createTextNode("[")];
      for (let index: number = 0; index < servicesToShow.length; index++) {
        const service: RepeaterServiceKey = servicesToShow[index];
        if (index > 0) nodes.push(document.createTextNode(", "));
        const label: string = translateRepeater("status.service." + service, service);
        const title: string = translateRepeater(
          "status.service." + service + ".title",
          statusServiceTitleFallbacks[service]);
        nodes.push(h("span", { title: title }, label));
      }
      nodes.push(document.createTextNode("]"));
      statusServicesElement.replaceChildren(...nodes);
    }
    statusServicesElement.classList.toggle("hidden", servicesToShow.length === 0);
    statusElement.classList.toggle("hidden", message.length === 0);
    statusElement.classList.toggle("updating", updating);
    statusElement.classList.toggle("offline", !updating && message.length > 0);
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
    context.resetView();
    this.persistMapView(context.getMapTypeId());
  };

  private onFullscreenToggle = (): void => {
    const element: any = document.documentElement;
    if (!document.fullscreenElement) {
      void element.requestFullscreen?.().catch((): void => undefined);
    } else {
      void document.exitFullscreen?.().catch((): void => undefined);
    }
  };

  private getViewportKey(): string {
    return Math.round(window.innerWidth) + "x" + Math.round(window.innerHeight);
  }

  private readMapViewStore(repeaterId: string): PersistedMapViewStore {
    const empty: PersistedMapViewStore = {
      version: MapViewStoreVersion,
      mapType: "terrain",
      views: []
    };

    try {
      const raw: string | null = window.localStorage.getItem(MapViewStoragePrefix + repeaterId);
      if (!raw) return empty;

      const parsed: any = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return empty;

      if (Array.isArray(parsed.views)) {
        const views: PersistedMapView[] = [];
        for (const item of parsed.views) {
          if (!item || typeof item !== "object") continue;
          if (typeof item.key !== "string" || item.key.length === 0) continue;
          if (typeof item.lat !== "number" || !Number.isFinite(item.lat)) continue;
          if (typeof item.lon !== "number" || !Number.isFinite(item.lon)) continue;
          if (typeof item.zoom !== "number" || !Number.isFinite(item.zoom)) continue;
          views.push({
            key: item.key,
            lat: item.lat,
            lon: item.lon,
            zoom: item.zoom,
            lastUsed: typeof item.lastUsed === "number" && Number.isFinite(item.lastUsed)
              ? item.lastUsed
              : 0
          });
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
      window.localStorage.setItem(MapViewStoragePrefix + repeaterId, JSON.stringify(store));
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

  private scheduleViewportMapRestore(): void {
    if (this.viewportRestoreTimer) {
      window.clearTimeout(this.viewportRestoreTimer);
      this.viewportRestoreTimer = 0;
    }

    this.viewportRestoreTimer = window.setTimeout((): void => {
      this.viewportRestoreTimer = 0;
      this.applyViewportMapView();
    }, ViewportRestoreDelayMilliseconds);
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

  private persistMapViewOnIdle(repeaterId: string, context: IMapContext): void {
    context.onMapEvent("idle", (): void => {
      if (this.repeaterId !== repeaterId || this.mapContextValue !== context) return;

      const key: string = this.getViewportKey();
      if (key !== this.activeViewportKey) return;

      const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);
      store.mapType = context.getMapTypeId();
      this.upsertMapViewEntry(store, key, context);
      this.pruneMapViewStore(store);
      this.writeMapViewStore(repeaterId, store);

      window.dispatchEvent(new CustomEvent("repeater-map-type-changed", { detail: { mapType: context.getMapTypeId() } }));
    });
  }

  private persistMapView(mapType: string): void {
    const repeaterId: string | null = this.repeaterId;
    const context: IMapContext | null = this.mapContextValue;
    if (!repeaterId || !context) return;

    const store: PersistedMapViewStore = this.readMapViewStore(repeaterId);
    store.mapType = mapType;
    const key: string = this.getViewportKey();
    if (key === this.activeViewportKey) {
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
