import type {
  ApiConfig,
  AprsEvent,
  AprsQrvStation,
  AprsStationListEvent,
  AprsStationUpdateEvent,
  AprsTrackedStation,
  AprsTrackUpdateEvent,
  LiveEvent,
  LiveEventMap,
  LiveSnapshotFrame,
  RepeaterCachedState,
  RepeaterConfigEntry,
  RepeaterConnectionState,
  RepeaterEndpointKey,
  RepeaterEventPayload,
  RepeaterInfoResponse,
  RepeaterProfile,
  RepeaterRegistryFile
} from "../typescript/shared/RepeaterModels.js";
import type {
  RepeaterFeedId,
  WorkerRequestMethod,
  WorkerRequestParams,
  WorkerResponse,
  WorkerResponseResult
} from "../typescript/shared/RepeaterWorkerProtocol.js";
import type { HamnetFeatureCollection } from "../typescript/shared/HamnetGeoJson.js";
import {
  aprsStationMatchesSymbol,
  normalizeAprsCallsign
} from "../typescript/shared/RepeaterAprs.js";
import { RepeaterConfigSource } from "../typescript/shared/RepeaterConfigLoader.js";
import { buildRepeaterEndpointUrl } from "../typescript/shared/RepeaterUrlBuilder.js";
import { AprsFeedConnection } from "./AprsFeedConnection.js";
import { RepeaterApiClient } from "./RepeaterApiClient.js";
import { RepeaterEndpointStatusTracker } from "./RepeaterEndpointStatusTracker.js";
import { RepeaterHamnetService } from "./RepeaterHamnetService.js";
import { RepeaterHistoryService } from "./RepeaterHistoryService.js";
import { RepeaterLiveConnection } from "./RepeaterLiveConnection.js";
import { RepeaterWorkerSession } from "./RepeaterWorkerSession.js";

const AprsSnapshotTimeoutMilliseconds: number = 5000;
const SessionSweepIntervalMilliseconds: number = 15000;

interface RepeaterRuntime {
  entry: RepeaterConfigEntry;
  apiClient: RepeaterApiClient;
  historyService: RepeaterHistoryService;
  liveConnection: RepeaterLiveConnection;
  aprsConnection: AprsFeedConnection | null;
  aprsSnapshotController: AbortController | null;
  hamnetService: RepeaterHamnetService | null;
  hamnetData: { collection: HamnetFeatureCollection; receivedAt: number } | null;
  endpointStatus: RepeaterEndpointStatusTracker;
  state: RepeaterCachedState;
}

export class RepeaterSignalWorker {

  private readonly sessions: Set<RepeaterWorkerSession> = new Set<RepeaterWorkerSession>();
  private readonly repeaters: Map<string, RepeaterRuntime> = new Map<string, RepeaterRuntime>();
  private applicationRoot: string = "";
  private registry: RepeaterRegistryFile | null = null;
  private initializePromise: Promise<void> | null = null;

  public createSession(send: (message: WorkerResponse) => void): RepeaterWorkerSession {
    const session = new RepeaterWorkerSession(this, send);
    this.sessions.add(session);
    return session;
  }

  public initialize(applicationRoot: string): Promise<void> {
    if (this.initializePromise === null) {
      this.initializePromise = this.initializeCore(applicationRoot);
    }

    return this.initializePromise;
  }

  public whenReady(): Promise<void> {
    if (this.initializePromise === null) {
      return Promise.reject(new Error("Repeater signal worker is not initialized"));
    }

    return this.initializePromise;
  }

  public getRegistry(): RepeaterRegistryFile {
    if (this.registry === null) {
      throw new Error("Repeater signal worker is not initialized");
    }

    return this.registry;
  }

  public getCachedState(repeaterId: string): RepeaterCachedState | undefined {
    return this.repeaters.get(repeaterId)?.state;
  }

  public async handleRequest(
    repeaterId: string,
    method: string,
    params?: WorkerRequestParams
  ): Promise<WorkerResponseResult> {
    const runtime = this.repeaters.get(repeaterId);

    if (!runtime) {
      throw new Error("Unknown repeater '" + repeaterId + "'");
    }

    switch (method as WorkerRequestMethod) {
      case "getConfig": {
        const result: ApiConfig = await runtime.apiClient.getConfig();
        runtime.state.config = result;
        return result;
      }

      case "getInfo": {
        const result: RepeaterInfoResponse = await runtime.apiClient.getInfo();
        runtime.state.info = result;
        return result;
      }

      case "getProfile": {
        const result: RepeaterProfile = await runtime.apiClient.getProfile();
        runtime.state.profile = result;
        return result;
      }

      case "getHistoryIndex":
        return await runtime.historyService.getHistoryIndex();

      case "getRecordings": {
        const range = params as { fromIso: string; toIso: string };
        return await runtime.historyService.getRecordings(range.fromIso, range.toIso);
      }

      case "getTelemetry": {
        const range = params as { fromIso: string; toIso: string };
        return await runtime.historyService.getTelemetry(range.fromIso, range.toIso);
      }

      case "getRecordingUrl": {
        const recording = params as { recordingId: string; audioUrl?: string };
        return runtime.historyService.getRecordingUrl(recording.recordingId, recording.audioUrl);
      }

      default:
        throw new Error("Unknown repeater request method '" + method + "'");
    }
  }

  public handleRepeaterSubscribed(repeaterId: string): void {
    this.refreshRepeaterServices(repeaterId);
  }

  public handleRepeaterUnsubscribed(repeaterId: string): void {
    this.refreshRepeaterServices(repeaterId);
  }

  public touchSession(session: RepeaterWorkerSession): void {
    this.sessions.add(session);
  }

  public sendCachedHamnetData(session: RepeaterWorkerSession, repeaterId: string): void {
    const runtime: RepeaterRuntime | undefined = this.repeaters.get(repeaterId);
    if (!runtime || !runtime.hamnetData || !session.hasFeedSubscription(repeaterId, "hamnet")) return;
    session.sendHamnetData(repeaterId, runtime.hamnetData.collection, runtime.hamnetData.receivedAt);
  }

  private hasFeedSubscription(repeaterId: string, feed: RepeaterFeedId): boolean {
    for (const session of this.sessions) {
      if (session.hasFeedSubscription(repeaterId, feed)) return true;
    }

    return false;
  }

  private refreshRepeaterServices(repeaterId: string): void {
    const runtime: RepeaterRuntime | undefined = this.repeaters.get(repeaterId);
    if (!runtime) return;

    if (!this.hasRepeaterSubscription(repeaterId)) {
      runtime.liveConnection.stop();
      runtime.state.live = undefined;
      this.stopAprsService(runtime);
      this.stopHamnetService(runtime);
      runtime.endpointStatus.reset();
      return;
    }

    if (this.hasFeedSubscription(repeaterId, "live")) {
      runtime.liveConnection.start();
    } else {
      runtime.liveConnection.stop();
      runtime.state.live = undefined;
      runtime.endpointStatus.clearEndpoint("events");
    }

    if (this.hasFeedSubscription(repeaterId, "aprs")) {
      this.startAprsService(runtime);
    } else {
      this.stopAprsService(runtime);
    }

    if (this.hasFeedSubscription(repeaterId, "hamnet")) {
      runtime.hamnetService?.start();
    } else {
      this.stopHamnetService(runtime);
    }
  }

  private pruneExpiredSessions(): void {
    const nowMilliseconds: number = Date.now();
    for (const session of Array.from(this.sessions)) {
      if (!session.isExpired(nowMilliseconds)) continue;
      this.sessions.delete(session);
      for (const repeaterId of session.clearSubscriptions()) {
        this.refreshRepeaterServices(repeaterId);
      }
    }
  }

  private startAprsService(runtime: RepeaterRuntime): void {
    if (runtime.aprsConnection !== null || !runtime.entry.endpoints.aprsEvents) return;

    const entry: RepeaterConfigEntry = runtime.entry;
    const state: RepeaterCachedState = runtime.state;
    const aprsUrl: string = buildRepeaterEndpointUrl(this.applicationRoot, entry, "aprsEvents");
    const aprsConnection: AprsFeedConnection = new AprsFeedConnection(aprsUrl, {
      onEvent: (topic: string, payload: AprsEvent, timestamp: number): void => {
        const scoped: AprsEvent | null = this.scopeAprsEventForRepeater(entry.id, topic, payload);
        if (scoped === null) return;
        this.applyAprsEventToState(state, topic, scoped);
        this.broadcastEvent(entry.id, topic, scoped, timestamp);
      },
      onConnectionChanged: (connected: boolean): void => {
        if (connected) {
          runtime.endpointStatus.reportSuccess("aprsEvents");
        } else {
          runtime.endpointStatus.reportFailure("aprsEvents");
        }
      }
    });

    runtime.aprsConnection = aprsConnection;
    aprsConnection.start();

    if (entry.endpoints.aprsStations) {
      const snapshotUrl: string = buildRepeaterEndpointUrl(this.applicationRoot, entry, "aprsStations");
      void this.loadAprsSnapshot(runtime, snapshotUrl);
    }
  }

  private stopAprsService(runtime: RepeaterRuntime): void {
    runtime.aprsSnapshotController?.abort();
    runtime.aprsSnapshotController = null;
    if (runtime.aprsConnection !== null) {
      runtime.aprsConnection.stop();
      runtime.aprsConnection = null;
    }
    runtime.state.aprs = undefined;
    runtime.endpointStatus.clearEndpoint("aprsEvents");
    runtime.endpointStatus.clearEndpoint("aprsStations");
  }

  private stopHamnetService(runtime: RepeaterRuntime): void {
    runtime.hamnetService?.stop();
    runtime.hamnetData = null;
    runtime.endpointStatus.clearEndpoint("hamnet");
  }

  private handleHamnetData(
    runtime: RepeaterRuntime,
    collection: HamnetFeatureCollection,
    receivedAt: number
  ): void {
    runtime.hamnetData = { collection: collection, receivedAt: receivedAt };
    const repeaterId: string = runtime.entry.id;
    for (const session of this.sessions) {
      if (session.hasFeedSubscription(repeaterId, "hamnet")) {
        session.sendHamnetData(repeaterId, collection, receivedAt);
      }
    }
  }

  private async initializeCore(applicationRoot: string): Promise<void> {
    this.applicationRoot = applicationRoot;

    const source = new RepeaterConfigSource();
    const registry: RepeaterRegistryFile = await source.load(applicationRoot);

    this.registry = registry;

    for (const entry of registry.repeaters) {
      const state: RepeaterCachedState = {
        repeaterId: entry.id,
        connection: { live: "disconnected" },
        offlineEndpoints: []
      };
      const endpointStatus = new RepeaterEndpointStatusTracker(
        (offlineEndpoints: RepeaterEndpointKey[]): void => {
          state.offlineEndpoints = offlineEndpoints;
          this.broadcastEndpointStatus(entry.id, offlineEndpoints);
        }
      );

      const apiClient = new RepeaterApiClient(applicationRoot, entry, endpointStatus);
      const historyService = new RepeaterHistoryService(applicationRoot, entry, endpointStatus);
      const liveConnection = new RepeaterLiveConnection(
        buildRepeaterEndpointUrl(applicationRoot, entry, "events"),
        {
          onSnapshot: (frame: LiveSnapshotFrame): void => {
            state.live = frame;
          },
          onEvent: (topic: string, payload: LiveEvent, timestamp: number): void => {
            this.applyLiveEventToState(state, topic, payload, timestamp);
            this.broadcastEvent(entry.id, topic, payload, timestamp);
          },
          onStateChanged: (connectionState: RepeaterConnectionState): void => {
            state.connection = connectionState;
            if (connectionState.live === "connected") {
              endpointStatus.reportSuccess("events");
            } else if (
              (connectionState.live === "disconnected" || connectionState.live === "error") &&
              this.hasFeedSubscription(entry.id, "live")
            ) {
              endpointStatus.reportFailure("events");
            }
            this.broadcastConnectionState(entry.id, connectionState);
          }
        }
      );

      const runtime: RepeaterRuntime = {
        entry: entry,
        apiClient: apiClient,
        historyService: historyService,
        liveConnection: liveConnection,
        aprsConnection: null,
        aprsSnapshotController: null,
        hamnetService: null,
        hamnetData: null,
        endpointStatus: endpointStatus,
        state: state
      };
      runtime.hamnetService = new RepeaterHamnetService(applicationRoot, entry, {
        onData: (collection: HamnetFeatureCollection, receivedAt: number): void => {
          this.handleHamnetData(runtime, collection, receivedAt);
        },
        onConnectionChanged: (connected: boolean): void => {
          if (connected) {
            endpointStatus.reportSuccess("hamnet");
          } else {
            endpointStatus.reportFailure("hamnet");
          }
        }
      });
      this.repeaters.set(entry.id, runtime);
    }

    setInterval((): void => {
      this.pruneExpiredSessions();
    }, SessionSweepIntervalMilliseconds);
  }

  private applyLiveEventToState(
    state: RepeaterCachedState,
    topic: string,
    payload: LiveEvent,
    timestamp: number
  ): void {
    const current = state.live;
    const events: LiveEventMap = current?.events ?? {};
    state.live = {
      connected: current?.connected ?? true,
      events: { ...events, [topic]: payload },
      updated: new Date(timestamp).toISOString()
    };
  }

  private async loadAprsSnapshot(runtime: RepeaterRuntime, url: string): Promise<void> {
    runtime.aprsSnapshotController?.abort();
    const abortController: AbortController = new AbortController();
    runtime.aprsSnapshotController = abortController;
    const timeoutHandle: ReturnType<typeof setTimeout> = setTimeout((): void => {
      abortController.abort();
    }, AprsSnapshotTimeoutMilliseconds);
    const state: RepeaterCachedState = runtime.state;
    const cancelled = (): boolean => runtime.aprsSnapshotController !== abortController;

    try {
      const response: Response = await fetch(url, {
        cache: "no-store",
        signal: abortController.signal
      });
      if (cancelled()) return;
      if (!response.ok) {
        runtime.endpointStatus.reportFailure("aprsStations");
        return;
      }

      const payload = await response.json() as { event?: string };
      if (cancelled()) return;
      runtime.endpointStatus.reportSuccess("aprsStations");
      if (!payload || typeof payload.event !== "string") return;

      const scoped: AprsEvent | null = this.scopeAprsEventForRepeater(
        state.repeaterId, payload.event, payload as AprsEvent);
      if (scoped === null) return;
      this.applyAprsEventToState(state, payload.event, scoped);
      this.broadcastEvent(state.repeaterId, payload.event, scoped, Date.now());
    } catch (error) {
      if (!cancelled()) runtime.endpointStatus.reportFailure("aprsStations");
    } finally {
      clearTimeout(timeoutHandle);
      if (!cancelled()) runtime.aprsSnapshotController = null;
    }
  }

  private scopeAprsEventForRepeater(repeaterId: string, topic: string, payload: AprsEvent): AprsEvent | null {
    if (topic === "Proxy:qrvStation" || topic === "Proxy:qrtStation") {
      const update = payload as AprsStationUpdateEvent;
      return update && update.repeater === repeaterId ? update : null;
    }

    if (topic === "Proxy:stationList" && payload && typeof payload === "object") {
      const list = payload as AprsStationListEvent;
      const qrvList: AprsQrvStation[] = Array.isArray(list.aprsQrvList) ? list.aprsQrvList : [];
      return {
        ...list,
        aprsQrvList: qrvList.filter((entry: AprsQrvStation): boolean => entry?.repeater === repeaterId)
      };
    }

    return payload;
  }

  private applyAprsEventToState(state: RepeaterCachedState, topic: string, payload: AprsEvent): void {
    if (topic === "Proxy:stationList") {
      state.aprs = payload as AprsStationListEvent;
      return;
    }

    if (!payload) return;

    if (!state.aprs) {
      const defaults: AprsStationListEvent = {
        event: "Proxy:stationList",
        echolinkList: [],
        aprsQrvList: [],
        aprsTrackedList: []
      };
      state.aprs = { ...defaults, ...payload } as unknown as AprsStationListEvent;
      return;
    }

    const aprs: AprsStationListEvent = state.aprs;

    if (topic === "Proxy:qrvStation") {
      const update = payload as AprsStationUpdateEvent;
      if (typeof update.station !== "string") return;
      const stationCall: string = normalizeAprsCallsign(update.station);
      if (!(aprs.aprsQrvList ?? []).some((entry: AprsQrvStation): boolean =>
        normalizeAprsCallsign(String(entry.call)) === stationCall)) {
        aprs.aprsQrvList = [...(aprs.aprsQrvList ?? []), {
          call: update.station,
          mom: Date.now(),
          mom0: Date.now(),
          repeater: update.repeater
        }];
      }
      return;
    }

    if (topic === "Proxy:qrtStation") {
      const update = payload as AprsStationUpdateEvent;
      if (typeof update.station !== "string") return;
      const stationCall: string = normalizeAprsCallsign(update.station);
      aprs.aprsQrvList = (aprs.aprsQrvList ?? []).filter((entry: AprsQrvStation): boolean =>
        normalizeAprsCallsign(String(entry.call)) !== stationCall);
      return;
    }

    if (topic === "Proxy:trackUpdate") {
      const update = payload as AprsTrackUpdateEvent;
      if (typeof update.station !== "string" || !update.pos) return;
      const list: AprsTrackedStation[] = aprs.aprsTrackedList ?? (aprs.aprsTrackedList = []);
      let station: AprsTrackedStation | undefined = list.find((entry: AprsTrackedStation): boolean =>
        entry.call === update.station && aprsStationMatchesSymbol(entry, update.pos));
      if (!station) {
        station = {
          call: update.station,
          mom: update.pos.mom,
          mom0: update.pos.mom,
          pos: []
        };
        list.push(station);
      }

      if (update.reset) {
        station.pos = [update.pos];
      } else if (update.pos.repl && station.pos.length > 0) {
        station.pos[station.pos.length - 1] = update.pos;
      } else {
        station.pos.push(update.pos);
      }
      station.mom = update.pos.mom;
    }
  }

  private broadcastEvent(
    repeaterId: string,
    topic: string,
    payload: RepeaterEventPayload,
    timestamp: number
  ): void {
    for (const session of this.sessions) {
      if (session.acceptsEvent(repeaterId, topic)) {
        session.sendEvent(repeaterId, topic, payload, timestamp);
      }
    }
  }

  private hasRepeaterSubscription(repeaterId: string): boolean {
    for (const session of this.sessions) {
      if (session.hasRepeaterSubscription(repeaterId)) return true;
    }

    return false;
  }

  private broadcastConnectionState(repeaterId: string, state: RepeaterConnectionState): void {
    for (const session of this.sessions) {
      if (session.hasRepeaterSubscription(repeaterId)) {
        session.sendConnectionState(repeaterId, state);
      }
    }
  }

  private broadcastEndpointStatus(repeaterId: string, offlineEndpoints: RepeaterEndpointKey[]): void {
    for (const session of this.sessions) {
      if (session.hasRepeaterSubscription(repeaterId)) {
        session.sendEndpointStatus(repeaterId, offlineEndpoints);
      }
    }
  }
}
