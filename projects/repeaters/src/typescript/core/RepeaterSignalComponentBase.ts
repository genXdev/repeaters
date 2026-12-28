import { WebComponentBase } from "../../../../../shared/typescript/AppComponents/webcomponents/WebComponentBase.js";
import { RepeaterAPIClient } from "./RepeaterAPIClient.js";
import type {
  ApiConfig,
  AprsStationListEvent,
  AprsStationUpdateEvent,
  AprsTrackUpdateEvent,
  AudioLevelEvent,
  DigitalSessionEvent,
  EchoLinkClientsEvent,
  EchoLinkReceivingEvent,
  LogicTransmitEvent,
  RepeaterCachedState,
  RepeaterConfigEntry,
  RepeaterConnectionState,
  RepeaterEventPayload,
  RepeaterInfoResponse,
  RepeaterMapProviderId,
  RepeaterProfile,
  Recording,
  TelemetryEntry,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import type { HamnetFeatureCollection } from "../shared/HamnetGeoJson.js";
import type { RepeaterFeedId, WorkerRequestParams, WorkerResponse } from "../shared/RepeaterWorkerProtocol.js";
import { AllTopics } from "../shared/RepeaterWorkerProtocol.js";
import { createRepeaterEventListener } from "../shared/RepeaterEvents.js";
import type { RepeaterEventMap, RepeaterEventName } from "../shared/RepeaterEvents.js";

export abstract class RepeaterSignalComponentBase extends WebComponentBase {

  protected static get ownObservedAttributes(): ReadonlyArray<string> {
    return ["repeater-id"];
  }

  private unsubscribeSignal: (() => void) | null = null;
  private readonly pendingEventPayloads: Map<string, RepeaterEventPayload> = new Map<string, RepeaterEventPayload>();
  private flushScheduled: boolean = false;

  protected get repeaterId(): string | null {
    const value: string | null = this.getAttributeValue("repeater-id");
    return value === null ? null : value.toLowerCase();
  }

  protected get subscribedTopics(): string[] {
    return [];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    return [];
  }

  protected get apiClient(): RepeaterAPIClient {
    return RepeaterAPIClient.instance();
  }

  protected listenRepeaterEvent<K extends RepeaterEventName>(
    eventName: K,
    handler: (detail: RepeaterEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): void {
    this.listen(eventName, createRepeaterEventListener(eventName, handler), options);
  }

  protected onConnected(): void {
    this.connectSignalSubscription();
  }

  protected onDisconnected(): void {
    this.disconnectSignalSubscription();
  }

  protected onAttributeChanged(name: string, oldValue: string | null, newValue: string | null): void {
    if (name === "repeater-id" && this.isConnected) {
      this.connectSignalSubscription();
    }
  }

  protected refreshRepeaterSubscription(): void {
    if (!this.isConnected) return;
    this.connectSignalSubscription();
  }

  protected getSupportedRepeaters(): Promise<RepeaterConfigEntry[]> {
    return this.apiClient.getSupportedRepeaters();
  }

  protected getMapProvider(): Promise<RepeaterMapProviderId> {
    return this.apiClient.getMapProvider();
  }

  protected getCachedState(repeaterId: string): RepeaterCachedState | undefined {
    return this.apiClient.getCachedState(repeaterId);
  }

  protected requestRepeaterConfig(repeaterId: string): Promise<ApiConfig> {
    return this.requestRepeaterApi<ApiConfig>(repeaterId, "getConfig");
  }

  protected requestRepeaterInfo(repeaterId: string): Promise<RepeaterInfoResponse> {
    return this.requestRepeaterApi<RepeaterInfoResponse>(repeaterId, "getInfo");
  }

  protected requestRepeaterProfile(repeaterId: string): Promise<RepeaterProfile> {
    return this.requestRepeaterApi<RepeaterProfile>(repeaterId, "getProfile");
  }

  protected async requestHistory(fromMs: number, toMs: number): Promise<Recording[]> {
    const repeaterId: string | null = this.repeaterId;
    if (repeaterId === null) return [];

    return await this.requestRepeaterApi<Recording[]>(repeaterId, "getRecordings", {
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString()
    });
  }

  protected async requestTelemetry(fromMs: number, toMs: number): Promise<TelemetryEntry[]> {
    const repeaterId: string | null = this.repeaterId;
    if (repeaterId === null) return [];

    return await this.requestRepeaterApi<TelemetryEntry[]>(repeaterId, "getTelemetry", {
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString()
    });
  }

  protected async requestRecordingUrl(recordingId: string, audioUrl?: string): Promise<string> {
    const repeaterId: string | null = this.repeaterId;
    if (repeaterId === null) throw new Error("No repeater selected");

    return await this.requestRepeaterApi<string>(repeaterId, "getRecordingUrl", {
      recordingId: recordingId,
      audioUrl: audioUrl
    });
  }

  private async requestRepeaterApi<TResult>(
    repeaterId: string,
    method: "getConfig" | "getInfo" | "getProfile" | "getHistoryIndex" | "getRecordings" | "getTelemetry" | "getRecordingUrl",
    params?: WorkerRequestParams
  ): Promise<TResult> {
    try {
      return await this.apiClient.request<TResult>(repeaterId, method, params);
    } catch (error) {
      const apiError: Error = error instanceof Error ? error : new Error(String(error));
      this.onRepeaterApiError(repeaterId, apiError);
      throw apiError;
    }
  }

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
  }

  protected onLogicTransmit(repeaterId: string, payload: LogicTransmitEvent): void {
  }

  protected onEchoLinkReceiving(repeaterId: string, payload: EchoLinkReceivingEvent): void {
  }

  protected onEchoLinkClients(repeaterId: string, payload: EchoLinkClientsEvent): void {
  }

  protected onAudioLevel(repeaterId: string, payload: AudioLevelEvent): void {
  }

  protected onDigitalSession(repeaterId: string, payload: DigitalSessionEvent): void {
  }

  protected onAprsStationList(repeaterId: string, payload: AprsStationListEvent): void {
  }

  protected onAprsStationUpdate(repeaterId: string, payload: AprsStationUpdateEvent): void {
  }

  protected onAprsTrackUpdate(repeaterId: string, payload: AprsTrackUpdateEvent): void {
  }

  protected onAprsQrvQrt(repeaterId: string, payload: AprsStationUpdateEvent): void {
  }

  protected onRepeaterConnectionStateChanged(repeaterId: string, state: RepeaterConnectionState): void {
  }

  protected onRepeaterApiError(repeaterId: string, error: Error): void {
  }

  protected onRepeaterSnapshot(repeaterId: string, state: RepeaterCachedState): void {
  }

  protected onRepeaterEvent(repeaterId: string, eventName: string, payload: RepeaterEventPayload): void {
  }

  protected onHamnetData(repeaterId: string, collection: HamnetFeatureCollection, receivedAt: number): void {
  }

  private connectSignalSubscription(): void {
    this.disconnectSignalSubscription();

    const repeaterId: string | null = this.repeaterId;
    if (repeaterId === null) return;

    this.unsubscribeSignal = this.apiClient.subscribe(repeaterId, {
      topics: this.subscribedTopics,
      feeds: this.requiredFeeds,
      handler: (message: WorkerResponse): void => this.onWorkerMessage(repeaterId, message)
    });
  }

  private disconnectSignalSubscription(): void {
    if (this.unsubscribeSignal !== null) {
      this.unsubscribeSignal();
      this.unsubscribeSignal = null;
    }

    this.pendingEventPayloads.clear();
  }

  private onWorkerMessage(repeaterId: string, message: WorkerResponse): void {
    if (repeaterId !== this.repeaterId) return;

    switch (message.kind) {
      case "snapshot": {
        const state: RepeaterCachedState = message.state;
        this.onRepeaterSnapshot(repeaterId, state);
        this.applyConnectionState(repeaterId, state.connection);

        if (state.live?.events) {
          for (const [topic, payload] of Object.entries(state.live.events)) {
            if (payload && this.acceptsTopic(topic)) {
              this.pendingEventPayloads.set(topic, payload);
            }
          }
        }

        if (state.aprs && this.acceptsTopic("Proxy:stationList")) {
          this.pendingEventPayloads.set("Proxy:stationList", state.aprs);
        }

        if (state.aprs?.echolinkList && this.acceptsTopic("EchoLink:clients")) {
          this.pendingEventPayloads.set("EchoLink:clients", { clients: state.aprs.echolinkList });
        }

        if (this.pendingEventPayloads.size > 0) {
          this.scheduleFlush();
        }

        return;
      }

      case "event":
        this.pendingEventPayloads.set(message.topic, message.payload);
        this.scheduleFlush();
        return;

      case "connection-state":
        this.applyConnectionState(repeaterId, message.state);
        return;

      case "hamnet-data":
        this.onHamnetData(repeaterId, message.collection, message.receivedAt);
        return;

      case "error":
        this.onRepeaterApiError(repeaterId, new Error(message.error));
        return;
    }
  }

  private acceptsTopic(topic: string): boolean {
    const topics: string[] = this.subscribedTopics;
    return topics.includes(AllTopics) ||
      topics.includes(topic) ||
      (topic.startsWith("digital:session") && topics.includes("digital:session"));
  }

  private applyConnectionState(repeaterId: string, state: RepeaterConnectionState): void {
    this.classList.toggle("connected", state.live === "connected");
    this.classList.toggle("offline", state.live === "disconnected" || state.live === "error");
    this.classList.toggle("loading", state.live === "connecting");
    this.onRepeaterConnectionStateChanged(repeaterId, state);
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;

    this.flushScheduled = true;
    queueMicrotask((): void => this.flushPendingEvents());
  }

  private flushPendingEvents(): void {
    this.flushScheduled = false;

    const entries: Array<[string, RepeaterEventPayload]> = Array.from(this.pendingEventPayloads.entries());
    this.pendingEventPayloads.clear();

    const repeaterId: string | null = this.repeaterId;
    if (repeaterId === null) return;

    for (const [topic, payload] of entries) {
      this.dispatchEventTopic(repeaterId, topic, payload);
    }
  }

  private dispatchEventTopic(repeaterId: string, topic: string, payload: RepeaterEventPayload): void {
    switch (topic) {
      case "Voter:sql_state":
        this.onVoterSqlState(repeaterId, payload as VoterSqlStateEvent);
        return;

      case "Logic:transmit":
        this.onLogicTransmit(repeaterId, payload as LogicTransmitEvent);
        return;

      case "EchoLink:is_receiving":
        this.onEchoLinkReceiving(repeaterId, payload as EchoLinkReceivingEvent);
        return;

      case "EchoLink:clients":
        this.onEchoLinkClients(repeaterId, payload as EchoLinkClientsEvent);
        return;

      case "Audio:level":
        this.onAudioLevel(repeaterId, payload as AudioLevelEvent);
        return;

      case "Proxy:stationList":
        this.onAprsStationList(repeaterId, payload as AprsStationListEvent);
        return;

      case "Proxy:qrvStation":
      case "Proxy:qrtStation":
        this.onAprsQrvQrt(repeaterId, payload as AprsStationUpdateEvent);
        return;

      case "Proxy:trackUpdate":
        this.onAprsTrackUpdate(repeaterId, payload as AprsTrackUpdateEvent);
        return;

      default:
        if (topic.startsWith("digital:session")) {
          this.onDigitalSession(repeaterId, payload as DigitalSessionEvent);
        } else {
          this.onRepeaterEvent(repeaterId, topic, payload);
        }
    }
  }
}
