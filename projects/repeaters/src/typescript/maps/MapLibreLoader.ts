import { getApplicationRoot } from "../shared/RepeaterApplicationRoot.js";
import type { MapLibreModule } from "./MapLibreSdk.js";

let mapLibreModulePromise: Promise<MapLibreModule> | null = null;
const loadedStyleRoots: WeakMap<Node, HTMLStyleElement> = new WeakMap<Node, HTMLStyleElement>();

async function loadMapLibreStyles(root: Node): Promise<void> {
  let style: HTMLStyleElement | undefined = loadedStyleRoots.get(root);
  if (style && root.contains(style)) return;

  if (!style) {
    const href: string = new URL("assets/scripts/maplibre-gl.css", getApplicationRoot()).href;
    const response: Response = await fetch(href, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error("MapLibre GL stylesheet failed to load (" + response.status + ")");
    }

    style = document.createElement("style");
    style.dataset.repeaterMaplibreStyle = "true";
    style.textContent = await response.text();
    loadedStyleRoots.set(root, style);
  }

  if (root instanceof ShadowRoot) {
    root.appendChild(style);
  } else {
    document.head.appendChild(style);
  }
}

function loadMapLibreScript(): Promise<MapLibreModule> {
  if (mapLibreModulePromise !== null) return mapLibreModulePromise;

  mapLibreModulePromise = (async (): Promise<MapLibreModule> => {
    const applicationRoot: string = getApplicationRoot();
    const scriptUrl: string = new URL("assets/scripts/maplibre-gl.js", applicationRoot).href;
    const workerUrl: string = new URL("assets/scripts/maplibre-gl-worker.js", applicationRoot).href;
    const module = await import(scriptUrl) as MapLibreModule;
    if (typeof module?.Map !== "function") {
      throw new Error("MapLibre GL loaded without a Map constructor");
    }
    if (typeof module.setWorkerUrl === "function") {
      module.setWorkerUrl(workerUrl);
    }
    return module;
  })().catch((error: unknown): never => {
    mapLibreModulePromise = null;
    throw error;
  });

  return mapLibreModulePromise;
}

export async function loadMapLibreGl(container: HTMLElement): Promise<MapLibreModule> {
  const root: Node = container.getRootNode();
  const [module] = await Promise.all([
    loadMapLibreScript(),
    loadMapLibreStyles(root)
  ]);
  return module;
}
