export const RepeaterAudioStreamToggleEventName: string = "repeater-audio-stream-toggle";
export const RepeaterAudioStreamChangedEventName: string = "repeater-audio-stream-changed";

let audioStreamEnabled: boolean = false;

export function isRepeaterAudioStreamEnabled(): boolean {
  return audioStreamEnabled;
}

export function setRepeaterAudioStreamEnabled(enabled: boolean): void {
  if (audioStreamEnabled === enabled) return;

  audioStreamEnabled = enabled;
  window.dispatchEvent(new CustomEvent(RepeaterAudioStreamToggleEventName, {
    detail: { enabled: enabled }
  }));
  window.dispatchEvent(new CustomEvent(RepeaterAudioStreamChangedEventName, {
    detail: { enabled: enabled }
  }));
}
