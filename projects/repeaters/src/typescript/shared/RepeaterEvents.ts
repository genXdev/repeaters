import type { RepeaterEndpointKey, TelemetryState } from "./RepeaterModels.js";
import type { RepeaterThemeName } from "../theming/RepeaterTheme.js";
import type { ServiceWorkerUpdateStateDetail } from "../../../../../shared/typescript/AppHelpers/ServiceWorkerHelper.js";

export type RepeaterHistoryAudioSource = "receiver" | "echolink";

export interface RepeaterHistoryStateDetail {
  repeaterId: string;
  active: boolean;
  state: TelemetryState | null;
  at: number | null;
  audioSource: RepeaterHistoryAudioSource | null;
  parrotActive: boolean;
}

export interface RepeaterPluginToggleDetail {
  pluginId: string;
  enabled: boolean;
}

export interface RepeaterPluginSettingChangedDetail {
  pluginId: string;
  key: string;
  value: boolean;
}

export interface RepeaterMapViewPersistenceDetail {
  paused: boolean;
  source?: string;
}

export interface RepeaterMapTypeDetail {
  mapType: string;
}

export interface RepeaterHighlightCountryToggleDetail {
  enabled: boolean;
}

export interface RepeaterTimelineControlDetail {
  action?: string;
  repeaterId?: string | null;
}

export interface RepeaterLanguageChangedDetail {
  language: string;
}

export interface RepeaterThemeChangedDetail {
  theme: RepeaterThemeName;
}

export interface RepeaterAudioStreamDetail {
  enabled: boolean;
}

export interface RepeaterEndpointStatusDetail {
  repeaterId: string;
  offlineEndpoints: RepeaterEndpointKey[];
}

export interface RepeaterReceiverEventDetail {
  repeaterId: string;
  receiverId: string | null;
}

export interface RepeaterSelectedDetail {
  repeaterId: string;
}

export interface RepeaterEventMap {
  "repeater-history-state": RepeaterHistoryStateDetail;
  "repeater-plugin-setting-changed": RepeaterPluginSettingChangedDetail;
  "repeater-plugin-toggle": RepeaterPluginToggleDetail;
  "repeater-map-view-persistence-changed": RepeaterMapViewPersistenceDetail;
  "repeater-map-type-change": RepeaterMapTypeDetail;
  "repeater-map-type-changed": RepeaterMapTypeDetail;
  "repeater-highlight-country-toggle": RepeaterHighlightCountryToggleDetail;
  "repeater-measure-toggle": undefined;
  "repeater-fullscreen-toggle": undefined;
  "repeater-timeline-control": RepeaterTimelineControlDetail;
  "repeater-language-changed": RepeaterLanguageChangedDetail;
  "repeater-theme-changed": RepeaterThemeChangedDetail;
  "repeater-audio-stream-toggle": RepeaterAudioStreamDetail;
  "repeater-audio-stream-changed": RepeaterAudioStreamDetail;
  "repeater-endpoint-status-changed": RepeaterEndpointStatusDetail;
  "repeater-receiver-hover": RepeaterReceiverEventDetail;
  "repeater-receiver-click": RepeaterReceiverEventDetail;
  "repeater-pj2nos-branding-changed": undefined;
  "serviceworker-update-state": ServiceWorkerUpdateStateDetail;
  "repeater-selected": RepeaterSelectedDetail;
}

export type RepeaterEventName = keyof RepeaterEventMap;

export const RepeaterHistoryStateEventName = "repeater-history-state" satisfies RepeaterEventName;
export const RepeaterPluginSettingChangedEventName = "repeater-plugin-setting-changed" satisfies RepeaterEventName;
export const RepeaterPluginToggleEventName = "repeater-plugin-toggle" satisfies RepeaterEventName;
export const RepeaterMapViewPersistenceChangedEventName =
  "repeater-map-view-persistence-changed" satisfies RepeaterEventName;
export const RepeaterMapTypeChangeEventName = "repeater-map-type-change" satisfies RepeaterEventName;
export const RepeaterMapTypeChangedEventName = "repeater-map-type-changed" satisfies RepeaterEventName;
export const RepeaterHighlightCountryToggleEventName = "repeater-highlight-country-toggle" satisfies RepeaterEventName;
export const RepeaterMeasureToggleEventName = "repeater-measure-toggle" satisfies RepeaterEventName;
export const RepeaterFullscreenToggleEventName = "repeater-fullscreen-toggle" satisfies RepeaterEventName;
export const RepeaterTimelineControlEventName = "repeater-timeline-control" satisfies RepeaterEventName;
export const RepeaterLanguageChangedEventName = "repeater-language-changed" satisfies RepeaterEventName;
export const RepeaterThemeEventName = "repeater-theme-changed" satisfies RepeaterEventName;
export const RepeaterAudioStreamToggleEventName = "repeater-audio-stream-toggle" satisfies RepeaterEventName;
export const RepeaterAudioStreamChangedEventName = "repeater-audio-stream-changed" satisfies RepeaterEventName;
export const RepeaterEndpointStatusChangedEventName = "repeater-endpoint-status-changed" satisfies RepeaterEventName;
export const RepeaterReceiverHoverEventName = "repeater-receiver-hover" satisfies RepeaterEventName;
export const RepeaterReceiverClickEventName = "repeater-receiver-click" satisfies RepeaterEventName;
export const Pj2NosBrandingChangedEventName = "repeater-pj2nos-branding-changed" satisfies RepeaterEventName;
export const RepeaterSelectedEventName = "repeater-selected" satisfies RepeaterEventName;

export function dispatchRepeaterEvent<K extends RepeaterEventName>(
  name: K,
  detail: RepeaterEventMap[K]
): void {
  window.dispatchEvent(detail === undefined
    ? new CustomEvent(name)
    : new CustomEvent(name, { detail: detail }));
}

export function createRepeaterEventListener<K extends RepeaterEventName>(
  name: K,
  handler: (detail: RepeaterEventMap[K]) => void
): (event: Event) => void {
  return (event: Event): void => {
    handler((event as CustomEvent<RepeaterEventMap[K]>).detail);
  };
}

export function onRepeaterEvent<K extends RepeaterEventName>(
  target: EventTarget,
  name: K,
  handler: (detail: RepeaterEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions
): () => void {
  const listener = createRepeaterEventListener(name, handler);
  target.addEventListener(name, listener, options);
  return (): void => target.removeEventListener(name, listener, options);
}
