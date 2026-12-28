import type { Recording } from "../../shared/RepeaterModels.js";
import {
  booleanField,
  finiteNumberField,
  isRecord,
  stringField
} from "../../shared/RepeaterJson.js";

const ParrotPollMilliseconds: number = 1500;
const ParrotRequestTimeoutMilliseconds: number = 15000;
const ParrotResolveTimeoutMilliseconds: number = 45000;
const ParrotTransmitTailMilliseconds: number = 6000;
const ParrotQueryPaddingMilliseconds: number = 1000;

export interface RepeaterParrotHost {
  requestRecordings(fromMs: number, toMs: number): Promise<Recording[]>;
  startPlayback(recording: Recording, wallMs: number): void;
  stopPlayback(): void;
  resetPlayback(): void;
}

interface ParrotQsoWindow {
  startMs: number;
  endMs: number;
}

interface ParrotPlaybackItem {
  recording: Recording;
  startWallMs: number;
}

export interface PersistedParrotQsoWindow {
  startMs: number;
  endMs: number;
}

export interface PersistedParrotPlaybackItem {
  recordingId: string;
  startWallMs: number;
}

export interface PersistedParrotSessionState {
  enabled: boolean;
  state: ParrotState;
  pendingWindows: PersistedParrotQsoWindow[];
  activeWindow: PersistedParrotQsoWindow | null;
  knownRecordingIds: string[];
  queue: PersistedParrotPlaybackItem[];
  currentPlayback: PersistedParrotPlaybackItem | null;
  resolveStartedAt: number;
}

type ParrotState = "idle" | "resolving" | "playing" | "finalizing";

function parsePersistedWindow(value: unknown): PersistedParrotQsoWindow | null {
  if (!isRecord(value)) return null;
  const startMs = finiteNumberField(value, "startMs");
  const endMs = finiteNumberField(value, "endMs");
  if (startMs === undefined || endMs === undefined) return null;
  return { startMs: startMs, endMs: endMs };
}

function parsePersistedPlaybackItem(value: unknown): PersistedParrotPlaybackItem | null {
  if (!isRecord(value)) return null;
  const recordingId = stringField(value, "recordingId");
  const startWallMs = finiteNumberField(value, "startWallMs");
  if (!recordingId || startWallMs === undefined) return null;
  return { recordingId: recordingId, startWallMs: startWallMs };
}

export function parsePersistedParrotSessionState(value: unknown): PersistedParrotSessionState | null {
  if (!isRecord(value)) return null;
  const enabled = booleanField(value, "enabled");
  const state = stringField(value, "state");
  if (enabled === undefined ||
      (state !== "idle" && state !== "resolving" && state !== "playing" && state !== "finalizing")) {
    return null;
  }

  const pendingWindowValues = value.pendingWindows;
  const knownRecordingIdValues = value.knownRecordingIds;
  const queueValues = value.queue;
  if (!Array.isArray(pendingWindowValues) || !Array.isArray(knownRecordingIdValues) ||
      !Array.isArray(queueValues)) {
    return null;
  }

  const pendingWindows: PersistedParrotQsoWindow[] = [];
  for (const item of pendingWindowValues) {
    const window: PersistedParrotQsoWindow | null = parsePersistedWindow(item);
    if (window === null) return null;
    pendingWindows.push(window);
  }

  const knownRecordingIds: string[] = [];
  for (const id of knownRecordingIdValues) {
    if (typeof id !== "string") return null;
    knownRecordingIds.push(id);
  }

  const queue: PersistedParrotPlaybackItem[] = [];
  for (const item of queueValues) {
    const parsed: PersistedParrotPlaybackItem | null = parsePersistedPlaybackItem(item);
    if (parsed === null) return null;
    queue.push(parsed);
  }

  const activeWindow: PersistedParrotQsoWindow | null = value.activeWindow === null
    ? null
    : parsePersistedWindow(value.activeWindow);
  if (value.activeWindow !== null && activeWindow === null) return null;

  const currentPlayback: PersistedParrotPlaybackItem | null = value.currentPlayback === null
    ? null
    : parsePersistedPlaybackItem(value.currentPlayback);
  if (value.currentPlayback !== null && currentPlayback === null) return null;

  return {
    enabled: enabled,
    state: state as ParrotState,
    pendingWindows: pendingWindows,
    activeWindow: activeWindow,
    knownRecordingIds: knownRecordingIds,
    queue: queue,
    currentPlayback: currentPlayback,
    resolveStartedAt: finiteNumberField(value, "resolveStartedAt") ?? 0
  };
}

function recordingStartMs(recording: Recording): number {
  return Date.parse(recording.start);
}

function recordingEndMs(recording: Recording): number {
  const endMs: number = Date.parse(recording.recordedEnd || recording.end);
  return Number.isFinite(endMs) ? endMs : recordingStartMs(recording) + Math.max(0, recording.duration) * 1000;
}

export class RepeaterParrotPlayer {

  private enabled: boolean = false;
  private state: ParrotState = "idle";
  private transmitOn: boolean = false;
  private receiverOpen: boolean = false;
  private activityActive: boolean = false;
  private activityStartedAt: number = 0;
  private activityReceivedInput: boolean = false;
  private inputEndedAt: number = 0;
  private tailTimer: number = 0;
  private pendingWindows: ParrotQsoWindow[] = [];
  private activeWindow: ParrotQsoWindow | null = null;
  private queue: ParrotPlaybackItem[] = [];
  private currentPlayback: ParrotPlaybackItem | null = null;
  private knownRecordingIds: Set<string> = new Set<string>();
  private pollTimer: number = 0;
  private resolveStartedAt: number = 0;

  constructor(private readonly host: RepeaterParrotHost) {
  }

  public get isEnabled(): boolean {
    return this.enabled;
  }

  public enable(): void {
    if (this.enabled) return;

    this.enabled = true;
    this.state = "idle";
    this.pendingWindows = [];
    this.activeWindow = null;
    this.resolveStartedAt = 0;
    this.queue = [];
    this.currentPlayback = null;
    this.knownRecordingIds = new Set<string>();
    this.clearPollTimer();

    if (this.activityActive && this.activityStartedAt <= 0) {
      this.activityStartedAt = Date.now();
    }

    this.armTailTimer();
  }

  public disable(): void {
    if (!this.enabled) return;

    const wasPlaying: boolean = this.state === "playing" || this.state === "finalizing";
    this.enabled = false;
    this.state = "idle";
    this.pendingWindows = [];
    this.activeWindow = null;
    this.resolveStartedAt = 0;
    this.queue = [];
    this.currentPlayback = null;
    this.knownRecordingIds = new Set<string>();
    this.clearPollTimer();
    this.clearTailTimer();

    if (wasPlaying) {
      this.host.stopPlayback();
    }
  }

  public dispose(): void {
    this.enabled = false;
    this.state = "idle";
    this.pendingWindows = [];
    this.activeWindow = null;
    this.resolveStartedAt = 0;
    this.queue = [];
    this.currentPlayback = null;
    this.knownRecordingIds = new Set<string>();
    this.clearPollTimer();
    this.clearTailTimer();
  }

  public captureSessionState(): PersistedParrotSessionState {
    const serializeItem = (item: ParrotPlaybackItem): PersistedParrotPlaybackItem => ({
      recordingId: item.recording.id,
      startWallMs: item.startWallMs
    });

    return {
      enabled: this.enabled,
      state: this.state,
      pendingWindows: this.pendingWindows.map((window: ParrotQsoWindow): PersistedParrotQsoWindow => ({
        startMs: window.startMs,
        endMs: window.endMs
      })),
      activeWindow: this.activeWindow === null ? null : {
        startMs: this.activeWindow.startMs,
        endMs: this.activeWindow.endMs
      },
      knownRecordingIds: Array.from(this.knownRecordingIds),
      queue: this.queue.map(serializeItem),
      currentPlayback: this.currentPlayback === null ? null : serializeItem(this.currentPlayback),
      resolveStartedAt: this.resolveStartedAt
    };
  }

  public restoreSessionState(
    snapshot: PersistedParrotSessionState,
    recordings: Recording[],
    playbackWallMs: number | null
  ): void {
    this.clearPollTimer();
    this.clearTailTimer();
    this.enabled = snapshot.enabled;
    this.state = "idle";
    this.transmitOn = false;
    this.receiverOpen = false;
    this.activityActive = false;
    this.activityStartedAt = 0;
    this.activityReceivedInput = false;
    this.inputEndedAt = 0;
    this.pendingWindows = [];
    this.activeWindow = null;
    this.resolveStartedAt = 0;
    this.queue = [];
    this.currentPlayback = null;
    this.knownRecordingIds = new Set<string>();

    if (!snapshot.enabled) return;

    this.pendingWindows = snapshot.pendingWindows.map((window: PersistedParrotQsoWindow): ParrotQsoWindow => ({
      startMs: window.startMs,
      endMs: window.endMs
    }));
    this.knownRecordingIds = new Set<string>(snapshot.knownRecordingIds);
    this.resolveStartedAt = snapshot.resolveStartedAt;
    this.activeWindow = snapshot.activeWindow === null ? null : {
      startMs: snapshot.activeWindow.startMs,
      endMs: snapshot.activeWindow.endMs
    };

    if (this.activeWindow !== null && snapshot.state === "resolving") {
      this.state = "resolving";
      void this.resolveWindow(this.activeWindow);
      return;
    }

    if (this.activeWindow !== null && snapshot.state === "finalizing") {
      this.state = "finalizing";
      void this.finishAfterFinalQuery(this.activeWindow);
      return;
    }

    if (this.activeWindow !== null && snapshot.state === "playing") {
      const recordingsById: Map<string, Recording> = new Map<string, Recording>(
        recordings.map((recording: Recording): [string, Recording] => [recording.id, recording]));
      const currentRecording: Recording | undefined = snapshot.currentPlayback === null
        ? undefined
        : recordingsById.get(snapshot.currentPlayback.recordingId);

      if (snapshot.currentPlayback !== null && currentRecording !== undefined) {
        this.state = "playing";
        this.currentPlayback = {
          recording: currentRecording,
          startWallMs: snapshot.currentPlayback.startWallMs
        };
        this.queue = [];
        for (const item of snapshot.queue) {
          const recording: Recording | undefined = recordingsById.get(item.recordingId);
          if (recording !== undefined) {
            this.queue.push({ recording: recording, startWallMs: item.startWallMs });
          }
        }
        const activeWindow: ParrotQsoWindow = this.activeWindow;
        this.schedulePoll((): void => {
          void this.refreshPlayingWindow(activeWindow);
        });
        const wallMs: number = playbackWallMs !== null && Number.isFinite(playbackWallMs)
          ? playbackWallMs
          : this.currentPlayback.startWallMs;
        this.host.startPlayback(this.currentPlayback.recording, wallMs);
        return;
      }

      this.knownRecordingIds = new Set<string>();
      this.resolveStartedAt = Date.now();
      this.state = "resolving";
      void this.resolveWindow(this.activeWindow);
      return;
    }

    this.activeWindow = null;
    this.resolveStartedAt = 0;
    this.queue = [];
    this.currentPlayback = null;
    this.state = "idle";
    this.processNextWindow();
  }

  public synchronizeLiveState(transmitting: boolean, receiverOpen: boolean, eventTimeMs: number | null): void {
    this.transmitOn = transmitting;
    this.receiverOpen = receiverOpen;
    this.clearTailTimer();
    this.inputEndedAt = 0;
    this.activityReceivedInput = receiverOpen;

    if (!transmitting && !receiverOpen) {
      this.activityActive = false;
      this.activityStartedAt = 0;
      return;
    }

    const validTime: number | null = this.validEventTime(eventTimeMs);
    const timestamp: number = validTime ?? Date.now();

    if (!this.activityActive) {
      this.activityActive = true;
      this.activityStartedAt = timestamp;
    } else if (this.activityStartedAt <= 0 || timestamp < this.activityStartedAt) {
      this.activityStartedAt = timestamp;
    }

    if (receiverOpen) this.activityReceivedInput = true;
    this.armTailTimer();
  }

  public setTransmit(transmitting: boolean, eventTimeMs: number | null): void {
    this.transmitOn = transmitting;
    this.updateActivity(eventTimeMs);
  }

  public setReceiverOpen(receiverOpen: boolean, eventTimeMs: number | null): void {
    this.receiverOpen = receiverOpen;
    this.updateActivity(eventTimeMs);
  }

  public notifyPlaybackEnded(): boolean {
    if (!this.enabled || this.state !== "playing" || this.activeWindow === null) return false;

    this.currentPlayback = null;
    if (this.queue.length > 0) {
      this.playNext();
      return true;
    }

    this.state = "finalizing";
    this.clearPollTimer();
    void this.finishAfterFinalQuery(this.activeWindow);
    return true;
  }

  private updateActivity(eventTimeMs: number | null): void {
    const active: boolean = this.transmitOn || this.receiverOpen;
    const validTime: number | null = this.validEventTime(eventTimeMs);
    const timestamp: number = validTime ?? Date.now();

    if (this.receiverOpen) {
      this.activityReceivedInput = true;
      this.clearTailTimer();
      this.inputEndedAt = 0;
    }

    if (active) {
      if (!this.activityActive) {
        this.activityActive = true;
        this.activityStartedAt = timestamp;
      } else if (validTime !== null && (this.activityStartedAt <= 0 || validTime < this.activityStartedAt)) {
        this.activityStartedAt = validTime;
      }

      if (!this.receiverOpen && this.transmitOn && this.activityReceivedInput) {
        if (this.inputEndedAt <= 0) this.inputEndedAt = timestamp;
        this.armTailTimer();
      }

      return;
    }

    if (!this.activityActive) return;

    this.finishActivity(timestamp);
  }

  private finishActivity(endMs: number): void {
    this.clearTailTimer();

    const startedAt: number = this.activityStartedAt > 0 && this.activityStartedAt <= endMs
      ? this.activityStartedAt
      : endMs;

    this.activityActive = false;
    this.activityStartedAt = 0;
    this.activityReceivedInput = false;
    this.inputEndedAt = 0;

    if (!this.enabled) return;

    this.pendingWindows.push({
      startMs: startedAt,
      endMs: Math.max(startedAt, endMs)
    });
    this.processNextWindow();
  }

  private armTailTimer(): void {
    if (!this.enabled || this.receiverOpen || !this.transmitOn) {
      this.clearTailTimer();
      return;
    }

    if (!this.activityActive || !this.activityReceivedInput || this.tailTimer) return;

    this.tailTimer = window.setTimeout((): void => {
      this.tailTimer = 0;
      if (!this.enabled || !this.activityActive || this.receiverOpen) return;

      const endMs: number = this.inputEndedAt > 0 ? this.inputEndedAt : Date.now();
      this.finishActivity(endMs);
    }, ParrotTransmitTailMilliseconds);
  }

  private clearTailTimer(): void {
    if (this.tailTimer) {
      window.clearTimeout(this.tailTimer);
      this.tailTimer = 0;
    }
  }

  private processNextWindow(): void {
    if (!this.enabled || this.state !== "idle") return;

    const window: ParrotQsoWindow | undefined = this.pendingWindows.shift();
    if (!window) return;

    this.activeWindow = window;
    this.knownRecordingIds = new Set<string>();
    this.state = "resolving";
    this.resolveStartedAt = Date.now();
    void this.resolveWindow(window);
  }

  private async resolveWindow(window: ParrotQsoWindow): Promise<void> {
    if (!this.isActiveWindow(window, "resolving")) return;

    const recordings: Recording[] = await this.fetchWindowRecordings(window);
    if (!this.isActiveWindow(window, "resolving")) return;

    const matches: Recording[] = this.selectRecordings(window, recordings);
    if (matches.length > 0) {
      this.beginPlayback(window, matches);
      return;
    }

    if (Date.now() - this.resolveStartedAt >= ParrotResolveTimeoutMilliseconds) {
      this.finishPlayback();
      return;
    }

    this.schedulePoll((): void => {
      void this.resolveWindow(window);
    });
  }

  private beginPlayback(window: ParrotQsoWindow, recordings: Recording[]): void {
    this.state = "playing";
    this.queue = [];
    this.appendRecordings(recordings);
    this.playNext();
    this.schedulePoll((): void => {
      void this.refreshPlayingWindow(window);
    });
  }

  private async refreshPlayingWindow(window: ParrotQsoWindow): Promise<void> {
    if (!this.isActiveWindow(window, "playing")) return;

    const recordings: Recording[] = await this.fetchWindowRecordings(window);
    if (!this.isActiveWindow(window, "playing")) return;

    const matches: Recording[] = this.selectRecordings(window, recordings);
    this.appendRecordings(matches);
    this.schedulePoll((): void => {
      void this.refreshPlayingWindow(window);
    });
  }

  private async finishAfterFinalQuery(window: ParrotQsoWindow): Promise<void> {
    if (!this.isActiveWindow(window, "finalizing")) return;

    const recordings: Recording[] = await this.fetchWindowRecordings(window);
    if (!this.isActiveWindow(window, "finalizing")) return;

    const matches: Recording[] = this.selectRecordings(window, recordings);
    this.appendRecordings(matches);

    if (this.queue.length > 0) {
      this.state = "playing";
      this.playNext();
      this.schedulePoll((): void => {
        void this.refreshPlayingWindow(window);
      });
      return;
    }

    this.finishPlayback();
  }

  private appendRecordings(recordings: Recording[]): void {
    for (const recording of recordings) {
      if (this.knownRecordingIds.has(recording.id)) continue;

      this.knownRecordingIds.add(recording.id);

      const recordingStart: number = recordingStartMs(recording);
      this.queue.push({
        recording: recording,
        startWallMs: Number.isFinite(recordingStart) ? recordingStart : 0
      });
    }

    this.queue.sort((a: ParrotPlaybackItem, b: ParrotPlaybackItem): number =>
      a.startWallMs - b.startWallMs);
  }

  private playNext(): void {
    if (!this.enabled) return;

    const next: ParrotPlaybackItem | undefined = this.queue.shift();
    if (!next) {
      this.finishPlayback();
      return;
    }

    this.currentPlayback = next;
    this.host.startPlayback(next.recording, next.startWallMs);
  }

  private finishPlayback(): void {
    this.clearPollTimer();

    const wasActive: boolean = this.state !== "idle";
    this.state = "idle";
    this.activeWindow = null;
    this.resolveStartedAt = 0;
    this.queue = [];
    this.currentPlayback = null;
    this.knownRecordingIds = new Set<string>();

    if (wasActive) {
      this.host.resetPlayback();
    }

    this.processNextWindow();
  }

  private selectRecordings(window: ParrotQsoWindow, recordings: Recording[]): Recording[] {
    const byId: Map<string, Recording> = new Map<string, Recording>();

    for (const recording of recordings) {
      if (!this.overlapsWindow(recording, window)) continue;
      byId.set(recording.id, recording);
    }

    return Array.from(byId.values())
      .sort((a: Recording, b: Recording): number => recordingStartMs(a) - recordingStartMs(b));
  }

  private overlapsWindow(recording: Recording, window: ParrotQsoWindow): boolean {
    const start: number = recordingStartMs(recording);
    const end: number = recordingEndMs(recording);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;

    return start < window.endMs && end > window.startMs;
  }

  private fetchWindowRecordings(qsoWindow: ParrotQsoWindow): Promise<Recording[]> {
    return new Promise<Recording[]>((resolve): void => {
      let settled: boolean = false;
      const timer: number = window.setTimeout((): void => {
        if (settled) return;
        settled = true;
        resolve([]);
      }, ParrotRequestTimeoutMilliseconds);

      this.host.requestRecordings(
        qsoWindow.startMs - ParrotQueryPaddingMilliseconds,
        qsoWindow.endMs + ParrotQueryPaddingMilliseconds
      ).then((recordings: Recording[]): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(recordings);
      }).catch((): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve([]);
      });
    });
  }

  private isActiveWindow(window: ParrotQsoWindow, state: ParrotState): boolean {
    return this.enabled && this.state === state && this.activeWindow === window;
  }

  private schedulePoll(callback: () => void): void {
    this.clearPollTimer();
    this.pollTimer = window.setTimeout((): void => {
      this.pollTimer = 0;
      callback();
    }, ParrotPollMilliseconds);
  }

  private clearPollTimer(): void {
    if (this.pollTimer) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = 0;
    }
  }

  private validEventTime(eventTimeMs: number | null): number | null {
    return eventTimeMs !== null && Number.isFinite(eventTimeMs) && eventTimeMs > 0
      ? eventTimeMs
      : null;
  }
}
