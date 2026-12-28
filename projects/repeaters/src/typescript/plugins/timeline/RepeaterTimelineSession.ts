import { parsePersistedParrotSessionState } from "./RepeaterParrotPlayer.js";
import type { PersistedParrotSessionState } from "./RepeaterParrotPlayer.js";
import {
  booleanField,
  finiteNumberField,
  isRecord,
  stringField
} from "../../shared/RepeaterJson.js";
import { readStoredJson, writeStoredJson } from "../../shared/RepeaterStorage.js";

export type TimelinePlayState = "stopped" | "playing" | "paused";

export interface PersistedTimelineSessionState {
  playState: TimelinePlayState;
  cursorTime: number | null;
  currentRecordingId: string | null;
  autoFollow: boolean;
  viewStartTime: number | null;
  audioTimeSeconds: number | null;
  parrot: PersistedParrotSessionState | null;
}

const TimelineSessionStoragePrefix: string = "repeaters.timeline.v1.";

export function readPersistedTimelineSession(repeaterId: string): PersistedTimelineSessionState | null {
  const session: PersistedTimelineSessionState | null | undefined = readStoredJson(
    "session",
    TimelineSessionStoragePrefix + repeaterId,
    (value: unknown): PersistedTimelineSessionState | null => {
      if (!isRecord(value)) return null;
      const playState = stringField(value, "playState");
      if (playState !== "stopped" && playState !== "playing" && playState !== "paused") {
        return null;
      }

      return {
        playState: playState as TimelinePlayState,
        cursorTime: finiteNumberField(value, "cursorTime") ?? null,
        currentRecordingId: stringField(value, "currentRecordingId") ?? null,
        autoFollow: booleanField(value, "autoFollow") ?? true,
        viewStartTime: finiteNumberField(value, "viewStartTime") ?? null,
        audioTimeSeconds: finiteNumberField(value, "audioTimeSeconds") ?? null,
        parrot: parsePersistedParrotSessionState(value.parrot)
      };
    });
  return session ?? null;
}

export function writePersistedTimelineSession(repeaterId: string, state: PersistedTimelineSessionState): void {
  writeStoredJson("session", TimelineSessionStoragePrefix + repeaterId, state);
}
