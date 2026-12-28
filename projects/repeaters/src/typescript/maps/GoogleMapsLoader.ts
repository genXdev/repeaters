import type { GoogleMapsNamespace } from "./GoogleMapsSdk.js";

interface GoogleMapsWindow extends Window {
  google?: GoogleMapsNamespace;
  __repeaterGoogleMapsApiReady?: () => void;
}

let loadPromise: Promise<GoogleMapsNamespace> | null = null;

const googleMapsCallbackName: string = "__repeaterGoogleMapsApiReady";

export function loadGoogleMapsApi(apiKey: string): Promise<GoogleMapsNamespace> {
  if (loadPromise !== null) return loadPromise;

  loadPromise = new Promise<GoogleMapsNamespace>((resolve, reject): void => {
    const googleWindow = window as GoogleMapsWindow;
    const google = googleWindow.google;
    const existing = google?.maps;

    if (existing && typeof existing.Map === "function" && google) {
      resolve(google);
      return;
    }

    const cleanup = (): void => {
      try {
        delete googleWindow.__repeaterGoogleMapsApiReady;
      } catch (error) {
        googleWindow.__repeaterGoogleMapsApiReady = undefined;
      }
    };

    googleWindow.__repeaterGoogleMapsApiReady = (): void => {
      cleanup();
      const loadedGoogle = googleWindow.google;
      if (loadedGoogle?.maps && typeof loadedGoogle.maps.Map === "function") {
        resolve(loadedGoogle);
      } else {
        reject(new Error("Google Maps API loaded without a Map constructor"));
      }
    };

    const script: HTMLScriptElement = document.createElement("script");
    script.async = true;
    script.defer = true;
    script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(apiKey) +
      "&loading=async&callback=" + googleMapsCallbackName;

    script.onload = (): void => {
      const loadedGoogle = googleWindow.google;
      if (loadedGoogle?.maps && typeof loadedGoogle.maps.Map === "function") {
        cleanup();
        resolve(loadedGoogle);
      }
    };

    script.onerror = (): void => {
      cleanup();
      reject(new Error("Google Maps API script failed to load"));
    };

    document.head.appendChild(script);
  }).catch((error: unknown): never => {
    loadPromise = null;
    throw error;
  });

  return loadPromise;
}
