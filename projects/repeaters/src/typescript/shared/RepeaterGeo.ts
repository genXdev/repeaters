import type { Coordinates } from "./RepeaterModels.js";
import { clamp } from "./RepeaterMath.js";

export const Wgs84EarthRadiusMeters: number = 6378137;
export const MeanEarthRadiusMeters: number = 6371008.8;
export const DefaultEarthRadiusMeters: number = 6371000;

const DegreesToRadians: number = Math.PI / 180;
const RadiansToDegrees: number = 180 / Math.PI;

function normalizeLongitude(longitude: number): number {
  return ((longitude + 540) % 360) - 180;
}

export function haversineDistanceMeters(
  first: Coordinates,
  second: Coordinates,
  earthRadiusMeters: number = DefaultEarthRadiusMeters
): number {
  const dLat: number = (second.lat - first.lat) * DegreesToRadians;
  const dLon: number = (second.lon - first.lon) * DegreesToRadians;
  const lat1: number = first.lat * DegreesToRadians;
  const lat2: number = second.lat * DegreesToRadians;
  const h: number = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}

export function bearingDegrees(first: Coordinates, second: Coordinates): number {
  const lat1: number = first.lat * DegreesToRadians;
  const lat2: number = second.lat * DegreesToRadians;
  const dLon: number = (second.lon - first.lon) * DegreesToRadians;
  return Math.atan2(
    Math.sin(dLon) * Math.cos(lat2),
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)) * RadiansToDegrees;
}

export function normalizedBearingDegrees(first: Coordinates, second: Coordinates): number {
  return (bearingDegrees(first, second) + 360) % 360;
}

export function destinationPoint(
  origin: Coordinates,
  distanceMeters: number,
  headingDegrees: number,
  earthRadiusMeters: number = MeanEarthRadiusMeters,
  normalizeResultLongitude: boolean = true
): Coordinates {
  const angularDistance: number = distanceMeters / earthRadiusMeters;
  const heading: number = headingDegrees * DegreesToRadians;
  const lat1: number = origin.lat * DegreesToRadians;
  const lon1: number = origin.lon * DegreesToRadians;
  const lat2: number = Math.asin(clamp(
    Math.sin(lat1) * Math.cos(angularDistance) +
    Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(heading), -1, 1));
  const lon2: number = lon1 + Math.atan2(
    Math.sin(heading) * Math.sin(angularDistance) * Math.cos(lat1),
    Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2));
  const longitude: number = lon2 * RadiansToDegrees;
  return {
    lat: lat2 * RadiansToDegrees,
    lon: normalizeResultLongitude ? normalizeLongitude(longitude) : longitude
  };
}

export function wgs84DestinationPoint(
  origin: Coordinates,
  distanceMeters: number,
  headingDegrees: number
): Coordinates {
  return destinationPoint(origin, distanceMeters, headingDegrees, Wgs84EarthRadiusMeters, false);
}
