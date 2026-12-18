import { h } from "../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { GoogleMapContext } from "./GoogleMapContext.js";
import { loadGoogleMapsApi } from "./GoogleMapsLoader.js";
import { getRepeaterLayoutOrientation, isRepeaterMobileStandalone } from "./RepeaterPlatform.js";
import type { RepeaterLayoutOrientation } from "./RepeaterPlatform.js";
import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import { RepeaterAudioService } from "./RepeaterAudioService.js";
import {
  isRepeaterPluginEnabled,
  RepeaterMapPlugins,
  setRepeaterPluginEnabled
} from "./RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginDefinition } from "./RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginComponentBase, RepeaterMapPluginContext } from "./RepeaterMapPlugin.js";
import type { IMapContext, IMapImageOverlay } from "./shared/RepeaterMapContext.js";
import type {
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterProfile
} from "./shared/RepeaterModels.js";
import { getApplicationRoot, RepeaterProfileService } from "./shared/RepeaterProfileService.js";
import type { ResolvedRepeaterProfile } from "./shared/RepeaterProfileService.js";
import { loadRepeaterImageManifest } from "./shared/RepeaterImageManifest.js";
import {
  isRepeaterAudioStreamEnabled,
  RepeaterAudioStreamToggleEventName
} from "./RepeaterAudioStream.js";

interface MountedPlugin {
  definition: RepeaterMapPluginDefinition;
  element: RepeaterMapPluginComponentBase;
}

interface PersistedMapView {
  lat: number;
  lon: number;
  zoom: number;
  mapType: string;
}

const CountryHighlightKmlPath: string = "assets/data/nederland013.kml";

const mapViewStyles: string = `
:host {
    display: block;
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: var(--repeater-color-map-background);
}

.map {
    position: absolute;
    left: var(--repeater-site-info-width, 0em);
    top: 0;
    right: 0;
    bottom: var(--repeater-timeline-height, 0em);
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
    border: 2px solid var(--repeater-color-map-error-border);
    border-radius: 4px;
    color: var(--repeater-color-map-error-text);
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}

.map-fullscreen-button {
    position: absolute;
    top: 0.6em;
    right: 5.8em;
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

.map-fullscreen-button:hover {
    background-color: var(--repeater-color-button-hover-bg);
}

.map-fullscreen-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}
`;

export class RepeaterMapView extends RepeaterSignalComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [mapViewStyles];
  }

  private mapElement: HTMLElement | null = null;
  private pluginLayer: HTMLElement | null = null;
  private loadingElement: HTMLElement | null = null;
  private fullscreenImage: HTMLImageElement | null = null;
  private audioService: RepeaterAudioService | null = null;
  private audioLive: boolean = false;

  private mapContextValue: IMapContext | null = null;
  private googleMapContext: GoogleMapContext | null = null;
  private pluginContextValue: RepeaterMapPluginContext | null = null;
  private readonly mountedPlugins: Map<string, MountedPlugin> = new Map<string, MountedPlugin>();
  private readonly imageOverlays: IMapImageOverlay[] = [];
  private generation: number = 0;
  private layoutOrientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();

  protected onConnected(): void {
    super.onConnected();
    window.addEventListener("repeater-plugin-toggle", this.onPluginToggle);
    window.addEventListener("repeater-map-type-change", this.onMapTypeChange);
    window.addEventListener(RepeaterAudioStreamToggleEventName, this.onAudioStreamToggle);
    window.addEventListener("repeater-highlight-country-toggle", this.onHighlightCountryToggle);
    window.addEventListener("repeater-fullscreen-toggle", this.onFullscreenToggle);
    window.addEventListener("repeater-theme-changed", this.onThemeChanged);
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
    const pluginLayer: HTMLElement = h("div", { className: "plugin-layer" });
    const loadingElement: HTMLElement = h("div", {
      className: "map-loading",
      role: "status",
      "aria-label": "Loading map"
    }, "⌛︎");
    const fullscreenImage: HTMLImageElement = h("img", { alt: "" }) as HTMLImageElement;
    const fullscreenButton: HTMLElement = h("button", {
      type: "button",
      className: "map-fullscreen-button",
      title: "Toggle fullscreen",
      onClick: (): void => this.onFullscreenToggle()
    }, fullscreenImage);
    if (isRepeaterMobileStandalone()) {
      fullscreenButton.style.display = "none";
    }

    this.mapElement = mapElement;
    this.pluginLayer = pluginLayer;
    this.loadingElement = loadingElement;
    this.fullscreenImage = fullscreenImage;

    this.Shadow.replaceChildren(mapElement, pluginLayer, loadingElement, fullscreenButton);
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

    this.showLoading();
    const generation: number = ++this.generation;

    try {
      const repeaters: RepeaterConfigEntry[] = await this.getSupportedRepeaters();
      const entry: RepeaterConfigEntry | undefined = repeaters.find((candidate: RepeaterConfigEntry): boolean =>
        candidate.id === repeaterId);

      if (!entry) throw new Error("Unknown repeater '" + repeaterId + "'");

      const apiKey: string = entry.googleMapsApiKey ?? "<replacewithyourapikey>";
      const profilePromise: Promise<RepeaterProfile> = this.requestRepeaterProfile(repeaterId);
      const infoPromise: Promise<RepeaterInfoResponse> = this.requestRepeaterInfo(repeaterId);
      const googlePromise: Promise<any> = loadGoogleMapsApi(apiKey);
      const manifestPromise = loadRepeaterImageManifest(getApplicationRoot());

      await manifestPromise;
      const [profile, info, google] = await Promise.all([profilePromise, infoPromise, googlePromise]);
      if (generation !== this.generation || !this.isConnected || !this.mapElement) return;

      const resolvedProfile: ResolvedRepeaterProfile = await RepeaterProfileService.resolve(entry, profile, info);

      if (generation !== this.generation || !this.isConnected || !this.mapElement) return;

      if (this.fullscreenImage) {
        this.fullscreenImage.src = resolvedProfile.images.resolveRootImage("fullscreen.png", false);
      }

      let highlightCountry: boolean = true;
      try {
        highlightCountry = window.localStorage.getItem("repeaters.mapnl") !== "false";
      } catch (error) {
        highlightCountry = true;
      }
      const kmlUrl: string = new URL(CountryHighlightKmlPath, new URL(".", document.baseURI).href).href;
      const context: GoogleMapContext = new GoogleMapContext(google, this.mapElement, kmlUrl, highlightCountry);
      this.mapContextValue = context;
      this.googleMapContext = context;
      this.pluginContextValue = {
        map: context,
        entry: entry,
        profile: resolvedProfile,
        info: info
      };

      this.audioService?.stop();
      this.audioService = new RepeaterAudioService(entry);
      this.audioLive = false;

      this.restoreMapView(repeaterId, context);
      this.addOverlays(context, resolvedProfile);
      this.mountEnabledPlugins(entry);
      if (isRepeaterAudioStreamEnabled()) {
        this.startLiveAudio();
      }
      this.persistMapViewOnIdle(repeaterId, context);
      this.hideLoading();
    } catch (error) {
      if (generation !== this.generation) return;
      this.hideLoading();
      this.showError(error instanceof Error ? error.message : String(error));
    }
  }

  private teardownMap(): void {
    this.generation++;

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

    this.mapContextValue = null;
    this.googleMapContext = null;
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
        mapTypes: mapTypes
      }));
    }
  }

  private isPluginEnabled(entry: RepeaterConfigEntry, definition: RepeaterMapPluginDefinition): boolean {
    const configured = entry.pluginDefaults?.[definition.id];
    return isRepeaterPluginEnabled(definition, typeof configured === "boolean" ? configured : undefined);
  }

  private mountEnabledPlugins(entry: RepeaterConfigEntry): void {
    const barsDefinition = RepeaterMapPlugins.find((definition) => definition.id === "barsRxStatusPresenter");
    const circlesDefinition = RepeaterMapPlugins.find((definition) => definition.id === "circlesRxStatusPresenter");
    if (barsDefinition && circlesDefinition &&
        this.isPluginEnabled(entry, barsDefinition) &&
        this.isPluginEnabled(entry, circlesDefinition)) {
      setRepeaterPluginEnabled(barsDefinition, false);
    }

    for (const definition of RepeaterMapPlugins) {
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
    if (this.mountedPlugins.has(definition.id) || !this.pluginLayer || !this.pluginContextValue) return;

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
    const siteInfoWidth: string = siteInfoVisible ? "22em" : "0em";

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
      this.googleMapContext?.resize();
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
    this.googleMapContext?.setHighlightCountry(enabled);
  };

  private onThemeChanged = (): void => {
    this.googleMapContext?.refreshTheme();
  };

  private onWindowResize = (): void => {
    const orientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
    if (orientation !== this.layoutOrientation) {
      this.layoutOrientation = orientation;
      this.updateOrientationPlugins();
    }
    this.updateTimelineHeight();
  };

  private onFullscreenToggle = (): void => {
    const element: any = document.documentElement;
    if (!document.fullscreenElement) {
      void element.requestFullscreen?.().catch((): void => undefined);
    } else {
      void document.exitFullscreen?.().catch((): void => undefined);
    }
  };

  private restoreMapView(repeaterId: string, context: IMapContext): void {
    try {
      const raw: string | null = window.localStorage.getItem("repeaters.mapView." + repeaterId);
      if (!raw) return;

      const saved = JSON.parse(raw) as PersistedMapView;

      if (Number.isFinite(saved.lat) && Number.isFinite(saved.lon)) {
        context.setCenter(saved.lat, saved.lon);
      }

      if (Number.isFinite(saved.zoom)) {
        context.setZoom(saved.zoom);
      }

      if (saved.mapType) {
        context.setMapTypeId(saved.mapType);
      }
    } catch (error) {
      // ignore invalid stored settings
    }
  }

  private persistMapViewOnIdle(repeaterId: string, context: IMapContext): void {
    context.onMapEvent("idle", (): void => {
      if (this.repeaterId !== repeaterId) return;

      const center = context.getCenter();
      const payload: PersistedMapView = {
        lat: center.lat,
        lon: center.lon,
        zoom: context.getZoom(),
        mapType: context.getMapTypeId()
      };

      try {
        window.localStorage.setItem("repeaters.mapView." + repeaterId, JSON.stringify(payload));
      } catch (error) {
        // storage may be unavailable
      }

      window.dispatchEvent(new CustomEvent("repeater-map-type-changed", { detail: { mapType: context.getMapTypeId() } }));
    });
  }

  private persistMapView(mapType: string): void {
    const repeaterId: string | null = this.repeaterId;
    const context: IMapContext | null = this.mapContextValue;
    if (!repeaterId || !context) return;

    const center = context.getCenter();

    try {
      window.localStorage.setItem("repeaters.mapView." + repeaterId, JSON.stringify({
        lat: center.lat,
        lon: center.lon,
        zoom: context.getZoom(),
        mapType: mapType
      } as PersistedMapView));
    } catch (error) {
      // storage may be unavailable
    }
  }

  private showError(message: string): void {
    if (!this.pluginLayer) return;

    const errorElement: HTMLElement = h("div", { className: "map-error" }, message);
    this.pluginLayer.appendChild(errorElement);
  }
}

customElements.define("repeater-map-view", RepeaterMapView);
