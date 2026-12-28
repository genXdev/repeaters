import type {
  IMapBoundsOverlay,
  IMapCircle,
  IMapContext,
  IMapDomOverlay,
  IMapImageOverlay,
  IMapLayerOverlay,
  IMapMarker,
  IMapPolyline,
  IMapRectangle,
  LatLon,
  MapCircleOptions,
  MapDomOverlayOptions,
  MapEventName,
  MapEventPayload,
  MapImageOverlayOptions,
  MapLayerDrawContext,
  MapLayerOverlayOptions,
  MapMarkerOptions,
  MapPixel,
  MapPolylineOptions,
  MapRectangleOptions,
  MapShapeEventName,
  MapShapeStyleOptions
} from "./RepeaterMapContext.js";
import type { MapBounds, MapOverlayFrame } from "../shared/RepeaterModels.js";
import type { RepeaterMapCreateOptions } from "./RepeaterMapProvider.js";
import type { RepeaterKmlPolygon } from "./RepeaterKml.js";
import { DefaultRepeaterMapCenter, getDefaultRepeaterMapZoom } from "./RepeaterMapDefaults.js";
import { resolveOverlayFrameBounds } from "./RepeaterMapOverlayFrame.js";
import { wgs84DestinationPoint } from "../shared/RepeaterGeo.js";
import { clamp } from "../shared/RepeaterMath.js";
import { attachMapUserInteractionDetector } from "./RepeaterMapUserInteraction.js";
import { getMapLibreStyleDefinition } from "./MapLibreMapStyles.js";
import type { MapLibreStyleDefinition } from "./MapLibreMapStyles.js";
import type {
  MapLibreEvent,
  MapLibreMap,
  MapLibreModule
} from "./MapLibreSdk.js";
import { getRepeaterTheme, getRepeaterThemeColor, isRepeaterThemeDark } from "../theming/RepeaterTheme.js";
import type { RepeaterThemeName } from "../theming/RepeaterTheme.js";

const DarkThemeCountryOverlayOpacityFactor: number = 0.72;
const ShapeHitTolerancePixels: number = 4;
const CountryHighlightSourceId: string = "repeater-country-highlight";

type ProjectFunction = (lat: number, lon: number) => MapPixel | null;

interface DomOverlayRecord {
  element: HTMLElement;
  lat: number;
  lon: number;
  anchorX?: string;
  anchorY?: string;
  visible: boolean;
}

interface BoundsOverlayRecord {
  element: HTMLElement;
  bounds: MapBounds;
  visible: boolean;
  onDraw?: (heightPixels: number) => void;
}

interface LayerOverlayRecord {
  element: HTMLElement | SVGElement;
  draw: (context: MapLayerDrawContext) => void;
  visible: boolean;
}

interface ImageOverlayRecord {
  sourceId: string;
  layerId: string;
  options: MapImageOverlayOptions;
  allowedTypes: string[] | null;
  visible: boolean;
  added: boolean;
  frameShape: MapLibreRectangleShape | null;
}

interface CrispStroke {
  devicePixelRatio: number;
  offset: number;
}

interface MapLibreGeoJsonFeature {
  type: "Feature";
  properties: {
    fillColor: string;
    fillOpacity: number;
    outline: boolean;
  };
  geometry: {
    type: "Polygon";
    coordinates: number[][][];
  };
}

interface MapLibreGeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: MapLibreGeoJsonFeature[];
}

function applyCrispStroke(context: CanvasRenderingContext2D, strokeWeight: number): CrispStroke {
  const devicePixelRatio: number = window.devicePixelRatio || 1;
  const deviceWidth: number = Math.max(1, Math.ceil(strokeWeight * devicePixelRatio - 1e-6));
  context.lineWidth = deviceWidth / devicePixelRatio;
  return {
    devicePixelRatio: devicePixelRatio,
    offset: deviceWidth % 2 === 1 ? 0.5 : 0
  };
}

function snapStrokeEdge(value: number, stroke: CrispStroke): number {
  return (Math.round(value * stroke.devicePixelRatio - stroke.offset) + stroke.offset) / stroke.devicePixelRatio;
}

function getOverlayFrameColor(frame: MapOverlayFrame): string {
  return frame.color ?? getRepeaterThemeColor("--repeater-color-curacao-border", "#184777");
}

abstract class MapLibreVectorShape {
  public zIndex: number = 0;
  public sequence: number = 0;
  public visible: boolean = true;
  public clickable: boolean = true;
  private readonly listeners: Map<MapShapeEventName, Set<() => void>> = new Map<MapShapeEventName, Set<() => void>>();

  protected constructor(protected readonly owner: MapLibreMapContext) { }

  public addListener(eventName: MapShapeEventName, handler: () => void): () => void {
    let handlers: Set<() => void> | undefined = this.listeners.get(eventName);
    if (!handlers) {
      handlers = new Set<() => void>();
      this.listeners.set(eventName, handlers);
    }
    handlers.add(handler);
    return (): void => {
      handlers?.delete(handler);
    };
  }

  public fire(eventName: MapShapeEventName): void {
    const handlers: Set<() => void> | undefined = this.listeners.get(eventName);
    if (!handlers) return;
    for (const handler of Array.from(handlers)) handler();
  }

  public setZIndex(zIndex: number): void {
    if (this.zIndex === zIndex) return;
    this.zIndex = zIndex;
    this.owner.invalidateShapeOrder();
  }

  public remove(): void {
    this.owner.removeShape(this);
  }

  public abstract draw(context: CanvasRenderingContext2D, project: ProjectFunction): void;

  public abstract hitTest(x: number, y: number, project: ProjectFunction): boolean;
}

class MapLibrePolylineShape extends MapLibreVectorShape implements IMapPolyline {
  private path: LatLon[] = [];
  private strokeColor: string = "#ffffff";
  private strokeOpacity: number = 0.9;
  private strokeWeight: number = 2;

  constructor(owner: MapLibreMapContext, options: MapPolylineOptions) {
    super(owner);
    this.path = options.path.map((point: LatLon): LatLon => ({ lat: point.lat, lon: point.lon }));
    this.strokeColor = options.strokeColor ?? "#ffffff";
    this.strokeOpacity = options.strokeOpacity ?? 0.9;
    this.strokeWeight = options.strokeWeight ?? 2;
    this.zIndex = options.zIndex ?? 1;
  }

  public setPath(path: LatLon[]): void {
    this.path = path.map((point: LatLon): LatLon => ({ lat: point.lat, lon: point.lon }));
    this.owner.scheduleFrame();
  }

  public setStrokeColor(strokeColor: string): void {
    this.strokeColor = strokeColor;
    this.owner.scheduleFrame();
  }

  public setStrokeOpacity(strokeOpacity: number): void {
    this.strokeOpacity = strokeOpacity;
    this.owner.scheduleFrame();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.owner.scheduleFrame();
  }

  public draw(context: CanvasRenderingContext2D, project: ProjectFunction): void {
    if (!this.visible || this.strokeOpacity <= 0 || this.strokeWeight <= 0 || this.path.length < 2) return;
    context.globalAlpha = this.strokeOpacity;
    context.strokeStyle = this.strokeColor;
    applyCrispStroke(context, this.strokeWeight);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    let started: boolean = false;
    for (const point of this.path) {
      const pixel: MapPixel | null = project(point.lat, point.lon);
      if (!pixel) continue;
      if (!started) {
        context.moveTo(pixel.x, pixel.y);
        started = true;
      } else {
        context.lineTo(pixel.x, pixel.y);
      }
    }
    if (started) context.stroke();
    context.globalAlpha = 1;
  }

  public hitTest(x: number, y: number, project: ProjectFunction): boolean {
    if (!this.visible || !this.clickable || this.strokeOpacity <= 0 || this.path.length < 2) return false;
    const tolerance: number = Math.max(ShapeHitTolerancePixels, this.strokeWeight / 2 + ShapeHitTolerancePixels);
    let previous: MapPixel | null = null;
    for (const point of this.path) {
      const pixel: MapPixel | null = project(point.lat, point.lon);
      if (pixel && previous && distanceToSegment(x, y, previous.x, previous.y, pixel.x, pixel.y) <= tolerance) {
        return true;
      }
      previous = pixel;
    }
    return false;
  }
}

class MapLibreCircleShape extends MapLibreVectorShape implements IMapCircle {
  private lat: number;
  private lon: number;
  private radiusMeters: number;
  private strokeColor: string;
  private strokeOpacity: number;
  private strokeWeight: number;
  private fillColor: string;
  private fillOpacity: number;

  constructor(owner: MapLibreMapContext, options: MapCircleOptions) {
    super(owner);
    this.lat = options.lat;
    this.lon = options.lon;
    this.radiusMeters = options.radiusMeters;
    this.strokeColor = options.strokeColor ?? "#ffffff";
    this.strokeOpacity = options.strokeOpacity ?? 0.8;
    this.strokeWeight = options.strokeWeight ?? 2;
    this.fillColor = options.fillColor ?? "#ffffff";
    this.fillOpacity = options.fillOpacity ?? 0.15;
    this.zIndex = options.zIndex ?? 1;
    this.visible = options.visible ?? true;
    this.clickable = options.clickable ?? true;
  }

  public setCenter(lat: number, lon: number): void {
    this.lat = lat;
    this.lon = lon;
    this.owner.scheduleFrame();
  }

  public setRadius(radiusMeters: number): void {
    this.radiusMeters = radiusMeters;
    this.owner.scheduleFrame();
  }

  public setStrokeOpacity(strokeOpacity: number): void {
    this.strokeOpacity = strokeOpacity;
    this.owner.scheduleFrame();
  }

  public setOptions(options: MapShapeStyleOptions): void {
    if (options.strokeColor !== undefined) this.strokeColor = options.strokeColor;
    if (options.strokeOpacity !== undefined) this.strokeOpacity = options.strokeOpacity;
    if (options.strokeWeight !== undefined) this.strokeWeight = options.strokeWeight;
    if (options.fillColor !== undefined) this.fillColor = options.fillColor;
    if (options.fillOpacity !== undefined) this.fillOpacity = options.fillOpacity;
    if (options.visible !== undefined) this.visible = options.visible;
    if (options.zIndex !== undefined) this.setZIndex(options.zIndex);
    this.owner.scheduleFrame();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.owner.scheduleFrame();
  }

  private pixelCircle(project: ProjectFunction): { x: number; y: number; radius: number } | null {
    if (this.radiusMeters <= 0) return null;
    const center: MapPixel | null = project(this.lat, this.lon);
    if (!center) return null;
    const eastPoint: LatLon = wgs84DestinationPoint({ lat: this.lat, lon: this.lon }, this.radiusMeters, 90);
    const eastPixel: MapPixel | null = project(eastPoint.lat, eastPoint.lon);
    if (!eastPixel) return null;
    const radius: number = Math.hypot(eastPixel.x - center.x, eastPixel.y - center.y);
    if (!Number.isFinite(radius) || radius <= 0) return null;
    return { x: center.x, y: center.y, radius: radius };
  }

  public draw(context: CanvasRenderingContext2D, project: ProjectFunction): void {
    if (!this.visible) return;
    const circle = this.pixelCircle(project);
    if (!circle) return;

    if (this.fillOpacity > 0) {
      context.globalAlpha = this.fillOpacity;
      context.fillStyle = this.fillColor;
      context.beginPath();
      context.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2);
      context.fill();
    }

    if (this.strokeOpacity > 0 && this.strokeWeight > 0) {
      context.globalAlpha = this.strokeOpacity;
      context.strokeStyle = this.strokeColor;
      applyCrispStroke(context, this.strokeWeight);
      context.beginPath();
      context.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2);
      context.stroke();
    }

    context.globalAlpha = 1;
  }

  public hitTest(x: number, y: number, project: ProjectFunction): boolean {
    if (!this.visible || !this.clickable) return false;
    const circle = this.pixelCircle(project);
    if (!circle) return false;
    const tolerance: number = Math.max(this.strokeWeight / 2, ShapeHitTolerancePixels);
    return Math.hypot(x - circle.x, y - circle.y) <= circle.radius + tolerance;
  }
}

class MapLibreRectangleShape extends MapLibreVectorShape implements IMapRectangle {
  private bounds: MapBounds;
  private strokeColor: string;
  private strokeOpacity: number;
  private strokeWeight: number;
  private fillColor: string;
  private fillOpacity: number;

  constructor(owner: MapLibreMapContext, options: MapRectangleOptions) {
    super(owner);
    this.bounds = options.bounds;
    this.strokeColor = options.strokeColor ?? "#ffffff";
    this.strokeOpacity = options.strokeOpacity ?? 0.8;
    this.strokeWeight = options.strokeWeight ?? 2;
    this.fillColor = options.fillColor ?? "#ffffff";
    this.fillOpacity = options.fillOpacity ?? 0.15;
    this.zIndex = options.zIndex ?? 1;
    this.visible = options.visible ?? true;
  }

  public setBounds(bounds: MapBounds): void {
    this.bounds = bounds;
    this.owner.scheduleFrame();
  }

  public setOptions(options: MapShapeStyleOptions): void {
    if (options.strokeColor !== undefined) this.strokeColor = options.strokeColor;
    if (options.strokeOpacity !== undefined) this.strokeOpacity = options.strokeOpacity;
    if (options.strokeWeight !== undefined) this.strokeWeight = options.strokeWeight;
    if (options.fillColor !== undefined) this.fillColor = options.fillColor;
    if (options.fillOpacity !== undefined) this.fillOpacity = options.fillOpacity;
    if (options.visible !== undefined) this.visible = options.visible;
    if (options.zIndex !== undefined) this.setZIndex(options.zIndex);
    this.owner.scheduleFrame();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.owner.scheduleFrame();
  }

  private pixelRect(project: ProjectFunction): { x: number; y: number; width: number; height: number } | null {
    const southWest: MapPixel | null = project(this.bounds.southWest.lat, this.bounds.southWest.lon);
    const northEast: MapPixel | null = project(this.bounds.northEast.lat, this.bounds.northEast.lon);
    if (!southWest || !northEast) return null;
    return {
      x: Math.min(southWest.x, northEast.x),
      y: Math.min(southWest.y, northEast.y),
      width: Math.abs(northEast.x - southWest.x),
      height: Math.abs(southWest.y - northEast.y)
    };
  }

  public draw(context: CanvasRenderingContext2D, project: ProjectFunction): void {
    if (!this.visible) return;
    const rect = this.pixelRect(project);
    if (!rect) return;

    if (this.fillOpacity > 0) {
      context.globalAlpha = this.fillOpacity;
      context.fillStyle = this.fillColor;
      context.fillRect(rect.x, rect.y, rect.width, rect.height);
    }

    if (this.strokeOpacity > 0 && this.strokeWeight > 0) {
      context.globalAlpha = this.strokeOpacity;
      context.strokeStyle = this.strokeColor;
      const stroke: CrispStroke = applyCrispStroke(context, this.strokeWeight);
      const left: number = snapStrokeEdge(rect.x, stroke);
      const top: number = snapStrokeEdge(rect.y, stroke);
      const minimumSpan: number = 1 / stroke.devicePixelRatio;
      const right: number = Math.max(left + minimumSpan, snapStrokeEdge(rect.x + rect.width, stroke));
      const bottom: number = Math.max(top + minimumSpan, snapStrokeEdge(rect.y + rect.height, stroke));
      context.strokeRect(left, top, right - left, bottom - top);
    }

    context.globalAlpha = 1;
  }

  public hitTest(x: number, y: number, project: ProjectFunction): boolean {
    if (!this.visible || !this.clickable) return false;
    const rect = this.pixelRect(project);
    if (!rect) return false;
    const tolerance: number = Math.max(this.strokeWeight / 2, ShapeHitTolerancePixels);
    return x >= rect.x - tolerance && x <= rect.x + rect.width + tolerance &&
      y >= rect.y - tolerance && y <= rect.y + rect.height + tolerance;
  }
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx: number = x2 - x1;
  const dy: number = y2 - y1;
  const lengthSquared: number = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(px - x1, py - y1);
  const t: number = clamp(((px - x1) * dx + (py - y1) * dy) / lengthSquared, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export class MapLibreMapContext implements IMapContext {

  private readonly map: MapLibreMap;
  private readonly container: HTMLElement;
  private readonly defaultBounds: MapBounds | null;
  private readonly vectorCanvas: HTMLCanvasElement;
  private readonly belowDomLayer: HTMLElement;
  private readonly overlayLayer: HTMLElement;
  private readonly topDomLayer: HTMLElement;
  private readonly ownsTopDomLayer: boolean;
  private readonly shapes: MapLibreVectorShape[] = [];
  private shapeSequenceCounter: number = 0;
  private sortedShapesCache: MapLibreVectorShape[] = [];
  private shapeOrderDirty: boolean = true;
  private hoveredShape: MapLibreVectorShape | null = null;
  private readonly positionedOverlays: Set<DomOverlayRecord> = new Set<DomOverlayRecord>();
  private readonly boundsOverlays: Set<BoundsOverlayRecord> = new Set<BoundsOverlayRecord>();
  private readonly layerOverlays: Set<LayerOverlayRecord> = new Set<LayerOverlayRecord>();
  private readonly imageOverlays: Set<ImageOverlayRecord> = new Set<ImageOverlayRecord>();
  private readonly customEventListeners: Map<string, Set<(payload?: MapEventPayload) => void>> =
    new Map<string, Set<(payload?: MapEventPayload) => void>>();
  private detachUserInteractionDetector: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private frameHandle: number = 0;
  private currentTheme: RepeaterThemeName;
  private currentMapType: string = "terrain";
  private styleReady: boolean = false;
  private highlightCountry: boolean;
  private countryFeatures: RepeaterKmlPolygon[] | null = null;
  private destroyed: boolean = false;
  private loaded: boolean = false;
  private loadPromise: Promise<void>;
  private resolveLoad: (() => void) | null = null;
  private rejectLoad: ((error: Error) => void) | null = null;

  constructor(private readonly maplibre: MapLibreModule, options: RepeaterMapCreateOptions) {
    this.container = options.container;
    this.defaultBounds = options.defaultBounds ?? null;
    this.highlightCountry = options.highlightCountry;
    this.countryFeatures = options.countryPolygons && options.countryPolygons.length > 0
      ? Array.from(options.countryPolygons)
      : null;
    this.currentTheme = options.theme;
    const styleDefinition: MapLibreStyleDefinition = getMapLibreStyleDefinition(this.currentTheme);

    this.loadPromise = new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
      this.resolveLoad = resolve;
      this.rejectLoad = reject;
    });

    this.map = new maplibre.Map({
      container: options.container,
      style: styleDefinition.styleUrl,
      center: [DefaultRepeaterMapCenter.lon, DefaultRepeaterMapCenter.lat],
      zoom: getDefaultRepeaterMapZoom(),
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0
    });

    this.map.addControl(new maplibre.NavigationControl({
      showCompass: false,
      showZoom: true,
      visualizePitch: false
    }), "top-right");
    this.map.addControl(new maplibre.AttributionControl({ compact: true }), "bottom-left");

    try {
      this.map.touchZoomRotate?.disableRotation?.();
      this.map.keyboard?.disableRotation?.();
    } catch (error) {
      // rotation is optional to disable
    }

    this.vectorCanvas = document.createElement("canvas");
    this.vectorCanvas.className = "repeater-maplibre-vector-layer";
    this.vectorCanvas.style.position = "absolute";
    this.vectorCanvas.style.left = "0";
    this.vectorCanvas.style.top = "0";
    this.vectorCanvas.style.width = "100%";
    this.vectorCanvas.style.height = "100%";
    this.vectorCanvas.style.pointerEvents = "none";
    this.vectorCanvas.style.zIndex = "1";

    this.belowDomLayer = this.createOverlayRoot("repeater-maplibre-below-layer", "0");
    this.overlayLayer = this.createOverlayRoot("repeater-maplibre-overlay-layer", "1");
    this.ownsTopDomLayer = !options.topOverlayContainer;
    this.topDomLayer = options.topOverlayContainer
      ?? this.createOverlayRoot("repeater-maplibre-top-layer", "4500");

    this.container.appendChild(this.vectorCanvas);
    this.container.appendChild(this.belowDomLayer);
    this.container.appendChild(this.overlayLayer);
    if (this.ownsTopDomLayer) this.container.appendChild(this.topDomLayer);

    this.map.on("style.load", this.onStyleLoad);
    this.map.on("load", this.onLoad);
    this.map.on("error", this.onMapError);
    this.map.on("mousemove", this.onLibreMouseMove);
    this.map.on("click", this.onLibreClick);
    this.map.on("mouseout", this.onLibreMouseOut);
    this.map.on("move", this.onViewportChanged);
    this.map.on("zoom", this.onViewportChanged);
    this.map.on("resize", this.onViewportChanged);
    this.map.on("rotate", this.onViewportChanged);
    this.map.on("pitch", this.onViewportChanged);
    this.container.addEventListener("mouseleave", this.onContainerMouseLeave);
    this.belowDomLayer.addEventListener("mouseover", this.onOverlayLayerMouseOver);
    this.overlayLayer.addEventListener("mouseover", this.onOverlayLayerMouseOver);
    this.detachUserInteractionDetector = attachMapUserInteractionDetector(
      this.container,
      ".maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out",
      (kind): void => this.emitCustomEvent("user_view_changed", { kind: kind }));

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver((): void => {
        if (this.destroyed) return;
        this.map.resize();
        this.scheduleFrame();
      });
      this.resizeObserver.observe(this.container);
    }

  }

  public whenLoaded(): Promise<void> {
    return this.loadPromise;
  }

  private createOverlayRoot(className: string, zIndex: string): HTMLElement {
    const root: HTMLElement = document.createElement("div");
    root.className = className;
    root.style.position = "absolute";
    root.style.left = "0";
    root.style.top = "0";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.overflow = "visible";
    root.style.pointerEvents = "none";
    root.style.zIndex = zIndex;
    return root;
  }

  private onLoad = (): void => {
    this.loaded = true;
    this.resolveLoad?.();
    this.resolveLoad = null;
    this.rejectLoad = null;
    this.scheduleFrame();
  };

  private onMapError = (event?: MapLibreEvent): void => {
    if (this.loaded || this.styleReady || this.rejectLoad === null) return;
    const message: string = String(event?.error?.message ?? event?.error ?? "MapLibre GL map failed to load");
    this.rejectLoad(new Error(message));
    this.rejectLoad = null;
    this.resolveLoad = null;
  };

  private onStyleLoad = (): void => {
    if (this.destroyed) return;
    this.styleReady = true;
    const styleDefinition: MapLibreStyleDefinition = getMapLibreStyleDefinition(this.currentTheme);
    styleDefinition.applyRestyle?.(this.map);
    this.applyImageOverlaysToStyle();
    this.syncCountryHighlight();
    this.scheduleFrame();
    this.emitCustomEvent("maptype_changed");
  };

  private onViewportChanged = (): void => {
    if (this.destroyed) return;
    this.scheduleFrame();
  };

  private onLibreMouseMove = (event?: MapLibreEvent): void => {
    if (this.destroyed) return;
    const point: { x: number; y: number } | undefined = event?.point;
    if (!point) return;
    const shape: MapLibreVectorShape | null = this.findTopShape(point.x, point.y);
    if (shape === this.hoveredShape) return;
    const previous: MapLibreVectorShape | null = this.hoveredShape;
    this.hoveredShape = shape;
    if (previous) previous.fire("mouseout");
    if (shape) shape.fire("mouseover");
  };

  private onLibreClick = (event?: MapLibreEvent): void => {
    if (this.destroyed) return;
    const point: { x: number; y: number } | undefined = event?.point;
    if (!point) return;
    const shape: MapLibreVectorShape | null = this.findTopShape(point.x, point.y);
    if (shape) shape.fire("click");
  };

  private onLibreMouseOut = (): void => {
    this.clearHoveredShape();
  };

  private onContainerMouseLeave = (): void => {
    this.clearHoveredShape();
  };

  private onOverlayLayerMouseOver = (): void => {
    this.clearHoveredShape();
  };

  private clearHoveredShape(): void {
    const previous: MapLibreVectorShape | null = this.hoveredShape;
    this.hoveredShape = null;
    if (previous) previous.fire("mouseout");
  }

  private findTopShape(x: number, y: number): MapLibreVectorShape | null {
    const project: ProjectFunction = (lat: number, lon: number): MapPixel | null => this.project(lat, lon);
    const shapes: MapLibreVectorShape[] = this.getSortedShapes();
    for (let index: number = shapes.length - 1; index >= 0; index--) {
      if (shapes[index].hitTest(x, y, project)) return shapes[index];
    }
    return null;
  }

  private getSortedShapes(): MapLibreVectorShape[] {
    if (this.shapeOrderDirty) {
      this.sortedShapesCache = this.shapes.slice().sort((left: MapLibreVectorShape, right: MapLibreVectorShape): number =>
        left.zIndex !== right.zIndex ? left.zIndex - right.zIndex : left.sequence - right.sequence);
      this.shapeOrderDirty = false;
    }
    return this.sortedShapesCache;
  }

  public addShape(shape: MapLibreVectorShape): void {
    shape.sequence = ++this.shapeSequenceCounter;
    this.shapes.push(shape);
    this.shapeOrderDirty = true;
    this.scheduleFrame();
  }

  public removeShape(shape: MapLibreVectorShape): void {
    const index: number = this.shapes.indexOf(shape);
    if (index >= 0) this.shapes.splice(index, 1);
    if (this.hoveredShape === shape) this.hoveredShape = null;
    this.shapeOrderDirty = true;
    this.scheduleFrame();
  }

  public invalidateShapeOrder(): void {
    this.shapeOrderDirty = true;
    this.scheduleFrame();
  }

  public scheduleFrame(): void {
    if (this.destroyed || this.frameHandle !== 0) return;
    this.frameHandle = requestAnimationFrame((): void => {
      this.frameHandle = 0;
      this.redrawVectorLayer();
      this.updateAllDomOverlays();
      this.redrawLayerOverlays();
    });
  }

  private redrawVectorLayer(): void {
    if (this.destroyed) return;
    const width: number = this.container.clientWidth;
    const height: number = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;
    const devicePixelRatio: number = window.devicePixelRatio || 1;
    const pixelWidth: number = Math.max(1, Math.round(width * devicePixelRatio));
    const pixelHeight: number = Math.max(1, Math.round(height * devicePixelRatio));
    if (this.vectorCanvas.width !== pixelWidth || this.vectorCanvas.height !== pixelHeight) {
      this.vectorCanvas.width = pixelWidth;
      this.vectorCanvas.height = pixelHeight;
    }
    const context: CanvasRenderingContext2D | null = this.vectorCanvas.getContext("2d");
    if (!context) return;
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);
    const project: ProjectFunction = (lat: number, lon: number): MapPixel | null => this.project(lat, lon);
    for (const shape of this.getSortedShapes()) {
      shape.draw(context, project);
    }
  }

  private updateAllDomOverlays(): void {
    if (this.destroyed) return;
    for (const record of this.positionedOverlays) this.updatePositionedOverlay(record);
    for (const record of this.boundsOverlays) this.updateBoundsOverlay(record);
  }

  private redrawLayerOverlays(): void {
    if (this.destroyed) return;
    for (const record of this.layerOverlays) this.drawLayerOverlay(record);
  }

  private updatePositionedOverlay(record: DomOverlayRecord): void {
    if (!record.visible) return;
    const pixel: MapPixel | null = this.project(record.lat, record.lon);
    if (!pixel) return;
    record.element.style.position = "absolute";
    record.element.style.left = pixel.x + "px";
    record.element.style.top = pixel.y + "px";
    const transformParts: string[] = [];
    if (record.anchorX) transformParts.push("translate(" + record.anchorX + ", 0)");
    if (record.anchorY) transformParts.push("translate(0, " + record.anchorY + ")");
    record.element.style.transform = transformParts.join(" ");
  }

  private updateBoundsOverlay(record: BoundsOverlayRecord): void {
    if (!record.visible) return;
    const southWest: MapPixel | null = this.project(record.bounds.southWest.lat, record.bounds.southWest.lon);
    const northEast: MapPixel | null = this.project(record.bounds.northEast.lat, record.bounds.northEast.lon);
    if (!southWest || !northEast) return;
    const left: number = Math.min(southWest.x, northEast.x);
    const top: number = Math.min(southWest.y, northEast.y);
    const width: number = Math.abs(northEast.x - southWest.x);
    const height: number = Math.abs(southWest.y - northEast.y);
    record.element.style.position = "absolute";
    record.element.style.left = left + "px";
    record.element.style.top = top + "px";
    record.element.style.width = width + "px";
    record.element.style.height = height + "px";
    if (record.onDraw) record.onDraw(height);
  }

  private drawLayerOverlay(record: LayerOverlayRecord): void {
    if (!record.visible || this.destroyed) return;
    const width: number = this.container.clientWidth;
    const height: number = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;
    const project: (lat: number, lon: number) => MapPixel | null =
      (lat: number, lon: number): MapPixel | null => this.project(lat, lon);
    record.draw({ width: width, height: height, project: project });
  }

  public getMapElement(): HTMLElement {
    return this.container;
  }

  public getCenter(): LatLon {
    const center = this.map.getCenter();
    return { lat: center.lat, lon: center.lng };
  }

  public getZoom(): number {
    return Number(this.map.getZoom() ?? 0);
  }

  public getMapTypeId(): string {
    return this.currentMapType;
  }

  public setMapTypeId(mapTypeId: string): void {
    const nextType: string = mapTypeId === "roadmap" ? "roadmap" : "terrain";
    if (nextType === this.currentMapType) return;
    this.currentMapType = nextType;
    this.applyImageOverlayVisibility();
    this.syncCountryHighlight();
    this.emitCustomEvent("maptype_changed");
  }

  public resize(): void {
    if (this.destroyed) return;
    this.map.resize();
    this.scheduleFrame();
  }

  public setDraggableCursor(cursor: string): void {
    try {
      this.map.getCanvas().style.cursor = cursor ?? "";
    } catch (error) {
      // cursor is optional
    }
  }

  public setHighlightCountry(enabled: boolean): void {
    this.highlightCountry = enabled;
    this.syncCountryHighlight();
  }

  public refreshTheme(): void {
    if (this.destroyed) return;
    this.currentTheme = getRepeaterTheme();
    for (const record of this.imageOverlays) {
      if (record.frameShape && record.options.frame) {
        const color: string = getOverlayFrameColor(record.options.frame);
        record.frameShape.setOptions({ strokeColor: color, fillColor: color });
      }
    }
    const styleDefinition: MapLibreStyleDefinition = getMapLibreStyleDefinition(this.currentTheme);
    this.styleReady = false;
    this.map.setStyle(styleDefinition.styleUrl, { diff: false });
  }

  public getBounds(): MapBounds | null {
    const bounds = this.map.getBounds();
    if (!bounds) return null;
    return {
      southWest: { lat: bounds.getSouth(), lon: bounds.getWest() },
      northEast: { lat: bounds.getNorth(), lon: bounds.getEast() }
    };
  }

  public resetView(): void {
    if (this.defaultBounds) {
      this.map.fitBounds([
        [this.defaultBounds.southWest.lon, this.defaultBounds.southWest.lat],
        [this.defaultBounds.northEast.lon, this.defaultBounds.northEast.lat]
      ], { padding: 0, duration: 0 });
      return;
    }
    this.map.jumpTo({
      center: [DefaultRepeaterMapCenter.lon, DefaultRepeaterMapCenter.lat],
      zoom: getDefaultRepeaterMapZoom()
    });
  }

  public setCenter(lat: number, lon: number): void {
    this.map.jumpTo({ center: [lon, lat] });
  }

  public panTo(lat: number, lon: number): void {
    this.map.panTo([lon, lat]);
  }

  public setZoom(zoom: number): void {
    this.map.jumpTo({ zoom: zoom });
  }

  public fitBounds(bounds: MapBounds): void {
    this.map.fitBounds([
      [bounds.southWest.lon, bounds.southWest.lat],
      [bounds.northEast.lon, bounds.northEast.lat]
    ]);
  }

  public project(lat: number, lon: number): MapPixel | null {
    try {
      const point = this.map.project([lon, lat]);
      return point ? { x: point.x, y: point.y } : null;
    } catch (error) {
      return null;
    }
  }

  public createMarker(options: MapMarkerOptions): IMapMarker {
    const element: HTMLElement = document.createElement("div");
    element.style.position = "relative";
    element.style.width = "0";
    element.style.height = "0";
    element.style.userSelect = "none";
    element.style.zIndex = String(options.zIndex ?? 1);
    if (options.title) element.title = options.title;

    const iconElement: HTMLImageElement = document.createElement("img");
    iconElement.alt = "";
    iconElement.draggable = false;
    iconElement.style.position = "absolute";
    iconElement.style.left = "0";
    iconElement.style.top = "0";
    iconElement.style.transform = "translate(-50%, -50%)";
    iconElement.style.display = "none";
    element.appendChild(iconElement);

    const labelElement: HTMLElement = document.createElement("span");
    labelElement.style.position = "absolute";
    labelElement.style.left = "0";
    labelElement.style.top = "0";
    labelElement.style.transform = "translate(-50%, -50%)";
    labelElement.style.color = "black";
    labelElement.style.fontFamily = "Arial, sans-serif";
    labelElement.style.fontSize = "0.6875em";
    labelElement.style.fontWeight = "bold";
    labelElement.style.lineHeight = "1";
    labelElement.style.whiteSpace = "nowrap";
    labelElement.style.pointerEvents = "none";
    labelElement.style.textShadow = "0 0 0.1875em white, 0 0 0.1875em white";
    element.appendChild(labelElement);

    const applyIcon = (icon: MapMarkerOptions["icon"] | null): void => {
      if (icon === undefined || icon === null) {
        iconElement.style.display = "none";
        return;
      }

      if (typeof icon === "string") {
        iconElement.style.width = "";
        iconElement.style.height = "";
        iconElement.src = icon;
        iconElement.style.display = "block";
        return;
      }

      iconElement.style.width = (icon.width ?? 24) + "px";
      iconElement.style.height = (icon.height ?? 24) + "px";
      iconElement.src = icon.url;
      iconElement.style.display = "block";
    };

    applyIcon(options.icon);
    labelElement.textContent = options.label ?? "";

    const overlay: IMapDomOverlay = this.createDomOverlay(element, {
      lat: options.lat,
      lon: options.lon,
      clickable: options.clickable !== false
    });

    return {
      setPosition: (lat: number, lon: number): void => overlay.setPosition(lat, lon),
      setIcon: (icon): void => applyIcon(icon),
      setLabel: (label: string | null): void => {
        labelElement.textContent = label ?? "";
      },
      setTitle: (title: string): void => {
        if (title) {
          element.title = title;
        } else {
          element.removeAttribute("title");
        }
      },
      setVisible: (visible: boolean): void => overlay.setVisible(visible),
      setZIndex: (zIndex: number): void => {
        element.style.zIndex = String(zIndex);
      },
      onClick: (handler: () => void): (() => void) => {
        element.addEventListener("click", handler);
        return (): void => element.removeEventListener("click", handler);
      },
      addListener: (eventName: MapShapeEventName, handler: () => void): (() => void) => {
        const domEventName: string = eventName === "mouseover"
          ? "mouseenter"
          : eventName === "mouseout" ? "mouseleave" : eventName;
        element.addEventListener(domEventName, handler);
        return (): void => element.removeEventListener(domEventName, handler);
      },
      remove: (): void => {
        overlay.remove();
      }
    };
  }

  public createPolyline(options: MapPolylineOptions): IMapPolyline {
    const shape: MapLibrePolylineShape = new MapLibrePolylineShape(this, options);
    this.addShape(shape);
    return shape;
  }

  public createCircle(options: MapCircleOptions): IMapCircle {
    const shape: MapLibreCircleShape = new MapLibreCircleShape(this, options);
    this.addShape(shape);
    return shape;
  }

  public createRectangle(options: MapRectangleOptions): IMapRectangle {
    const shape: MapLibreRectangleShape = new MapLibreRectangleShape(this, options);
    this.addShape(shape);
    return shape;
  }

  public createImageOverlay(options: MapImageOverlayOptions): IMapImageOverlay {
    this.imageOverlayCounter++;
    const record: ImageOverlayRecord = {
      sourceId: "repeater-image-source-" + this.imageOverlayCounter,
      layerId: "repeater-image-layer-" + this.imageOverlayCounter,
      options: options,
      allowedTypes: options.mapTypes && options.mapTypes.length > 0 ? options.mapTypes : null,
      visible: true,
      added: false,
      frameShape: null
    };
    this.imageOverlays.add(record);

    if (options.frame) {
      const frameBounds: MapBounds | null = resolveOverlayFrameBounds(options.bounds, options.frame);
      if (frameBounds) {
        const frameColor: string = getOverlayFrameColor(options.frame);
        const frameShape: MapLibreRectangleShape = new MapLibreRectangleShape(this, {
          bounds: frameBounds,
          strokeColor: frameColor,
          strokeOpacity: 1,
          strokeWeight: Math.max(1, options.frame.strokeWeight ?? 1),
          fillColor: frameColor,
          fillOpacity: 0,
          zIndex: 1,
          visible: false
        });
        frameShape.clickable = false;
        record.frameShape = frameShape;
        frameShape.visible = this.isImageOverlayVisible(record);
        this.addShape(frameShape);
      }
    }

    this.addImageOverlayToStyle(record);

    return {
      setVisible: (visible: boolean): void => {
        record.visible = visible;
        this.applyImageOverlayVisibilityToRecord(record);
      },
      remove: (): void => {
        this.imageOverlays.delete(record);
        this.removeImageOverlayFromStyle(record);
        record.frameShape?.remove();
        record.frameShape = null;
      }
    };
  }

  private imageOverlayCounter: number = 0;

  private isImageOverlayVisible(record: ImageOverlayRecord): boolean {
    return record.visible && (record.allowedTypes === null || record.allowedTypes.includes(this.currentMapType));
  }

  private addImageOverlayToStyle(record: ImageOverlayRecord): void {
    if (!this.styleReady || this.destroyed || record.added) return;
    const bounds: MapBounds = record.options.bounds;
    try {
      this.map.addSource(record.sourceId, {
        type: "image",
        url: record.options.imageUrl,
        coordinates: [
          [bounds.southWest.lon, bounds.northEast.lat],
          [bounds.northEast.lon, bounds.northEast.lat],
          [bounds.northEast.lon, bounds.southWest.lat],
          [bounds.southWest.lon, bounds.southWest.lat]
        ]
      });
      this.map.addLayer({
        id: record.layerId,
        type: "raster",
        source: record.sourceId,
        paint: {
          "raster-opacity": record.options.opacity ?? 1,
          "raster-fade-duration": 0
        },
        layout: {
          visibility: this.isImageOverlayVisible(record) ? "visible" : "none"
        }
      });
      record.added = true;
    } catch (error) {
      record.added = false;
    }
  }

  private removeImageOverlayFromStyle(record: ImageOverlayRecord): void {
    if (!record.added) return;
    record.added = false;
    try {
      if (this.map.getLayer(record.layerId)) this.map.removeLayer(record.layerId);
      if (this.map.getSource(record.sourceId)) this.map.removeSource(record.sourceId);
    } catch (error) {
      // layer may already be removed by a style change
    }
  }

  private applyImageOverlayVisibilityToRecord(record: ImageOverlayRecord): void {
    const visible: boolean = this.isImageOverlayVisible(record);
    record.frameShape?.setVisible(visible);
    if (!this.styleReady || !record.added) return;
    try {
      if (this.map.getLayer(record.layerId)) {
        this.map.setLayoutProperty(record.layerId, "visibility", visible ? "visible" : "none");
      }
    } catch (error) {
      // layer may be unavailable
    }
  }

  private applyImageOverlayVisibility(): void {
    for (const record of this.imageOverlays) this.applyImageOverlayVisibilityToRecord(record);
  }

  private applyImageOverlaysToStyle(): void {
    for (const record of this.imageOverlays) {
      record.added = false;
      this.addImageOverlayToStyle(record);
    }
  }

  public createDomOverlay(element: HTMLElement, options: MapDomOverlayOptions): IMapDomOverlay {
    const layer: HTMLElement = options.abovePlugins
      ? this.topDomLayer
      : options.belowVectors ? this.belowDomLayer : this.overlayLayer;
    element.style.position = "absolute";
    element.style.left = "0";
    element.style.top = "0";
    element.style.pointerEvents = options.clickable === false ? "none" : "auto";
    layer.appendChild(element);

    const record: DomOverlayRecord = {
      element: element,
      lat: options.lat,
      lon: options.lon,
      anchorX: options.anchorX,
      anchorY: options.anchorY,
      visible: true
    };
    this.positionedOverlays.add(record);
    this.updatePositionedOverlay(record);

    return {
      setPosition: (lat: number, lon: number): void => {
        record.lat = lat;
        record.lon = lon;
        this.updatePositionedOverlay(record);
      },
      setVisible: (visible: boolean): void => {
        record.visible = visible;
        element.style.display = visible ? "" : "none";
        if (visible) this.updatePositionedOverlay(record);
      },
      remove: (): void => {
        this.positionedOverlays.delete(record);
        element.remove();
      }
    };
  }

  public createLayerOverlay(element: HTMLElement | SVGElement, options: MapLayerOverlayOptions): IMapLayerOverlay {
    element.style.position = "absolute";
    element.style.left = "0";
    element.style.top = "0";
    element.style.zIndex = String(options.zIndex ?? 0);
    this.belowDomLayer.appendChild(element);

    const record: LayerOverlayRecord = {
      element: element,
      draw: options.draw,
      visible: true
    };
    this.layerOverlays.add(record);
    this.drawLayerOverlay(record);

    return {
      redraw: (): void => {
        this.drawLayerOverlay(record);
      },
      remove: (): void => {
        this.layerOverlays.delete(record);
        element.remove();
      }
    };
  }

  public createBoundsOverlay(
    element: HTMLElement,
    bounds: MapBounds,
    onDraw?: (heightPixels: number) => void
  ): IMapBoundsOverlay {
    element.style.position = "absolute";
    element.style.left = "0";
    element.style.top = "0";
    this.overlayLayer.appendChild(element);

    const record: BoundsOverlayRecord = {
      element: element,
      bounds: bounds,
      visible: true,
      onDraw: onDraw
    };
    this.boundsOverlays.add(record);
    this.updateBoundsOverlay(record);

    return {
      setBounds: (nextBounds: MapBounds): void => {
        record.bounds = nextBounds;
        this.updateBoundsOverlay(record);
      },
      setVisible: (visible: boolean): void => {
        record.visible = visible;
        element.style.display = visible ? "block" : "none";
        if (visible) this.updateBoundsOverlay(record);
      },
      remove: (): void => {
        this.boundsOverlays.delete(record);
        element.remove();
      }
    };
  }

  private syncCountryHighlight(): void {
    if (this.destroyed || !this.styleReady) return;
    const features: RepeaterKmlPolygon[] | null = this.countryFeatures;
    if (features === null || features.length === 0) return;
    const visible: boolean = this.highlightCountry && (this.currentMapType === "terrain" || this.currentMapType === "roadmap");
    const opacityFactor: number = isRepeaterThemeDark(this.currentTheme) ? DarkThemeCountryOverlayOpacityFactor : 1;
    try {
      if (!this.map.getSource(CountryHighlightSourceId)) {
        const geojson: MapLibreGeoJsonFeatureCollection = {
          type: "FeatureCollection",
          features: features.map((polygon: RepeaterKmlPolygon): MapLibreGeoJsonFeature => ({
            type: "Feature",
            properties: {
              fillColor: polygon.fillColor,
              fillOpacity: polygon.fillOpacity,
              outline: polygon.outline
            },
            geometry: {
              type: "Polygon",
              coordinates: polygon.rings.map((ring: LatLon[]): number[][] =>
                ring.map((point: LatLon): number[] => [point.lon, point.lat]))
            }
          }))
        };
        this.map.addSource(CountryHighlightSourceId, { type: "geojson", data: geojson });
        const beforeId: string | undefined = this.findFirstSymbolLayerId();
        this.map.addLayer({
          id: CountryHighlightSourceId + "-fill",
          type: "fill",
          source: CountryHighlightSourceId,
          paint: {
            "fill-color": ["get", "fillColor"],
            "fill-opacity": ["*", ["get", "fillOpacity"], opacityFactor]
          },
          layout: { visibility: visible ? "visible" : "none" }
        }, beforeId);
        this.map.addLayer({
          id: CountryHighlightSourceId + "-line",
          type: "line",
          source: CountryHighlightSourceId,
          filter: ["==", ["get", "outline"], true],
          paint: {
            "line-color": ["get", "fillColor"],
            "line-width": 1,
            "line-opacity": 1
          },
          layout: { visibility: visible ? "visible" : "none" }
        }, beforeId);
      } else {
        this.map.setPaintProperty(
          CountryHighlightSourceId + "-fill",
          "fill-opacity",
          ["*", ["get", "fillOpacity"], opacityFactor]);
        this.map.setLayoutProperty(CountryHighlightSourceId + "-fill", "visibility", visible ? "visible" : "none");
        if (this.map.getLayer(CountryHighlightSourceId + "-line")) {
          this.map.setLayoutProperty(CountryHighlightSourceId + "-line", "visibility", visible ? "visible" : "none");
        }
      }
    } catch (error) {
      // country highlight is optional
    }
  }

  private findFirstSymbolLayerId(): string | undefined {
    try {
      const style = this.map.getStyle();
      for (const layer of style.layers ?? []) {
        if (layer.type === "symbol" && layer.layout?.["text-field"]) return layer.id;
      }
    } catch (error) {
      // style may be unavailable
    }
    return undefined;
  }

  private mapLibreEventName(eventName: MapEventName): string {
    switch (eventName) {
      case "zoom_changed": return "zoom";
      case "bounds_changed": return "moveend";
      case "projection_changed": return "load";
      default: return eventName;
    }
  }

  public onMapEvent(eventName: MapEventName, handler: (payload?: MapEventPayload) => void): () => void {
    if (eventName === "maptype_changed" || eventName === "user_view_changed") {
      let listeners: Set<(payload?: MapEventPayload) => void> | undefined = this.customEventListeners.get(eventName);
      if (!listeners) {
        listeners = new Set<(payload?: MapEventPayload) => void>();
        this.customEventListeners.set(eventName, listeners);
      }
      listeners.add(handler);
      return (): void => {
        listeners?.delete(handler);
      };
    }

    const targetEvent: string = this.mapLibreEventName(eventName);
    const wrapped = (event?: MapLibreEvent): void => {
      if (eventName === "click" || eventName === "mousemove") {
        const lngLat = event?.lngLat;
        if (lngLat) {
          handler({ lat: lngLat.lat, lon: lngLat.lng });
          return;
        }
      }
      handler(event);
    };
    this.map.on(targetEvent, wrapped);
    return (): void => {
      this.map.off(targetEvent, wrapped);
    };
  }

  private emitCustomEvent(eventName: string, payload?: MapEventPayload): void {
    const listeners: Set<(payload?: MapEventPayload) => void> | undefined = this.customEventListeners.get(eventName);
    if (!listeners) return;
    for (const listener of Array.from(listeners)) listener(payload);
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.frameHandle !== 0) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = 0;
    }
    this.resizeObserver?.disconnect();
    this.container.removeEventListener("mouseleave", this.onContainerMouseLeave);
    this.detachUserInteractionDetector?.();
    this.detachUserInteractionDetector = null;

    for (const record of this.positionedOverlays) record.element.remove();
    this.positionedOverlays.clear();
    for (const record of this.boundsOverlays) record.element.remove();
    this.boundsOverlays.clear();
    for (const record of this.layerOverlays) record.element.remove();
    this.layerOverlays.clear();
    this.imageOverlays.clear();
    this.shapes.length = 0;
    this.sortedShapesCache = [];
    this.hoveredShape = null;
    this.customEventListeners.clear();

    this.vectorCanvas.remove();
    this.belowDomLayer.remove();
    this.overlayLayer.remove();
    if (this.ownsTopDomLayer) this.topDomLayer.remove();
    try {
      this.map.remove();
    } catch (error) {
      // map may already be removed
    }
    try {
      this.container.replaceChildren();
    } catch (error) {
      // container may already be detached
    }
  }
}
