import type { LatLon } from "../shared/RepeaterMapContext.js";
import type {
  AprsPosition,
  AprsRelocation,
  BarOffset,
  RepeaterInfoResponse
} from "../shared/RepeaterModels.js";
import type { ResolvedRepeaterProfile } from "../shared/RepeaterProfileService.js";
import { getRepeaterThemeColor } from "../RepeaterTheme.js";

export function computeSphericalOffset(origin: LatLon, distanceMeters: number, headingDegrees: number): LatLon {
  const earthRadius: number = 6378137;
  const toRadians: (value: number) => number = (value: number): number => value * Math.PI / 180;
  const toDegrees: (value: number) => number = (value: number): number => value * 180 / Math.PI;
  const angularDistance: number = distanceMeters / earthRadius;
  const heading: number = toRadians(headingDegrees);
  const lat1: number = toRadians(origin.lat);
  const lon1: number = toRadians(origin.lon);

  const lat2: number = Math.asin(
    Math.sin(lat1) * Math.cos(angularDistance) +
    Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(heading));
  const lon2: number = lon1 + Math.atan2(
    Math.sin(heading) * Math.sin(angularDistance) * Math.cos(lat1),
    Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2));

  return { lat: toDegrees(lat2), lon: toDegrees(lon2) };
}

export function applyBarOffset(origin: LatLon, offset: BarOffset | null | undefined): LatLon {
  if (!offset || !(offset.distanceMeters > 0) || !offset.moveIt) return origin;
  return computeSphericalOffset(origin, offset.distanceMeters, offset.heading ?? 0);
}

export function computeSphericalHeading(from: LatLon, to: LatLon): number {
  const toRadians: (value: number) => number = (value: number): number => value * Math.PI / 180;
  const toDegrees: (value: number) => number = (value: number): number => value * 180 / Math.PI;
  const lat1: number = toRadians(from.lat);
  const lat2: number = toRadians(to.lat);
  const dLon: number = toRadians(to.lon - from.lon);
  const y: number = Math.sin(dLon) * Math.cos(lat2);
  const x: number = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
}

export function computeSphericalDistanceMeters(from: LatLon, to: LatLon): number {
  const earthRadius: number = 6378137;
  const toRadians: (value: number) => number = (value: number): number => value * Math.PI / 180;
  const dLat: number = toRadians(to.lat - from.lat);
  const dLon: number = toRadians(to.lon - from.lon);
  const lat1: number = toRadians(from.lat);
  const lat2: number = toRadians(to.lat);
  const h: number = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function haversineDistanceMeters(a: LatLon, b: LatLon): number {
  const earthRadiusMeters: number = 6371000;
  const toRadians: (value: number) => number = (value: number): number => value * Math.PI / 180;
  const dLat: number = toRadians(b.lat - a.lat);
  const dLon: number = toRadians(b.lon - a.lon);
  const lat1: number = toRadians(a.lat);
  const lat2: number = toRadians(b.lat);
  const h: number = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(h));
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

export function getSqlColor(sql: string): string {
  switch (sql) {
    case "active":
      return getRepeaterThemeColor("--repeater-color-sql-active", "#00e000");
    case "open":
      return getRepeaterThemeColor("--repeater-color-sql-open", "#ffc400");
    case "off":
      return getRepeaterThemeColor("--repeater-color-sql-off", "#555555");
    default:
      return getRepeaterThemeColor("--repeater-color-sql-unknown", "#9a9a9a");
  }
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

export function isRelocatedLocation(profile: ResolvedRepeaterProfile, location: LatLon): boolean {
  const translated: LatLon = translateRelocatedLocation(profile, location);
  return translated.lat !== location.lat || translated.lon !== location.lon;
}

export function translateAprsPosition(profile: ResolvedRepeaterProfile, position: AprsPosition): AprsPosition {
  const translated: LatLon = translateRelocatedLocation(profile, { lat: position.lat, lon: position.lon });
  return { ...position, lat: translated.lat, lon: translated.lon };
}

export function formatFrequencyMhz(hz: number): string {
  return (hz / 1000000).toFixed(3);
}
