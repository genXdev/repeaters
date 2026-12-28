import type {
  RepeaterCachedState,
  RepeaterConnectionState,
  RepeaterEndpointKey,
  RepeaterEventPayload
} from "../typescript/shared/RepeaterModels.js";
import type {
  RepeaterFeedId,
  WorkerRequest,
  WorkerResponse,
  WorkerResponseResult
} from "../typescript/shared/RepeaterWorkerProtocol.js";
import { AllTopics, SessionExpiryMilliseconds } from "../typescript/shared/RepeaterWorkerProtocol.js";
import type { HamnetFeatureCollection } from "../typescript/shared/HamnetGeoJson.js";
import type { RepeaterSignalWorker } from "./RepeaterSignalWorker.js";

interface SubscriptionRecord {
  repeaterId: string;
  topics: string[];
  feeds: RepeaterFeedId[];
}

export class RepeaterWorkerSession {

  private readonly subscriptions: Map<number, SubscriptionRecord> = new Map<number, SubscriptionRecord>();
  private lastActivityAt: number = Date.now();

  constructor(
    private readonly worker: RepeaterSignalWorker,
    private readonly send: (message: WorkerResponse) => void
  ) {
  }

  public handleMessage(message: WorkerRequest): void {
    this.lastActivityAt = Date.now();
    this.worker.touchSession(this);
    void this.processMessage(message);
  }

  public isExpired(nowMilliseconds: number): boolean {
    return nowMilliseconds - this.lastActivityAt > SessionExpiryMilliseconds;
  }

  public clearSubscriptions(): string[] {
    const repeaterIds: Set<string> = new Set<string>();
    for (const subscription of this.subscriptions.values()) {
      repeaterIds.add(subscription.repeaterId);
    }
    this.subscriptions.clear();
    return Array.from(repeaterIds);
  }

  public acceptsEvent(repeaterId: string, topic: string): boolean {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.repeaterId !== repeaterId) continue;
      if (subscription.topics.includes(AllTopics) || subscription.topics.includes(topic)) {
        return true;
      }
    }

    return false;
  }

  public hasRepeaterSubscription(repeaterId: string): boolean {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.repeaterId === repeaterId) return true;
    }

    return false;
  }

  public hasFeedSubscription(repeaterId: string, feed: RepeaterFeedId): boolean {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.repeaterId === repeaterId && subscription.feeds.includes(feed)) return true;
    }

    return false;
  }

  public sendEvent(repeaterId: string, topic: string, payload: RepeaterEventPayload, timestamp: number): void {
    this.send({ kind: "event", repeaterId: repeaterId, topic: topic, payload: payload, timestamp: timestamp });
  }

  public sendHamnetData(
    repeaterId: string,
    collection: HamnetFeatureCollection,
    receivedAt: number
  ): void {
    this.send({
      kind: "hamnet-data",
      repeaterId: repeaterId,
      collection: collection,
      receivedAt: receivedAt
    });
  }

  public sendConnectionState(repeaterId: string, state: RepeaterConnectionState): void {
    this.send({ kind: "connection-state", repeaterId: repeaterId, state: state });
  }

  public sendEndpointStatus(repeaterId: string, offlineEndpoints: RepeaterEndpointKey[]): void {
    this.send({ kind: "endpoint-status", repeaterId: repeaterId, offlineEndpoints: offlineEndpoints });
  }

  private async processMessage(message: WorkerRequest): Promise<void> {
    try {
      switch (message.kind) {
        case "init":
          await this.worker.initialize(message.applicationRoot);
          this.send({ kind: "registry", registry: this.worker.getRegistry() });
          return;

        case "subscribe": {
          await this.worker.whenReady();
          this.subscriptions.set(message.id, {
            repeaterId: message.repeaterId,
            topics: message.topics,
            feeds: message.feeds ?? []
          });

          const state: RepeaterCachedState | undefined = this.worker.getCachedState(message.repeaterId);

          if (!state) {
            this.send({ kind: "error", repeaterId: message.repeaterId, error: "Unknown repeater '" + message.repeaterId + "'" });
            return;
          }

          this.worker.handleRepeaterSubscribed(message.repeaterId);
          this.send({ kind: "snapshot", repeaterId: message.repeaterId, state: state });
          this.send({ kind: "connection-state", repeaterId: message.repeaterId, state: state.connection });
          this.worker.sendCachedHamnetData(this, message.repeaterId);
          return;
        }

        case "unsubscribe": {
          const subscription = this.subscriptions.get(message.id);
          if (!subscription) return;
          this.subscriptions.delete(message.id);
          this.worker.handleRepeaterUnsubscribed(subscription.repeaterId);
          return;
        }

        case "request": {
          await this.worker.whenReady();
          const result: WorkerResponseResult = await this.worker.handleRequest(
            message.repeaterId, message.method, message.params);
          this.send({ kind: "response", requestId: message.requestId, ok: true, result: result });
          return;
        }

        case "heartbeat":
          return;

        case "disconnect": {
          for (const repeaterId of this.clearSubscriptions()) {
            this.worker.handleRepeaterUnsubscribed(repeaterId);
          }
          return;
        }
      }
    } catch (error) {
      const errorMessage: string = error instanceof Error ? error.message : String(error);

      if (message.kind === "init") {
        this.send({ kind: "registry-error", error: errorMessage });
      } else if (message.kind === "request") {
        this.send({ kind: "response", requestId: message.requestId, ok: false, error: errorMessage });
      } else if (message.kind === "subscribe") {
        this.send({ kind: "error", repeaterId: message.repeaterId, error: errorMessage });
      }
    }
  }
}
