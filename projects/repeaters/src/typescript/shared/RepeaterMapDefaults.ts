import type { LatLon } from "./RepeaterMapContext.js";
import type { MapBounds, MapOverlay } from "./RepeaterModels.js";
import type { RepeaterKmlPolygon } from "./RepeaterKml.js";

export const DefaultRepeaterMapCenter: LatLon = { lat: 51.919074382, lon: 4.7880115 };

export function getDefaultRepeaterMapZoom(): number {
  const screenSize: number = window.innerWidth > window.innerHeight
    ? window.innerHeight / 1050
    : window.innerWidth / 1050;
  return Math.round(6 + (2 * screenSize));
}

function expandBounds(bounds: MapBounds | null, candidate: MapBounds): MapBounds {
  if (bounds === null) {
    return {
      southWest: { lat: candidate.southWest.lat, lon: candidate.southWest.lon },
      northEast: { lat: candidate.northEast.lat, lon: candidate.northEast.lon }
    };
  }
  return {
    southWest: {
      lat: Math.min(bounds.southWest.lat, candidate.southWest.lat),
      lon: Math.min(bounds.southWest.lon, candidate.southWest.lon)
    },
    northEast: {
      lat: Math.max(bounds.northEast.lat, candidate.northEast.lat),
      lon: Math.max(bounds.northEast.lon, candidate.northEast.lon)
    }
  };
}

export function getRepeaterKmlBounds(polygons: ReadonlyArray<RepeaterKmlPolygon> | null | undefined): MapBounds | null {
  let bounds: MapBounds | null = null;
  for (const polygon of polygons ?? []) {
    for (const ring of polygon.rings) {
      for (const point of ring) {
        bounds = expandBounds(bounds, {
          southWest: { lat: point.lat, lon: point.lon },
          northEast: { lat: point.lat, lon: point.lon }
        });
      }
    }
  }
  return bounds;
}

export function computeRepeaterDefaultBounds(
  countryPolygons: ReadonlyArray<RepeaterKmlPolygon> | null | undefined,
  overlays: ReadonlyArray<MapOverlay> | null | undefined
): MapBounds | null {
  let bounds: MapBounds | null = getRepeaterKmlBounds(countryPolygons);
  for (const overlay of overlays ?? []) {
    if (overlay.mapType !== undefined && overlay.mapType.trim().length > 0) continue;
    bounds = expandBounds(bounds, overlay.bounds);
  }
  return bounds;
}
