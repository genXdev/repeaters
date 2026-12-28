import type { MapBounds, MapOverlayFrame } from "../shared/RepeaterModels.js";

export interface LatLon {
  lat: number;
  lon: number;
}

export interface MapPixel {
  x: number;
  y: number;
}

export interface MapMarkerOptions {
  lat: number;
  lon: number;
  title?: string;
  label?: string;
  icon?: string | { url: string; width?: number; height?: number };
  zIndex?: number;
  clickable?: boolean;
}

export interface IMapMarker {
  setPosition(lat: number, lon: number): void;
  setIcon(icon: string | { url: string; width?: number; height?: number } | null): void;
  setLabel(label: string | null): void;
  setTitle(title: string): void;
  setVisible(visible: boolean): void;
  setZIndex(zIndex: number): void;
  onClick(handler: () => void): () => void;
  addListener(eventName: MapShapeEventName, handler: () => void): () => void;
  remove(): void;
}

export interface MapPolylineOptions {
  path: LatLon[];
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
  zIndex?: number;
}

export interface IMapPolyline {
  setPath(path: LatLon[]): void;
  setStrokeColor(strokeColor: string): void;
  setStrokeOpacity(strokeOpacity: number): void;
  setVisible(visible: boolean): void;
  addListener(eventName: MapShapeEventName, handler: () => void): () => void;
  remove(): void;
}

export interface MapShapeStyleOptions {
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
  fillColor?: string;
  fillOpacity?: number;
  zIndex?: number;
  visible?: boolean;
}

export interface MapCircleOptions extends MapShapeStyleOptions {
  lat: number;
  lon: number;
  radiusMeters: number;
  clickable?: boolean;
}

export type MapShapeEventName = "mouseover" | "mouseout" | "click";

export interface IMapCircle {
  setCenter(lat: number, lon: number): void;
  setRadius(radiusMeters: number): void;
  setStrokeOpacity(strokeOpacity: number): void;
  setOptions(options: MapShapeStyleOptions): void;
  addListener(eventName: MapShapeEventName, handler: () => void): () => void;
  setVisible(visible: boolean): void;
  remove(): void;
}

export interface MapRectangleOptions extends MapShapeStyleOptions {
  bounds: MapBounds;
}

export interface IMapRectangle {
  setBounds(bounds: MapBounds): void;
  setOptions(options: MapShapeStyleOptions): void;
  addListener(eventName: MapShapeEventName, handler: () => void): () => void;
  setVisible(visible: boolean): void;
  remove(): void;
}

export interface IMapBoundsOverlay {
  setBounds(bounds: MapBounds): void;
  setVisible(visible: boolean): void;
  remove(): void;
}

export interface MapImageOverlayOptions {
  bounds: MapBounds;
  imageUrl: string;
  opacity?: number;
  mapTypes?: string[];
  frame?: MapOverlayFrame;
}

export interface IMapImageOverlay {
  setVisible(visible: boolean): void;
  remove(): void;
}

export interface MapDomOverlayOptions {
  lat: number;
  lon: number;
  anchorX?: string;
  anchorY?: string;
  clickable?: boolean;
  belowVectors?: boolean;
  abovePlugins?: boolean;
}

export interface IMapDomOverlay {
  setPosition(lat: number, lon: number): void;
  setVisible(visible: boolean): void;
  remove(): void;
}

export interface MapLayerDrawContext {
  width: number;
  height: number;
  project(lat: number, lon: number): MapPixel | null;
}

export interface MapLayerOverlayOptions {
  zIndex?: number;
  draw: (context: MapLayerDrawContext) => void;
}

export interface IMapLayerOverlay {
  redraw(): void;
  remove(): void;
}

export type MapEventName =
  | "bounds_changed"
  | "zoom_changed"
  | "maptype_changed"
  | "idle"
  | "click"
  | "mousemove"
  | "projection_changed"
  | "dragend"
  | "user_view_changed";

export interface MapClickPayload {
  lat: number;
  lon: number;
}

export interface MapUserViewChangedPayload {
  kind?: string;
}

export type MapEventPayload = MapClickPayload | MapUserViewChangedPayload | object | undefined;

export interface IMapContext {
  getCenter(): LatLon;
  getZoom(): number;
  getMapTypeId(): string;
  setMapTypeId(mapTypeId: string): void;
  setDraggableCursor(cursor: string): void;
  getBounds(): MapBounds | null;
  resetView(): void;
  setCenter(lat: number, lon: number): void;
  panTo(lat: number, lon: number): void;
  setZoom(zoom: number): void;
  fitBounds(bounds: MapBounds): void;
  project(lat: number, lon: number): MapPixel | null;
  createMarker(options: MapMarkerOptions): IMapMarker;
  createPolyline(options: MapPolylineOptions): IMapPolyline;
  createCircle(options: MapCircleOptions): IMapCircle;
  createRectangle(options: MapRectangleOptions): IMapRectangle;
  createImageOverlay(options: MapImageOverlayOptions): IMapImageOverlay;
  createDomOverlay(element: HTMLElement, options: MapDomOverlayOptions): IMapDomOverlay;
  createLayerOverlay(element: HTMLElement | SVGElement, options: MapLayerOverlayOptions): IMapLayerOverlay;
  createBoundsOverlay(element: HTMLElement, bounds: MapBounds, onDraw?: (heightPixels: number) => void): IMapBoundsOverlay;
  onMapEvent(eventName: MapEventName, handler: (payload?: MapEventPayload) => void): () => void;
  getMapElement(): HTMLElement;
  resize(): void;
  setHighlightCountry(enabled: boolean): void;
  refreshTheme(): void;
  destroy(): void;
}
