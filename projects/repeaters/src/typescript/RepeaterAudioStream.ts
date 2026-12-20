export const RepeaterAudioStreamToggleEventName: string = "repeater-audio-stream-toggle";
export const RepeaterAudioStreamChangedEventName: string = "repeater-audio-stream-changed";

const AudioStreamSessionStorageKey: string = "repeaters.audioStream.enabled";

function readAudioStreamEnabled(): boolean {
  try {
    return window.sessionStorage.getItem(AudioStreamSessionStorageKey) === "true";
  } catch (error) {
    return false;
  }
}

function writeAudioStreamEnabled(enabled: boolean): void {
  try {
    window.sessionStorage.setItem(AudioStreamSessionStorageKey, String(enabled));
  } catch (error) {
    // storage may be unavailable
  }
}

let audioStreamUserEnabled: boolean = readAudioStreamEnabled();
let audioStreamSuspendedByParrot: boolean = false;
let audioStreamSuspendedByPlayback: boolean = false;

function isEffectiveAudioStreamEnabled(): boolean {
  return audioStreamUserEnabled && !audioStreamSuspendedByParrot && !audioStreamSuspendedByPlayback;
}

function notifyAudioStreamChanged(enabled: boolean): void {
  window.dispatchEvent(new CustomEvent(RepeaterAudioStreamToggleEventName, {
    detail: { enabled: enabled }
  }));
  window.dispatchEvent(new CustomEvent(RepeaterAudioStreamChangedEventName, {
    detail: { enabled: enabled }
  }));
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
