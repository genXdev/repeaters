import type { Coordinates } from "./RepeaterModels.js";
import { haversineDistanceMeters } from "./RepeaterGeo.js";
import { isRecord } from "./RepeaterJson.js";

export interface HamnetFeatureProperties {
  callsign?: string;
  style?: string;
}

export interface HamnetPointGeometry {
  type: "Point";
  coordinates: number[];
}

export interface HamnetLineStringGeometry {
  type: "LineString";
  coordinates: number[][];
}

export type HamnetGeometry = HamnetPointGeometry | HamnetLineStringGeometry;

export interface HamnetFeature {
  type: "Feature";
  geometry: HamnetGeometry;
  properties?: HamnetFeatureProperties;
}

export interface HamnetFeatureCollection {
  type: "FeatureCollection";
  features: HamnetFeature[];
  generatedAt?: string;
}

export interface HamnetFilterResult extends HamnetFeatureCollection {
  matched: number;
  total: number;
}

export interface HamnetLocationSource {
  rxlist?: string[];
  rx?: Record<string, { location?: string }>;
  location?: Record<string, { lat?: number; lon?: number }>;
}

const HamnetMaxMatchDistanceMeters: number = 1000;

export function normalizeCallsign(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function isCoordinatePair(value: unknown): boolean {
  return Array.isArray(value) && value.length >= 2 &&
    value.slice(0, 2).every(Number.isFinite) &&
    Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
}

function toCoordinatePair(value: number[]): [number, number] {
  return [value[0], value[1]];
}

function isHamnetFeature(value: unknown): value is HamnetFeature {
  if (!isRecord(value)) return false;
  const properties = value.properties;
  const callsign = isRecord(properties) ? properties.callsign : undefined;
  if (normalizeCallsign(callsign).length === 0) return false;

  const geometry = value.geometry;
  if (!isRecord(geometry)) return false;
  const coordinates = geometry.coordinates;
  return geometry.type === "Point"
    ? isCoordinatePair(coordinates)
    : geometry.type === "LineString" &&
      Array.isArray(coordinates) &&
      coordinates.length >= 2 &&
      coordinates.every(isCoordinatePair);
}

export function parseHamnetGeoJson(data: unknown): HamnetFeatureCollection {
  const record = isRecord(data) ? data : {};
  if (record.type !== "FeatureCollection" || !Array.isArray(record.features)) {
    throw new Error("Invalid HAMNET GeoJSON");
  }

  const candidates: unknown[] = record.features;
  const features: HamnetFeature[] = candidates.filter(isHamnetFeature);

  if (features.length === 0) {
    throw new Error("Empty HAMNET GeoJSON");
  }

  return { ...(data as HamnetFeatureCollection), features: features };
}

export function createHamnetLocationSource(
  profile: HamnetLocationSource,
  info: HamnetLocationSource
): HamnetLocationSource {
  return {
    rxlist: profile.rxlist ?? info.rxlist,
    rx: profile.rx ?? info.rx,
    location: profile.location ?? info.location
  };
}

function pairKey(first: string, second: string): string {
  return [first, second].sort().join(":");
}

export function filterHamnetFeatures(
  collection: HamnetFeatureCollection,
  source: HamnetLocationSource,
  showAll: boolean
): HamnetFilterResult {
  const pointFeatures: Map<string, [number, number]> = new Map<string, [number, number]>();
  for (const feature of collection.features) {
    if (feature.geometry.type !== "Point") continue;
    const callsign: string = normalizeCallsign(feature.properties?.callsign);
    if (callsign.length === 0 || !isCoordinatePair(feature.geometry.coordinates)) continue;
    pointFeatures.set(callsign, toCoordinatePair(feature.geometry.coordinates));
  }

  const receiverLocations: Map<string, [number, number]> = new Map<string, [number, number]>();
  for (const receiverId of source.rxlist ?? []) {
    const locationName: string | undefined = source.rx?.[receiverId]?.location;
    if (locationName === undefined) continue;
    const location = source.location?.[locationName];
    if (!location) continue;
    const coordinates: [number, number] = [Number(location.lon), Number(location.lat)];
    if (!isCoordinatePair(coordinates)) continue;
    receiverLocations.set(locationName, coordinates);
  }

  const matchedPoints: Set<string> = new Set<string>();
  let matchedCount: number = 0;
  for (const location of receiverLocations.values()) {
    let nearestCallsign: string | undefined = undefined;
    let nearestDistance: number = HamnetMaxMatchDistanceMeters;
    for (const [callsign, coordinates] of pointFeatures) {
      const distance: number = haversineDistanceMeters(
        { lat: location[1], lon: location[0] },
        { lat: coordinates[1], lon: coordinates[0] });
      if (distance <= nearestDistance) {
        nearestCallsign = callsign;
        nearestDistance = distance;
      }
    }
    if (nearestCallsign !== undefined) {
      matchedPoints.add(nearestCallsign);
      matchedCount++;
    }
  }

  if (showAll) {
    return { ...collection, matched: matchedCount, total: receiverLocations.size };
  }

  const adjacency: Map<string, Set<string>> = new Map<string, Set<string>>();
  for (const callsign of Array.from(pointFeatures.keys()).sort()) {
    adjacency.set(callsign, new Set<string>());
  }

  const lineEdgeKeys: Map<HamnetFeature, string> = new Map<HamnetFeature, string>();
  for (const feature of collection.features) {
    if (feature.geometry.type !== "LineString") continue;
    const parts: string[] = normalizeCallsign(feature.properties?.callsign).split(":");
    const first: string | undefined = parts[0];
    const second: string | undefined = parts[1];
    const extra: string | undefined = parts[2];
    if (extra || !first || !second || first === second) continue;
    const firstNeighbors: Set<string> | undefined = adjacency.get(first);
    const secondNeighbors: Set<string> | undefined = adjacency.get(second);
    if (!firstNeighbors || !secondNeighbors) continue;
    firstNeighbors.add(second);
    secondNeighbors.add(first);
    lineEdgeKeys.set(feature, pairKey(first, second));
  }

  const keptPoints: Set<string> = new Set<string>(matchedPoints);
  const keptEdges: Set<string> = new Set<string>();
  const sortedMatched: string[] = Array.from(matchedPoints).sort();

  for (let index: number = 0; index < sortedMatched.length - 1; index++) {
    const start: string = sortedMatched[index];
    const parents: Map<string, string | null> = new Map<string, string | null>([[start, null]]);
    const queue: string[] = [start];

    for (let queueIndex: number = 0; queueIndex < queue.length; queueIndex++) {
      const current: string = queue[queueIndex];
      const neighbors: Set<string> | undefined = adjacency.get(current);
      if (!neighbors) continue;
      for (const neighbor of Array.from(neighbors).sort()) {
        if (!parents.has(neighbor)) {
          parents.set(neighbor, current);
          queue.push(neighbor);
        }
      }
    }

    for (const target of sortedMatched.slice(index + 1)) {
      if (!parents.has(target)) continue;
      let current: string = target;
      while (current !== start) {
        const parent: string | null | undefined = parents.get(current);
        if (parent === undefined || parent === null) break;
        keptPoints.add(current);
        keptEdges.add(pairKey(current, parent));
        current = parent;
      }
    }
  }

  const features: HamnetFeature[] = collection.features.filter((feature: HamnetFeature): boolean => {
    if (feature.geometry.type === "Point") {
      return keptPoints.has(normalizeCallsign(feature.properties?.callsign));
    }
    return keptEdges.has(lineEdgeKeys.get(feature) ?? "");
  });

  return { ...collection, matched: matchedCount, total: receiverLocations.size, features: features };
}

export function getPointAnchor(feature: HamnetFeature): Coordinates | null {
  if (feature.geometry.type !== "Point" || !isCoordinatePair(feature.geometry.coordinates)) return null;
  return { lat: feature.geometry.coordinates[1], lon: feature.geometry.coordinates[0] };
}

export function getLinePath(feature: HamnetFeature): Coordinates[] {
  if (feature.geometry.type !== "LineString") return [];
  const path: Coordinates[] = [];
  for (const coordinate of feature.geometry.coordinates) {
    if (!isCoordinatePair(coordinate)) continue;
    path.push({ lat: coordinate[1], lon: coordinate[0] });
  }
  return path;
}

export function getLineAnchor(path: Coordinates[]): Coordinates | null {
  if (path.length === 0) return null;
  return path[Math.floor(path.length / 2)];
}
