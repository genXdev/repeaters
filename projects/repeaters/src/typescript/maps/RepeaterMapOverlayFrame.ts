import type { MapBounds, MapOverlayFrame } from "../shared/RepeaterModels.js";

function toMercatorY(latitude: number): number {
  const radians: number = latitude * Math.PI / 180;
  return Math.log(Math.tan(Math.PI / 4 + radians / 2));
}

function fromMercatorY(value: number): number {
  return (2 * Math.atan(Math.exp(value)) - Math.PI / 2) * 180 / Math.PI;
}

export function isValidOverlayFrame(frame: MapOverlayFrame | null | undefined): frame is MapOverlayFrame {
  if (!frame) return false;
  const values: number[] = [frame.left, frame.top, frame.right, frame.bottom];
  return values.every((value: number): boolean => Number.isFinite(value)) &&
    frame.left >= 0 && frame.right <= 1 && frame.top >= 0 && frame.bottom <= 1 &&
    frame.left < frame.right && frame.top < frame.bottom &&
    (frame.strokeWeight === undefined || (Number.isFinite(frame.strokeWeight) && frame.strokeWeight > 0));
}

export function resolveOverlayFrameBounds(bounds: MapBounds, frame: MapOverlayFrame): MapBounds | null {
  if (!isValidOverlayFrame(frame)) return null;
  const northMercator: number = toMercatorY(bounds.northEast.lat);
  const southMercator: number = toMercatorY(bounds.southWest.lat);
  const longitudes: number = bounds.northEast.lon - bounds.southWest.lon;

  return {
    southWest: {
      lat: fromMercatorY(northMercator + (southMercator - northMercator) * frame.bottom),
      lon: bounds.southWest.lon + longitudes * frame.left
    },
    northEast: {
      lat: fromMercatorY(northMercator + (southMercator - northMercator) * frame.top),
      lon: bounds.southWest.lon + longitudes * frame.right
    }
  };
}
