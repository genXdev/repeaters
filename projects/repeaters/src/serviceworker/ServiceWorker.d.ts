// Registration

interface WorkerNavigator {
  readonly serviceWorker: ServiceWorkerContainer;
}

interface ServiceWorkerContainer {
  readonly controller: ServiceWorker;
  readonly ready: Promise<ServiceWorkerRegistration>;
  oncontrollerchange:
  | ((this: ServiceWorkerContainer, event: Event) => any)
  | null;
  onerror: ((this: ServiceWorkerContainer, event?: Event) => any) | null;
  onmessage:
  | ((this: ServiceWorkerContainer, event: ServiceWorkerMessageEvent) => any)
  | null;
  getRegistration(scope?: string): Promise<ServiceWorkerRegistration>;
  getRegistrations(): Promise<ServiceWorkerRegistration[]>;
  register(
    url: string,
    options?: ServiceWorkerRegistrationOptions
): Promise<ServiceWorkerRegistration>;
}

interface ServiceWorkerMessageEvent extends Event {
  readonly data: any;
  readonly lastEventId: string;
  readonly origin: string;
  readonly ports: ReadonlyArray<MessagePort> | null;
  readonly source: ServiceWorker | MessagePort | null;
}

interface ServiceWorkerRegistrationOptions {
  scope?: string;
}

// Client API

interface Client {
  readonly frameType: ClientFrameType;
  readonly id: string;
  readonly url: string;
  postMessage(message: any, transfer?: any[]): void;
}

interface WindowClient extends Client {
  readonly focused: boolean;
  readonly visibilityState: string;
  navigate(url: string): Promise<WindowClient>;
  focus(): Promise<WindowClient>;
}

type ClientFrameType = "auxiliary" | "top-level" | "nested" | "none";

// Events

interface ActivateEvent extends ExtendableEvent { }

interface InstallEvent extends ExtendableEvent {
  readonly activeWorker: ServiceWorker;
}

// Fetch API

interface Body {
  readonly body: ReadableStream;
}

interface Headers {
  entries(): string[][];
  keys(): string[];
  values(): string[];
}

interface Response extends Body {
  readonly useFinalURL: boolean;
  clone(): Response;
  error(): Response;
  redirect(): Response;
}

// Notification API

interface Notification {
  readonly actions: NotificationAction[];
  readonly requireInteraction: boolean;
  readonly silent: boolean;
  readonly tag: string;
  readonly renotify: boolean;
  readonly timestamp: number;
  readonly title: string;
  readonly vibrate: number[];
  close(): void;
  requestPermission(): Promise<string>;
}

interface NotificationAction { }

// Events - Extended

interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  readonly clientId: string;
  respondWith(r: Promise<Response> | Response): void;
}

interface PushEvent extends ExtendableEvent {
  readonly data: PushMessageData;
}

interface NotificationEvent extends ExtendableEvent {
  readonly notification: Notification;
  readonly action: string;
}

interface PushMessageData {
  json(): any;
  text(): string;
  arrayBuffer(): ArrayBuffer;
  blob(): Blob;
}

interface SyncEvent extends ExtendableEvent {
  readonly tag: string;
  readonly lastChance: boolean;
}

interface ExtendableEvent extends Event {
  waitUntil(f: Promise<any>): void;
}

// Request/Response types

interface Request {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  clone(): Request;
}

// Cache API

interface Cache {
  add(request: Request | string): Promise<void>;
  addAll(requests: (Request | string)[]): Promise<void>;
  delete(request: Request | string, options?: any): Promise<boolean>;
  keys(request?: Request | string, options?: any): Promise<Request[]>;
  match(request: Request | string, options?: any): Promise<Response>;
  matchAll(request?: Request | string, options?: any): Promise<Response[]>;
  put(request: Request | string, response: Response): Promise<void>;
}

interface CacheStorage {
  delete(cacheName: string): Promise<boolean>;
  has(cacheName: string): Promise<boolean>;
  keys(): Promise<string[]>;
  match(request: Request | string, options?: any): Promise<Response>;
  open(cacheName: string): Promise<Cache>;
}

// Clients

interface Clients {
  claim(): Promise<void>;
  get(id: string): Promise<Client>;
  matchAll(options?: any): Promise<Client[]>;
  openWindow(url: string): Promise<WindowClient>;
}

interface ServiceWorkerRegistration {
  readonly active: ServiceWorker;
  readonly installing: ServiceWorker;
  readonly waiting: ServiceWorker;
  readonly scope: string;
  readonly updateViaCache: ServiceWorkerUpdateViaCache;
}

interface ServiceWorker extends EventTarget {
  readonly scriptURL: string;
  readonly state: ServiceWorkerState;
  postMessage(message: any, transfer?: any[]): void;
}

type ServiceWorkerState = 'installing' | 'installed' | 'activating' | 'activated' | 'redundant';
type ServiceWorkerUpdateViaCache = 'imports' | 'all' | 'none';

// ServiceWorkerGlobalScope

declare var caches: CacheStorage;
declare var clients: Clients;
declare var onactivate: ((event?: ActivateEvent) => any) | null;
declare var onfetch: ((event?: FetchEvent) => any) | null;
declare var oninstall: ((event?: InstallEvent) => any) | null;
declare var onnotificationclick: ((event?: NotificationEvent) => any) | null;
declare var onnotificationclose: ((event?: NotificationEvent) => any) | null;
declare var onpush: ((event?: PushEvent) => any) | null;
declare var onpushsubscriptionchange: (() => any) | null;
declare var onsync: ((event?: SyncEvent) => any) | null;
declare var registration: ServiceWorkerRegistration;

declare function skipWaiting(): void;

interface ServiceWorkerGlobalScope extends WorkerGlobalScope {
  caches: CacheStorage;
  clients: Clients;
  registration: ServiceWorkerRegistration;
  onactivate: ((event?: ActivateEvent) => any) | null;
  onfetch: ((event?: FetchEvent) => any) | null;
  oninstall: ((event?: InstallEvent) => any) | null;
  onnotificationclick: ((event?: NotificationEvent) => any) | null;
  onnotificationclose: ((event?: NotificationEvent) => any) | null;
  onpush: ((event?: PushEvent) => any) | null;
  onpushsubscriptionchange: (() => any) | null;
  onsync: ((event?: SyncEvent) => any) | null;
  skipWaiting(): Promise<void>;
}

declare const self: ServiceWorkerGlobalScope;