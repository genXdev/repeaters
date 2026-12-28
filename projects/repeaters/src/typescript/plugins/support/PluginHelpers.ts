import type { LatLon } from "../../maps/RepeaterMapContext.js";
import type {
  AprsPosition,
  AprsRelocation,
  AprsTrackedStation,
  BarOffset,
  MapBounds,
  RepeaterInfoResponse
} from "../../shared/RepeaterModels.js";
import type { ResolvedRepeaterProfile } from "../../shared/RepeaterProfileService.js";
import { haversineDistanceMeters, wgs84DestinationPoint } from "../../shared/RepeaterGeo.js";

export function applyBarOffset(origin: LatLon, offset: BarOffset | null | undefined): LatLon {
  if (!offset || !(offset.distanceMeters > 0) || !offset.moveIt) return origin;
  return wgs84DestinationPoint(origin, offset.distanceMeters, offset.heading ?? 0);
}

export function getReceiverLocation(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  receiverId: string
): LatLon | null {
  const receiver = profile.raw.rx?.[receiverId] ?? info.rx?.[receiverId];
  if (!receiver) return null;

  const location = profile.raw.location?.[receiver.location] ?? info.location?.[receiver.location];
  if (!location) return null;

  return { lat: location.lat, lon: location.lon };
}

export function getReceiverDisplayLocation(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  receiverId: string
): LatLon | null {
  const location = getReceiverLocation(profile, info, receiverId);
  return location ? translateRelocatedLocation(profile, location) : null;
}

export function getReceiverMapLocation(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  receiverId: string
): LatLon | null {
  const receiver = profile.raw.rx?.[receiverId] ?? info.rx?.[receiverId];
  const rawLocation = getReceiverLocation(profile, info, receiverId);
  if (!receiver || !rawLocation) return null;

  const location: LatLon = translateRelocatedLocation(profile, rawLocation);
  if (isRelocatedLocation(profile, rawLocation)) return location;

  const offset = profile.raw.antenna?.[receiver.antenna]?.map?.barOffset
    ?? profile.raw.location?.[receiver.location]?.map?.barOffset;

  return applyBarOffset(location, offset);
}

export function getTransmitterLocation(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  transmitterId: string
): LatLon | null {
  const transmitter = profile.raw.tx?.[transmitterId];
  if (!transmitter) return null;

  const location = profile.raw.location?.[transmitter.location] ?? info.location?.[transmitter.location];
  if (!location) return null;

  return { lat: location.lat, lon: location.lon };
}

export function getTransmitterDisplayLocation(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  transmitterId: string
): LatLon | null {
  const location = getTransmitterLocation(profile, info, transmitterId);
  return location ? translateRelocatedLocation(profile, location) : null;
}

export function getTransmitterMapLocation(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  transmitterId: string
): LatLon | null {
  const transmitter = profile.raw.tx?.[transmitterId];
  const rawLocation = getTransmitterLocation(profile, info, transmitterId);
  if (!transmitter || !rawLocation) return null;

  const location: LatLon = translateRelocatedLocation(profile, rawLocation);
  if (isRelocatedLocation(profile, rawLocation)) return location;

  const offset = profile.raw.antenna?.[transmitter.antenna]?.map?.barOffset
    ?? profile.raw.location?.[transmitter.location]?.map?.barOffset;

  return applyBarOffset(location, offset);
}

export function getReceiverDisplayName(
  profile: ResolvedRepeaterProfile,
  info: RepeaterInfoResponse,
  receiverId: string
): string {
  return profile.raw.rx?.[receiverId]?.name ?? info.rx?.[receiverId]?.name ?? receiverId;
}

export function createCircleIconDataUri(color: string, diameterPixels: number = 14): string {
  const radius: number = diameterPixels / 2 - 1;
  const center: number = diameterPixels / 2;
  const svg: string = "<svg xmlns='http://www.w3.org/2000/svg' width='" + diameterPixels +
    "' height='" + diameterPixels + "'><circle cx='" + center + "' cy='" + center + "' r='" + radius +
    "' fill='" + color + "' stroke='#000000' stroke-width='1'/></svg>";
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

export function translateRelocatedLocation(profile: ResolvedRepeaterProfile, location: LatLon): LatLon {
  const relocations: AprsRelocation[] = profile.raw.map?.aprs?.relocations ?? [];
  let lat: number = location.lat;
  let lon: number = location.lon;

  for (const relocation of relocations) {
    const source = relocation.source;
    const destination = relocation.destination;

    if (lat >= source.latMin && lat <= source.latMax && lon >= source.lonMin && lon <= source.lonMax) {
      lat = destination.latMax - (((source.latMax - lat) / (source.latMax - source.latMin)) * (destination.latMax - destination.latMin));
      lon = destination.lonMin + (((lon - source.lonMin) / (source.lonMax - source.lonMin)) * (destination.lonMax - destination.lonMin));
    }
  }

  return { lat: lat, lon: lon };
}

export function translateRelocatedBounds(profile: ResolvedRepeaterProfile, bounds: MapBounds): MapBounds {
  return {
    southWest: translateRelocatedLocation(profile, bounds.southWest),
    northEast: translateRelocatedLocation(profile, bounds.northEast)
  };
}

export function isRelocatedLocation(profile: ResolvedRepeaterProfile, location: LatLon): boolean {
  const translated: LatLon = translateRelocatedLocation(profile, location);
  return translated.lat !== location.lat || translated.lon !== location.lon;
}

export function translateAprsPosition(profile: ResolvedRepeaterProfile, position: AprsPosition): AprsPosition {
  const translated: LatLon = translateRelocatedLocation(profile, { lat: position.lat, lon: position.lon });
  return { ...position, lat: translated.lat, lon: translated.lon };
}

export function applyAprsTrackUpdatePosition(
  profile: ResolvedRepeaterProfile,
  station: AprsTrackedStation,
  position: AprsPosition,
  reset?: boolean
): void {
  const translated: AprsPosition = translateAprsPosition(profile, position);
  if (reset) {
    station.pos = [position];
  } else if (position.repl && station.pos.length > 0) {
    station.pos[station.pos.length - 1] = position;
  } else {
    if (station.pos.length > 1) {
      const previous: AprsPosition = translateAprsPosition(profile, station.pos[station.pos.length - 1]);
      if (haversineDistanceMeters(previous, translated) >= 15000) {
        station.pos = [];
      }
    }
    station.pos.push(position);
  }
  station.mom = translated.mom;
}

export function formatFrequencyMhz(hz: number): string {
  return (hz / 1000000).toFixed(3);
}
