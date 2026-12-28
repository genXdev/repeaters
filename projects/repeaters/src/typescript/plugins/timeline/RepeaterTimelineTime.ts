import type { Recording } from "../../shared/RepeaterModels.js";
import { translateRepeater } from "../../shared/RepeaterTranslations.js";
import { clamp } from "../../shared/RepeaterMath.js";

export const HourMilliseconds: number = 60 * 60 * 1000;

const dayKeys: ReadonlyArray<string> = [
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saterday"
];

const monthKeys: ReadonlyArray<string> = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december"
];

const dayFallbacks: ReadonlyArray<string> = ["su", "mo", "tu", "we", "th", "fr", "sa"];
const monthFallbacks: ReadonlyArray<string> = [
  "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"
];

export function formatTimelineTime(date: Date): string {
  const day: string = translateRepeater("dates.day." + dayKeys[date.getDay()], dayFallbacks[date.getDay()]);
  const hour: string = String(date.getHours()).padStart(2, "0");
  const minute: string = String(date.getMinutes()).padStart(2, "0");
  const month: string = translateRepeater("dates.month." + monthKeys[date.getMonth()], monthFallbacks[date.getMonth()]);
  const dayOfMonth: string = String(date.getDate()).padStart(2, "0");

  return day + " " + dayOfMonth + " " + month + ", " + hour + ":" + minute;
}

export function recordingStartMs(recording: Recording): number {
  return Date.parse(recording.start);
}

export function recordingEndMs(recording: Recording): number {
  const endMs: number = Date.parse(recording.recordedEnd || recording.end);
  return Number.isFinite(endMs) ? endMs : recordingStartMs(recording) + Math.max(0, recording.duration) * 1000;
}

export function liveEventTimeMs(payload: { time?: string } | null | undefined): number | null {
  const value: number = Number(payload?.time);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value > 1e12 ? value : value * 1000;
}

export function waveformAudioToWall(recording: Recording, offsetSeconds: number): number {
  const segments = recording.segments;
  if (!segments?.length) return Date.parse(recording.start) + offsetSeconds * 1000;

  const segment = segments.find((candidate): boolean =>
    offsetSeconds < candidate.offset + candidate.duration) ?? segments[segments.length - 1];
  const segmentDuration: number = Math.max(0.0001, segment.duration);
  const progress: number = clamp((offsetSeconds - segment.offset) / segmentDuration, 0, 1);
  return Date.parse(segment.start) +
    progress * (Date.parse(segment.end) - Date.parse(segment.start));
}
