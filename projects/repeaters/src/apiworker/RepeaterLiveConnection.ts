import type {
  LiveEvent,
  LiveEventMap,
  LiveSnapshotFrame,
  RepeaterConnectionState
} from "../typescript/shared/RepeaterModels.js";
import { SseStream } from "./SseStream.js";

export interface RepeaterLiveConnectionCallbacks {
  onSnapshot(frame: LiveSnapshotFrame): void;
  onEvent(topic: string, payload: LiveEvent, timestamp: number): void;
  onStateChanged(state: RepeaterConnectionState): void;
}

const StaleFrameTimeoutMilliseconds: number = 5000;

export class RepeaterLiveConnection {

  private readonly stream: SseStream;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly previousEvents: Map<string, string> = new Map<string, string>();
  private state: RepeaterConnectionState = { live: "connecting" };
  private running: boolean = false;

  constructor(eventsUrl: string, private readonly callbacks: RepeaterLiveConnectionCallbacks) {
    this.stream = new SseStream(eventsUrl, {
      onMessage: (data: string): void => this.onMessage(data),
      onConnectionChanged: (connected: boolean): void => this.onConnectionChanged(connected)
    });
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.updateState({ live: "connecting" });
    this.stream.start();
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    this.stream.stop();
    if (this.staleTimer !== null) {
      clearTimeout(this.staleTimer);
      this.staleTimer = null;
    }
    this.previousEvents.clear();
    this.updateState({ live: "disconnected", lastUpdated: this.state.lastUpdated });
  }

  public getState(): RepeaterConnectionState {
    return this.state;
  }

  private onConnectionChanged(connected: boolean): void {
    if (!connected) {
      this.updateState({ live: "disconnected", lastUpdated: this.state.lastUpdated });
    }
  }

  private onMessage(data: string): void {
    let frame: LiveSnapshotFrame;

    try {
      frame = JSON.parse(data) as LiveSnapshotFrame;
    } catch (error) {
      return;
    }

    this.resetStaleTimer();
    this.callbacks.onSnapshot(frame);
    this.updateState({ live: "connected", lastUpdated: frame.updated });
    this.dispatchChangedEvents(frame.events);
  }

  private resetStaleTimer(): void {
    if (this.staleTimer !== null) {
      clearTimeout(this.staleTimer);
    }

    this.staleTimer = setTimeout((): void => {
      this.staleTimer = null;
      this.updateState({ live: "disconnected", lastUpdated: this.state.lastUpdated });
    }, StaleFrameTimeoutMilliseconds);
  }

  private dispatchChangedEvents(events: LiveEventMap): void {
    const timestamp: number = Date.now();

    for (const [topic, payload] of Object.entries(events)) {
      if (!payload) continue;

      const serialized: string = JSON.stringify(payload);
      const previous: string | undefined = this.previousEvents.get(topic);

      if (previous !== serialized) {
        this.previousEvents.set(topic, serialized);
        this.callbacks.onEvent(topic, payload, timestamp);
      }
    }

    for (const topic of Array.from(this.previousEvents.keys())) {
      if (!(topic in events)) {
        this.previousEvents.delete(topic);
      }
    }
  }

  private updateState(nextState: RepeaterConnectionState): void {
    if (
      nextState.live === this.state.live &&
      nextState.lastUpdated === this.state.lastUpdated
    ) {
      return;
    }

    this.state = nextState;
    this.callbacks.onStateChanged(nextState);
  }
}
