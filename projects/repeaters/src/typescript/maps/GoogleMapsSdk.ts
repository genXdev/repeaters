import type { GoogleMapStyle } from "./GoogleMapStyles.js";

export interface GoogleLatLng {
  lat(): number;
  lng(): number;
}

export interface GoogleLatLngLiteral {
  lat: number;
  lng: number;
}

export interface GoogleLatLngBounds {
  getSouthWest(): GoogleLatLng;
  getNorthEast(): GoogleLatLng;
}

export interface GoogleMapPoint {
  x: number;
  y: number;
}

export interface GoogleMapPanes {
  overlayLayer: HTMLElement;
  overlayMouseTarget: HTMLElement;
}

export interface GoogleMapProjection {
  fromLatLngToContainerPixel(latLng: GoogleLatLng): GoogleMapPoint | null;
  fromLatLngToDivPixel(latLng: GoogleLatLng): GoogleMapPoint | null;
}

export interface GoogleOverlayView {
  setMap(map: GoogleMap | null): void;
  getPanes(): GoogleMapPanes;
  getProjection(): GoogleMapProjection | null;
  draw(): void;
}

export interface GoogleOverlayViewPrototype {
  onAdd(this: GoogleOverlayView): void;
  draw(this: GoogleOverlayView): void;
  onRemove(this: GoogleOverlayView): void;
}

export interface GoogleOverlayViewConstructor {
  new (): GoogleOverlayView;
  call(thisArg: GoogleOverlayView): void;
  prototype: GoogleOverlayViewPrototype;
}

export interface GoogleMapOptions {
  center?: GoogleLatLngLiteral;
  zoom?: number;
  mapTypeId?: string;
  panControl?: boolean;
  zoomControl?: boolean;
  mapTypeControl?: boolean;
  fullscreenControl?: boolean;
  scaleControl?: boolean;
  streetViewControl?: boolean;
  overviewMapControl?: boolean;
  zoomControlOptions?: {
    style?: string | number;
    position?: string | number;
  };
  draggableCursor?: string;
  styles?: GoogleMapStyle[];
}

export interface GoogleMap {
  getCenter(): GoogleLatLng;
  getZoom(): number | undefined;
  getMapTypeId?(): string;
  setOptions(options: GoogleMapOptions): void;
  setMapTypeId(mapTypeId: string): void;
  setCenter(center: GoogleLatLng): void;
  panTo(center: GoogleLatLng): void;
  setZoom(zoom: number): void;
  fitBounds(bounds: GoogleLatLngBounds): void;
  getBounds(): GoogleLatLngBounds | null | undefined;
}

export interface GoogleMapEvent {
  latLng?: GoogleLatLng;
}

export interface GoogleMapEventListener {
  remove(): void;
}

export interface GoogleMapsEvent {
  addListener(
    instance: object,
    eventName: string,
    handler: (event?: GoogleMapEvent) => void
  ): GoogleMapEventListener;
  trigger(instance: object, eventName: string): void;
}

export interface GoogleMapShapeOptions {
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
  fillColor?: string;
  fillOpacity?: number;
  zIndex?: number;
  visible?: boolean;
  clickable?: boolean;
  map?: GoogleMap | null;
}

export interface GoogleMapOverlay {
  setOptions(options: GoogleMapShapeOptions): void;
  setVisible(visible: boolean): void;
  setMap(map: GoogleMap | null): void;
}

export interface GoogleMapShape extends GoogleMapOverlay {
  addListener(eventName: string, handler: () => void): GoogleMapEventListener;
}

export interface GooglePolygon {
  setOptions(options: GoogleMapShapeOptions): void;
  setMap(map: GoogleMap | null): void;
}

export interface GooglePolygonOptions extends GoogleMapShapeOptions {
  paths: GoogleLatLngLiteral[][];
}

export interface GooglePolyline extends GoogleMapShape {
  setPath(path: GoogleLatLng[]): void;
}

export interface GooglePolylineOptions extends GoogleMapShapeOptions {
  path: GoogleLatLng[];
}

export interface GoogleCircle extends GoogleMapShape {
  setCenter(center: GoogleLatLng): void;
  setRadius(radius: number): void;
}

export interface GoogleCircleOptions extends GoogleMapShapeOptions {
  center: GoogleLatLng;
  radius: number;
}

export interface GoogleRectangle extends GoogleMapShape {
  setBounds(bounds: GoogleLatLngBounds): void;
}

export interface GoogleRectangleOptions extends GoogleMapShapeOptions {
  bounds: GoogleLatLngBounds;
}

export interface GoogleGroundOverlay extends GoogleMapOverlay {
}

export interface GoogleGroundOverlayOptions {
  map: GoogleMap | null;
  opacity: number;
  clickable: boolean;
}

export interface GoogleMapTypeIdValues {
  SATELLITE?: string;
  HYBRID?: string;
  ROADMAP?: string;
  TERRAIN?: string;
}

export interface GoogleMapsApi {
  LatLng: new (lat: number, lng: number) => GoogleLatLng;
  LatLngBounds: new (southWest: GoogleLatLng, northEast: GoogleLatLng) => GoogleLatLngBounds;
  Map: new (container: HTMLElement, options: GoogleMapOptions) => GoogleMap;
  OverlayView: GoogleOverlayViewConstructor;
  Polygon: new (options: GooglePolygonOptions) => GooglePolygon;
  Polyline: new (options: GooglePolylineOptions) => GooglePolyline;
  Circle: new (options: GoogleCircleOptions) => GoogleCircle;
  Rectangle: new (options: GoogleRectangleOptions) => GoogleRectangle;
  GroundOverlay: new (
    imageUrl: string,
    bounds: GoogleLatLngBounds,
    options: GoogleGroundOverlayOptions
  ) => GoogleGroundOverlay;
  MapTypeId?: GoogleMapTypeIdValues;
  ZoomControlStyle?: { LARGE?: string | number };
  ControlPosition?: { TOP_RIGHT?: string | number };
  event: GoogleMapsEvent;
}

export interface GoogleMapsNamespace {
  maps: GoogleMapsApi;
}
