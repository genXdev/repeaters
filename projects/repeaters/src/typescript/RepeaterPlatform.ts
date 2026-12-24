export function isAndroidPlatform(): boolean {
  try {
    return /Android/i.test(window.navigator.userAgent);
  } catch (error) {
    return false;
  }
}

export function isIOSPlatform(): boolean {
  try {
    const navigator: Navigator = window.navigator;
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) return true;
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  } catch (error) {
    return false;
  }
}

export type RepeaterLayoutOrientation = "portrait" | "landscape";

export function getRepeaterLayoutOrientation(): RepeaterLayoutOrientation {
  return window.innerWidth > window.innerHeight ? "landscape" : "portrait";
}

export function isRepeaterMobilePlatform(): boolean {
  return isAndroidPlatform() || isIOSPlatform();
}

export const RepeaterSiteInfoBaseWidthEm: number = 22;
export const RepeaterMobileSiteInfoScale: number = 0.6;

export function getRepeaterSiteInfoScale(): number {
  return isRepeaterMobilePlatform() ? RepeaterMobileSiteInfoScale : 1;
}

export function getRepeaterSiteInfoWidthEm(): number {
  return RepeaterSiteInfoBaseWidthEm * getRepeaterSiteInfoScale();
}

export function isInstalledPWA(): boolean {
  try {
    if ((window.navigator as any).standalone === true) return true;
    return window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches;
  } catch (error) {
    return false;
  }
}

export function isRepeaterMobileStandalone(): boolean {
  return isRepeaterMobilePlatform() && isInstalledPWA();
}

export function installRepeaterPinchZoomGuard(): void {
  try {
    const preventMultiTouchMove = (event: TouchEvent): void => {
      if (event.touches.length > 1 && event.cancelable) {
        event.preventDefault();
      }
    };
    const preventGesture = (event: Event): void => {
      if (event.cancelable) {
        event.preventDefault();
      }
    };
    document.addEventListener("touchmove", preventMultiTouchMove, { passive: false });
    for (const gestureEventName of ["gesturestart", "gesturechange", "gestureend"]) {
      document.addEventListener(gestureEventName, preventGesture, { passive: false });
    }
  } catch (error) {
  }
}
