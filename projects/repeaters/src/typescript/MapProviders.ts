import type { RepeaterMapProviderId } from "./shared/RepeaterModels.js";
import type {
  IRepeaterMapProvider,
  RepeaterMapProviderCapabilities
} from "./shared/RepeaterMapProvider.js";
import { GoogleMapProvider } from "./GoogleMapProvider.js";
import { OpenFreeMapProvider } from "./OpenFreeMapProvider.js";

const providers: Record<RepeaterMapProviderId, IRepeaterMapProvider> = {
  google: new GoogleMapProvider(),
  openfreemap: new OpenFreeMapProvider()
};

export function getRepeaterMapProvider(id: RepeaterMapProviderId): IRepeaterMapProvider {
  return providers[id] ?? providers.openfreemap;
}

export function getRepeaterMapProviderCapabilities(id: RepeaterMapProviderId): RepeaterMapProviderCapabilities {
  return getRepeaterMapProvider(id).capabilities;
}
