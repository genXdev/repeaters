import type {
  LiveEvent,
  LiveEventMap,
  TelemetryEntry,
  TelemetryState,
  VoterSqlStateEvent
} from "./RepeaterModels.js";
import type { RepeaterHistoryStateDetail } from "./RepeaterEvents.js";

const TelemetryFreshnessMilliseconds: number = 65000;

function unavailableState(): TelemetryState {
  return { available: false, events: {}, info: null };
}

function eventKey(event: LiveEvent | undefined): string {
  if (event?.event === "digital:session") {
    return "digital:session:" + event.receiver;
  }

  return String(event?.event ?? "");
}

export function getVoterSqlState(
  events: LiveEventMap | null | undefined,
  legacyFirst: boolean = false
): VoterSqlStateEvent | undefined {
  const event = legacyFirst
    ? events?.["Voter_sql_state"] ?? events?.["Voter:sql_state"]
    : events?.["Voter:sql_state"] ?? events?.["Voter_sql_state"];
  return event as VoterSqlStateEvent | undefined;
}

export function getAvailableHistoryEvents(
  detail: RepeaterHistoryStateDetail | null | undefined
): LiveEventMap | null {
  return detail?.state?.available ? detail.state.events : null;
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
