import type { RepeaterMapPluginComponentBase } from "./RepeaterMapPlugin.js";
import { isRepeaterMobilePlatform } from "./RepeaterPlatform.js";
import { RepeaterBarsPlugin } from "./plugins/RepeaterBarsPlugin.js";
import { RepeaterCirclesPlugin } from "./plugins/RepeaterCirclesPlugin.js";
import { RepeaterTxCirclesPlugin } from "./plugins/RepeaterTxCirclesPlugin.js";
import { RepeaterAudioLevelsPlugin } from "./plugins/RepeaterAudioLevelsPlugin.js";
import { RepeaterMeasurePlugin } from "./plugins/RepeaterMeasurePlugin.js";
import { RepeaterSearchPlugin } from "./plugins/RepeaterSearchPlugin.js";
import { RepeaterSiteInfoPlugin } from "./plugins/RepeaterSiteInfoPlugin.js";
import { RepeaterMultilaterationPlugin } from "./plugins/RepeaterMultilaterationPlugin.js";
import { RepeaterStationsPlugin } from "./plugins/RepeaterStationsPlugin.js";
import { RepeaterTimelinePlugin } from "./plugins/RepeaterTimelinePlugin.js";

export interface RepeaterMapPluginDefinition {
  id: string;
  title: string;
  icon: string;
  tagName: string;
  defaultEnabled: boolean;
  create: () => RepeaterMapPluginComponentBase;
}

export function getRepeaterPluginDefaultEnabled(definition: RepeaterMapPluginDefinition): boolean {
  if (definition.id === "siteInfoOverlayProvider" && isRepeaterMobilePlatform()) return false;
  return definition.defaultEnabled;
}

export const RepeaterMapPlugins: ReadonlyArray<RepeaterMapPluginDefinition> = [
  {
    id: "barsRxStatusPresenter",
    title: "Receiver bars",
    icon: "bars.png",
    tagName: "repeater-bars-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterBarsPlugin()
  },
  {
    id: "circlesRxStatusPresenter",
    title: "Receiver circles",
    icon: "circles.png",
    tagName: "repeater-circles-plugin",
    defaultEnabled: false,
    create: (): RepeaterMapPluginComponentBase => new RepeaterCirclesPlugin()
  },
  {
    id: "txcirclesLayerProvider",
    title: "TX circles",
    icon: "txcircles.png",
    tagName: "repeater-txcircles-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterTxCirclesPlugin()
  },
  {
    id: "audioLevelsLayerProvider",
    title: "Audio levels",
    icon: "vulevels.png",
    tagName: "repeater-audiolevels-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterAudioLevelsPlugin()
  },
  {
    id: "measureLayerProvider",
    title: "Measure",
    icon: "measure.png",
    tagName: "repeater-measure-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterMeasurePlugin()
  },
  {
    id: "searchLayerProvider",
    title: "Search",
    icon: "magnify.png",
    tagName: "repeater-search-plugin",
    defaultEnabled: false,
    create: (): RepeaterMapPluginComponentBase => new RepeaterSearchPlugin()
  },
  {
    id: "siteInfoOverlayProvider",
    title: "Site info",
    icon: "stationinfo.png",
    tagName: "repeater-siteinfo-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterSiteInfoPlugin()
  },
  {
    id: "multilaterationLayerProvider",
    title: "Multilateration",
    icon: "multilat.png",
    tagName: "repeater-multilateration-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterMultilaterationPlugin()
  },
  {
    id: "stationsLayerProvider",
    title: "Stations",
    icon: "stationsOnMap.png",
    tagName: "repeater-stations-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterStationsPlugin()
  },
  {
    id: "timelineLayerProvider",
    title: "Timeline",
    icon: "clock.png",
    tagName: "repeater-timeline-plugin",
    defaultEnabled: true,
    create: (): RepeaterMapPluginComponentBase => new RepeaterTimelinePlugin()
  }
];
