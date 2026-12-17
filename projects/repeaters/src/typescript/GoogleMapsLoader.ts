let loadPromise: Promise<any> | null = null;

const googleMapsCallbackName: string = "__repeaterGoogleMapsApiReady";

export function loadGoogleMapsApi(apiKey: string): Promise<any> {
  if (loadPromise !== null) return loadPromise;

  loadPromise = new Promise<any>((resolve, reject): void => {
    const existing: any = (window as any).google?.maps;

    if (existing && typeof existing.Map === "function") {
      resolve((window as any).google);
      return;
    }

    const cleanup = (): void => {
      try {
        delete (window as any)[googleMapsCallbackName];
      } catch (error) {
        (window as any)[googleMapsCallbackName] = undefined;
      }
    };

    (window as any)[googleMapsCallbackName] = (): void => {
      cleanup();
      const google: any = (window as any).google;
      if (google?.maps && typeof google.maps.Map === "function") {
        resolve(google);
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
      const google: any = (window as any).google;
      if (google?.maps && typeof google.maps.Map === "function") {
        cleanup();
        resolve(google);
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
