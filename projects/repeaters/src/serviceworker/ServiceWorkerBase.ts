/// <reference path="./ServiceWorker.d.ts" />

export abstract class ServiceWorkerBase {
  private cacheVersion: string;
  private cacheFileList: string[];

  protected FALLBACK_URL = "/";

  /**
   * Constructor for ServiceWorker base class
   * @param cacheVersion - Cache version string (e.g. "versionMacro" for build script replacement)
   * @param cacheFileList - Array of file paths to cache during installation
   * @param stores - Pre-instantiated stores for this ServiceWorker (projects own store creation)
   */
  constructor(
    cacheVersion: string,
    cacheFileList: string[]
  ) {
    this.cacheVersion = cacheVersion;
    this.cacheFileList = cacheFileList;
  }

  /**
   * Get cache version for this service worker
   * @returns Cache version string
   */
  protected getCacheVersion(): string {
    return this.cacheVersion;
  }

  /**
   * Get list of files to cache during installation
   * @returns Array of file paths to cache
   */
  protected getCacheFileList(): string[] {
    return this.cacheFileList; //.concat(["/about/privacyverklaring/", "/about/privacy_statement/"]);
  }

  /**
   * Called after stores are initialized
   * Projects can override for custom logic
   */
  protected onInitialized(): void {
    // Override in subclasses
  }

  /**
   * Initialize the ServiceWorker and stores
   */
  public async initialize(): Promise<void> {
    try {
      // console.info('[ServiceWorkerBase] Starting store initialization');

      // Call hook for project-specific logic
      this.onInitialized();
      // console.info('[ServiceWorkerBase] Store initialization complete');
    } catch (error) {
      // console.error('[ServiceWorkerBase] Initialization failed:', error);
    }
  }

  /**
   * Setup message listeners
   * Called during SW activation
   */
  public setupMessageListeners(): void {
    self.addEventListener('message', (event: any) => {
      const { type, payload } = event.data || {};

      // Handle notification requests
      if (type === 'notification:request') {
        this.handleNotificationRequest(payload, event.source);
        return;
      }

      // Projects can override handleCustomMessage for project-specific logic
      this.handleCustomMessage(event.data, event.source);
    });
  }

  /**
   * Handle notification requests from browser tabs
   * Displays native OS notification via ServiceWorker
   */
  private async handleNotificationRequest(payload: any, source?: Client): Promise<void> {
    try {
      const { title, options } = payload;

      if (!title) {
        // console.warn('[ServiceWorkerBase] Notification request missing title');
        return;
      }

      // Display native OS notification with tag to prevent duplicates
      const notificationOptions = options || {};
      if (!notificationOptions.tag) {
        notificationOptions.tag = 'default';
      }

      // Ensure icon path is valid (absolute or relative to root)
      if (!notificationOptions.icon) {
        notificationOptions.icon = "assets/images/icons/192x192.png";
      }

      await self.registration.showNotification(title, notificationOptions);

      // Notify tab that notification was displayed
      if (source) {
        source.postMessage({
          type: 'notification:response',
          payload: { success: true }
        });
      }

      // console.info('[ServiceWorkerBase] Notification displayed:', title);
    } catch (error) {
      console.error('[ServiceWorkerBase] Failed to display notification:', error);

      // Notify tab of failure
      if (source) {
        source.postMessage({
          type: 'notification:response',
          payload: { success: false, error: (error as Error).message }
        });
      }
    }
  }

  /**
   * Handle initialize-stores message from app during startup
   * Updates store endpoints from config and broadcasts stores-ready event to all clients
   */
  protected async handleInitializeStores(message: any): Promise<void> {
  }

  /**
   * Handle project-specific messages
   * Projects can override for custom message handling
   */
  protected handleCustomMessage(message: any, source?: Client): void {
  }

  /**
   * Cache management: Install handler
   * Called during service worker installation
   */
  protected async installHandler(): Promise<void> {
    const cacheVersion = this.getCacheVersion();
    const fileList = this.getCacheFileList();
    const cache = await caches.open(cacheVersion);

    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < fileList.length) {
        const url = fileList[next++];
        try {
          const response = await fetch(url);
          if (response.ok) {
            await cache.put(url, response);
            // console.info(`[SW] Cached: ${url}`);
          }
        } catch (err) {
          console.error(`[SW] Failed to cache ${url}:`, err);
        }
      }
    };
    await Promise.all([worker(), worker()]);
    await self.skipWaiting();
  }

  /**
   * Cache management: Activate handler
   * Called when service worker is activated
   */
  protected async activateHandler(): Promise<void> {
    const cacheVersion = this.getCacheVersion();
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => {
      if (key !== cacheVersion) {
        // console.info(`[SW] Deleting old cache: ${key}`);
        return caches.delete(key);
      }
    }));
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable();
    }
    await self.clients.claim();
    // console.info("[SW] Activated and claimed clients.");
  }

  protected shouldHandleRequest(request: Request): boolean {
    if (request.method !== "GET") return false;

    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url);
    } catch (error) {
      return false;
    }

    if (requestUrl.origin !== self.location.origin) return false;

    const scopePath = new URL(self.registration.scope).pathname;
    const relativePath = requestUrl.pathname.startsWith(scopePath)
      ? requestUrl.pathname.substring(scopePath.length)
      : requestUrl.pathname;
    const segments = relativePath.split("/").filter((segment: string): boolean => segment.length > 0);

    if (segments.includes("api") || segments.includes("history") || segments.includes("metadata")) return false;
    const lastSegment = segments.length > 0 ? segments[segments.length - 1] : "";
    if (lastSegment === "repeater-info.json") return false;

    return true;
  }

  /**
   * Cache management: Fetch handler
   * Implements network-first strategy with fallback to cache
   */
  protected async fetchHandler(event: FetchEvent): Promise<Response> {
    const cacheVersion = this.getCacheVersion();
    const cache = await caches.open(cacheVersion);

    if (event.request.mode === "navigate") {
      const preload = await (event as any).preloadResponse?.catch(() => undefined);

      if (preload?.ok) return preload;
      try {
        const response = await fetch(event.request, { cache: "reload" });

        if (response.ok) {
          event.waitUntil(cache.put(event.request, response.clone()));
        }

        return response;
      } catch {
        return (await cache.match(event.request)) ||
          (await cache.match(this.FALLBACK_URL)) ||
          Response.error();
      }
    }

    const cached = await cache.match(event.request);
    if (cached) return cached;
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === "basic") {
        event.waitUntil(cache.put(event.request, response.clone()));
      }
      return response;
    } catch {
      console.warn("[SW] Network failed, no cache available:", event.request.url);
      return Response.error();
    }
  }
  /**
   * Background sync handler
   * Can be overridden by projects for custom sync logic
   */
  protected async handleSync(e: any): Promise<void> {

  }

  /**
   * Broadcast message to all clients
   */
  protected broadcastToClients(message: any, transfer?: any[]): void {

    self.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (transfer) {
          client.postMessage(message, transfer);
        } else {
          client.postMessage(message);
        }
      }
    });
  }
}

/**
 * Helper: attach event listeners during SW lifecycle
 * Projects instantiate their ServiceWorker and pass it to this function
 */
export function attachServiceWorkerListeners(worker: ServiceWorkerBase): void {
  self.addEventListener('install', (event: any) => {
    event.waitUntil(worker['installHandler']?.call(worker) || self.skipWaiting());
  });

  worker.setupMessageListeners();

  self.addEventListener('activate', (event: any) => {
    event.waitUntil(
      Promise.all([
        worker['activateHandler']?.call(worker) || self.clients.claim(),
        new Promise(async (resolve) => {
          // Initialize stores BEFORE setting up message listeners
          // This ensures this.stores is populated before the app sends 'initialize-stores' message
          await worker['initialize']?.call(worker);
          resolve(undefined);
        })
      ])
    );
  });

  self.addEventListener('fetch', (event: any) => {
    if (typeof worker['shouldHandleRequest'] === 'function' && !worker['shouldHandleRequest'](event.request)) {
      return;
    }

    event.respondWith(worker['fetchHandler']?.call(worker, event));
  });

  self["addEventListener"]('sync', (event: any) => {

    event.waitUntil(worker['handleSync']?.call(worker));
  });

  self.addEventListener('push', (event: PushEvent) => {
    const data = event.data?.json() ?? { title: "Notification", body: "You have a new message." };
    const options: NotificationOptions = {
      body: data.body,
      icon: data.icon || "assets/images/icons/3840x3840.png",
      badge: data.badge || "assets/images/badge.png",
      data: data.url || "/"
    };
    event.waitUntil(self.registration.showNotification(data.title, options));
  });

  self.addEventListener('notificationclick', (event: NotificationEvent) => {
    event.notification.close();
    event.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({ type: "window" });
        const targetUrl = event.notification.data || "/";
        for (const client of allClients) {
          if ("focus" in client) {
            const windowClient = client as WindowClient;
            windowClient.navigate(targetUrl);
            return windowClient.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })()
    );
  });
}