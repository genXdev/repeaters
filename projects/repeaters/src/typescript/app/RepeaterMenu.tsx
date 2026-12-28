import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { classNames } from "../../../../../shared/typescript/AppComponents/classNames.js";
import { RepeaterSignalComponentBase } from "../core/RepeaterSignalComponentBase.js";
import type { RepeaterConfigEntry } from "../shared/RepeaterModels.js";
import { loadRepeaterImageManifest, RepeaterImageResolver } from "../shared/RepeaterImageManifest.js";
import { PluginEnablementService } from "../core/PluginEnablementService.js";
import { getRepeaterLayoutOrientation } from "../shared/RepeaterPlatform.js";
import type { RepeaterLayoutOrientation } from "../shared/RepeaterPlatform.js";
import {
  isRepeaterPluginEnabled,
  RepeaterMapPlugins,
  setRepeaterPluginEnabled
} from "../core/RepeaterMapPluginRegistry.js";
import type { RepeaterMapPluginDefinition } from "../core/RepeaterMapPluginRegistry.js";
import {
  getRepeaterLanguage,
  getRepeaterLanguages,
  setRepeaterLanguage,
  translateRepeater
} from "../shared/RepeaterTranslations.js";
import { getApplicationRoot } from "../shared/RepeaterApplicationRoot.js";
import { RepeaterEmptyPixelDataUri } from "../shared/RepeaterPlaceholder.js";
import { getEffectiveRepeaterCallsign } from "../shared/pj2nosHelper.js";
import { repeaterMenuStyles } from "../theming/RepeaterStyles.js";
import { getRepeaterTheme, RepeaterThemes, setRepeaterTheme } from "../theming/RepeaterTheme.js";
import type { RepeaterThemeDefinition } from "../theming/RepeaterTheme.js";
import { getRepeaterMapProviderCapabilities } from "../maps/MapProviders.js";
import {
    isRepeaterAudioStreamEnabled,
    setRepeaterAudioStreamEnabled
} from "../audio/RepeaterAudioStream.js";
import {
  dispatchRepeaterEvent,
  Pj2NosBrandingChangedEventName,
  RepeaterAudioStreamChangedEventName,
  RepeaterFullscreenToggleEventName,
  RepeaterHighlightCountryToggleEventName,
  RepeaterHistoryStateEventName,
  RepeaterLanguageChangedEventName,
  RepeaterMapTypeChangeEventName,
  RepeaterMapTypeChangedEventName,
  RepeaterMeasureToggleEventName,
  RepeaterPluginSettingChangedEventName,
  RepeaterPluginToggleEventName,
  RepeaterSelectedEventName,
  RepeaterThemeEventName
} from "../shared/RepeaterEvents.js";
import type {
  RepeaterAudioStreamDetail,
  RepeaterHistoryStateDetail,
  RepeaterMapTypeDetail
} from "../shared/RepeaterEvents.js";
import {
  readRepeaterHighlightCountry,
  readRepeaterMapType,
  writeRepeaterHighlightCountry
} from "../maps/RepeaterMapStorage.js";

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

interface PluginSettingItemOptions {
  id: string;
  pluginId: string;
  settingKey: string;
  defaultValue: boolean;
  title: string;
  icon: string;
  orientation?: RepeaterLayoutOrientation;
}

function actionMenuItem(id: string, title: string, icon: string, onClick: () => void): HeaderMenuItem {
  return { id, title, icon, checkbox: false, checked: false, radio: false, onClick };
}

function toggleMenuItem(
  id: string,
  title: string,
  icon: string,
  checked: boolean,
  onClick: () => void,
  radio: boolean = false
): HeaderMenuItem {
  return { id, title, icon, checkbox: true, checked, radio, onClick };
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
      this.mapTypeValue = readRepeaterMapType(value);
    }
    this.requestRender();
  }

  protected onConnected(): void {
    super.onConnected();
    this.highlightCountry = readRepeaterHighlightCountry();
    void this.loadIcons();
    this.listenRepeaterEvent(RepeaterMapTypeChangedEventName, this.onMapTypeChanged);
    this.listenRepeaterEvent(RepeaterLanguageChangedEventName, this.onLanguageChanged);
    this.listenRepeaterEvent(RepeaterAudioStreamChangedEventName, this.onAudioStreamChanged);
    this.listenRepeaterEvent(RepeaterThemeEventName, this.onThemeChanged);
    this.listen("resize", this.onWindowResize);
    this.listen("orientationchange", this.onWindowResize);
    this.listenRepeaterEvent(RepeaterHistoryStateEventName, this.onHistoryState);
    this.listenRepeaterEvent(RepeaterPluginToggleEventName, this.onPluginToggle);
    this.listenRepeaterEvent(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    this.listen("pointerdown", this.onWindowPointerDown, true);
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

  private onHistoryState = (detail: RepeaterHistoryStateDetail): void => {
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

  private onAudioStreamChanged = (detail: RepeaterAudioStreamDetail | undefined): void => {
    this.audioStreamEnabled = Boolean(detail?.enabled);
    this.requestRender();
  };

  private onThemeChanged = (): void => {
    this.requestRender();
  };

  private onMapTypeChanged = (detail: RepeaterMapTypeDetail | undefined): void => {
    const mapType: string | undefined = detail?.mapType;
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
    const configuredTimeline = activeEntry?.pluginDefaults?.["timelineLayerProvider"];
    return timelineDefinition !== undefined &&
      isRepeaterPluginEnabled(
        timelineDefinition,
        typeof configuredTimeline === "boolean" ? configuredTimeline : undefined);
  }

  private buildRepeaterItems(activeId: string | null, timelineEnabled: boolean): HeaderMenuItem[] {
    const repeaterItems: HeaderMenuItem[] = this.repeatersValue.map((entry: RepeaterConfigEntry): HeaderMenuItem =>
      toggleMenuItem(
        entry.id,
        getEffectiveRepeaterCallsign(entry.id, entry.callsign.toUpperCase()),
        entry.id === "pi2nos" ? "nos" : "utr",
        entry.id === activeId,
        (): void => {
          this.dispatchEvent(new CustomEvent(RepeaterSelectedEventName, {
            detail: { repeaterId: entry.id },
            bubbles: true,
            composed: true
          }));
        }
      ));

    if (!timelineEnabled) {
      repeaterItems.push(
        toggleMenuItem(
          "audiostream",
          translateRepeater("audiostream", "Audiostream"),
          "audiostream",
          this.audioStreamEnabled,
          (): void => {
            setRepeaterAudioStreamEnabled(!this.audioStreamEnabled);
          }
        )
      );
    }

    return repeaterItems;
  }

  private buildMapTypeItems(): HeaderMenuItem[] {
    return [
      { id: "terrain", icon: "mountain" },
      { id: "satellite", icon: "satellite" },
      { id: "roadmap", icon: "roadmap" },
      { id: "hybrid", icon: "hybridmap" }
    ].map((entry: { id: string; icon: string }): HeaderMenuItem =>
      toggleMenuItem(
        entry.id,
        translateRepeater("mapType." + entry.id, entry.id),
        entry.icon,
        this.mapTypeValue === entry.id,
        (): void => {
          this.mapTypeValue = entry.id;
          dispatchRepeaterEvent(RepeaterMapTypeChangeEventName, { mapType: entry.id });
        },
        true
      ));
  }

  private createPluginItems(
    predicate: (id: string) => boolean,
    radio: boolean = false,
    exclusiveIds: ReadonlyArray<string> = []
  ): HeaderMenuItem[] {
    return RepeaterMapPlugins.filter((definition) => predicate(definition.id)).map((definition): HeaderMenuItem =>
      toggleMenuItem(
        definition.id,
        translateRepeater("plugins." + definition.id, definition.title),
        definition.icon.replace(/\.png$/i, ""),
        this.isDefinitionEnabled(definition),
        (): void => {
          const currentlyEnabled: boolean = this.isDefinitionEnabled(definition);
          if (radio && currentlyEnabled) return;

          if (radio) {
            for (const otherId of exclusiveIds) {
              if (otherId === definition.id) continue;
              const otherDefinition = RepeaterMapPlugins.find((candidate) => candidate.id === otherId);
              if (!otherDefinition || !this.isDefinitionEnabled(otherDefinition)) continue;
              this.pluginEnabled.set(otherId, false);
              setRepeaterPluginEnabled(otherDefinition, false);
              dispatchRepeaterEvent(RepeaterPluginToggleEventName, { pluginId: otherId, enabled: false });
            }
          }

          const nextValue: boolean = radio ? true : !currentlyEnabled;
          this.pluginEnabled.set(definition.id, nextValue);
          setRepeaterPluginEnabled(definition, nextValue);
          dispatchRepeaterEvent(RepeaterPluginToggleEventName, { pluginId: definition.id, enabled: nextValue });
        },
        radio
      ));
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
    return this.createPluginSettingItem({
      id: "stationsShowOnlyTracks",
      pluginId: "stationsLayerProvider",
      settingKey: "showOnlyTracks",
      defaultValue: false,
      title: translateRepeater("plugins.stationsLayerProvider.showOnlyTracks", "Tracks and QRV only"),
      icon: "stationsOnMap",
      orientation: getRepeaterLayoutOrientation()
    });
  }

  private createHamnetShowAllItem(): HeaderMenuItem {
    return this.createPluginSettingItem({
      id: "hamnetShowAll",
      pluginId: "hamnetLayerProvider",
      settingKey: "showAll",
      defaultValue: false,
      title: translateRepeater("plugins.hamnetLayerProvider.showAll", "All HAMNET sites and links"),
      icon: "hamnet"
    });
  }

  private createHamnetShowInfoPanelItem(): HeaderMenuItem {
    return this.createPluginSettingItem({
      id: "hamnetShowInfoPanel",
      pluginId: "hamnetLayerProvider",
      settingKey: "showInfoPanel",
      defaultValue: true,
      title: translateRepeater("plugins.hamnetLayerProvider.showInfoPanel", "Show info panel"),
      icon: "hamnet"
    });
  }

  private createPluginSettingItem(options: PluginSettingItemOptions): HeaderMenuItem {
    const orientation: RepeaterLayoutOrientation | undefined = options.orientation;
    const isEnabled = (): boolean => orientation !== undefined
      ? PluginEnablementService.getSettingForOrientation<boolean>(
        options.pluginId, options.settingKey, orientation, options.defaultValue) === true
      : PluginEnablementService.getSetting<boolean>(
        options.pluginId, options.settingKey, options.defaultValue) === true;

    return toggleMenuItem(
      options.id,
      options.title,
      options.icon,
      isEnabled(),
      (): void => {
        const nextValue: boolean = !isEnabled();
        if (orientation !== undefined) {
          PluginEnablementService.setSettingForOrientation(
            options.pluginId, options.settingKey, orientation, nextValue);
        } else {
          PluginEnablementService.setSetting(options.pluginId, options.settingKey, nextValue);
        }
        dispatchRepeaterEvent(RepeaterPluginSettingChangedEventName, {
          pluginId: options.pluginId,
          key: options.settingKey,
          value: nextValue
        });
      }
    );
  }

  private buildSettingsMenuItems(searchItems: HeaderMenuItem[]): HeaderMenuItem[] {
    return [
      actionMenuItem(
        "doMeasure",
        translateRepeater("measureAction", "Measure distances"),
        "measure",
        (): void => {
          dispatchRepeaterEvent(RepeaterMeasureToggleEventName, undefined);
        }
      ),
      ...searchItems,
      actionMenuItem(
        "fullscreen",
        translateRepeater("fullscreen", "Toggle fullscreen"),
        "fullscreen",
        (): void => {
          dispatchRepeaterEvent(RepeaterFullscreenToggleEventName, undefined);
        }
      ),
      toggleMenuItem(
        "mapnl",
        translateRepeater("highlightCountry", "Highlight Country"),
        "mapnl",
        this.highlightCountry,
        (): void => {
          this.highlightCountry = !this.highlightCountry;
          writeRepeaterHighlightCountry(this.highlightCountry);
          dispatchRepeaterEvent(RepeaterHighlightCountryToggleEventName, { enabled: this.highlightCountry });
        }
      ),
      ...this.buildThemeItems()
    ];
  }

  private buildThemeItems(): HeaderMenuItem[] {
    return RepeaterThemes.map((theme: RepeaterThemeDefinition): HeaderMenuItem =>
      toggleMenuItem(
        "theme-" + theme.id,
        translateRepeater("theme.prefix", "Theme: ") + translateRepeater(theme.labelKey, theme.id),
        theme.icon,
        getRepeaterTheme() === theme.id,
        (): void => {
          if (getRepeaterTheme() !== theme.id) {
            setRepeaterTheme(theme.id);
          }
        },
        true
      ));
  }

  protected render(): void {
    const previousMenuId: string | null = this.renderedMenuId;
    const previousScrollTop: number = this.openMenuId !== null && previousMenuId === this.openMenuId
      ? (this.Shadow.querySelector(".menu-scrollbox") as HTMLElement | null)?.scrollTop ?? 0
      : 0;
    const menus: HeaderMenu[] = this.buildMenus();

    const menuButtons: HTMLElement[] = menus.map((menu: HeaderMenu): HTMLElement => (
      <button
        type="button"
        className={classNames("header-menu-button", this.openMenuId === menu.id && "active")}
        title={menu.id}
        onClick={(event: Event): void => {
          event.stopPropagation();
          this.openMenuId = this.openMenuId === menu.id ? null : menu.id;
          this.requestRender();
        }}
      >
        <img src={this.iconUrl(menu.icon)} alt="" className="header-icon" />
      </button>
    ));

    const activeMenu: HeaderMenu | undefined = menus.find((menu: HeaderMenu): boolean => menu.id === this.openMenuId);
    let dropdown: HTMLElement | null = null;

    if (activeMenu) {
      const rows: HTMLElement[] = activeMenu.items.map((item: HeaderMenuItem): HTMLElement => {
        const checkIcon: string = item.checked
          ? (item.radio ? "radiocheckedroundwhite" : "checkedroundwhite")
          : "uncheckedroundwhite";
        const checkImage: HTMLElement | null = item.checkbox
          ? <img src={this.iconUrl(checkIcon)} alt="" className="menuitem-check" />
          : null;

        return (
          <button
            type="button"
            className="menu-item"
            onClick={(): void => {
              item.onClick();
              const keepOpen: boolean = activeMenu.id === "layersMenu" ||
                (activeMenu.id === "settingsMenu" && item.id.startsWith("theme-"));
              if (!keepOpen) {
                this.openMenuId = null;
              }
              this.requestRender();
            }}
          >
            <img src={this.iconUrl(item.icon)} alt="" className="menuitem-icon" />
            <span className="menuitem-title">{item.title}</span>
            {checkImage}
          </button>
        );
      });

      dropdown = (
        <div className="menu-dropdown">
          <div className="menu-scrollbox">{rows}</div>
        </div>
      );
    }

    const activeRepeater: RepeaterConfigEntry | undefined = this.repeatersValue.find(
      (entry: RepeaterConfigEntry): boolean => entry.id === this.activeRepeaterIdValue);
    const titleText: string = activeRepeater
      ? getEffectiveRepeaterCallsign(activeRepeater.id, activeRepeater.callsign.toUpperCase()) +
        (this.recordingActive ? " REC" : " LIVE")
      : "";

    const languageButtons: HTMLElement[] = getRepeaterLanguages().map((language: string): HTMLElement => (
      <button
        type="button"
        className={classNames("language-button", language === getRepeaterLanguage() && "active")}
        title={language.toUpperCase()}
        onClick={(): void => {
          setRepeaterLanguage(language);
        }}
      >
        <img src={this.iconUrl(language)} alt={language.toUpperCase()} />
      </button>
    ));

    const header: HTMLElement = (
      <div className="header" onClick={(): void => this.closeOpenMenu()}>
        {menuButtons}
        <div className="header-spacer" />
        <span className="header-title">
          <span className="header-title-text">{titleText}</span>
        </span>
        <div className="language-bar">{languageButtons}</div>
      </div>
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
