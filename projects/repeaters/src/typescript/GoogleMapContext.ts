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
  MapImageOverlayOptions,
  MapLayerOverlayOptions,
  MapMarkerOptions,
  MapPixel,
  MapPolylineOptions,
  MapRectangleOptions,
  MapShapeStyleOptions
} from "./shared/RepeaterMapContext.js";
import type { MapBounds as Bounds } from "./shared/RepeaterModels.js";
import { getGoogleMapStyles } from "./GoogleMapStyles.js";
import { getRepeaterTheme } from "./RepeaterTheme.js";

function toLatLng(google: any, lat: number, lon: number): any {
  return new google.maps.LatLng(lat, lon);
}

function fromLatLng(latLng: any): LatLon {
  return { lat: latLng.lat(), lon: latLng.lng() };
}

function toBounds(google: any, bounds: Bounds): any {
  return new google.maps.LatLngBounds(
    toLatLng(google, bounds.southWest.lat, bounds.southWest.lon),
    toLatLng(google, bounds.northEast.lat, bounds.northEast.lon)
  );
}

function fromBounds(bounds: any): Bounds | null {
  if (!bounds) return null;

  const southWest: any = bounds.getSouthWest();
  const northEast: any = bounds.getNorthEast();

  return {
    southWest: fromLatLng(southWest),
    northEast: fromLatLng(northEast)
  };
}

const defaultMapCenter: LatLon = { lat: 51.919074382, lon: 4.7880115 };
const DarkThemeCountryOverlayOpacityFactor: number = 0.72;

function getDefaultMapZoom(): number {
  const screenSize: number = window.innerWidth > window.innerHeight
    ? window.innerHeight / 1050
    : window.innerWidth / 1050;
  return Math.round(6 + (2 * screenSize));
}

export class GoogleMapContext implements IMapContext {

  private readonly map: any;
  private readonly projectionOverlay: any;
  private readonly mapTypeOverlays: Array<{ overlay: any; allowedTypes: string[] | null }> = [];
  private countryPolygons: Array<{ polygon: any; fillOpacity: number }> = [];
  private highlightCountry: boolean = true;

  constructor(
    private readonly google: any,
    private readonly container: HTMLElement,
    kmlUrl?: string,
    highlightCountry: boolean = true
  ) {
    this.highlightCountry = highlightCountry;
    const initialMapType: string = "terrain";

    this.map = new google.maps.Map(container, {
      center: { lat: defaultMapCenter.lat, lng: defaultMapCenter.lon },
      zoom: getDefaultMapZoom(),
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

    if (kmlUrl) {
      void this.loadCountryOverlay(kmlUrl);
    }

    const self = this;
    const ProjectionOverlay = function (this: any): void {
      google.maps.OverlayView.call(this);
    };

    ProjectionOverlay.prototype = Object.create(google.maps.OverlayView.prototype);
    ProjectionOverlay.prototype.onAdd = function (): void { };
    ProjectionOverlay.prototype.draw = function (): void { };
    ProjectionOverlay.prototype.onRemove = function (): void { };

    this.projectionOverlay = new (ProjectionOverlay as any)();
    this.projectionOverlay.setMap(this.map);

    google.maps.event.addListener(this.map, "maptype_changed", (): void => self.applyMapTypeOverlays());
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
    const mapTypeIds: any = this.google.maps.MapTypeId ?? {};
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
  }

  private getCountryFillOpacity(fillOpacity: number): number {
    return getRepeaterTheme() === "dark"
      ? fillOpacity * DarkThemeCountryOverlayOpacityFactor
      : fillOpacity;
  }

  private stylesForMapType(mapTypeId: string): any[] {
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

  private async loadCountryOverlay(kmlUrl: string): Promise<void> {
    try {
      const response: Response = await fetch(kmlUrl, { cache: "no-cache" });
      if (!response.ok) return;

      const xmlText: string = await response.text();
      const xml: Document = new DOMParser().parseFromString(xmlText, "application/xml");
      if (xml.getElementsByTagName("parsererror").length > 0) return;

      const styles: Record<string, { fillColor: string; fillOpacity: number; outline: boolean }> = {};
      const styleMaps: Record<string, string> = {};

      for (const styleElement of Array.from(xml.getElementsByTagName("Style"))) {
        const id: string = styleElement.getAttribute("id") ?? "";
        const polyStyle: Element | null = styleElement.getElementsByTagName("PolyStyle")[0] ?? null;
        if (!polyStyle) continue;

        const colorElement: Element | undefined = Array.from(polyStyle.getElementsByTagName("color"))[0];
        const outlineElement: Element | undefined = Array.from(polyStyle.getElementsByTagName("outline"))[0];
        const argb: string = (colorElement?.textContent ?? "").trim();
        styles[id] = {
          fillColor: this.kmlColorToRgb(argb),
          fillOpacity: this.kmlColorToOpacity(argb),
          outline: (outlineElement?.textContent ?? "1").trim() !== "0"
        };
      }

      for (const styleMap of Array.from(xml.getElementsByTagName("StyleMap"))) {
        const id: string = styleMap.getAttribute("id") ?? "";
        for (const pair of Array.from(styleMap.getElementsByTagName("Pair"))) {
          const key: string = (pair.getElementsByTagName("key")[0]?.textContent ?? "").trim();
          const url: string = (pair.getElementsByTagName("styleUrl")[0]?.textContent ?? "").replace(/^#/, "").trim();
          if (key === "normal" && url.length > 0) {
            styleMaps[id] = url;
          }
        }
      }

      const google = this.google;
      for (const placemark of Array.from(xml.getElementsByTagName("Placemark"))) {
        const polygonElement: Element | null = placemark.getElementsByTagName("Polygon")[0] ?? null;
        if (!polygonElement) continue;

        const styleUrl: string = (placemark.getElementsByTagName("styleUrl")[0]?.textContent ?? "")
          .replace(/^#/, "").trim();
        const resolvedStyleId: string = styleMaps[styleUrl] ?? styleUrl;
        const style = styles[resolvedStyleId] ?? { fillColor: "#abffb1", fillOpacity: 0.25, outline: false };

        const rings: any[][] = [];
        const outer: Element | null = polygonElement.getElementsByTagName("outerBoundaryIs")[0] ?? null;

        for (const boundary of [outer, ...Array.from(polygonElement.getElementsByTagName("innerBoundaryIs"))]) {
          if (!boundary) continue;
          const coordinatesElement: Element | undefined = Array.from(boundary.getElementsByTagName("coordinates"))[0];
          if (!coordinatesElement) continue;

          const path = this.parseKmlCoordinates(coordinatesElement.textContent ?? "");
          if (path.length >= 3) rings.push(path);
        }

        if (rings.length === 0) continue;

        const polygon: any = new google.maps.Polygon({
          paths: rings,
          clickable: false,
          fillColor: style.fillColor,
          fillOpacity: this.getCountryFillOpacity(style.fillOpacity),
          strokeOpacity: style.outline ? 1 : 0,
          strokeColor: style.fillColor,
          strokeWeight: style.outline ? 1 : 0,
          zIndex: 1,
          map: this.shouldShowKml() ? this.map : null
        });

        this.countryPolygons.push({ polygon: polygon, fillOpacity: style.fillOpacity });
      }
    } catch (error) {
      // overlay is optional
    }
  }

  private parseKmlCoordinates(text: string): any[] {
    const path: any[] = [];

    for (const tuple of text.trim().split(/\s+/)) {
      if (tuple.length === 0) continue;
      const parts: string[] = tuple.split(",");
      if (parts.length < 2) continue;
      const lon: number = Number(parts[0]);
      const lat: number = Number(parts[1]);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        path.push({ lat: lat, lng: lon });
      }
    }

    return path;
  }

  private kmlColorToRgb(color: string): string {
    if (color.length !== 8) return "#ffffff";
    const blue: string = color.substring(2, 4);
    const green: string = color.substring(4, 6);
    const red: string = color.substring(6, 8);
    return "#" + red + green + blue;
  }

  private kmlColorToOpacity(color: string): number {
    if (color.length !== 8) return 0.25;
    return parseInt(color.substring(0, 2), 16) / 255;
  }

  public getBounds(): Bounds | null {
    return fromBounds(this.map.getBounds());
  }

  public resetView(): void {
    this.setCenter(defaultMapCenter.lat, defaultMapCenter.lon);
    this.setZoom(getDefaultMapZoom());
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
    const projection: any = this.projectionOverlay.getProjection?.();
    if (!projection) return null;

    const position: any = toLatLng(this.google, lat, lon);

    if (typeof projection.fromLatLngToContainerPixel === "function") {
      const pixel: any = projection.fromLatLngToContainerPixel(position);
      return pixel ? { x: pixel.x, y: pixel.y } : null;
    }

    if (typeof projection.fromLatLngToDivPixel === "function") {
      const pixel: any = projection.fromLatLngToDivPixel(position);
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
      remove: (): void => {
        overlay.remove();
      }
    };
  }

  public createPolyline(options: MapPolylineOptions): IMapPolyline {
    const line: any = new this.google.maps.Polyline({
      path: options.path.map((point: LatLon): any => toLatLng(this.google, point.lat, point.lon)),
      map: this.map,
      strokeColor: options.strokeColor ?? "#ffffff",
      strokeOpacity: options.strokeOpacity ?? 0.9,
      strokeWeight: options.strokeWeight ?? 2,
      zIndex: options.zIndex ?? 1
    });

    return {
      setPath: (path: LatLon[]): void => line.setPath(path.map((point: LatLon): any => toLatLng(this.google, point.lat, point.lon))),
      setStrokeColor: (strokeColor: string): void => line.setOptions({ strokeColor: strokeColor }),
      setStrokeOpacity: (strokeOpacity: number): void => line.setOptions({ strokeOpacity: strokeOpacity }),
      setVisible: (visible: boolean): void => line.setVisible(visible),
      remove: (): void => {
        line.setMap(null);
      }
    };
  }

  private buildShapeOptions(options: MapShapeStyleOptions): any {
    const result: any = {};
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
    const circle: any = new this.google.maps.Circle({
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
      addListener: (eventName, handler: () => void): (() => void) => {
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
    const rectangle: any = new this.google.maps.Rectangle({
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
      addListener: (eventName, handler: () => void): (() => void) => {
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
    const overlay: any = new this.google.maps.GroundOverlay(
      options.imageUrl,
      toBounds(this.google, options.bounds),
      {
        map: this.map,
        opacity: options.opacity ?? 1,
        clickable: false
      }
    );

    const overlayEntry = {
      overlay: overlay,
      allowedTypes: options.mapTypes && options.mapTypes.length > 0 ? options.mapTypes : null
    };
    this.mapTypeOverlays.push(overlayEntry);

    this.applyMapTypeOverlays();

    return {
      setVisible: (visible: boolean): void => overlay.setVisible(visible),
      remove: (): void => {
        const index: number = this.mapTypeOverlays.indexOf(overlayEntry);
        if (index >= 0) this.mapTypeOverlays.splice(index, 1);
        overlay.setMap(null);
      }
    };
  }

  public createDomOverlay(element: HTMLElement, options: MapDomOverlayOptions): IMapDomOverlay {
    const google = this.google;
    const maps = google.maps;

    function PositionedOverlay(this: any, lat: number, lon: number): void {
      maps.OverlayView.call(this);
      this.positionValue = toLatLng(google, lat, lon);
      this.div = element;
    }

    PositionedOverlay.prototype = Object.create(maps.OverlayView.prototype);
    PositionedOverlay.prototype.onAdd = function (this: any): void {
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
    PositionedOverlay.prototype.draw = function (this: any): void {
      const projection = this.getProjection();
      if (!projection) return;

      const point: any = projection.fromLatLngToDivPixel(this.positionValue);
      if (!point) return;

      const transformParts: string[] = [];

      if (options.anchorX) transformParts.push("translate(" + options.anchorX + ", 0)");
      if (options.anchorY) transformParts.push("translate(0, " + options.anchorY + ")");

      this.div.style.position = "absolute";
      this.div.style.left = point.x + "px";
      this.div.style.top = point.y + "px";
      this.div.style.transform = transformParts.join(" ");
    };
    PositionedOverlay.prototype.onRemove = function (this: any): void {
      if (this.div.parentElement) {
        this.div.parentElement.removeChild(this.div);
      }
    };

    const overlay: any = new (PositionedOverlay as any)(options.lat, options.lon);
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

    function LayerOverlay(this: any): void {
      maps.OverlayView.call(this);
      this.div = element;
    }

    LayerOverlay.prototype = Object.create(maps.OverlayView.prototype);
    LayerOverlay.prototype.onAdd = function (this: any): void {
      const pane = this.getPanes();
      this.div.style.position = "absolute";
      this.div.style.left = "0";
      this.div.style.top = "0";
      this.div.style.zIndex = String(options.zIndex ?? 0);
      pane.overlayLayer.appendChild(this.div);
    };
    LayerOverlay.prototype.draw = function (this: any): void {
      const projection = this.getProjection();
      if (!projection) return;

      const width: number = container.clientWidth;
      const height: number = container.clientHeight;
      const project = (lat: number, lon: number): MapPixel | null => {
        const pixel: any = projection.fromLatLngToDivPixel(toLatLng(google, lat, lon));
        return pixel ? { x: pixel.x, y: pixel.y } : null;
      };

      options.draw({ width: width, height: height, project: project });
    };
    LayerOverlay.prototype.onRemove = function (this: any): void {
      if (this.div.parentElement) {
        this.div.parentElement.removeChild(this.div);
      }
    };

    const overlay: any = new (LayerOverlay as any)();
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

    function BoundsOverlay(this: any, boundsValue: any): void {
      maps.OverlayView.call(this);
      this.boundsValue = boundsValue;
      this.div = element;
    }

    BoundsOverlay.prototype = Object.create(maps.OverlayView.prototype);
    BoundsOverlay.prototype.onAdd = function (this: any): void {
      const pane = this.getPanes();
      pane.overlayMouseTarget.appendChild(this.div);
    };
    BoundsOverlay.prototype.draw = function (this: any): void {
      const projection = this.getProjection();
      if (!projection) return;

      const sw: any = projection.fromLatLngToDivPixel(this.boundsValue.getSouthWest());
      const ne: any = projection.fromLatLngToDivPixel(this.boundsValue.getNorthEast());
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
    BoundsOverlay.prototype.onRemove = function (this: any): void {
      if (this.div.parentElement) this.div.parentElement.removeChild(this.div);
    };

    const overlay: any = new (BoundsOverlay as any)(toBounds(google, bounds));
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

  public onMapEvent(eventName: MapEventName, handler: (payload?: any) => void): () => void {
    const listener = this.google.maps.event.addListener(this.map, eventName, (event: any): void => {
      if ((eventName === "click" || eventName === "mousemove") && event?.latLng) {
        handler({ lat: event.latLng.lat(), lon: event.latLng.lng() });
        return;
      }

      handler(event);
    });

    return (): void => listener.remove();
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
