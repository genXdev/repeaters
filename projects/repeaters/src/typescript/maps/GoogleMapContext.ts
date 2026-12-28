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
  MapLayerOverlayOptions,
  MapMarkerOptions,
  MapPixel,
  MapPolylineOptions,
  MapRectangleOptions,
  MapShapeEventName,
  MapShapeStyleOptions
} from "./RepeaterMapContext.js";
import type { MapBounds as Bounds, MapOverlayFrame } from "../shared/RepeaterModels.js";
import type { RepeaterKmlPolygon } from "./RepeaterKml.js";
import { getGoogleMapStyles } from "./GoogleMapStyles.js";
import type { GoogleMapStyle } from "./GoogleMapStyles.js";
import { DefaultRepeaterMapCenter, getDefaultRepeaterMapZoom } from "./RepeaterMapDefaults.js";
import { resolveOverlayFrameBounds } from "./RepeaterMapOverlayFrame.js";
import { getRepeaterTheme, getRepeaterThemeColor, isRepeaterThemeDark } from "../theming/RepeaterTheme.js";
import { attachMapUserInteractionDetector } from "./RepeaterMapUserInteraction.js";
import type {
  GoogleLatLng,
  GoogleLatLngBounds,
  GoogleLatLngLiteral,
  GoogleMap,
  GoogleMapEvent,
  GoogleMapOverlay,
  GoogleMapPoint,
  GoogleMapProjection,
  GoogleMapsNamespace,
  GoogleMapShapeOptions,
  GoogleMapTypeIdValues,
  GoogleOverlayView,
  GoogleOverlayViewConstructor,
  GoogleOverlayViewPrototype,
  GooglePolygon,
  GooglePolyline,
  GoogleCircle,
  GoogleRectangle,
  GoogleGroundOverlay
} from "./GoogleMapsSdk.js";

function toLatLng(google: GoogleMapsNamespace, lat: number, lon: number): GoogleLatLng {
  return new google.maps.LatLng(lat, lon);
}

function fromLatLng(latLng: GoogleLatLng): LatLon {
  return { lat: latLng.lat(), lon: latLng.lng() };
}

function toBounds(google: GoogleMapsNamespace, bounds: Bounds): GoogleLatLngBounds {
  return new google.maps.LatLngBounds(
    toLatLng(google, bounds.southWest.lat, bounds.southWest.lon),
    toLatLng(google, bounds.northEast.lat, bounds.northEast.lon)
  );
}

function fromBounds(bounds: GoogleLatLngBounds | null | undefined): Bounds | null {
  if (!bounds) return null;

  const southWest = bounds.getSouthWest();
  const northEast = bounds.getNorthEast();

  return {
    southWest: fromLatLng(southWest),
    northEast: fromLatLng(northEast)
  };
}

const DarkThemeCountryOverlayOpacityFactor: number = 0.72;

interface GoogleMapTypeOverlayEntry {
  overlay: GoogleMapOverlay;
  allowedTypes: string[] | null;
  colorResolver?: () => string;
}

interface PositionedOverlayInstance extends GoogleOverlayView {
  positionValue: GoogleLatLng;
  div: HTMLElement;
}

interface PositionedOverlayPrototype {
  onAdd(this: PositionedOverlayInstance): void;
  draw(this: PositionedOverlayInstance): void;
  onRemove(this: PositionedOverlayInstance): void;
}

interface PositionedOverlayConstructor {
  new (lat: number, lon: number): PositionedOverlayInstance;
  prototype: PositionedOverlayPrototype;
}

interface LayerOverlayInstance extends GoogleOverlayView {
  div: HTMLElement | SVGElement;
}

interface LayerOverlayPrototype {
  onAdd(this: LayerOverlayInstance): void;
  draw(this: LayerOverlayInstance): void;
  onRemove(this: LayerOverlayInstance): void;
}

interface LayerOverlayConstructor {
  new (): LayerOverlayInstance;
  prototype: LayerOverlayPrototype;
}

interface BoundsOverlayInstance extends GoogleOverlayView {
  boundsValue: GoogleLatLngBounds;
  div: HTMLElement;
}

interface BoundsOverlayPrototype {
  onAdd(this: BoundsOverlayInstance): void;
  draw(this: BoundsOverlayInstance): void;
  onRemove(this: BoundsOverlayInstance): void;
}

interface BoundsOverlayConstructor {
  new (boundsValue: GoogleLatLngBounds): BoundsOverlayInstance;
  prototype: BoundsOverlayPrototype;
}

function getOverlayFrameColor(frame: MapOverlayFrame): string {
  return frame.color ?? getRepeaterThemeColor("--repeater-color-curacao-border", "#184777");
}

export class GoogleMapContext implements IMapContext {

  private readonly map: GoogleMap;
  private readonly projectionOverlay: GoogleOverlayView;
  private readonly mapTypeOverlays: GoogleMapTypeOverlayEntry[] = [];
  private countryPolygons: Array<{ polygon: GooglePolygon; fillOpacity: number }> = [];
  private highlightCountry: boolean = true;
  private destroyed: boolean = false;
  private readonly defaultBounds: Bounds | null;
  private readonly customEventListeners: Map<string, Set<(payload?: MapEventPayload) => void>> =
    new Map<string, Set<(payload?: MapEventPayload) => void>>();
  private detachUserInteractionDetector: (() => void) | null = null;

  constructor(
    private readonly google: GoogleMapsNamespace,
    private readonly container: HTMLElement,
    countryPolygons?: ReadonlyArray<RepeaterKmlPolygon>,
    highlightCountry: boolean = true,
    defaultBounds?: Bounds | null,
    private readonly topOverlayContainer?: HTMLElement
  ) {
    this.highlightCountry = highlightCountry;
    this.defaultBounds = defaultBounds ?? null;
    const initialMapType: string = "terrain";

    this.map = new google.maps.Map(container, {
      center: { lat: DefaultRepeaterMapCenter.lat, lng: DefaultRepeaterMapCenter.lon },
      zoom: getDefaultRepeaterMapZoom(),
      mapTypeId: initialMapType,
      panControl: false,
      zoomControl: true,
      mapTypeControl: false,
      fullscreenControl: false,
      scaleControl: false,
      streetViewControl: false,
      overviewMapControl: false,
      zoomControlOptions: {
        style: google.maps.ZoomControlStyle?.LARGE,
        position: google.maps.ControlPosition?.TOP_RIGHT
      },
      styles: this.stylesForMapType(initialMapType)
    });

    if (countryPolygons && countryPolygons.length > 0) {
      this.createCountryOverlays(countryPolygons);
    }

    const self = this;
    const ProjectionOverlay = function (this: GoogleOverlayView): void {
      google.maps.OverlayView.call(this);
    } as unknown as GoogleOverlayViewConstructor;

    ProjectionOverlay.prototype = Object.create(google.maps.OverlayView.prototype) as GoogleOverlayViewPrototype;
    ProjectionOverlay.prototype.onAdd = function (this: GoogleOverlayView): void { };
    ProjectionOverlay.prototype.draw = function (this: GoogleOverlayView): void { };
    ProjectionOverlay.prototype.onRemove = function (this: GoogleOverlayView): void { };

    this.projectionOverlay = new ProjectionOverlay();
    this.projectionOverlay.setMap(this.map);

    google.maps.event.addListener(this.map, "maptype_changed", (): void => self.applyMapTypeOverlays());

    this.detachUserInteractionDetector = attachMapUserInteractionDetector(
      this.container,
      ".gm-control-active, [role='button']",
      (kind): void => this.emitCustomEvent("user_view_changed", { kind: kind }));
  }

  public getMapElement(): HTMLElement {
    return this.container;
  }

  public getCenter(): LatLon {
    return fromLatLng(this.map.getCenter());
  }

  public getZoom(): number {
    return this.map.getZoom() ?? 0;
  }

  public getMapTypeId(): string {
    return String(this.map.getMapTypeId?.() ?? "terrain");
  }

  public resize(): void {
    this.google.maps.event.trigger(this.map, "resize");
  }

  public setDraggableCursor(cursor: string): void {
    this.map.setOptions({ draggableCursor: cursor });
  }

  public setMapTypeId(mapTypeId: string): void {
    const mapTypeIds: GoogleMapTypeIdValues = this.google.maps.MapTypeId ?? {};
    const googleMapTypeId: string = mapTypeId === "satellite"
      ? (mapTypeIds.SATELLITE ?? "satellite")
      : mapTypeId === "hybrid"
        ? (mapTypeIds.HYBRID ?? "hybrid")
        : mapTypeId === "roadmap"
          ? (mapTypeIds.ROADMAP ?? "roadmap")
          : (mapTypeIds.TERRAIN ?? "terrain");
    this.map.setOptions({
      styles: this.stylesForMapType(mapTypeId),
      mapTypeId: googleMapTypeId
    });
    this.map.setMapTypeId(googleMapTypeId);
    this.updateKmlVisibility();
    this.applyMapTypeOverlays();
  }

  public setHighlightCountry(enabled: boolean): void {
    this.highlightCountry = enabled;
    this.updateKmlVisibility();
  }

  public refreshTheme(): void {
    this.map.setOptions({
      styles: this.stylesForMapType(this.getMapTypeId())
    });
    for (const entry of this.countryPolygons) {
      entry.polygon.setOptions({
        fillOpacity: this.getCountryFillOpacity(entry.fillOpacity)
      });
    }
    for (const entry of this.mapTypeOverlays) {
      if (entry.colorResolver) {
        const color: string = entry.colorResolver();
        entry.overlay.setOptions({ strokeColor: color, fillColor: color });
      }
    }
  }

  private getCountryFillOpacity(fillOpacity: number): number {
    return isRepeaterThemeDark(getRepeaterTheme())
      ? fillOpacity * DarkThemeCountryOverlayOpacityFactor
      : fillOpacity;
  }

  private stylesForMapType(mapTypeId: string): GoogleMapStyle[] {
    return mapTypeId === "terrain" || mapTypeId === "roadmap" ? getGoogleMapStyles(getRepeaterTheme()) : [];
  }

  private shouldShowKml(): boolean {
    return this.highlightCountry && this.stylesForMapType(this.getMapTypeId()).length > 0;
  }

  private updateKmlVisibility(): void {
    for (const entry of this.countryPolygons) {
      entry.polygon.setMap(this.shouldShowKml() ? this.map : null);
    }
  }

  private createCountryOverlays(polygons: ReadonlyArray<RepeaterKmlPolygon>): void {
    const google = this.google;
    for (const sourcePolygon of polygons) {
      const rings: GoogleLatLngLiteral[][] = sourcePolygon.rings.map((ring: LatLon[]): GoogleLatLngLiteral[] =>
        ring.map((point: LatLon): GoogleLatLngLiteral => ({ lat: point.lat, lng: point.lon })));

      const polygon: GooglePolygon = new google.maps.Polygon({
        paths: rings,
        clickable: false,
        fillColor: sourcePolygon.fillColor,
        fillOpacity: this.getCountryFillOpacity(sourcePolygon.fillOpacity),
        strokeOpacity: sourcePolygon.outline ? 1 : 0,
        strokeColor: sourcePolygon.fillColor,
        strokeWeight: sourcePolygon.outline ? 1 : 0,
        zIndex: 1,
        map: this.shouldShowKml() ? this.map : null
      });

      this.countryPolygons.push({ polygon: polygon, fillOpacity: sourcePolygon.fillOpacity });
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.detachUserInteractionDetector?.();
    this.detachUserInteractionDetector = null;
    this.customEventListeners.clear();
    for (const entry of this.mapTypeOverlays) entry.overlay.setMap(null);
    this.mapTypeOverlays.length = 0;
    for (const entry of this.countryPolygons) entry.polygon.setMap(null);
    this.countryPolygons.length = 0;
    this.projectionOverlay.setMap(null);
    try {
      this.container.replaceChildren();
    } catch (error) {
      // container may already be detached
    }
    try {
      this.topOverlayContainer?.replaceChildren();
    } catch (error) {
      // overlay container may already be detached
    }
  }

  public getBounds(): Bounds | null {
    return fromBounds(this.map.getBounds());
  }

  public resetView(): void {
    if (this.defaultBounds) {
      this.map.fitBounds(toBounds(this.google, this.defaultBounds));
      return;
    }
    this.setCenter(DefaultRepeaterMapCenter.lat, DefaultRepeaterMapCenter.lon);
    this.setZoom(getDefaultRepeaterMapZoom());
  }

  public setCenter(lat: number, lon: number): void {
    this.map.setCenter(toLatLng(this.google, lat, lon));
  }

  public panTo(lat: number, lon: number): void {
    this.map.panTo(toLatLng(this.google, lat, lon));
  }

  public setZoom(zoom: number): void {
    this.map.setZoom(zoom);
  }

  public fitBounds(bounds: Bounds): void {
    this.map.fitBounds(toBounds(this.google, bounds));
  }

  public project(lat: number, lon: number): MapPixel | null {
    const projection: GoogleMapProjection | null = this.projectionOverlay.getProjection?.() ?? null;
    if (!projection) return null;

    const position: GoogleLatLng = toLatLng(this.google, lat, lon);

    if (typeof projection.fromLatLngToContainerPixel === "function") {
      const pixel: GoogleMapPoint | null = projection.fromLatLngToContainerPixel(position);
      return pixel ? { x: pixel.x, y: pixel.y } : null;
    }

    if (typeof projection.fromLatLngToDivPixel === "function") {
      const pixel: GoogleMapPoint | null = projection.fromLatLngToDivPixel(position);
      return pixel ? { x: pixel.x, y: pixel.y } : null;
    }

    return null;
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
    labelElement.style.fontSize = "11px";
    labelElement.style.fontWeight = "bold";
    labelElement.style.lineHeight = "1";
    labelElement.style.whiteSpace = "nowrap";
    labelElement.style.pointerEvents = "none";
    labelElement.style.textShadow = "0 0 2px white, 0 0 2px white";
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
    const line: GooglePolyline = new this.google.maps.Polyline({
      path: options.path.map((point: LatLon): GoogleLatLng => toLatLng(this.google, point.lat, point.lon)),
      map: this.map,
      strokeColor: options.strokeColor ?? "#ffffff",
      strokeOpacity: options.strokeOpacity ?? 0.9,
      strokeWeight: options.strokeWeight ?? 2,
      zIndex: options.zIndex ?? 1
    });

    return {
      setPath: (path: LatLon[]): void => line.setPath(
        path.map((point: LatLon): GoogleLatLng => toLatLng(this.google, point.lat, point.lon))),
      setStrokeColor: (strokeColor: string): void => line.setOptions({ strokeColor: strokeColor }),
      setStrokeOpacity: (strokeOpacity: number): void => line.setOptions({ strokeOpacity: strokeOpacity }),
      setVisible: (visible: boolean): void => line.setVisible(visible),
      addListener: (eventName: MapShapeEventName, handler: () => void): (() => void) => {
        const listener = line.addListener(eventName, (): void => handler());
        return (): void => listener.remove();
      },
      remove: (): void => {
        line.setMap(null);
      }
    };
  }

  private buildShapeOptions(options: MapShapeStyleOptions): GoogleMapShapeOptions {
    const result: GoogleMapShapeOptions = {};
    if (options.strokeColor !== undefined) result.strokeColor = options.strokeColor;
    if (options.strokeOpacity !== undefined) result.strokeOpacity = options.strokeOpacity;
    if (options.strokeWeight !== undefined) result.strokeWeight = options.strokeWeight;
    if (options.fillColor !== undefined) result.fillColor = options.fillColor;
    if (options.fillOpacity !== undefined) result.fillOpacity = options.fillOpacity;
    if (options.zIndex !== undefined) result.zIndex = options.zIndex;
    if (options.visible !== undefined) result.visible = options.visible;
    return result;
  }

  public createCircle(options: MapCircleOptions): IMapCircle {
    const circle: GoogleCircle = new this.google.maps.Circle({
      center: toLatLng(this.google, options.lat, options.lon),
      radius: options.radiusMeters,
      map: this.map,
      strokeColor: options.strokeColor ?? "#ffffff",
      strokeOpacity: options.strokeOpacity ?? 0.8,
      strokeWeight: options.strokeWeight ?? 2,
      fillColor: options.fillColor ?? "#ffffff",
      fillOpacity: options.fillOpacity ?? 0.15,
      zIndex: options.zIndex ?? 1,
      visible: options.visible ?? true,
      clickable: options.clickable ?? true
    });

    return {
      setCenter: (lat: number, lon: number): void => circle.setCenter(toLatLng(this.google, lat, lon)),
      setRadius: (radiusMeters: number): void => circle.setRadius(radiusMeters),
      setStrokeOpacity: (strokeOpacity: number): void => circle.setOptions({ strokeOpacity: strokeOpacity }),
      setOptions: (style: MapShapeStyleOptions): void => circle.setOptions(this.buildShapeOptions(style)),
      addListener: (eventName: MapShapeEventName, handler: () => void): (() => void) => {
        const listener = circle.addListener(eventName, (): void => handler());
        return (): void => listener.remove();
      },
      setVisible: (visible: boolean): void => circle.setVisible(visible),
      remove: (): void => {
        circle.setMap(null);
      }
    };
  }

  public createRectangle(options: MapRectangleOptions): IMapRectangle {
    const rectangle: GoogleRectangle = new this.google.maps.Rectangle({
      bounds: toBounds(this.google, options.bounds),
      map: this.map,
      strokeColor: options.strokeColor ?? "#ffffff",
      strokeOpacity: options.strokeOpacity ?? 0.8,
      strokeWeight: options.strokeWeight ?? 2,
      fillColor: options.fillColor ?? "#ffffff",
      fillOpacity: options.fillOpacity ?? 0.15,
      zIndex: options.zIndex ?? 1,
      visible: options.visible ?? true
    });

    return {
      setBounds: (bounds: Bounds): void => rectangle.setBounds(toBounds(this.google, bounds)),
      setOptions: (style: MapShapeStyleOptions): void => rectangle.setOptions(this.buildShapeOptions(style)),
      addListener: (eventName: MapShapeEventName, handler: () => void): (() => void) => {
        const listener = rectangle.addListener(eventName, (): void => handler());
        return (): void => listener.remove();
      },
      setVisible: (visible: boolean): void => rectangle.setVisible(visible),
      remove: (): void => {
        rectangle.setMap(null);
      }
    };
  }

  public createImageOverlay(options: MapImageOverlayOptions): IMapImageOverlay {
    const allowedTypes: string[] | null = options.mapTypes && options.mapTypes.length > 0 ? options.mapTypes : null;
    const overlay: GoogleGroundOverlay = new this.google.maps.GroundOverlay(
      options.imageUrl,
      toBounds(this.google, options.bounds),
      {
        map: this.map,
        opacity: options.opacity ?? 1,
        clickable: false
      }
    );

    const overlayEntries: GoogleMapTypeOverlayEntry[] = [{
      overlay: overlay,
      allowedTypes: allowedTypes
    }];
    this.mapTypeOverlays.push(overlayEntries[0]);

    let frameOverlay: GoogleRectangle | null = null;
    if (options.frame) {
      const frameBounds: Bounds | null = resolveOverlayFrameBounds(options.bounds, options.frame);
      if (frameBounds) {
        const frame: MapOverlayFrame = options.frame;
        const frameColor: string = getOverlayFrameColor(frame);
        frameOverlay = new this.google.maps.Rectangle({
          bounds: toBounds(this.google, frameBounds),
          map: this.map,
          clickable: false,
          fillColor: frameColor,
          fillOpacity: 0,
          strokeColor: frameColor,
          strokeOpacity: 1,
          strokeWeight: Math.max(1, frame.strokeWeight ?? 1),
          zIndex: 10
        });
        const frameEntry: GoogleMapTypeOverlayEntry = {
          overlay: frameOverlay,
          allowedTypes: allowedTypes,
          colorResolver: (): string => getOverlayFrameColor(frame)
        };
        overlayEntries.push(frameEntry);
        this.mapTypeOverlays.push(frameEntry);
      }
    }

    this.applyMapTypeOverlays();

    return {
      setVisible: (visible: boolean): void => {
        overlay.setVisible(visible);
        frameOverlay?.setVisible(visible);
      },
      remove: (): void => {
        for (const entry of overlayEntries) {
          const index: number = this.mapTypeOverlays.indexOf(entry);
          if (index >= 0) this.mapTypeOverlays.splice(index, 1);
          entry.overlay.setMap(null);
        }
      }
    };
  }

  public createDomOverlay(element: HTMLElement, options: MapDomOverlayOptions): IMapDomOverlay {
    const google = this.google;
    const maps = google.maps;
    const topOverlayContainer: HTMLElement | undefined = this.topOverlayContainer;
    element.style.pointerEvents = options.clickable === false ? "none" : "auto";

    const PositionedOverlay = function (this: PositionedOverlayInstance, lat: number, lon: number): void {
      maps.OverlayView.call(this);
      this.positionValue = toLatLng(google, lat, lon);
      this.div = element;
    } as unknown as PositionedOverlayConstructor;

    PositionedOverlay.prototype = Object.create(maps.OverlayView.prototype) as PositionedOverlayPrototype;
    PositionedOverlay.prototype.onAdd = function (this: PositionedOverlayInstance): void {
      if (options.abovePlugins && topOverlayContainer) {
        topOverlayContainer.appendChild(this.div);
        return;
      }
      const pane = this.getPanes();
      if (options.belowVectors) {
        if (pane.overlayLayer.firstChild) {
          pane.overlayLayer.insertBefore(this.div, pane.overlayLayer.firstChild);
        } else {
          pane.overlayLayer.appendChild(this.div);
        }
        return;
      }
      (options.clickable === false ? pane.overlayLayer : pane.overlayMouseTarget).appendChild(this.div);
    };
    PositionedOverlay.prototype.draw = function (this: PositionedOverlayInstance): void {
      const projection = this.getProjection();
      if (!projection) return;

      const point: GoogleMapPoint | null = projection.fromLatLngToDivPixel(this.positionValue);
      if (!point) return;

      const transformParts: string[] = [];

      if (options.anchorX) transformParts.push("translate(" + options.anchorX + ", 0)");
      if (options.anchorY) transformParts.push("translate(0, " + options.anchorY + ")");

      this.div.style.position = "absolute";
      this.div.style.left = point.x + "px";
      this.div.style.top = point.y + "px";
      this.div.style.transform = transformParts.join(" ");
    };
    PositionedOverlay.prototype.onRemove = function (this: PositionedOverlayInstance): void {
      if (this.div.parentElement) {
        this.div.parentElement.removeChild(this.div);
      }
    };

    const overlay: PositionedOverlayInstance = new PositionedOverlay(options.lat, options.lon);
    overlay.setMap(this.map);

    return {
      setPosition: (lat: number, lon: number): void => {
        overlay.positionValue = toLatLng(google, lat, lon);
        overlay.draw();
      },
      setVisible: (visible: boolean): void => {
        element.style.display = visible ? "" : "none";
      },
      remove: (): void => {
        overlay.setMap(null);
      }
    };
  }

  public createLayerOverlay(element: HTMLElement | SVGElement, options: MapLayerOverlayOptions): IMapLayerOverlay {
    const google = this.google;
    const maps = google.maps;
    const container = this.container;

    const LayerOverlay = function (this: LayerOverlayInstance): void {
      maps.OverlayView.call(this);
      this.div = element;
    } as unknown as LayerOverlayConstructor;

    LayerOverlay.prototype = Object.create(maps.OverlayView.prototype) as LayerOverlayPrototype;
    LayerOverlay.prototype.onAdd = function (this: LayerOverlayInstance): void {
      const pane = this.getPanes();
      this.div.style.position = "absolute";
      this.div.style.left = "0";
      this.div.style.top = "0";
      this.div.style.zIndex = String(options.zIndex ?? 0);
      pane.overlayLayer.appendChild(this.div);
    };
    LayerOverlay.prototype.draw = function (this: LayerOverlayInstance): void {
      const projection = this.getProjection();
      if (!projection) return;

      const width: number = container.clientWidth;
      const height: number = container.clientHeight;
      const project = (lat: number, lon: number): MapPixel | null => {
        const pixel: GoogleMapPoint | null = projection.fromLatLngToDivPixel(toLatLng(google, lat, lon));
        return pixel ? { x: pixel.x, y: pixel.y } : null;
      };

      options.draw({ width: width, height: height, project: project });
    };
    LayerOverlay.prototype.onRemove = function (this: LayerOverlayInstance): void {
      if (this.div.parentElement) {
        this.div.parentElement.removeChild(this.div);
      }
    };

    const overlay: LayerOverlayInstance = new LayerOverlay();
    overlay.setMap(this.map);

    return {
      redraw: (): void => {
        overlay.draw();
      },
      remove: (): void => {
        overlay.setMap(null);
      }
    };
  }

  public createBoundsOverlay(
    element: HTMLElement,
    bounds: Bounds,
    onDraw?: (heightPixels: number) => void
  ): IMapBoundsOverlay {
    const google = this.google;
    const maps = google.maps;

    const BoundsOverlay = function (this: BoundsOverlayInstance, boundsValue: GoogleLatLngBounds): void {
      maps.OverlayView.call(this);
      this.boundsValue = boundsValue;
      this.div = element;
    } as unknown as BoundsOverlayConstructor;

    BoundsOverlay.prototype = Object.create(maps.OverlayView.prototype) as BoundsOverlayPrototype;
    BoundsOverlay.prototype.onAdd = function (this: BoundsOverlayInstance): void {
      const pane = this.getPanes();
      pane.overlayMouseTarget.appendChild(this.div);
    };
    BoundsOverlay.prototype.draw = function (this: BoundsOverlayInstance): void {
      const projection = this.getProjection();
      if (!projection) return;

      const sw: GoogleMapPoint | null = projection.fromLatLngToDivPixel(this.boundsValue.getSouthWest());
      const ne: GoogleMapPoint | null = projection.fromLatLngToDivPixel(this.boundsValue.getNorthEast());
      if (!sw || !ne) return;

      const width: number = ne.x - sw.x;
      const height: number = sw.y - ne.y;

      this.div.style.position = "absolute";
      this.div.style.left = sw.x + "px";
      this.div.style.top = ne.y + "px";
      this.div.style.width = width + "px";
      this.div.style.height = height + "px";

      if (onDraw) onDraw(height);
    };
    BoundsOverlay.prototype.onRemove = function (this: BoundsOverlayInstance): void {
      if (this.div.parentElement) this.div.parentElement.removeChild(this.div);
    };

    const overlay: BoundsOverlayInstance = new BoundsOverlay(toBounds(google, bounds));
    overlay.setMap(this.map);

    return {
      setBounds: (nextBounds: Bounds): void => {
        overlay.boundsValue = toBounds(google, nextBounds);
        overlay.draw();
      },
      setVisible: (visible: boolean): void => {
        element.style.display = visible ? "block" : "none";
      },
      remove: (): void => {
        overlay.setMap(null);
      }
    };
  }

  public onMapEvent(eventName: MapEventName, handler: (payload?: MapEventPayload) => void): () => void {
    if (eventName === "user_view_changed") {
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

    const listener = this.google.maps.event.addListener(this.map, eventName, (event?: GoogleMapEvent): void => {
      if ((eventName === "click" || eventName === "mousemove") && event?.latLng) {
        handler({ lat: event.latLng.lat(), lon: event.latLng.lng() });
        return;
      }

      handler(event);
    });

    return (): void => listener.remove();
  }

  private emitCustomEvent(eventName: string, payload?: MapEventPayload): void {
    const listeners: Set<(payload?: MapEventPayload) => void> | undefined = this.customEventListeners.get(eventName);
    if (!listeners) return;
    for (const listener of Array.from(listeners)) listener(payload);
  }

  private applyMapTypeOverlays(): void {
    const mapType: string = this.getMapTypeId();

    for (const entry of this.mapTypeOverlays) {
      if (entry.allowedTypes === null || entry.allowedTypes.includes(mapType)) {
        entry.overlay.setMap(this.map);
      } else {
        entry.overlay.setMap(null);
      }
    }
  }
}
