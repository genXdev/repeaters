import type { LatLon } from "./RepeaterMapContext.js";

export interface RepeaterKmlPolygon {
  rings: LatLon[][];
  fillColor: string;
  fillOpacity: number;
  outline: boolean;
}

export async function loadRepeaterKmlPolygons(kmlUrl: string): Promise<RepeaterKmlPolygon[]> {
  try {
    const response: Response = await fetch(kmlUrl, { cache: "no-cache" });
    if (!response.ok) return [];

    const xmlText: string = await response.text();
    const xml: Document = new DOMParser().parseFromString(xmlText, "application/xml");
    if (xml.getElementsByTagName("parsererror").length > 0) return [];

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
        fillColor: kmlColorToRgb(argb),
        fillOpacity: kmlColorToOpacity(argb),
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

    const polygons: RepeaterKmlPolygon[] = [];
    for (const placemark of Array.from(xml.getElementsByTagName("Placemark"))) {
      const polygonElement: Element | null = placemark.getElementsByTagName("Polygon")[0] ?? null;
      if (!polygonElement) continue;

      const styleUrl: string = (placemark.getElementsByTagName("styleUrl")[0]?.textContent ?? "")
        .replace(/^#/, "").trim();
      const resolvedStyleId: string = styleMaps[styleUrl] ?? styleUrl;
      const style = styles[resolvedStyleId] ?? { fillColor: "#abffb1", fillOpacity: 0.25, outline: false };

      const rings: LatLon[][] = [];
      const outer: Element | null = polygonElement.getElementsByTagName("outerBoundaryIs")[0] ?? null;

      for (const boundary of [outer, ...Array.from(polygonElement.getElementsByTagName("innerBoundaryIs"))]) {
        if (!boundary) continue;
        const coordinatesElement: Element | undefined = Array.from(boundary.getElementsByTagName("coordinates"))[0];
        if (!coordinatesElement) continue;

        const ring: LatLon[] = parseKmlCoordinates(coordinatesElement.textContent ?? "");
        if (ring.length >= 3) rings.push(ring);
      }

      if (rings.length === 0) continue;
      polygons.push({
        rings: rings,
        fillColor: style.fillColor,
        fillOpacity: style.fillOpacity,
        outline: style.outline
      });
    }

    return polygons;
  } catch (error) {
    return [];
  }
}

function parseKmlCoordinates(text: string): LatLon[] {
  const path: LatLon[] = [];

  for (const tuple of text.trim().split(/\s+/)) {
    if (tuple.length === 0) continue;
    const parts: string[] = tuple.split(",");
    if (parts.length < 2) continue;
    const lon: number = Number(parts[0]);
    const lat: number = Number(parts[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      path.push({ lat: lat, lon: lon });
    }
  }

  return path;
}

function kmlColorToRgb(color: string): string {
  if (color.length !== 8) return "#ffffff";
  const blue: string = color.substring(2, 4);
  const green: string = color.substring(4, 6);
  const red: string = color.substring(6, 8);
  return "#" + red + green + blue;
}

function kmlColorToOpacity(color: string): number {
  if (color.length !== 8) return 0.25;
  return parseInt(color.substring(0, 2), 16) / 255;
}
