/**
 * The BeforeInstallPromptEvent is fired at the Window.onbeforeinstallprompt handler
 * before a user is prompted to "install" a web site to a home screen on mobile.
 *
 * @deprecated Only supported on Chrome and Android Webview.
 */
interface BeforeInstallPromptEvent extends Event {
  /**
   * Returns an array of DOMString items containing the platforms on which the event was dispatched.
   * This is provided for user agents in which the implementation was initially incorrect (i.e. Chrome 67 and 68).
   *
   * @deprecated Only returned in certain Chrome versions.
   */
  readonly platforms: Array<string>;

  /**
   * Returns a Promise that resolves to a DOMString containing either "accepted" or "dismissed".
   */
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string
  }>;

  /**
   * Allows a developer to show the install prompt at a time of their own choosing.
   * This method returns a Promise.
   */
  prompt(): Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string
  }>;
}

export let serviceWorkerRegistration: ServiceWorkerRegistration | null = null;

export const ServiceWorkerUpdateStateEventName = "serviceworker-update-state";

export interface ServiceWorkerUpdateStateDetail {
  updating: boolean;
  reloading: boolean;
}

let serviceWorkerUpdating: boolean = false;
let serviceWorkerReloadPending: boolean = false;

export function ServiceWorkerIsUpdating(): boolean {
  return serviceWorkerUpdating;
}

export function ServiceWorkerIsReloading(): boolean {
  return serviceWorkerReloadPending;
}

function notifyServiceWorkerUpdateState(): void {
  if (typeof window !== 'undefined') {
    const detail: ServiceWorkerUpdateStateDetail = {
      updating: serviceWorkerUpdating,
      reloading: serviceWorkerReloadPending
    };
    window.dispatchEvent(new CustomEvent<ServiceWorkerUpdateStateDetail>(ServiceWorkerUpdateStateEventName, {
      detail: detail
    }));
  }
}

function setServiceWorkerUpdating(updating: boolean): void {
  if (serviceWorkerUpdating === updating) return;

  serviceWorkerUpdating = updating;
  notifyServiceWorkerUpdateState();
}

function setServiceWorkerReloadPending(reloading: boolean): void {
  if (serviceWorkerReloadPending === reloading) return;

  serviceWorkerReloadPending = reloading;
  notifyServiceWorkerUpdateState();
}

declare global {
  interface WindowEventHandlersEventMap {
    'beforeinstallprompt': BeforeInstallPromptEvent;
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof Notification === "undefined") {
    return "denied";
  }
  return (Notification as any).requestPermission();
}

export function showLocalNotification(title: string, options?: NotificationOptions): void {
  if (typeof Notification === "undefined" || !navigator.serviceWorker) {
    return;
  }
  if (Notification.permission === "granted") {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification(title, options);
    });
  }
}

/**
 * Request native OS notification via ServiceWorker
 * Sends RPC request to ServiceWorker which owns notification capability.
 * Returns immediately; notification displays in OS (Windows, macOS, mobile).
 * @param title - Notification title
 * @param options - NotificationOptions (icon, tag, body, etc)
 */
export function notifyUser(title: string, options?: NotificationOptions): void {
  if (!navigator.serviceWorker || !navigator.serviceWorker.controller) {
    // console.warn('[notifyUser] ServiceWorker not available');
    return;
  }

  try {
    navigator.serviceWorker.controller.postMessage({
      type: 'notification:request',
      payload: {
        title,
        options: options || {}
      }
    });
  } catch (error) {
    // console.error('[notifyUser] Failed to send notification request:', error);
  }
}

function getProjectNameFromUrl(url: string): string | null {
  const parsedUrl = new URL(url);
  const hostnameParts = parsedUrl.hostname.split('.');
  return hostnameParts.length >= 3 ? hostnameParts[0] : null;
}

export function ServiceWorkerIsRunning(): boolean {
  return !!navigator.serviceWorker && !!navigator.serviceWorker.controller;
}

// @ts-ignore - WakeLockSentinel only exists in browser context
export let wakeLock: any = null;

// Function to manually check for service worker updates
export function checkForServiceWorkerUpdates(): Promise<boolean> {
  if (!navigator.serviceWorker || !navigator.serviceWorker.controller) {
    // console.debug("ServiceWorker :  No service worker controller available for update check");
    return Promise.resolve(false);
  }

  return navigator.serviceWorker.getRegistration()
    .then(registration => {
      if (registration) {
        // console.debug("ServiceWorker :  Checking for service worker updates");
        registration.update();
        return true;
      }
      // console.debug("ServiceWorker :  No service worker registration found for update check");
      return false;
    })
    .catch(error => {
      // console.error("ServiceWorker :  Error checking for updates:", error);
      return false;
    });
}

// Start periodic update checks
export function startPeriodicUpdateChecks(intervalMinutes: number = 2) {
  // console.debug(`ServiceWorker :  Starting periodic update checks every ${intervalMinutes} minutes`);

  setInterval(() => {
    checkForServiceWorkerUpdates();
  }, intervalMinutes * 60000 + Math.round(Math.random() * 60000));
}

// Check for updates when page becomes visible
function setupVisibilityChangeUpdates() {
  // @ts-ignore - document only exists in browser context
  if (typeof document !== 'undefined') {
    // @ts-ignore - DOM API only in browser context
    document.addEventListener('visibilitychange', () => {
      // @ts-ignore - DOM API only in browser context
      if (document.visibilityState === 'visible') {
        // console.debug("ServiceWorker :  Page became visible, checking for updates");
        checkForServiceWorkerUpdates();
      }
    });
  }
}

async function isWakeLockGranted(): Promise<boolean> {

  if (!('wakeLock' in navigator)) return false;

  if ('permissionsPolicy' in document && typeof (document as any).permissionsPolicy?.allowsFeature === 'function') {
    if (!(document as any).permissionsPolicy.allowsFeature('screen-wake-lock')) {
      return false;
    }
  }

  try {
    const status = await navigator.permissions.query({ name: 'screen-wake-lock' as PermissionName });
    return status.state === 'granted';
  } catch {
    return true;
  }
}

export async function installWakelockHolder() {
  if (wakeLock) return;
  if (!await isWakeLockGranted()) return;
  if (!('wakeLock' in navigator)) return;
  if (typeof navigator?.wakeLock?.request !== 'function') return;

  try {
    wakeLock = await navigator.wakeLock.request('screen');

    const onRelease = () => {
      if (!wakeLock) return;

      /// console.debug("Wake Lock was released");

      if (typeof window !== "undefined") {
        window.removeEventListener("click", installWakelockHolder);
      }
      wakeLock.removeEventListener("release", onRelease);
      wakeLock = null;

      setTimeout(installWakelockHolder, 1000);
    };

    wakeLock.removeEventListener("release", onRelease);
    wakeLock.addEventListener("release", onRelease);
  } catch (err) {
    // console.error(`${(err as Error).name}, ${(err as Error).message}`);
  }
}

export interface IServiceWorkerRegistrationConfiguration {
  AutoReloadOnServiceWorkerUpdate?: boolean;
  KeepWakelock?: boolean;
  AutoInstall?: boolean;
  Scope?: string;
  ProjectName?: string;
  ServiceWorkerUrl?: string;
}

export function RegisterServiceWorker(
  configuration: IServiceWorkerRegistrationConfiguration = {}
) {
  const autoInstall = configuration.AutoInstall ?? false;
  const autoReload = configuration.AutoReloadOnServiceWorkerUpdate ?? false;
  let scope = configuration.Scope ?? null;
  let projectName = configuration.ProjectName ?? null;
  const keepWakelock = configuration.KeepWakelock ?? true;
  const serviceWorkerUrl = configuration.ServiceWorkerUrl;

  if (keepWakelock) installWakelockHolder();

  // @ts-ignore - window only exists in browser context
  if (typeof window !== 'undefined' && !!window.parent) {
    try {
      // @ts-ignore - document only exists in browser context
      let s = typeof document !== 'undefined' ? document.createElement("style") : null;
      if (s) {
        s.innerHTML = `
:root {
  --titlebar-area-x: 0;
  --titlebar-area-y: -100px;
  --titlebar-area-width: 0;
  --titlebar-area-height: 0;
}

.titlebar {
  position: fixed;
  top: var(--titlebar-area-y);
  left: var(--titlebar-area-x);
  width: var(--titlebar-area-width);
  height: var(--titlebar-area-height);
  background-color: transparent;
  pointer-events: none;
}
`;
        // @ts-ignore - document only exists in browser context
        if (typeof document !== 'undefined') document.body.appendChild(s);
      }
    }
    catch (e) {
      // console.error("ServiceWorker :  RegisterServiceWorker : Error in creating style element.");
    }
  }

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return;
  }

  // @ts-ignore - document only exists in browser context
  projectName = projectName || (typeof document !== 'undefined' ? getProjectNameFromUrl(document.location.href) : null);

  if (!projectName) {
    return;
  }

  if (!scope || scope.trim() === "") scope = `/${projectName}/`;

  // @ts-ignore - localStorage only exists in browser context
  const installDismissedUntil: number = (typeof localStorage !== 'undefined' && (localStorage as any)["dismissedInstall"])
    ? Number((localStorage as any)["dismissedInstall"])
    : 0;

  let asked: boolean = !isNaN(installDismissedUntil) && Date.now() < installDismissedUntil;

  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  let installPromptArmed = false;

  // Browsers accept prompt() only from a user gesture, so the captured event is
  // held until the user clicks anywhere on the page and is never prompted on load.
  function showInstallPrompt(): void {
    if (!deferredPrompt || asked) return;

    const installEvent = deferredPrompt;
    deferredPrompt = null;
    asked = true;
    disarmInstallPrompt();

    let choice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;

    try {
      choice = Promise.resolve((installEvent as any).prompt());
    } catch (error) {
      asked = false;
      return;
    }

    choice.then((choiceResult) => {
      if (choiceResult.outcome === "dismissed") {
        // @ts-ignore - localStorage only exists in browser context
        if (typeof localStorage !== 'undefined') localStorage["dismissedInstall"] = (
          Date.now() +
          1000 * 60 * 60 * 24 * 14
        ).toString();
      } else {
        // @ts-ignore - localStorage only exists in browser context
        if (typeof localStorage !== 'undefined') delete (localStorage as any)["dismissedInstall"];
      }
    }).catch(error => {
      asked = false;
      return;
    });
  }

  function onInstallPromptClick(): void {
    showInstallPrompt();
  }

  function armInstallPrompt(): void {
    if (installPromptArmed || asked || !autoInstall) return;

    installPromptArmed = true;
    // @ts-ignore - window only exists in browser context
    window.addEventListener("click", onInstallPromptClick, true);
  }

  function disarmInstallPrompt(): void {
    if (!installPromptArmed) return;

    installPromptArmed = false;
    // @ts-ignore - window only exists in browser context
    window.removeEventListener("click", onInstallPromptClick, true);
  }

  let trackedInstallingWorker: ServiceWorker | null = null;

  function applyInstallingWorkerState(installingWorker: ServiceWorker, isUpdate: boolean): void {
    if (trackedInstallingWorker !== installingWorker) return;

    setServiceWorkerUpdating(
      isUpdate && (
        installingWorker.state === "installing" ||
        installingWorker.state === "installed" ||
        installingWorker.state === "activating"));

    if (installingWorker.state === "installed" && isUpdate && autoReload) {
      // @ts-ignore - window only exists in browser context
      if (typeof window !== 'undefined') {
        setServiceWorkerReloadPending(true);
        window.setTimeout(() => window.location.reload(), 5000);
      }
    }
  }

  function trackInstallingWorker(installingWorker: ServiceWorker): void {
    if (trackedInstallingWorker === installingWorker) return;

    trackedInstallingWorker = installingWorker;
    const isUpdate: boolean = navigator.serviceWorker.controller !== null;
    installingWorker.addEventListener('statechange', () => applyInstallingWorkerState(installingWorker, isUpdate));
    applyInstallingWorkerState(installingWorker, isUpdate);
  }

  // @ts-ignore - window only exists in browser context
  if (typeof window !== 'undefined') {
    (window as any).addEventListener("appinstalled", () => {
      deferredPrompt = null;
      asked = true;
      disarmInstallPrompt();
      // @ts-ignore - localStorage only exists in browser context
      if (typeof localStorage !== 'undefined') delete (localStorage as any)["dismissedInstall"];
    });

    (window as any).addEventListener("beforeinstallprompt", (e: Event) => {
      if (!autoInstall) return;

      e.preventDefault();
      deferredPrompt = e as BeforeInstallPromptEvent;
      armInstallPrompt();
    });

    // the location is relative to the application root, which the document states in its
    // base element: the source shell points it at the project folder, the api at the site
    // root, so a page at any depth resolves the worker the same way
    // @ts-ignore - document only exists in browser context
    const swUrl = new URL(
      serviceWorkerUrl || "src/serviceworker/serviceworker.js",
      typeof document !== 'undefined' ? document.baseURI : 'http://localhost/'
    );

    navigator.serviceWorker
      .register(
        swUrl.toString(),
        { scope: scope ?? '/', type: "module" }
      )
      .then((registration: ServiceWorkerRegistration) => {

        serviceWorkerRegistration = registration;

        if (registration.installing) {
          trackInstallingWorker(registration.installing);
        }

        // Check for updates after registration
        checkForServiceWorkerUpdates();

        registration.addEventListener('updatefound', () => {
          const installingWorker = registration.installing;
          if (!installingWorker) return;

          if (keepWakelock) installWakelockHolder();
          trackInstallingWorker(installingWorker);

          registration.update();
        });

        // Start periodic update checks
        startPeriodicUpdateChecks(2);

        // Setup visibility change update checks
        setupVisibilityChangeUpdates();
      })
      .catch((error: any) => {
        // console.error("Error during service worker registration:", error);
      });
  }
}