import type { MapLibreStyleLayer } from "./MapLibreMapStyles.js";

export interface MapLibreEvent {
  error?: { message?: string };
  point?: { x: number; y: number };
  lngLat?: { lat: number; lng: number };
}

export interface MapLibreLngLat {
  lat: number;
  lng: number;
}

export interface MapLibrePoint {
  x: number;
  y: number;
}

export interface MapLibreBounds {
  getSouth(): number;
  getWest(): number;
  getNorth(): number;
  getEast(): number;
}

export type MapLibreStyleValue = string | number | boolean | null | object;

export interface MapLibreMap {
  addControl(control: object, position?: string): void;
  addLayer(layer: Record<string, MapLibreStyleValue>, beforeId?: string): void;
  addSource(id: string, source: Record<string, MapLibreStyleValue>): void;
  fitBounds(bounds: number[][], options?: { padding?: number; duration?: number }): void;
  getBounds(): MapLibreBounds | null | undefined;
  getCanvas(): HTMLCanvasElement;
  getCenter(): MapLibreLngLat;
  getLayer(id: string): object | undefined;
  getSource(id: string): object | undefined;
  getStyle(): { layers?: MapLibreStyleLayer[] };
  getZoom(): number | undefined;
  jumpTo(options: { center?: number[]; zoom?: number }): void;
  panTo(center: number[]): void;
  project(lngLat: number[]): MapLibrePoint;
  remove(): void;
  removeLayer(id: string): void;
  removeSource(id: string): void;
  resize(): void;
  setLayoutProperty(layerId: string, name: string, value: string): void;
  setPaintProperty(layerId: string, name: string, value: MapLibreStyleValue): void;
  setStyle(styleUrl: string, options?: { diff?: boolean }): void;
  on(eventName: string, handler: (event?: MapLibreEvent) => void): void;
  off(eventName: string, handler: (event?: MapLibreEvent) => void): void;
  touchZoomRotate?: { disableRotation?: () => void };
  keyboard?: { disableRotation?: () => void };
}

export interface MapLibreMapOptions {
  container: HTMLElement;
  style: string;
  center: number[];
  zoom: number;
  attributionControl: boolean;
  dragRotate: boolean;
  pitchWithRotate: boolean;
  touchPitch: boolean;
  maxPitch: number;
}

export interface MapLibreNavigationControlOptions {
  showCompass?: boolean;
  showZoom?: boolean;
  visualizePitch?: boolean;
}

export interface MapLibreAttributionControlOptions {
  compact?: boolean;
}

export interface MapLibreModule {
  Map: new (options: MapLibreMapOptions) => MapLibreMap;
  NavigationControl: new (options?: MapLibreNavigationControlOptions) => object;
  AttributionControl: new (options?: MapLibreAttributionControlOptions) => object;
  setWorkerUrl?(url: string): void;
}
