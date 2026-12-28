import { GoogleMapContext } from "./GoogleMapContext.js";
import { loadGoogleMapsApi } from "./GoogleMapsLoader.js";
import type { GoogleMapsNamespace } from "./GoogleMapsSdk.js";
import type { IMapContext } from "./RepeaterMapContext.js";
import type {
  IRepeaterMapProvider,
  RepeaterMapCreateOptions,
  RepeaterMapProviderCapabilities
} from "./RepeaterMapProvider.js";

const googleMapProviderCapabilities: RepeaterMapProviderCapabilities = {
  requiresApiKey: true,
  supportsMapTypes: true,
  mapTypes: ["terrain", "satellite", "roadmap", "hybrid"],
  defaultMapTypeId: "terrain"
};

export class GoogleMapProvider implements IRepeaterMapProvider {

  public readonly id = "google" as const;

  public readonly capabilities: RepeaterMapProviderCapabilities = googleMapProviderCapabilities;

  public async createMap(options: RepeaterMapCreateOptions): Promise<IMapContext> {
    const google: GoogleMapsNamespace = await loadGoogleMapsApi(options.apiKey ?? "");
    return new GoogleMapContext(
      google,
      options.container,
      options.countryPolygons,
      options.highlightCountry,
      options.defaultBounds,
      options.topOverlayContainer);
  }
}
