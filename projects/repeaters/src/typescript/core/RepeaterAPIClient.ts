import { WorkerLocations } from "../WorkerLocations.js";
import { getApplicationRoot } from "../shared/RepeaterApplicationRoot.js";
import { setRepeaterServerOfflineEndpoints } from "./RepeaterEndpointStatus.js";
import { isRepeaterAudioStreamEnabled } from "../audio/RepeaterAudioStream.js";
import { RepeaterAudioStreamChangedEventName } from "../shared/RepeaterEvents.js";
import type {
  LiveEvent,
  RepeaterCachedState,
  RepeaterConfigEntry,
  RepeaterConnectionState,
  RepeaterMapProviderId,
  RepeaterRegistryFile
} from "../shared/RepeaterModels.js";
import type {
  RepeaterFeedId,
  WorkerRequest,
  WorkerRequestMethod,
  WorkerRequestParams,
  WorkerResponse,
  WorkerResponseResult
} from "../shared/RepeaterWorkerProtocol.js";
import { AllTopics, HeartbeatIntervalMilliseconds } from "../shared/RepeaterWorkerProtocol.js";

export type RepeaterAPIMessageHandler = (message: WorkerResponse) => void;

export interface RepeaterSubscriptionOptions {
  topics?: ReadonlyArray<string>;
  feeds?: ReadonlyArray<RepeaterFeedId>;
  handler: RepeaterAPIMessageHandler;
}

interface SubscriptionConsumer {
  id: number;
  topics: string[];
  feeds: RepeaterFeedId[];
  handler: RepeaterAPIMessageHandler;
}

interface DelayedRepeaterEvent {
  message: Extract<WorkerResponse, { kind: "event" }>;
  timerId: number;
  fired: boolean;
}

interface RepeaterSubscriptionGroup {
  id: number;
  repeaterId: string;
  consumers: Map<number, SubscriptionConsumer>;
  topics: string[];
  feeds: RepeaterFeedId[];
  delayedEvents: DelayedRepeaterEvent[];
}

interface PendingRequest {
  resolve: (value: WorkerResponseResult | undefined) => void;
  reject: (error: Error) => void;
}

interface IWorkerTransport {
  postMessage(message: WorkerRequest): void;
  setMessageHandler(handler: (message: WorkerResponse) => void, onError: (error: Error) => void): void;
}

const FeedOrder: ReadonlyArray<RepeaterFeedId> = ["live", "aprs", "hamnet"];
const LiveAudioEventDelayMilliseconds: number = 300;

function createTransport(workerUrl: string): IWorkerTransport {
  if (typeof SharedWorker !== "undefined") {
    try {
      const sharedWorker: SharedWorker = new SharedWorker(workerUrl, { type: "module" });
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
      dedicatedWorker.onerror = (): void => onError(new Error("Repeater API worker failed"));
    }
  };
}

function unionTopics(consumers: Iterable<SubscriptionConsumer>): string[] {
  const topics: Set<string> = new Set<string>();
  for (const consumer of consumers) {
    if (consumer.topics.includes(AllTopics)) return [AllTopics];
    for (const topic of consumer.topics) topics.add(topic);
  }
  return Array.from(topics);
}

function unionFeeds(consumers: Iterable<SubscriptionConsumer>): RepeaterFeedId[] {
  const feeds: Set<RepeaterFeedId> = new Set<RepeaterFeedId>();
  for (const consumer of consumers) {
    for (const feed of consumer.feeds) feeds.add(feed);
  }
  return FeedOrder.filter((feed: RepeaterFeedId): boolean => feeds.has(feed));
}

function arraysEqual<TValue>(left: ReadonlyArray<TValue>, right: ReadonlyArray<TValue>): boolean {
  return left.length === right.length && left.every((value: TValue): boolean => right.includes(value));
}

export class RepeaterAPIClient {

  private static instanceValue: RepeaterAPIClient | null = null;

  private readonly transport: IWorkerTransport;
  private readonly groups: Map<string, RepeaterSubscriptionGroup> = new Map<string, RepeaterSubscriptionGroup>();
  private readonly pendingRequests: Map<number, PendingRequest> = new Map<number, PendingRequest>();
  private readonly cachedStates: Map<string, RepeaterCachedState> = new Map<string, RepeaterCachedState>();
  private readonly registryWaiters: Array<{ resolve: (value: RepeaterRegistryFile) => void; reject: (error: Error) => void }> = [];
  private registry: RepeaterRegistryFile | null = null;
  private registryError: string | null = null;
  private consumerCounter: number = 0;
  private subscriptionCounter: number = 0;
  private requestCounter: number = 0;

  public static instance(): RepeaterAPIClient {
    if (RepeaterAPIClient.instanceValue === null) {
      RepeaterAPIClient.instanceValue = new RepeaterAPIClient();
    }

    return RepeaterAPIClient.instanceValue;
  }

  private constructor() {
    this.transport = createTransport(WorkerLocations.apiworker);
    this.transport.setMessageHandler(this.onMessage, this.onTransportError);
    this.transport.postMessage({
      kind: "init",
      applicationRoot: getApplicationRoot(),
      clientVersion: "2"
    });

    window.setInterval((): void => {
      this.transport.postMessage({ kind: "heartbeat" });
    }, HeartbeatIntervalMilliseconds);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
    window.addEventListener(RepeaterAudioStreamChangedEventName, this.onAudioStreamChanged);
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
    params?: WorkerRequestParams
  ): Promise<TResult> {
    this.requestCounter++;
    const requestId: number = this.requestCounter;

    return new Promise<TResult>((resolve, reject): void => {
      this.pendingRequests.set(requestId, {
        resolve: (value: WorkerResponseResult | undefined): void => resolve(value as unknown as TResult),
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
    options: RepeaterSubscriptionOptions
  ): () => void {
    this.consumerCounter++;
    const consumer: SubscriptionConsumer = {
      id: this.consumerCounter,
      topics: Array.from(new Set<string>(options.topics ?? [])),
      feeds: Array.from(new Set<RepeaterFeedId>(options.feeds ?? [])),
      handler: options.handler
    };

    let group: RepeaterSubscriptionGroup | undefined = this.groups.get(repeaterId);
    if (!group) {
      this.subscriptionCounter++;
      group = {
        id: this.subscriptionCounter,
        repeaterId: repeaterId,
        consumers: new Map<number, SubscriptionConsumer>(),
        topics: [],
        feeds: [],
        delayedEvents: []
      };
      this.groups.set(repeaterId, group);
    }

    group.consumers.set(consumer.id, consumer);
    group.topics = unionTopics(group.consumers.values());
    group.feeds = unionFeeds(group.consumers.values());
    this.postSubscription(group);

    let released: boolean = false;
    return (): void => {
      if (released) return;
      released = true;

      const currentGroup: RepeaterSubscriptionGroup | undefined = this.groups.get(repeaterId);
      if (!currentGroup || !currentGroup.consumers.delete(consumer.id)) return;

      if (currentGroup.consumers.size === 0) {
        this.clearDelayedEvents(currentGroup);
        this.groups.delete(repeaterId);
        this.transport.postMessage({ kind: "unsubscribe", id: currentGroup.id });
        return;
      }

      const nextTopics: string[] = unionTopics(currentGroup.consumers.values());
      const nextFeeds: RepeaterFeedId[] = unionFeeds(currentGroup.consumers.values());
      const changed: boolean = !arraysEqual(currentGroup.topics, nextTopics) ||
        !arraysEqual(currentGroup.feeds, nextFeeds);
      currentGroup.topics = nextTopics;
      currentGroup.feeds = nextFeeds;
      if (changed) this.postSubscription(currentGroup);
    };
  }

  private postSubscription(group: RepeaterSubscriptionGroup): void {
    this.transport.postMessage({
      kind: "subscribe",
      id: group.id,
      repeaterId: group.repeaterId,
      topics: group.topics,
      feeds: group.feeds
    });
  }

  private waitForRegistry(): Promise<RepeaterRegistryFile> {
    if (this.registry !== null) return Promise.resolve(this.registry);
    if (this.registryError !== null) return Promise.reject(new Error(this.registryError));

    return new Promise<RepeaterRegistryFile>((resolve, reject): void => {
      this.registryWaiters.push({ resolve: resolve, reject: reject });
    });
  }

  private onTransportError = (error: Error): void => {
    this.clearAllDelayedEvents();
    this.failRegistry(error.message);

    for (const pending of this.pendingRequests.values()) {
      pending.reject(error);
    }

    this.pendingRequests.clear();
  };

  private onPageHide = (event: PageTransitionEvent): void => {
    this.clearAllDelayedEvents();
    if (event.persisted) return;
    this.transport.postMessage({ kind: "disconnect" });
  };

  private onAudioStreamChanged = (): void => {
    if (!isRepeaterAudioStreamEnabled()) {
      this.flushAllDelayedEvents();
    }
  };

  private onPageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted) return;

    this.transport.postMessage({ kind: "heartbeat" });
    for (const group of this.groups.values()) {
      this.postSubscription(group);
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

      case "snapshot": {
        this.cachedStates.set(message.repeaterId, message.state);
        setRepeaterServerOfflineEndpoints(message.repeaterId, message.state.offlineEndpoints ?? []);
        const group: RepeaterSubscriptionGroup | undefined = this.groups.get(message.repeaterId);
        if (group) this.flushDelayedEvents(group);
        this.dispatchToRepeater(message.repeaterId, message);
        return;
      }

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

          state.live.events[message.topic] = message.payload as LiveEvent;
        }

        this.handleEventMessage(message);
        return;
      }

      case "hamnet-data":
        this.dispatchHamnetDataToSubscribers(message);
        return;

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
    const group: RepeaterSubscriptionGroup | undefined = this.groups.get(repeaterId);
    if (!group) return;

    for (const consumer of group.consumers.values()) {
      consumer.handler(message);
    }
  }

  private handleEventMessage(message: Extract<WorkerResponse, { kind: "event" }>): void {
    const group: RepeaterSubscriptionGroup | undefined = this.groups.get(message.repeaterId);
    if (!group) return;

    if (!isRepeaterAudioStreamEnabled()) {
      this.flushDelayedEvents(group);
      this.dispatchEventToSubscribers(message);
      return;
    }

    const entry: DelayedRepeaterEvent = {
      message: message,
      timerId: 0,
      fired: false
    };
    entry.timerId = window.setTimeout((): void => {
      entry.timerId = 0;
      if (this.groups.get(entry.message.repeaterId) !== group) return;
      entry.fired = true;
      this.drainDelayedEvents(group);
    }, LiveAudioEventDelayMilliseconds);
    group.delayedEvents.push(entry);
  }

  private drainDelayedEvents(group: RepeaterSubscriptionGroup): void {
    while (group.delayedEvents.length > 0 && group.delayedEvents[0].fired) {
      const entry: DelayedRepeaterEvent = group.delayedEvents.shift()!;
      if (this.groups.get(entry.message.repeaterId) !== group) continue;
      this.dispatchEventToSubscribers(entry.message);
    }
  }

  private flushDelayedEvents(group: RepeaterSubscriptionGroup): void {
    if (group.delayedEvents.length === 0) return;

    const entries: DelayedRepeaterEvent[] = group.delayedEvents.splice(0, group.delayedEvents.length);
    for (const entry of entries) {
      if (entry.timerId !== 0) {
        window.clearTimeout(entry.timerId);
        entry.timerId = 0;
      }
    }

    for (const entry of entries) {
      if (this.groups.get(entry.message.repeaterId) !== group) continue;
      this.dispatchEventToSubscribers(entry.message);
    }
  }

  private clearDelayedEvents(group: RepeaterSubscriptionGroup): void {
    for (const entry of group.delayedEvents) {
      if (entry.timerId !== 0) {
        window.clearTimeout(entry.timerId);
        entry.timerId = 0;
      }
    }

    group.delayedEvents.length = 0;
  }

  private flushAllDelayedEvents(): void {
    for (const group of this.groups.values()) {
      this.flushDelayedEvents(group);
    }
  }

  private clearAllDelayedEvents(): void {
    for (const group of this.groups.values()) {
      this.clearDelayedEvents(group);
    }
  }

  private dispatchEventToSubscribers(message: Extract<WorkerResponse, { kind: "event" }>): void {
    const group: RepeaterSubscriptionGroup | undefined = this.groups.get(message.repeaterId);
    if (!group) return;

    for (const consumer of group.consumers.values()) {
      if (
        consumer.topics.includes(AllTopics) ||
        consumer.topics.includes(message.topic) ||
        (message.topic.startsWith("digital:session:") && consumer.topics.includes("digital:session"))
      ) {
        consumer.handler(message);
      }
    }
  }

  private dispatchHamnetDataToSubscribers(message: Extract<WorkerResponse, { kind: "hamnet-data" }>): void {
    const group: RepeaterSubscriptionGroup | undefined = this.groups.get(message.repeaterId);
    if (!group) return;

    for (const consumer of group.consumers.values()) {
      if (consumer.feeds.includes("hamnet")) {
        consumer.handler(message);
      }
    }
  }
}
