import { loadMapLibreGl } from "./MapLibreLoader.js";
import { MapLibreMapContext } from "./MapLibreMapContext.js";
import type { MapLibreModule } from "./MapLibreSdk.js";
import type { IMapContext } from "./RepeaterMapContext.js";
import type {
  IRepeaterMapProvider,
  RepeaterMapCreateOptions,
  RepeaterMapProviderCapabilities
} from "./RepeaterMapProvider.js";

const openFreeMapProviderCapabilities: RepeaterMapProviderCapabilities = {
  requiresApiKey: false,
  supportsMapTypes: false,
  mapTypes: [],
  defaultMapTypeId: "terrain"
};

export class OpenFreeMapProvider implements IRepeaterMapProvider {

  public readonly id = "openfreemap" as const;

  public readonly capabilities: RepeaterMapProviderCapabilities = openFreeMapProviderCapabilities;

  public async createMap(options: RepeaterMapCreateOptions): Promise<IMapContext> {
    const maplibre: MapLibreModule = await loadMapLibreGl(options.container);
    const context: MapLibreMapContext = new MapLibreMapContext(maplibre, options);
    try {
      await context.whenLoaded();
    } catch (error) {
      context.destroy();
      throw error;
    }
    context.setMapTypeId(openFreeMapProviderCapabilities.defaultMapTypeId);
    return context;
  }
}
