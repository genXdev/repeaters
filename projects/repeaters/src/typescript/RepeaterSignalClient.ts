import { WorkerLocations } from "./WorkerLocations.js";
import { setRepeaterServerOfflineEndpoints } from "./RepeaterEndpointStatus.js";
import type {
  RepeaterCachedState,
  RepeaterConfigEntry,
  RepeaterConnectionState,
  RepeaterMapProviderId,
  RepeaterRegistryFile
} from "./shared/RepeaterModels.js";
import type {
  WorkerRequest,
  WorkerRequestMethod,
  WorkerResponse
} from "./shared/RepeaterWorkerProtocol.js";
import { AllTopics, HeartbeatIntervalMilliseconds } from "./shared/RepeaterWorkerProtocol.js";

export type RepeaterSignalMessageHandler = (message: WorkerResponse) => void;

interface SubscriptionRecord {
  repeaterId: string;
  topics: string[];
  handler: RepeaterSignalMessageHandler;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface IWorkerTransport {
  postMessage(message: WorkerRequest): void;
  setMessageHandler(handler: (message: WorkerResponse) => void, onError: (error: Error) => void): void;
}

function resolveApplicationRoot(): string {
  try {
    return new URL(".", document.baseURI).href;
  } catch (error) {
    return document.location.origin + "/";
  }
}

function createTransport(workerUrl: string): IWorkerTransport {
  if (typeof SharedWorker !== "undefined") {
    try {
      const sharedWorker: SharedWorker = new SharedWorker(workerUrl, { type: "module" } as any);
      const port: MessagePort = sharedWorker.port;

      return {
        postMessage: (message: WorkerRequest): void => port.postMessage(message),
        setMessageHandler: (handler, onError): void => {
          port.onmessage = (event: MessageEvent): void => handler(event.data as WorkerResponse);
          port.onmessageerror = (): void => onError(new Error("SharedWorker message could not be deserialized"));
          port.start();
        }
      };
    } catch (error) {
      // fall through to dedicated worker
    }
  }

  const dedicatedWorker: Worker = new Worker(workerUrl, { type: "module" });

  return {
    postMessage: (message: WorkerRequest): void => dedicatedWorker.postMessage(message),
    setMessageHandler: (handler, onError): void => {
      dedicatedWorker.onmessage = (event: MessageEvent): void => handler(event.data as WorkerResponse);
      dedicatedWorker.onmessageerror = (): void => onError(new Error("Worker message could not be deserialized"));
      dedicatedWorker.onerror = (): void => onError(new Error("Repeater signal worker failed"));
    }
  };
}

export class RepeaterSignalClient {

  private static instanceValue: RepeaterSignalClient | null = null;

  private readonly transport: IWorkerTransport;
  private readonly subscriptions: Map<number, SubscriptionRecord> = new Map<number, SubscriptionRecord>();
  private readonly pendingRequests: Map<number, PendingRequest> = new Map<number, PendingRequest>();
  private readonly cachedStates: Map<string, RepeaterCachedState> = new Map<string, RepeaterCachedState>();
  private readonly registryWaiters: Array<{ resolve: (value: RepeaterRegistryFile) => void; reject: (error: Error) => void }> = [];
  private registry: RepeaterRegistryFile | null = null;
  private registryError: string | null = null;
  private subscriptionCounter: number = 0;
  private requestCounter: number = 0;

  public static instance(): RepeaterSignalClient {
    if (RepeaterSignalClient.instanceValue === null) {
      RepeaterSignalClient.instanceValue = new RepeaterSignalClient();
    }

    return RepeaterSignalClient.instanceValue;
  }

  private constructor() {
    this.transport = createTransport(WorkerLocations.apiworker);
    this.transport.setMessageHandler(this.onMessage, this.onTransportError);
    this.transport.postMessage({
      kind: "init",
      applicationRoot: resolveApplicationRoot(),
      clientVersion: "1"
    });

    window.setInterval((): void => {
      this.transport.postMessage({ kind: "heartbeat" });
    }, HeartbeatIntervalMilliseconds);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
  }

  public async getSupportedRepeaters(): Promise<RepeaterConfigEntry[]> {
    const registry = await this.waitForRegistry();
    return registry.repeaters;
  }

  public async getDefaultRepeaterId(): Promise<string> {
    const registry = await this.waitForRegistry();
    return registry.defaultRepeaterId ?? registry.repeaters[0].id;
  }

  public async getMapProvider(): Promise<RepeaterMapProviderId> {
    const registry = await this.waitForRegistry();
    return registry.mapProvider ?? "openfreemap";
  }

  public getCachedState(repeaterId: string): RepeaterCachedState | undefined {
    return this.cachedStates.get(repeaterId);
  }

  public request<TResult>(
    repeaterId: string,
    method: WorkerRequestMethod,
    params?: unknown
  ): Promise<TResult> {
    this.requestCounter++;
    const requestId: number = this.requestCounter;

    return new Promise<TResult>((resolve, reject): void => {
      this.pendingRequests.set(requestId, {
        resolve: (value: unknown): void => resolve(value as TResult),
        reject: reject
      });

      try {
        this.transport.postMessage({
          kind: "request",
          requestId: requestId,
          repeaterId: repeaterId,
          method: method,
          params: params
        });
      } catch (error) {
        this.pendingRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  public subscribe(
    repeaterId: string,
    topics: string[],
    handler: RepeaterSignalMessageHandler
  ): () => void {
    this.subscriptionCounter++;
    const subscriptionId: number = this.subscriptionCounter;
    const subscriptionTopics: string[] = topics.length > 0 ? topics : [AllTopics];

    this.subscriptions.set(subscriptionId, {
      repeaterId: repeaterId,
      topics: subscriptionTopics,
      handler: handler
    });

    this.transport.postMessage({
      kind: "subscribe",
      id: subscriptionId,
      repeaterId: repeaterId,
      topics: subscriptionTopics
    });

    return (): void => {
      if (!this.subscriptions.delete(subscriptionId)) return;
      this.transport.postMessage({ kind: "unsubscribe", id: subscriptionId });
    };
  }

  private waitForRegistry(): Promise<RepeaterRegistryFile> {
    if (this.registry !== null) return Promise.resolve(this.registry);
    if (this.registryError !== null) return Promise.reject(new Error(this.registryError));

    return new Promise<RepeaterRegistryFile>((resolve, reject): void => {
      this.registryWaiters.push({ resolve: resolve, reject: reject });
    });
  }

  private onTransportError = (error: Error): void => {
    this.failRegistry(error.message);

    for (const pending of this.pendingRequests.values()) {
      pending.reject(error);
    }

    this.pendingRequests.clear();
  };

  private onPageHide = (event: PageTransitionEvent): void => {
    if (event.persisted) return;
    this.transport.postMessage({ kind: "disconnect" });
  };

  private onPageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted) return;

    this.transport.postMessage({ kind: "heartbeat" });
    for (const [id, subscription] of this.subscriptions) {
      this.transport.postMessage({
        kind: "subscribe",
        id: id,
        repeaterId: subscription.repeaterId,
        topics: subscription.topics
      });
    }
  };

  private onMessage = (message: WorkerResponse): void => {
    switch (message.kind) {
      case "registry":
        this.registry = message.registry;
        this.resolveRegistry(message.registry);
        return;

      case "registry-error":
        this.failRegistry(message.error);
        return;

      case "response": {
        const pending: PendingRequest | undefined = this.pendingRequests.get(message.requestId);

        if (!pending) return;

        this.pendingRequests.delete(message.requestId);

        if (message.ok) {
          pending.resolve(message.result);
        } else {
          pending.reject(new Error(message.error ?? "Repeater request failed"));
        }

        return;
      }

      case "snapshot":
        this.cachedStates.set(message.repeaterId, message.state);
        setRepeaterServerOfflineEndpoints(message.repeaterId, message.state.offlineEndpoints ?? []);
        this.dispatchToRepeater(message.repeaterId, message);
        return;

      case "connection-state": {
        const state: RepeaterCachedState | undefined = this.cachedStates.get(message.repeaterId);

        if (state) {
          state.connection = message.state as RepeaterConnectionState;
        }

        this.dispatchToRepeater(message.repeaterId, message);
        return;
      }

      case "endpoint-status": {
        const state: RepeaterCachedState | undefined = this.cachedStates.get(message.repeaterId);

        if (state) {
          state.offlineEndpoints = message.offlineEndpoints;
        }

        setRepeaterServerOfflineEndpoints(message.repeaterId, message.offlineEndpoints);
        return;
      }

      case "event": {
        const state: RepeaterCachedState | undefined = this.cachedStates.get(message.repeaterId);

        if (state) {
          if (!state.live) {
            state.live = { connected: true, events: {}, updated: "" };
          }

          state.live.events[message.topic] = message.payload as any;
        }

        this.dispatchEventToSubscribers(message);
        return;
      }

      case "error":
        this.dispatchToRepeater(message.repeaterId, message);
        return;
    }
  };

  private resolveRegistry(registry: RepeaterRegistryFile): void {
    const waiters = this.registryWaiters.splice(0, this.registryWaiters.length);
    for (const waiter of waiters) {
      waiter.resolve(registry);
    }
  }

  private failRegistry(error: string): void {
    this.registryError = error;
    const waiters = this.registryWaiters.splice(0, this.registryWaiters.length);

    for (const waiter of waiters) {
      waiter.reject(new Error(error));
    }
  }

  private dispatchToRepeater(repeaterId: string, message: WorkerResponse): void {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.repeaterId === repeaterId) {
        subscription.handler(message);
      }
    }
  }

  private dispatchEventToSubscribers(message: Extract<WorkerResponse, { kind: "event" }>): void {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.repeaterId !== message.repeaterId) continue;

      if (
        subscription.topics.includes(AllTopics) ||
        subscription.topics.includes(message.topic) ||
        (message.topic.startsWith("digital:session:") && subscription.topics.includes("digital:session"))
      ) {
        subscription.handler(message);
      }
    }
  }
}
