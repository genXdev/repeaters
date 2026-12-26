import type { RepeaterMapPluginComponentBase } from "./RepeaterMapPlugin.js";
import { getRepeaterLayoutOrientation } from "./RepeaterPlatform.js";
import { PluginEnablementService } from "./PluginEnablementService.js";
import { RepeaterBarsPlugin } from "./plugins/RepeaterBarsPlugin.js";
import { RepeaterCirclesPlugin } from "./plugins/RepeaterCirclesPlugin.js";
import { RepeaterTxCirclesPlugin } from "./plugins/RepeaterTxCirclesPlugin.js";
import { RepeaterAudioLevelsPlugin } from "./plugins/RepeaterAudioLevelsPlugin.js";
import { RepeaterMeasurePlugin } from "./plugins/RepeaterMeasurePlugin.js";
import { RepeaterSearchPlugin } from "./plugins/RepeaterSearchPlugin.js";
import { RepeaterSiteInfoPlugin } from "./plugins/RepeaterSiteInfoPlugin.js";
import { RepeaterMultilaterationPlugin } from "./plugins/RepeaterMultilaterationPlugin.js";
import { RepeaterStationsPlugin } from "./plugins/RepeaterStationsPlugin.js";
import { RepeaterHamnetPlugin } from "./plugins/RepeaterHamnetPlugin.js";
import { RepeaterTimelinePlugin } from "./plugins/RepeaterTimelinePlugin.js";

export type RepeaterMapPluginDependency = "map" | "profile" | "info";

export interface RepeaterMapPluginDefinition {
  id: string;
  title: string;
  icon: string;
  tagName: string;
  defaultEnabled: boolean;
  orientationKeyed?: boolean;
  requires: ReadonlyArray<RepeaterMapPluginDependency>;
  create: () => RepeaterMapPluginComponentBase;
}

export function getRepeaterPluginDefaultEnabled(definition: RepeaterMapPluginDefinition): boolean {
  if (definition.orientationKeyed) return getRepeaterLayoutOrientation() === "landscape";
  return definition.defaultEnabled;
}

export function isRepeaterPluginEnabled(
  definition: RepeaterMapPluginDefinition,
  configuredDefault?: boolean
): boolean {
  const defaultEnabled: boolean = typeof configuredDefault === "boolean"
    ? configuredDefault
    : getRepeaterPluginDefaultEnabled(definition);
  if (definition.orientationKeyed) {
    return PluginEnablementService.isEnabledForOrientation(
      definition.id, getRepeaterLayoutOrientation(), defaultEnabled);
  }
  return PluginEnablementService.isEnabled(definition.id, defaultEnabled);
}

export function setRepeaterPluginEnabled(definition: RepeaterMapPluginDefinition, enabled: boolean): void {
  if (definition.orientationKeyed) {
    PluginEnablementService.setEnabledForOrientation(
      definition.id, getRepeaterLayoutOrientation(), enabled);
    return;
  }
  PluginEnablementService.setEnabled(definition.id, enabled);
}

export const RepeaterMapPlugins: ReadonlyArray<RepeaterMapPluginDefinition> = [
  {
    id: "barsRxStatusPresenter",
    title: "Receiver bars",
    icon: "bars.png",
    tagName: "repeater-bars-plugin",
    defaultEnabled: true,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterBarsPlugin()
  },
  {
    id: "circlesRxStatusPresenter",
    title: "Receiver circles",
    icon: "circles.png",
    tagName: "repeater-circles-plugin",
    defaultEnabled: false,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterCirclesPlugin()
  },
  {
    id: "txcirclesLayerProvider",
    title: "TX circles",
    icon: "txcircles.png",
    tagName: "repeater-txcircles-plugin",
    defaultEnabled: true,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterTxCirclesPlugin()
  },
  {
    id: "audioLevelsLayerProvider",
    title: "Audio levels",
    icon: "vulevels.png",
    tagName: "repeater-audiolevels-plugin",
    defaultEnabled: true,
    requires: [],
    create: (): RepeaterMapPluginComponentBase => new RepeaterAudioLevelsPlugin()
  },
  {
    id: "measureLayerProvider",
    title: "Measure",
    icon: "measure.png",
    tagName: "repeater-measure-plugin",
    defaultEnabled: true,
    requires: ["map", "profile"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterMeasurePlugin()
  },
  {
    id: "searchLayerProvider",
    title: "Search",
    icon: "magnify.png",
    tagName: "repeater-search-plugin",
    defaultEnabled: false,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterSearchPlugin()
  },
  {
    id: "siteInfoOverlayProvider",
    title: "Site info",
    icon: "stationinfo.png",
    tagName: "repeater-siteinfo-plugin",
    defaultEnabled: true,
    orientationKeyed: true,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterSiteInfoPlugin()
  },
  {
    id: "multilaterationLayerProvider",
    title: "Multilateration",
    icon: "multilat.png",
    tagName: "repeater-multilateration-plugin",
    defaultEnabled: true,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterMultilaterationPlugin()
  },
  {
    id: "stationsLayerProvider",
    title: "Stations",
    icon: "stationsOnMap.png",
    tagName: "repeater-stations-plugin",
    defaultEnabled: true,
    requires: ["map", "profile"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterStationsPlugin()
  },
  {
    id: "hamnetLayerProvider",
    title: "HAMNET receiver network",
    icon: "hamnet.png",
    tagName: "repeater-hamnet-plugin",
    defaultEnabled: false,
    requires: ["map", "profile", "info"],
    create: (): RepeaterMapPluginComponentBase => new RepeaterHamnetPlugin()
  },
  {
    id: "timelineLayerProvider",
    title: "Timeline",
    icon: "clock.png",
    tagName: "repeater-timeline-plugin",
    defaultEnabled: true,
    requires: [],
    create: (): RepeaterMapPluginComponentBase => new RepeaterTimelinePlugin()
  }
];
