import type {
  LiveEventMap,
  TelemetryEntry,
  TelemetryState
} from "./RepeaterModels.js";

const TelemetryFreshnessMilliseconds: number = 65000;

export const RepeaterHistoryStateEventName: string = "repeater-history-state";

export type RepeaterHistoryAudioSource = "receiver" | "echolink";

export interface RepeaterHistoryStateDetail {
  repeaterId: string;
  active: boolean;
  state: TelemetryState | null;
  at: number | null;
  audioSource: RepeaterHistoryAudioSource | null;
  parrotActive: boolean;
}

function unavailableState(): TelemetryState {
  return { available: false, events: {}, info: null };
}

function eventKey(event: any): string {
  if (event?.event === "digital:session") {
    return "digital:session:" + event.receiver;
  }

  return String(event?.event ?? "");
}

export function reconstructTelemetryState(entries: TelemetryEntry[], at: number): TelemetryState {
  let current: TelemetryState = unavailableState();
  let freshnessDeadline: number = 0;

  for (const entry of entries) {
    if (entry.at > at) break;

    if ("state" in entry && entry.state) {
      current = {
        available: entry.state.available,
        events: { ...entry.state.events },
        info: entry.state.info
      };
      freshnessDeadline = entry.at + TelemetryFreshnessMilliseconds;
    } else if ("stop" in entry && entry.stop) {
      current = unavailableState();
    } else if ("event" in entry && entry.event && current.available) {
      const key: string = eventKey(entry.event);
      current.events = current.events as LiveEventMap;
      current.events[key] = entry.event;
    }
  }

  return at < freshnessDeadline ? current : unavailableState();
}
