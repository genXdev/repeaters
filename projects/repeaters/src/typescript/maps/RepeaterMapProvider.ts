import type { IMapContext } from "./RepeaterMapContext.js";
import type { MapBounds, RepeaterMapProviderId } from "../shared/RepeaterModels.js";
import type { RepeaterKmlPolygon } from "./RepeaterKml.js";
import type { RepeaterThemeName } from "../theming/RepeaterTheme.js";

export interface RepeaterMapProviderCapabilities {
  requiresApiKey: boolean;
  supportsMapTypes: boolean;
  mapTypes: ReadonlyArray<string>;
  defaultMapTypeId: string;
}

export interface RepeaterMapCreateOptions {
  container: HTMLElement;
  topOverlayContainer?: HTMLElement;
  apiKey?: string;
  theme: RepeaterThemeName;
  countryPolygons?: ReadonlyArray<RepeaterKmlPolygon>;
  defaultBounds?: MapBounds | null;
  highlightCountry: boolean;
}

export interface IRepeaterMapProvider {
  readonly id: RepeaterMapProviderId;
  readonly capabilities: RepeaterMapProviderCapabilities;
  createMap(options: RepeaterMapCreateOptions): Promise<IMapContext>;
}
