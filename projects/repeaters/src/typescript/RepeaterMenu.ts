import { h } from "../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import type { RepeaterConfigEntry } from "./shared/RepeaterModels.js";
import { loadRepeaterImageManifest, RepeaterImageResolver } from "./shared/RepeaterImageManifest.js";
import { PluginEnablementService } from "./PluginEnablementService.js";
import { getRepeaterLayoutOrientation } from "./RepeaterPlatform.js";
import type { RepeaterLayoutOrientation } from "./RepeaterPlatform.js";
import {
  isRepeaterPluginEnabled,
  RepeaterMapPlugins,
  setRepeaterPluginEnabled
} from "./RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginDefinition } from "./RepeaterMapPluginRegistry.js";
import {
  getRepeaterLanguage,
  getRepeaterLanguages,
  setRepeaterLanguage,
  translateRepeater
} from "./RepeaterTranslations.js";
import { getApplicationRoot } from "./shared/RepeaterApplicationRoot.js";
import { RepeaterEmptyPixelDataUri } from "./shared/RepeaterPlaceholder.js";
import {
  getEffectiveRepeaterCallsign,
  Pj2NosBrandingChangedEventName
} from "./shared/pj2nosHelper.js";
import { repeaterMenuStyles } from "./RepeaterStyles.js";
import { RepeaterHistoryStateEventName } from "./shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "./shared/HistoryReplay.js";
import { getRepeaterTheme, RepeaterThemeEventName, RepeaterThemes, setRepeaterTheme } from "./RepeaterTheme.js";
import type { RepeaterThemeDefinition } from "./RepeaterTheme.js";
import { RepeaterPluginSettingChangedEventName } from "./RepeaterMapPlugin.js";
import { RepeaterMapViewStoragePrefix } from "./RepeaterMapView.js";
import { getRepeaterMapProviderCapabilities } from "./MapProviders.js";
import {
    isRepeaterAudioStreamEnabled,
    RepeaterAudioStreamChangedEventName,
    setRepeaterAudioStreamEnabled
} from "./RepeaterAudioStream.js";

interface HeaderMenuItem {
  id: string;
  title: string;
  icon: string;
  checkbox: boolean;
  checked: boolean;
  radio: boolean;
  onClick: () => void;
}

interface HeaderMenu {
  id: string;
  icon: string;
  items: HeaderMenuItem[];
}

const headerIcons: ReadonlyArray<string> = [
  "repeater", "locationwhite", "viewwhite", "layerswhite", "utilitieswhite", "7x",
  "audiostream", "nos", "utr", "mountain", "satellite", "roadmap", "hybridmap",
  "bars", "circles", "measure", "magnify", "stationinfo", "multilat",
  "stationsOnMap", "hamnet", "theme", "clock", "txcircles", "vulevels", "fullscreen", "mapnl",
  "checkedroundwhite", "uncheckedroundwhite", "radiocheckedroundwhite", "en", "nl", "de"
];

export class RepeaterMenu extends RepeaterSignalComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [repeaterMenuStyles];
  }

  private repeatersValue: RepeaterConfigEntry[] = [];
  private activeRepeaterIdValue: string | null = null;
  private iconUrls: Record<string, string> = {};
  private openMenuId: string | null = null;
  private renderedMenuId: string | null = null;
  private audioStreamEnabled: boolean = false;
  private highlightCountry: boolean = true;
  private mapTypeValue: string = "terrain";
  private pluginEnabled: Map<string, boolean> = new Map<string, boolean>();
  private iconsLoaded: boolean = false;
  private recordingActive: boolean = false;
  private mapTypesSupported: boolean = true;
  private layoutOrientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();

  protected get CanRender(): boolean {
    return this.iconsLoaded;
  }

  public set repeaters(value: RepeaterConfigEntry[]) {
    this.repeatersValue = value;
    this.requestRender();
  }

  public get repeaters(): RepeaterConfigEntry[] {
    return this.repeatersValue;
  }

  public set activeRepeaterId(value: string | null) {
    if (value !== this.activeRepeaterIdValue) {
      this.recordingActive = false;
    }
    this.activeRepeaterIdValue = value;
    if (value) {
      this.mapTypeValue = this.readSavedMapType(value);
    }
    this.requestRender();
  }

  protected onConnected(): void {
    super.onConnected();
    try {
      this.highlightCountry = window.localStorage.getItem("repeaters.mapnl") !== "false";
    } catch (error) {
      this.highlightCountry = true;
    }
    void this.loadIcons();
    window.addEventListener("repeater-map-type-changed", this.onMapTypeChanged);
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    window.addEventListener(RepeaterAudioStreamChangedEventName, this.onAudioStreamChanged);
    window.addEventListener(RepeaterThemeEventName, this.onThemeChanged);
    window.addEventListener("resize", this.onWindowResize);
    window.addEventListener("orientationchange", this.onWindowResize);
    window.addEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.addEventListener("repeater-plugin-toggle", this.onPluginToggle);
    window.addEventListener(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    window.addEventListener("pointerdown", this.onWindowPointerDown, true);
    this.audioStreamEnabled = isRepeaterAudioStreamEnabled();
    if (this.repeatersValue.length === 0) {
      void this.getSupportedRepeaters().then((entries: RepeaterConfigEntry[]): void => {
        this.repeatersValue = entries;
        this.requestRender();
      }).catch((): void => undefined);
    }
    void this.getMapProvider().then((providerId): void => {
      this.mapTypesSupported = getRepeaterMapProviderCapabilities(providerId).supportsMapTypes;
      this.requestRender();
    }).catch((): void => undefined);
  }

  protected onDisconnected(): void {
    super.onDisconnected();
    window.removeEventListener("repeater-map-type-changed", this.onMapTypeChanged);
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);
    window.removeEventListener(RepeaterAudioStreamChangedEventName, this.onAudioStreamChanged);
    window.removeEventListener(RepeaterThemeEventName, this.onThemeChanged);
    window.removeEventListener("resize", this.onWindowResize);
    window.removeEventListener("orientationchange", this.onWindowResize);
    window.removeEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.removeEventListener("repeater-plugin-toggle", this.onPluginToggle);
    window.removeEventListener(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    window.removeEventListener("pointerdown", this.onWindowPointerDown, true);
  }

  private onWindowPointerDown = (event: Event): void => {
    if (this.openMenuId === null) return;
    if (event.composedPath().includes(this)) return;
    this.closeOpenMenu();
  };

  private closeOpenMenu(): void {
    if (this.openMenuId === null) return;
    this.openMenuId = null;
    this.requestRender();
  }

  private onPluginToggle = (): void => {
    this.pluginEnabled.clear();
  };

  private onPj2NosBrandingChanged = (): void => {
    this.requestRender();
  };

  private onHistoryState = (event: Event): void => {
    const detail: RepeaterHistoryStateDetail = (event as CustomEvent<RepeaterHistoryStateDetail>).detail;
    if (!detail || detail.repeaterId !== this.activeRepeaterIdValue) return;
    if (detail.active === this.recordingActive) return;
    this.recordingActive = detail.active;
    this.requestRender();
  };

  private onWindowResize = (): void => {
    const orientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
    if (orientation === this.layoutOrientation) return;
    this.layoutOrientation = orientation;
    this.pluginEnabled.clear();
    this.requestRender();
  };

  private onAudioStreamChanged = (event: Event): void => {
    this.audioStreamEnabled = Boolean((event as CustomEvent).detail?.enabled);
    this.requestRender();
  };

  private onThemeChanged = (): void => {
    this.requestRender();
  };

  private onMapTypeChanged = (event: Event): void => {
    const mapType: string | undefined = (event as CustomEvent).detail?.mapType;
    if (mapType) {
      this.mapTypeValue = mapType;
    }
  };

  private onLanguageChanged = (): void => {
    this.requestRender();
  };

  private async loadIcons(): Promise<void> {
    try {
      const applicationRoot: string = getApplicationRoot();
      const manifest = await loadRepeaterImageManifest(applicationRoot);
      const resolver = new RepeaterImageResolver(applicationRoot, manifest);
      const urls: Record<string, string> = {};

      for (const icon of headerIcons) {
        urls[icon] = resolver.resolveRootImage(icon + ".png", false);
      }

      this.iconUrls = urls;
      this.iconsLoaded = true;
      this.requestRender();
    } catch (error) {
      this.iconsLoaded = true;
      this.requestRender();
    }
  }

  private iconUrl(name: string): string {
    return this.iconUrls[name] ?? RepeaterEmptyPixelDataUri;
  }

  private readSavedMapType(repeaterId: string): string {
    try {
      const raw: string | null = window.localStorage.getItem(RepeaterMapViewStoragePrefix + repeaterId);
      if (!raw) return "terrain";
      const parsed = JSON.parse(raw);
      return typeof parsed?.mapType === "string" ? parsed.mapType : "terrain";
    } catch (error) {
      return "terrain";
    }
  }

  private isPluginEnabled(pluginId: string, defaultEnabled: boolean): boolean {
    let value = this.pluginEnabled.get(pluginId);
    if (value === undefined) {
      value = PluginEnablementService.isEnabled(pluginId, defaultEnabled);
      this.pluginEnabled.set(pluginId, value);
    }
    return value;
  }

  private isDefinitionEnabled(definition: RepeaterMapPluginDefinition): boolean {
    let value = this.pluginEnabled.get(definition.id);
    if (value === undefined) {
      value = isRepeaterPluginEnabled(definition);
      this.pluginEnabled.set(definition.id, value);
    }
    return value;
  }

  private buildMenus(): HeaderMenu[] {
    this.ensureRepresentationExclusivity();

    const activeId: string | null = this.activeRepeaterIdValue;
    const activeEntry: RepeaterConfigEntry | undefined = this.repeatersValue.find(
      (entry: RepeaterConfigEntry): boolean => entry.id === activeId);
    const timelineEnabled: boolean = this.isTimelineEnabled(activeEntry);
    const repeaterItems: HeaderMenuItem[] = this.buildRepeaterItems(activeId, timelineEnabled);
    const layerItems: HeaderMenuItem[] = this.buildLayerItems();
    const searchItems: HeaderMenuItem[] = this.createPluginItems(
      (id: string): boolean => id === "searchLayerProvider")
      .map((item: HeaderMenuItem): HeaderMenuItem => ({ ...item, checkbox: false }));

    const menus: HeaderMenu[] = [
      { id: "repeaterMenu", icon: "repeater", items: repeaterItems }
    ];

    if (this.mapTypesSupported) {
      menus.push({ id: "mapTypeMenu", icon: "locationwhite", items: this.buildMapTypeItems() });
    }

    menus.push(
      {
        id: "representationsMenu",
        icon: "viewwhite",
        items: this.createPluginItems(
          (id: string): boolean => id.includes("RxStatusPresenter"),
          true,
          ["barsRxStatusPresenter", "circlesRxStatusPresenter"])
      },
      {
        id: "layersMenu",
        icon: "layerswhite",
        items: layerItems
      },
      {
        id: "settingsMenu",
        icon: "utilitieswhite",
        items: this.buildSettingsMenuItems(searchItems)
      }
    );

    return menus;
  }

  private ensureRepresentationExclusivity(): void {
    const barsDefinition: RepeaterMapPluginDefinition | undefined = RepeaterMapPlugins.find(
      (definition: RepeaterMapPluginDefinition): boolean => definition.id === "barsRxStatusPresenter");
    const circlesDefinition: RepeaterMapPluginDefinition | undefined = RepeaterMapPlugins.find(
      (definition: RepeaterMapPluginDefinition): boolean => definition.id === "circlesRxStatusPresenter");
    if (barsDefinition && circlesDefinition &&
        this.isDefinitionEnabled(barsDefinition) &&
        this.isDefinitionEnabled(circlesDefinition)) {
      this.pluginEnabled.set(circlesDefinition.id, false);
      setRepeaterPluginEnabled(circlesDefinition, false);
    }
  }

  private isTimelineEnabled(activeEntry: RepeaterConfigEntry | undefined): boolean {
    const timelineDefinition: RepeaterMapPluginDefinition | undefined = RepeaterMapPlugins.find(
      (definition: RepeaterMapPluginDefinition): boolean => definition.id === "timelineLayerProvider");
    const configuredTimeline: unknown = activeEntry?.pluginDefaults?.["timelineLayerProvider"];
    return timelineDefinition !== undefined &&
      isRepeaterPluginEnabled(
        timelineDefinition,
        typeof configuredTimeline === "boolean" ? configuredTimeline : undefined);
  }

  private buildRepeaterItems(activeId: string | null, timelineEnabled: boolean): HeaderMenuItem[] {
    const repeaterItems: HeaderMenuItem[] = this.repeatersValue.map((entry: RepeaterConfigEntry): HeaderMenuItem => ({
      id: entry.id,
      title: getEffectiveRepeaterCallsign(entry.id, entry.callsign.toUpperCase()),
      icon: entry.id === "pi2nos" ? "nos" : "utr",
      checkbox: true,
      checked: entry.id === activeId,
      radio: false,
      onClick: (): void => {
        this.dispatchEvent(new CustomEvent("repeater-selected", {
          detail: { repeaterId: entry.id },
          bubbles: true,
          composed: true
        }));
      }
    }));

    if (!timelineEnabled) {
      repeaterItems.push({
        id: "audiostream",
        title: translateRepeater("audiostream", "Audiostream"),
        icon: "audiostream",
        checkbox: true,
        checked: this.audioStreamEnabled,
        radio: false,
        onClick: (): void => {
          setRepeaterAudioStreamEnabled(!this.audioStreamEnabled);
        }
      });
    }

    return repeaterItems;
  }

  private buildMapTypeItems(): HeaderMenuItem[] {
    return [
      { id: "terrain", icon: "mountain" },
      { id: "satellite", icon: "satellite" },
      { id: "roadmap", icon: "roadmap" },
      { id: "hybrid", icon: "hybridmap" }
    ].map((entry: { id: string; icon: string }): HeaderMenuItem => ({
      id: entry.id,
      title: translateRepeater("mapType." + entry.id, entry.id),
      icon: entry.icon,
      checkbox: true,
      checked: this.mapTypeValue === entry.id,
      radio: true,
      onClick: (): void => {
        this.mapTypeValue = entry.id;
        window.dispatchEvent(new CustomEvent("repeater-map-type-change", {
          detail: { mapType: entry.id }
        }));
      }
    }));
  }

  private createPluginItems(
    predicate: (id: string) => boolean,
    radio: boolean = false,
    exclusiveIds: ReadonlyArray<string> = []
  ): HeaderMenuItem[] {
    return RepeaterMapPlugins.filter((definition) => predicate(definition.id)).map((definition): HeaderMenuItem => ({
      id: definition.id,
      title: translateRepeater("plugins." + definition.id, definition.title),
      icon: definition.icon.replace(/\.png$/i, ""),
      checkbox: true,
      checked: this.isDefinitionEnabled(definition),
      radio: radio,
      onClick: (): void => {
        const currentlyEnabled: boolean = this.isDefinitionEnabled(definition);
        if (radio && currentlyEnabled) return;

        if (radio) {
          for (const otherId of exclusiveIds) {
            if (otherId === definition.id) continue;
            const otherDefinition = RepeaterMapPlugins.find((candidate) => candidate.id === otherId);
            if (!otherDefinition || !this.isDefinitionEnabled(otherDefinition)) continue;
            this.pluginEnabled.set(otherId, false);
            setRepeaterPluginEnabled(otherDefinition, false);
            window.dispatchEvent(new CustomEvent("repeater-plugin-toggle", {
              detail: { pluginId: otherId, enabled: false }
            }));
          }
        }

        const nextValue: boolean = radio ? true : !currentlyEnabled;
        this.pluginEnabled.set(definition.id, nextValue);
        setRepeaterPluginEnabled(definition, nextValue);
        window.dispatchEvent(new CustomEvent("repeater-plugin-toggle", {
          detail: { pluginId: definition.id, enabled: nextValue }
        }));
      }
    }));
  }

  private buildLayerItems(): HeaderMenuItem[] {
    const layerItems: HeaderMenuItem[] = this.createPluginItems((id: string): boolean =>
      !id.includes("RxStatusPresenter") && id !== "measureLayerProvider" && id !== "searchLayerProvider");
    this.insertAfter(layerItems, "stationsLayerProvider", this.createStationsShowOnlyTracksItem());
    this.insertAfter(layerItems, "hamnetLayerProvider", this.createHamnetShowAllItem());
    this.insertAfter(layerItems, "hamnetShowAll", this.createHamnetShowInfoPanelItem());
    return layerItems;
  }

  private insertAfter(items: HeaderMenuItem[], id: string, item: HeaderMenuItem): void {
    const index: number = items.findIndex((candidate: HeaderMenuItem): boolean => candidate.id === id);
    if (index >= 0) items.splice(index + 1, 0, item);
  }

  private createStationsShowOnlyTracksItem(): HeaderMenuItem {
    const orientation: RepeaterLayoutOrientation = getRepeaterLayoutOrientation();
    const isShowOnlyTracks = (): boolean => PluginEnablementService.getSettingForOrientation<boolean>(
      "stationsLayerProvider", "showOnlyTracks", orientation, false) === true;
    return {
      id: "stationsShowOnlyTracks",
      title: translateRepeater("plugins.stationsLayerProvider.showOnlyTracks", "Tracks and QRV only"),
      icon: "stationsOnMap",
      checkbox: true,
      checked: isShowOnlyTracks(),
      radio: false,
      onClick: (): void => {
        const nextValue: boolean = !isShowOnlyTracks();
        PluginEnablementService.setSettingForOrientation(
          "stationsLayerProvider", "showOnlyTracks", orientation, nextValue);
        window.dispatchEvent(new CustomEvent(RepeaterPluginSettingChangedEventName, {
          detail: { pluginId: "stationsLayerProvider", key: "showOnlyTracks", value: nextValue }
        }));
      }
    };
  }

  private createHamnetShowAllItem(): HeaderMenuItem {
    const isShowAll = (): boolean => PluginEnablementService.getSetting<boolean>(
      "hamnetLayerProvider", "showAll", false) === true;
    return {
      id: "hamnetShowAll",
      title: translateRepeater("plugins.hamnetLayerProvider.showAll", "All HAMNET sites and links"),
      icon: "hamnet",
      checkbox: true,
      checked: isShowAll(),
      radio: false,
      onClick: (): void => {
        const nextValue: boolean = !isShowAll();
        PluginEnablementService.setSetting("hamnetLayerProvider", "showAll", nextValue);
        window.dispatchEvent(new CustomEvent(RepeaterPluginSettingChangedEventName, {
          detail: { pluginId: "hamnetLayerProvider", key: "showAll", value: nextValue }
        }));
      }
    };
  }

  private createHamnetShowInfoPanelItem(): HeaderMenuItem {
    const isShowInfoPanel = (): boolean => PluginEnablementService.getSetting<boolean>(
      "hamnetLayerProvider", "showInfoPanel", true) === true;
    return {
      id: "hamnetShowInfoPanel",
      title: translateRepeater("plugins.hamnetLayerProvider.showInfoPanel", "Show info panel"),
      icon: "hamnet",
      checkbox: true,
      checked: isShowInfoPanel(),
      radio: false,
      onClick: (): void => {
        const nextValue: boolean = !isShowInfoPanel();
        PluginEnablementService.setSetting("hamnetLayerProvider", "showInfoPanel", nextValue);
        window.dispatchEvent(new CustomEvent(RepeaterPluginSettingChangedEventName, {
          detail: { pluginId: "hamnetLayerProvider", key: "showInfoPanel", value: nextValue }
        }));
      }
    };
  }

  private buildSettingsMenuItems(searchItems: HeaderMenuItem[]): HeaderMenuItem[] {
    return [
      {
        id: "doMeasure",
        title: translateRepeater("measureAction", "Measure distances"),
        icon: "measure",
        checkbox: false,
        checked: false,
        radio: false,
        onClick: (): void => {
          window.dispatchEvent(new CustomEvent("repeater-measure-toggle"));
        }
      },
      ...searchItems,
      {
        id: "fullscreen",
        title: translateRepeater("fullscreen", "Toggle fullscreen"),
        icon: "fullscreen",
        checkbox: false,
        checked: false,
        radio: false,
        onClick: (): void => {
          window.dispatchEvent(new CustomEvent("repeater-fullscreen-toggle"));
        }
      },
      {
        id: "mapnl",
        title: translateRepeater("highlightCountry", "Highlight Country"),
        icon: "mapnl",
        checkbox: true,
        checked: this.highlightCountry,
        radio: false,
        onClick: (): void => {
          this.highlightCountry = !this.highlightCountry;
          try {
            window.localStorage.setItem("repeaters.mapnl", String(this.highlightCountry));
          } catch (error) {
            // storage may be unavailable
          }
          window.dispatchEvent(new CustomEvent("repeater-highlight-country-toggle", {
            detail: { enabled: this.highlightCountry }
          }));
        }
      },
      ...this.buildThemeItems()
    ];
  }

  private buildThemeItems(): HeaderMenuItem[] {
    return RepeaterThemes.map((theme: RepeaterThemeDefinition): HeaderMenuItem => ({
      id: "theme-" + theme.id,
      title: translateRepeater("theme.prefix", "Theme: ") + translateRepeater(theme.labelKey, theme.id),
      icon: theme.icon,
      checkbox: true,
      checked: getRepeaterTheme() === theme.id,
      radio: true,
      onClick: (): void => {
        if (getRepeaterTheme() !== theme.id) {
          setRepeaterTheme(theme.id);
        }
      }
    }));
  }

  protected render(): void {
    const previousMenuId: string | null = this.renderedMenuId;
    const previousScrollTop: number = this.openMenuId !== null && previousMenuId === this.openMenuId
      ? (this.Shadow.querySelector(".menu-scrollbox") as HTMLElement | null)?.scrollTop ?? 0
      : 0;
    const menus: HeaderMenu[] = this.buildMenus();

    const menuButtons: HTMLElement[] = menus.map((menu: HeaderMenu): HTMLElement =>
      h("button", {
        type: "button",
        className: "header-menu-button" + (this.openMenuId === menu.id ? " active" : ""),
        title: menu.id,
        onClick: (event: Event): void => {
          event.stopPropagation();
          this.openMenuId = this.openMenuId === menu.id ? null : menu.id;
          this.requestRender();
        }
      }, h("img", { src: this.iconUrl(menu.icon), alt: "", className: "header-icon" })));

    const activeMenu: HeaderMenu | undefined = menus.find((menu: HeaderMenu): boolean => menu.id === this.openMenuId);
    let dropdown: HTMLElement | null = null;

    if (activeMenu) {
      const rows: HTMLElement[] = activeMenu.items.map((item: HeaderMenuItem): HTMLElement => {
        const checkIcon: string = item.checked
          ? (item.radio ? "radiocheckedroundwhite" : "checkedroundwhite")
          : "uncheckedroundwhite";
        const checkImage: HTMLElement | null = item.checkbox
          ? h("img", {
              src: this.iconUrl(checkIcon),
              alt: "",
              className: "menuitem-check"
            })
          : null;

        return h("button", {
          type: "button",
          className: "menu-item",
          onClick: (): void => {
            item.onClick();
            const keepOpen: boolean = activeMenu.id === "layersMenu" ||
              (activeMenu.id === "settingsMenu" && item.id.startsWith("theme-"));
            if (!keepOpen) {
              this.openMenuId = null;
            }
            this.requestRender();
          }
        },
          h("img", { src: this.iconUrl(item.icon), alt: "", className: "menuitem-icon" }),
          h("span", { className: "menuitem-title" }, item.title),
          checkImage
        );
      });

      dropdown = h("div", { className: "menu-dropdown" }, h("div", { className: "menu-scrollbox" }, ...rows));
    }

    const activeRepeater: RepeaterConfigEntry | undefined = this.repeatersValue.find(
      (entry: RepeaterConfigEntry): boolean => entry.id === this.activeRepeaterIdValue);
    const titleText: string = activeRepeater
      ? getEffectiveRepeaterCallsign(activeRepeater.id, activeRepeater.callsign.toUpperCase()) +
        (this.recordingActive ? " REC" : " LIVE")
      : "";

    const languageButtons: HTMLElement[] = getRepeaterLanguages().map((language: string): HTMLElement =>
      h("button", {
        type: "button",
        className: "language-button" + (language === getRepeaterLanguage() ? " active" : ""),
        title: language.toUpperCase(),
        onClick: (): void => {
          setRepeaterLanguage(language);
        }
      }, h("img", { src: this.iconUrl(language), alt: language.toUpperCase() })));

    const header: HTMLElement = h(
      "div",
      { className: "header", onClick: (): void => this.closeOpenMenu() },
      ...menuButtons,
      h("div", { className: "header-spacer" }),
      h("span", { className: "header-title" }, h("span", { className: "header-title-text" }, titleText)),
      h("div", { className: "language-bar" }, ...languageButtons)
    );

    this.Shadow.replaceChildren(...(dropdown ? [header, dropdown] : [header]));
    this.renderedMenuId = this.openMenuId;
    if (dropdown && previousMenuId === this.openMenuId) {
      const scrollbox: HTMLElement | null = dropdown.querySelector(".menu-scrollbox") as HTMLElement | null;
      if (scrollbox) scrollbox.scrollTop = previousScrollTop;
    }
  }
}

customElements.define("repeater-menu", RepeaterMenu);
