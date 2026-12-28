import {
  dispatchRepeaterEvent,
  RepeaterAudioStreamChangedEventName,
  RepeaterAudioStreamToggleEventName
} from "../shared/RepeaterEvents.js";
import { readStoredString, writeStoredString } from "../shared/RepeaterStorage.js";

const AudioStreamSessionStorageKey: string = "repeaters.audioStream.enabled";

function readAudioStreamEnabled(): boolean {
  return readStoredString("session", AudioStreamSessionStorageKey) === "true";
}

function writeAudioStreamEnabled(enabled: boolean): void {
  writeStoredString("session", AudioStreamSessionStorageKey, String(enabled));
}

let audioStreamUserEnabled: boolean = readAudioStreamEnabled();
let audioStreamSuspendedByParrot: boolean = false;
let audioStreamSuspendedByPlayback: boolean = false;

function isEffectiveAudioStreamEnabled(): boolean {
  return audioStreamUserEnabled && !audioStreamSuspendedByParrot && !audioStreamSuspendedByPlayback;
}

function notifyAudioStreamChanged(enabled: boolean): void {
  dispatchRepeaterEvent(RepeaterAudioStreamToggleEventName, { enabled: enabled });
  dispatchRepeaterEvent(RepeaterAudioStreamChangedEventName, { enabled: enabled });
}

export function isRepeaterAudioStreamEnabled(): boolean {
  return isEffectiveAudioStreamEnabled();
}

export function setRepeaterAudioStreamEnabled(enabled: boolean): void {
  const previous: boolean = isEffectiveAudioStreamEnabled();
  audioStreamUserEnabled = enabled;
  audioStreamSuspendedByParrot = false;
  audioStreamSuspendedByPlayback = false;
  writeAudioStreamEnabled(enabled);
  const current: boolean = isEffectiveAudioStreamEnabled();
  if (current !== previous) notifyAudioStreamChanged(current);
}

export function setRepeaterAudioStreamSuppressedByParrot(suspended: boolean): void {
  const previous: boolean = isEffectiveAudioStreamEnabled();
  audioStreamSuspendedByParrot = suspended;
  const current: boolean = isEffectiveAudioStreamEnabled();
  if (current !== previous) notifyAudioStreamChanged(current);
}

export function setRepeaterAudioStreamSuppressedByPlayback(suspended: boolean): void {
  const previous: boolean = isEffectiveAudioStreamEnabled();
  audioStreamSuspendedByPlayback = suspended;
  const current: boolean = isEffectiveAudioStreamEnabled();
  if (current !== previous) notifyAudioStreamChanged(current);
}
