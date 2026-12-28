import type { RepeaterThemeName } from "../theming/RepeaterTheme.js";

const openFreeMapStyleBaseUrl: string = "https://tiles.openfreemap.org/styles/";

export interface MapLibreStyleLayer {
  id: string;
  type?: string;
  "source-layer"?: string;
  layout?: {
    "text-field"?: string;
  };
}

export interface MapLibreStyleMap {
  getStyle(): { layers?: MapLibreStyleLayer[] } | undefined;
  setPaintProperty(layerId: string, name: string, value: string): void;
  setLayoutProperty(layerId: string, name: string, value: string): void;
}

export interface MapLibreStyleDefinition {
  styleUrl: string;
  applyRestyle?: (map: MapLibreStyleMap) => void;
}

const HiddenSourceLayers: ReadonlyArray<string> = ["poi", "transit", "aeroway"];

function applyPc7xBlueRestyle(map: MapLibreStyleMap): void {
  const style = map.getStyle();
  for (const layer of style?.layers ?? []) {
    const sourceLayer: string = layer["source-layer"] ?? "";
    if (layer.type === "background") {
      map.setPaintProperty(layer.id, "background-color", "#0e3f71");
    }
    if (layer.type === "fill") {
      const color: string = sourceLayer === "water"
        ? "#aadaff"
        : sourceLayer === "landuse" || sourceLayer === "building" ? "#3d79b7" : "#10467c";
      map.setPaintProperty(layer.id, "fill-color", color);
    }
    if (layer.type === "line") {
      map.setPaintProperty(layer.id, "line-color", sourceLayer === "boundary" ? "#d0e4ff" : "#155ea8");
    }
    if (layer.type === "symbol" && layer.layout?.["text-field"]) {
      map.setPaintProperty(layer.id, "text-color", "#ffffff");
      map.setPaintProperty(layer.id, "text-halo-color", "#0e3f71");
    }
    if (HiddenSourceLayers.includes(sourceLayer) ||
        (sourceLayer === "transportation" && !String(layer.id).includes("motorway")) ||
        (sourceLayer === "boundary" && layer.id === "boundary_3")) {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }
}

function applyDefaultDarkRestyle(map: MapLibreStyleMap): void {
  const style = map.getStyle();
  for (const layer of style?.layers ?? []) {
    const sourceLayer: string = layer["source-layer"] ?? "";
    if (layer.type === "background") {
      map.setPaintProperty(layer.id, "background-color", "#242a30");
    }
    if (layer.type === "fill") {
      let color: string = "#20252a";
      if (sourceLayer === "water") color = "#17212b";
      else if (sourceLayer === "park" || String(layer.id).includes("park")) color = "#2b3a35";
      else if (sourceLayer === "building") color = "#20252a";
      map.setPaintProperty(layer.id, "fill-color", color);
    }
    if (layer.type === "line") {
      let color: string = "#4b5662";
      if (sourceLayer === "boundary") color = "#7e8b98";
      else if (sourceLayer === "transportation" && String(layer.id).includes("motorway")) color = "#6b7785";
      map.setPaintProperty(layer.id, "line-color", color);
    }
    if (layer.type === "symbol" && layer.layout?.["text-field"]) {
      map.setPaintProperty(layer.id, "text-color", "#e0e0e0");
      map.setPaintProperty(layer.id, "text-halo-color", "#1b2026");
    }
    if (HiddenSourceLayers.includes(sourceLayer)) {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }
}

export function getMapLibreStyleDefinition(theme: RepeaterThemeName): MapLibreStyleDefinition {
  switch (theme) {
    case "positron":
      return { styleUrl: openFreeMapStyleBaseUrl + "positron" };
    case "bright":
      return { styleUrl: openFreeMapStyleBaseUrl + "bright" };
    case "liberty":
      return { styleUrl: openFreeMapStyleBaseUrl + "liberty" };
    case "openfreemap-dark":
      return { styleUrl: openFreeMapStyleBaseUrl + "dark" };
    case "fiord":
      return { styleUrl: openFreeMapStyleBaseUrl + "fiord" };
    case "pc7x-blue":
      return { styleUrl: openFreeMapStyleBaseUrl + "bright", applyRestyle: applyPc7xBlueRestyle };
    default:
      return { styleUrl: openFreeMapStyleBaseUrl + "dark", applyRestyle: applyDefaultDarkRestyle };
  }
}
