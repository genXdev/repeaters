import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import type {
  EchoLinkReceivingEvent,
  LogicTransmitEvent,
  Recording,
  RecordingSegment,
  TelemetryEntry,
  TelemetryState,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import { reconstructTelemetryState, RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryAudioSource, RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import type { RepeaterFeedId } from "../shared/RepeaterWorkerProtocol.js";
import { RepeaterAudioService } from "../RepeaterAudioService.js";
import { setRepeaterClientEndpointOffline } from "../RepeaterEndpointStatus.js";
import { RepeaterParrotPlayer, parsePersistedParrotSessionState } from "./RepeaterParrotPlayer.js";
import type { PersistedParrotSessionState } from "./RepeaterParrotPlayer.js";
import { IScrollView, NativeScrollView } from "../IScrollView.js";
import type { RepeaterScrollView } from "../IScrollView.js";
import { isRepeaterMobilePlatform } from "../RepeaterPlatform.js";
import { getApplicationRoot } from "../shared/RepeaterApplicationRoot.js";
import { loadRepeaterImageManifest, RepeaterImageResolver } from "../shared/RepeaterImageManifest.js";
import { RepeaterEmptyPixelDataUri } from "../shared/RepeaterPlaceholder.js";
import { translateRepeater } from "../RepeaterTranslations.js";
import { getRepeaterTheme, getRepeaterThemeColor, RepeaterThemeEventName } from "../RepeaterTheme.js";
import {
  isRepeaterAudioStreamEnabled,
  RepeaterAudioStreamChangedEventName,
  setRepeaterAudioStreamEnabled,
  setRepeaterAudioStreamSuppressedByParrot,
  setRepeaterAudioStreamSuppressedByPlayback
} from "../RepeaterAudioStream.js";

const DefaultWindowHours: number = 8;
const WindowMilliseconds: number = DefaultWindowHours * 60 * 60 * 1000;
const HourMilliseconds: number = 60 * 60 * 1000;
const TelemetryBucketMilliseconds: number = 5 * 60 * 1000;
const BlockGapMilliseconds: number = 15000;
const MinimumBlockDurationMilliseconds: number = 120000;
const TimelineRefreshMilliseconds: number = 5000;
const TimelineHeight: number = 80;
const WaveformGridMilliseconds: number = 5 * 60 * 1000;
const WaveformViewBoxHeight: number = 120;
const WaveformBaselineY: number = 60;
const WaveformPeakHalfHeight: number = 48;

const timelineStyles: string = `
:host {
    box-sizing: border-box;
    left: 0;
    right: 0;
    bottom: 0;
    height: calc(5em + var(--repeater-timeline-audio-inset, 0em));
    z-index: 4600;
    position: absolute;
    display: block;
    background-color: var(--repeater-color-timeline-bg);
    border-top: 1px solid var(--repeater-color-timeline-panel-border);
    box-shadow: 0 -0.25em 1em var(--repeater-color-timeline-panel-shadow);
    overflow: hidden;
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}

.timeline-buttons {
    box-sizing: border-box;
    background-color: transparent;
    width: 7.5em;
    height: 5em;
    position: absolute;
    bottom: var(--repeater-timeline-audio-inset, 0em);
    left: 0;
    overflow: hidden;
    border-right: 1px solid var(--repeater-color-timeline-panel-border);
    cursor: default;
    -webkit-tap-highlight-color: transparent;
}

.timeline-button {
    position: absolute;
    width: 2.5em;
    height: 2.5em;
    box-sizing: border-box;
    border: none;
    border-radius: 0.45em;
    opacity: 0.85;
    background-color: transparent;
    padding: 0.35em;
    cursor: pointer;
    font: inherit;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
}

@media (hover: hover) {
    .timeline-button:hover {
        opacity: 1;
        background-color: var(--repeater-color-button-hover-bg);
    }
}

.timeline-button:active {
    background-color: var(--repeater-color-button-active-bg);
    opacity: 0.75;
}

.timeline-button.active {
    background-color: var(--repeater-color-button-active-bg);
    opacity: 1;
}

.timeline-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}

.parrot-button { left: 0; bottom: 2.5em; }
.audio-stream-button { left: 0; bottom: 0; }
.play-button { left: 2.5em; bottom: 2.5em; }
.pause-button { left: 5em; bottom: 2.5em; }
.stop-button { left: 2.5em; bottom: 0; }
.center-button { left: 5em; bottom: 0; }

.timeline {
    box-sizing: border-box;
    right: calc(var(--repeater-timeline-audio-right, 0em) + 1.25em);
    height: 5em;
    background-color: var(--repeater-color-timeline-bg);
    position: absolute;
    bottom: var(--repeater-timeline-audio-inset, 0em);
    left: 8.75em;
    display: block;
    overflow: hidden;
}

.timeline-scroller {
    display: inline-block;
    position: relative;
}

.timeline-audiocursor {
    position: absolute;
    top: 0;
    height: 5em;
    width: 2px;
    margin-left: -1px;
    background-color: var(--repeater-color-timeline-waveform-cursor);
    pointer-events: none;
    display: none;
    z-index: 3;
}

.timeline-hoverline {
    position: absolute;
    top: 0;
    height: 5em;
    width: 1px;
    margin-left: -0.5px;
    background-color: var(--repeater-color-timeline-waveform-ink);
    pointer-events: none;
    display: none;
    z-index: 2;
}

.timeline-hovertime {
    position: absolute;
    top: 0.25em;
    transform: translateX(-50%);
    padding: 0.15em 0.35em;
    border: 1px solid var(--repeater-color-panel-border);
    border-radius: 0.2em;
    background-color: var(--repeater-color-timeline-bg);
    color: var(--repeater-color-timeline-waveform-ink);
    font-size: 0.75em;
    line-height: 1.2;
    white-space: nowrap;
    pointer-events: none;
    display: none;
    z-index: 4;
}

canvas {
    display: block;
    height: 5em;
    cursor: crosshair;
    touch-action: pan-x;
}

.timeline-arrows {
    position: absolute;
    left: 7.5em;
    right: var(--repeater-timeline-audio-right, 0em);
    bottom: var(--repeater-timeline-audio-inset, 0em);
    height: 5em;
    pointer-events: none;
    z-index: 10;
}

.timeline-arrow {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.25em;
    padding: 0;
    border: none;
    background-color: transparent;
    display: none;
    cursor: pointer;
    pointer-events: auto;
    touch-action: manipulation;
    font: inherit;
    -webkit-tap-highlight-color: transparent;
}

.timeline-arrow.visible {
    display: block;
}

.timeline-arrow-back {
    left: 0;
}

.timeline-arrow-forward {
    right: 0;
}

.timeline-arrow-icon {
    position: absolute;
    inset: 0;
    display: block;
}

.timeline-arrow-icon::before,
.timeline-arrow-icon::after {
    content: "";
    position: absolute;
    left: 0.56em;
    width: 0.12em;
    height: 52%;
    border-radius: 0.06em;
    background-color: var(--repeater-color-timeline-waveform-ink);
    opacity: 0.75;
}

.timeline-arrow-icon::before {
    top: 0;
    transform-origin: 50% 100%;
    transform: rotate(14deg);
}

.timeline-arrow-icon::after {
    bottom: 0;
    transform-origin: 50% 0;
    transform: rotate(-14deg);
}

.timeline-arrow-forward .timeline-arrow-icon {
    transform: scaleX(-1);
}

.timeline-arrow:hover .timeline-arrow-icon::before,
.timeline-arrow:hover .timeline-arrow-icon::after,
.timeline-arrow:active .timeline-arrow-icon::before,
.timeline-arrow:active .timeline-arrow-icon::after {
    opacity: 1;
}
`;

interface WallAudioPosition {
  offsetSeconds: number;
  wallMs: number;
}

interface WaveformScale {
  canvasWidth: number;
  pixelsPerSecond: number;
  baselineY: number;
  halfHeightScale: number;
}

interface WaveformPeakLine {
  x: number;
  halfHeight: number;
}

type WaveformSource = "receiver" | "echolink";

type TimelinePlayState = "stopped" | "playing" | "paused";

interface PersistedTimelineSessionState {
  playState: TimelinePlayState;
  cursorTime: number | null;
  currentRecordingId: string | null;
  autoFollow: boolean;
  viewStartTime: number | null;
  audioTimeSeconds: number | null;
  parrot: PersistedParrotSessionState | null;
}

const TimelineSessionStoragePrefix: string = "repeaters.timeline.v1.";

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

function formatTimelineTime(date: Date): string {
  const day: string = translateRepeater("dates.day." + dayKeys[date.getDay()], dayFallbacks[date.getDay()]);
  const hour: string = String(date.getHours()).padStart(2, "0");
  const minute: string = String(date.getMinutes()).padStart(2, "0");
  const month: string = translateRepeater("dates.month." + monthKeys[date.getMonth()], monthFallbacks[date.getMonth()]);
  const dayOfMonth: string = String(date.getDate()).padStart(2, "0");

  return day + " " + dayOfMonth + " " + month + ", " + hour + ":" + minute;
}

function recordingStartMs(recording: Recording): number {
  return Date.parse(recording.start);
}

function recordingEndMs(recording: Recording): number {
  const endMs: number = Date.parse(recording.recordedEnd || recording.end);
  return Number.isFinite(endMs) ? endMs : recordingStartMs(recording) + Math.max(0, recording.duration) * 1000;
}

function liveEventTimeMs(payload: { time?: string } | null | undefined): number | null {
  const value: number = Number(payload?.time);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value > 1e12 ? value : value * 1000;
}

function waveformAudioToWall(recording: Recording, offsetSeconds: number): number {
  const segments = recording.segments;
  if (!segments?.length) return Date.parse(recording.start) + offsetSeconds * 1000;

  const segment = segments.find((candidate): boolean =>
    offsetSeconds < candidate.offset + candidate.duration) ?? segments[segments.length - 1];
  const segmentDuration: number = Math.max(0.0001, segment.duration);
  const progress: number = Math.max(0, Math.min(1, (offsetSeconds - segment.offset) / segmentDuration));
  return Date.parse(segment.start) +
    progress * (Date.parse(segment.end) - Date.parse(segment.start));
}

export class RepeaterTimelinePlugin extends RepeaterMapPluginComponentBase {

  protected get subscribedTopics(): string[] {
    return ["Voter:sql_state", "Logic:transmit", "EchoLink:is_receiving"];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    return ["live"];
  }

  protected static get ownStyles(): ReadonlyArray<string> {
    return [timelineStyles];
  }

  private canvas: HTMLCanvasElement | null = null;
  private timelineElement: HTMLElement | null = null;
  private backArrowElement: HTMLElement | null = null;
  private forwardArrowElement: HTMLElement | null = null;
  private cursorElement: HTMLElement | null = null;
  private hoverLineElement: HTMLElement | null = null;
  private hoverTimeElement: HTMLElement | null = null;
  private hoverTime: number | null = null;
  private hoverClientX: number = 0;
  private playButton: HTMLElement | null = null;
  private pauseButton: HTMLElement | null = null;
  private stopButton: HTMLElement | null = null;
  private parrotButton: HTMLElement | null = null;
  private audioStreamButton: HTMLElement | null = null;
  private parrotImageElement: HTMLImageElement | null = null;
  private parrotActivated: boolean = false;
  private parrotFlashRed: boolean = false;
  private parrotFlashTimer: number = 0;
  private parrotPlayer: RepeaterParrotPlayer | null = null;
  private voterReceiversOpen: boolean = false;
  private echoLinkReceiving: boolean = false;
  private scrollView: RepeaterScrollView | null = null;
  private canvasWidth: number = 1600;
  private windowEnd: number = Date.now();
  private windowStart: number = this.windowEnd - WindowMilliseconds;
  private recordings: Recording[] = [];
  private audioService: RepeaterAudioService | null = null;
  private currentRecording: Recording | null = null;
  private cursorTime: number | null = this.windowEnd;
  private playState: TimelinePlayState = "stopped";
  private autoFollow: boolean = true;
  private userScrolling: boolean = false;
  private pendingSeekOffset: number | null = null;
  private pendingSeekWall: number | null = null;
  private playbackStartedAt: number = 0;
  private pointerStart: { x: number; y: number; offsetX: number; time: number } | null = null;
  private lastPointerHandledAt: number = 0;
  private resizeHandler: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeFrame: number = 0;
  private endedHandler: (() => void) | null = null;
  private timeUpdateHandler: (() => void) | null = null;
  private audioErrorHandler: (() => void) | null = null;
  private refreshTimer: number = 0;
  private refreshInProgress: boolean = false;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;
  private iconUrls: Record<string, string> = {};
  private readonly telemetryCache: Map<number, TelemetryEntry[]> = new Map<number, TelemetryEntry[]>();
  private readonly telemetryLoads: Map<number, Promise<TelemetryEntry[]>> = new Map<number, Promise<TelemetryEntry[]>>();
  private replayTimer: number = 0;
  private lastReplayKey: string = "";

  protected render(): void {
    const placeholder: string = RepeaterEmptyPixelDataUri;
    const createIcon = (name: string): HTMLElement => {
      const img: HTMLElement = h("img", { src: this.iconUrls[name] ?? placeholder, alt: "" });
      img.dataset["icon"] = name;
      return img;
    };

    const parrotButton: HTMLElement = h("button", {
      type: "button",
      className: "timeline-button parrot-button",
      title: translateRepeater("timeline.parrotHint", "Enable/disable parrot"),
      onClick: (): void => this.toggleParrot()
    }, createIcon("parrot"));

    const audioStreamButton: HTMLElement = h("button", {
      type: "button",
      className: "timeline-button audio-stream-button",
      title: translateRepeater("timeline.audioStreamHint", "Enable/disable audiostream"),
      onClick: (): void => this.toggleAudioStream()
    }, createIcon("audiostream"));

    const playButton: HTMLElement = h("button", {
      type: "button",
      className: "timeline-button play-button",
      title: translateRepeater("timeline.playHint", "Start playback (spacebar)"),
      onClick: (): void => this.gotoAdvance()
    }, createIcon("play"));

    const pauseButton: HTMLElement = h("button", {
      type: "button",
      className: "timeline-button pause-button",
      title: translateRepeater("timeline.pauseHint", "Pause playback (P)"),
      onClick: (): void => this.gotoPause()
    }, createIcon("pause"));

    const stopButton: HTMLElement = h("button", {
      type: "button",
      className: "timeline-button stop-button",
      title: translateRepeater("timeline.stopHint", "Stop playback (Q)"),
      onClick: (): void => this.gotoStop()
    }, createIcon("stop"));

    const centerButton: HTMLElement = h("button", {
      type: "button",
      className: "timeline-button center-button",
      title: translateRepeater("timeline.centerHint", "Center current position (C)"),
      onClick: (): void => this.gotoCenter()
    }, createIcon("center"));

    this.parrotButton = parrotButton;
    this.audioStreamButton = audioStreamButton;
    this.parrotImageElement = parrotButton.querySelector("img") as HTMLImageElement;
    this.playButton = playButton;
    this.pauseButton = pauseButton;
    this.stopButton = stopButton;

    const canvas: HTMLCanvasElement = h("canvas", null) as HTMLCanvasElement;
    canvas.addEventListener("pointerdown", (event: PointerEvent): void => this.onPointerDown(event));
    canvas.addEventListener("pointermove", (event: PointerEvent): void => this.onPointerMove(event));
    canvas.addEventListener("pointerleave", (): void => this.onPointerLeave());
    canvas.addEventListener("click", (event: MouseEvent): void => this.onCanvasClick(event));
    this.canvas = canvas;

    const hoverLine: HTMLElement = h("div", { className: "timeline-hoverline" });
    this.hoverLineElement = hoverLine;

    const hoverTime: HTMLElement = h("div", { className: "timeline-hovertime" });
    this.hoverTimeElement = hoverTime;

    const cursor: HTMLElement = h("div", { className: "timeline-audiocursor" });
    this.cursorElement = cursor;

    const backLabel: string = translateRepeater("hourBack", "-1 hour");
    const forwardLabel: string = translateRepeater("hourForward", "+1 hour");
    const backArrow: HTMLElement = h("button", {
      type: "button",
      className: "timeline-arrow timeline-arrow-back",
      title: backLabel,
      "aria-label": backLabel,
      onClick: (): void => this.scrollTimelineByHour(-1)
    }, h("span", { className: "timeline-arrow-icon" }));
    const forwardArrow: HTMLElement = h("button", {
      type: "button",
      className: "timeline-arrow timeline-arrow-forward",
      title: forwardLabel,
      "aria-label": forwardLabel,
      onClick: (): void => this.scrollTimelineByHour(1)
    }, h("span", { className: "timeline-arrow-icon" }));
    this.backArrowElement = backArrow;
    this.forwardArrowElement = forwardArrow;

    this.hoverTime = null;
    const scroller: HTMLElement = h("div", { className: "timeline-scroller" }, canvas, hoverLine, cursor);
    const timeline: HTMLElement = h("div", { className: "timeline" }, scroller, hoverTime);
    const arrows: HTMLElement = h("div", { className: "timeline-arrows" }, backArrow, forwardArrow);
    this.timelineElement = timeline;

    this.Shadow.replaceChildren(
      h("div", { className: "timeline-buttons" },
        parrotButton, audioStreamButton, playButton, pauseButton, stopButton, centerButton),
      timeline,
      arrows
    );
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.createPluginServices(context);
    this.bindTimelineHandlers();
    this.loadTimelineIcons();

    const persistedState: PersistedTimelineSessionState | null = this.readTimelineSessionState();
    this.initializeTimelineWindow(persistedState);
  }

  protected onPluginDetached(): void {
    this.persistTimelineState();
    this.stopTimelineRefresh();
    this.unbindTimelineAudioElement();

    this.keyHandler = null;
    if (this.replayTimer) {
      window.clearTimeout(this.replayTimer);
      this.replayTimer = 0;
    }
    this.dispatchHistoryState({
      repeaterId: this.repeaterId ?? "",
      active: false,
      state: null,
      at: null,
      audioSource: null,
      parrotActive: false
    });

    this.stopParrotTimers();
    this.parrotActivated = false;
    setRepeaterAudioStreamSuppressedByParrot(false);
    setRepeaterAudioStreamSuppressedByPlayback(false);
    this.voterReceiversOpen = false;
    this.echoLinkReceiving = false;
    this.parrotPlayer?.dispose();
    this.parrotPlayer = null;
    this.audioService?.stop();
    this.audioService = null;
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.clearHover();
    this.scrollView?.destroy();
    this.scrollView = null;
    this.disposeResizeObserver();
    this.recordings = [];
  }

  private createPluginServices(context: RepeaterMapPluginContext): void {
    this.audioService = new RepeaterAudioService(context.entry);
    this.parrotPlayer = new RepeaterParrotPlayer({
      requestRecordings: (fromMs: number, toMs: number): Promise<Recording[]> =>
        this.requestHistory(fromMs, toMs),
      startPlayback: (recording: Recording, wallMs: number): void => {
        this.refreshWindowForPlayback(recording);
        this.startPlayback(recording, wallMs, true);
      },
      stopPlayback: (): void => this.resetParrotPlayback(true),
      resetPlayback: (): void => this.resetParrotPlayback(false)
    });
  }

  private bindTimelineHandlers(): void {
    this.resizeHandler = (): void => {
      if (this.resizeFrame) return;
      this.resizeFrame = requestAnimationFrame((): void => {
        this.resizeFrame = 0;
        this.draw();
      });
    };
    this.onWindow("resize", this.resizeHandler);
    this.onWindow("orientationchange", this.resizeHandler);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(this.resizeHandler);
      this.resizeObserver.observe(this);
    }
    this.onWindow("pointerup", this.onPointerUp);
    this.onWindow("pointercancel", this.onPointerCancel);

    if (this.audioService) {
      const audio: HTMLAudioElement = this.audioService.getAudioElement();
      const endedHandler = (): void => this.onAudioEnded();
      const timeUpdateHandler = (): void => this.onTimeUpdate();
      const audioErrorHandler = (): void => this.onAudioPlaybackError();
      this.endedHandler = endedHandler;
      this.timeUpdateHandler = timeUpdateHandler;
      this.audioErrorHandler = audioErrorHandler;
      audio.addEventListener("ended", endedHandler);
      audio.addEventListener("timeupdate", timeUpdateHandler);
      audio.addEventListener("error", audioErrorHandler);
    }

    this.keyHandler = (event: KeyboardEvent): void => this.onKeyDown(event);
    this.onWindow("keydown", this.keyHandler, true);
    this.onWindow("repeater-language-changed", this.onLanguageChanged);
    this.onWindow("repeater-timeline-control", this.onControlEvent);
    this.onWindow(RepeaterThemeEventName, this.onThemeChanged);
    this.onWindow(RepeaterAudioStreamChangedEventName, this.onAudioStreamChanged);
    this.onWindow("pagehide", this.onPageHide);
    this.onWindow("beforeunload", this.onPageHide);
  }

  private loadTimelineIcons(): void {
    const applicationRoot: string = getApplicationRoot();
    loadRepeaterImageManifest(applicationRoot).then((manifest): void => {
      const resolver = new RepeaterImageResolver(applicationRoot, manifest);
      const urls: Record<string, string> = {};
      for (const name of ["play", "pause", "stop", "center", "parrot", "parrotred", "audiostream"]) {
        urls[name] = resolver.resolveRootImage(name + ".png", false);
      }
      this.iconUrls = urls;
      for (const image of Array.from(this.Shadow.querySelectorAll("img[data-icon]"))) {
        const name: string | undefined = (image as HTMLElement).dataset["icon"];
        if (name && urls[name]) (image as HTMLImageElement).src = urls[name];
      }
      this.updateParrotButton();
      this.draw();
    }).catch((): void => undefined);
  }

  private initializeTimelineWindow(persistedState: PersistedTimelineSessionState | null): void {
    if (persistedState?.parrot?.enabled === true) {
      setRepeaterAudioStreamSuppressedByParrot(true);
    }
    this.windowEnd = Date.now();
    this.windowStart = this.windowEnd - WindowMilliseconds;
    this.cursorTime = persistedState?.cursorTime !== null && persistedState?.cursorTime !== undefined &&
        Number.isFinite(persistedState.cursorTime)
      ? Math.max(this.windowStart, Math.min(this.windowEnd, persistedState.cursorTime))
      : this.windowEnd;
    this.autoFollow = persistedState === null ? true : persistedState.autoFollow;
    this.reattachScrollView();
    this.updateCursorElement();
    this.updateButtonStates();
    this.refreshTimer = window.setInterval((): void => {
      void this.refreshTimeline();
    }, TimelineRefreshMilliseconds);
    void this.restoreTimelineSession(persistedState);
  }

  private stopTimelineRefresh(): void {
    if (this.refreshTimer) {
      window.clearInterval(this.refreshTimer);
      this.refreshTimer = 0;
    }
    this.refreshInProgress = false;
  }

  private unbindTimelineAudioElement(): void {
    if (this.audioService) {
      const audio: HTMLAudioElement = this.audioService.getAudioElement();
      if (this.endedHandler) audio.removeEventListener("ended", this.endedHandler);
      if (this.timeUpdateHandler) audio.removeEventListener("timeupdate", this.timeUpdateHandler);
      if (this.audioErrorHandler) audio.removeEventListener("error", this.audioErrorHandler);
    }
    this.endedHandler = null;
    this.timeUpdateHandler = null;
    this.audioErrorHandler = null;
  }

  private disposeResizeObserver(): void {
    this.resizeHandler = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.resizeFrame) {
      cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = 0;
    }
  }

  private reattachScrollView(): void {
    const wrapper: HTMLElement | null = this.timelineElement;
    if (!wrapper) return;

    this.scrollView?.destroy();
    this.scrollView = isRepeaterMobilePlatform()
      ? new NativeScrollView(wrapper)
      : new IScrollView(wrapper, {
        mouseWheel: true,
        scrollbars: false,
        HWCompositing: true,
        useTransition: true,
        click: true,
        tap: true,
        scrollX: true,
        scrollY: false
      });
    this.scrollView.on("scrollStart", (): void => {
      this.userScrolling = true;
      this.autoFollow = false;
      this.clearHover();
    });
    this.scrollView.on("scrollEnd", (): void => {
      this.userScrolling = false;
      if (this.playState === "playing" && this.cursorTime !== null) {
        const cursorX: number = this.timeToX(this.cursorTime);
        const offset: number = this.scrollView?.offsetX ?? 0;
        const viewWidth: number = this.getTimelineViewWidth();
        if (cursorX >= offset && cursorX <= offset + viewWidth) {
          this.autoFollow = true;
        }
      }
      this.updateArrowVisibility();
      this.persistTimelineState();
    });
    this.draw();
  }

  private onPageHide = (): void => {
    this.persistTimelineState();
  };

  private onThemeChanged = (): void => {
    this.clearHover();
    this.draw();
    this.centerCursor(0);
  };

  private onLanguageChanged = (): void => {
    const titles: Array<[string, string, string]> = [
      [".parrot-button", "timeline.parrotHint", "Enable/disable parrot"],
      [".audio-stream-button", "timeline.audioStreamHint", "Enable/disable audiostream"],
      [".play-button", "timeline.playHint", "Start playback (spacebar)"],
      [".pause-button", "timeline.pauseHint", "Pause playback (P)"],
      [".stop-button", "timeline.stopHint", "Stop playback (Q)"],
      [".center-button", "timeline.centerHint", "Center current position (C)"],
      [".timeline-arrow-back", "hourBack", "-1 hour"],
      [".timeline-arrow-forward", "hourForward", "+1 hour"]
    ];
    for (const [selector, key, fallback] of titles) {
      const button: HTMLElement | null = this.Shadow.querySelector(selector);
      if (!button) continue;
      const title: string = translateRepeater(key, fallback);
      button.title = title;
      if (selector.startsWith(".timeline-arrow")) button.setAttribute("aria-label", title);
    }
    this.draw();
    this.updateCursorElement();
    this.updateHoverElement();
  };

  protected onLogicTransmit(repeaterId: string, payload: LogicTransmitEvent): void {
    this.parrotPlayer?.setTransmit(payload.tx === "1", liveEventTimeMs(payload));
  }

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
    this.voterReceiversOpen = Object.values(payload.rx ?? {}).some((receiver): boolean =>
      receiver.sql === "open" || receiver.sql === "active");
    this.updateReceiverActivity(liveEventTimeMs(payload));
  }

  protected onEchoLinkReceiving(repeaterId: string, payload: EchoLinkReceivingEvent): void {
    this.echoLinkReceiving = payload.rx === "1";
    this.updateReceiverActivity(liveEventTimeMs(payload));
  }

  private updateReceiverActivity(eventTimeMs: number | null): void {
    this.parrotPlayer?.setReceiverOpen(this.voterReceiversOpen || this.echoLinkReceiving, eventTimeMs);
  }

  private onAudioStreamChanged = (): void => {
    this.updateButtonStates();
  };

  private toggleAudioStream(): void {
    const enabled: boolean = isRepeaterAudioStreamEnabled();
    if (this.parrotActivated) this.deactivateParrot();
    setRepeaterAudioStreamEnabled(!enabled);
  }

  private pauseAudioStreamForPlayback(): void {
    if (this.parrotActivated) return;
    if (isRepeaterAudioStreamEnabled()) setRepeaterAudioStreamSuppressedByPlayback(true);
  }

  private restoreAudioStreamAfterPlayback(): void {
    setRepeaterAudioStreamSuppressedByPlayback(false);
  }

  private toggleParrot(): void {
    if (!this.parrotActivated) {
      if (!this.parrotPlayer) return;

      this.synchronizeParrotWithLiveState();
      this.parrotPlayer.enable();

      this.parrotActivated = true;
      this.parrotFlashRed = false;
      setRepeaterAudioStreamSuppressedByParrot(true);
      setRepeaterAudioStreamSuppressedByPlayback(false);

      this.audioService?.stop();
      this.currentRecording = null;
      this.playState = "stopped";
      this.pendingSeekWall = null;
      this.pendingSeekOffset = null;
      this.setCursorTime(this.windowEnd);
      this.updateButtonStates();
      this.draw();
      this.autoFollow = true;
      this.centerCursor(0);
      this.scheduleHistoryState();

      this.startParrotFlashTimer();
      this.updateParrotButton();
      return;
    }

    this.deactivateParrot();
  }

  private synchronizeParrotWithLiveState(): void {
    if (!this.parrotPlayer) return;

    const cached = this.getCachedState(this.repeaterId ?? "");
    const liveEvents: any = cached?.live?.events;
    const logicTransmit: any = liveEvents?.["Logic:transmit"];
    const echoLink: any = liveEvents?.["EchoLink:is_receiving"];
    const voterSql: any = liveEvents?.["Voter:sql_state"];
    const transmitOn: boolean = logicTransmit?.tx === "1";
    this.voterReceiversOpen = Boolean(voterSql?.rx) &&
      Object.values(voterSql.rx).some((receiver: any): boolean =>
        receiver?.sql === "open" || receiver?.sql === "active");
    this.echoLinkReceiving = echoLink?.rx === "1";

    const activeTimes: number[] = [];
    if (transmitOn) {
      const transmitTime: number | null = liveEventTimeMs(logicTransmit);
      if (transmitTime !== null) activeTimes.push(transmitTime);
    }
    if (this.voterReceiversOpen) {
      const receiveTime: number | null = liveEventTimeMs(voterSql);
      if (receiveTime !== null) activeTimes.push(receiveTime);
    }
    if (this.echoLinkReceiving) {
      const echoTime: number | null = liveEventTimeMs(echoLink);
      if (echoTime !== null) activeTimes.push(echoTime);
    }
    const activityStart: number | null = activeTimes.length > 0 ? Math.min(...activeTimes) : null;

    this.parrotPlayer.synchronizeLiveState(
      transmitOn,
      this.voterReceiversOpen || this.echoLinkReceiving,
      activityStart);
  }

  private startParrotFlashTimer(): void {
    if (this.parrotFlashTimer) return;

    this.parrotFlashTimer = window.setInterval((): void => {
      this.parrotFlashRed = !this.parrotFlashRed;
      this.updateParrotButton();
    }, 1000);
  }

  private deactivateParrot(): void {
    if (!this.parrotActivated) return;

    this.parrotActivated = false;
    this.stopParrotTimers();
    this.parrotPlayer?.disable();
    setRepeaterAudioStreamSuppressedByParrot(false);
    this.updateParrotButton();
    this.persistTimelineState();
  }

  private refreshWindowForPlayback(recording: Recording): void {
    const recordingEnd: number = recordingEndMs(recording);
    const nextWindowEnd: number = Math.max(Date.now(), Number.isFinite(recordingEnd) ? recordingEnd : 0);
    if (nextWindowEnd <= this.windowEnd) return;

    this.windowEnd = nextWindowEnd;
    this.windowStart = this.windowEnd - WindowMilliseconds;
    void this.loadRecordings();
  }

  private async refreshTimeline(): Promise<void> {
    if (this.refreshInProgress || !this.isPluginAttached || this.repeaterId === null) return;

    const previousWindowEnd: number = this.windowEnd;
    const now: number = Date.now();
    if (now <= previousWindowEnd) return;

    this.refreshInProgress = true;

    try {
      this.windowEnd = now;
      this.windowStart = this.windowEnd - WindowMilliseconds;
      if (this.cursorTime !== null && this.cursorTime === previousWindowEnd) {
        this.cursorTime = this.windowEnd;
      }

      const fromMs: number = Math.max(this.windowStart, previousWindowEnd - 2 * 60 * 1000);
      const recent: Recording[] = await this.requestHistory(fromMs, this.windowEnd);
      if (!this.isPluginAttached || this.repeaterId === null) return;

      const byId: Map<string, Recording> = new Map<string, Recording>();
      for (const recording of this.recordings) byId.set(recording.id, recording);
      for (const recording of recent) byId.set(recording.id, recording);

      this.recordings = Array.from(byId.values())
        .filter((recording: Recording): boolean => recordingEndMs(recording) >= this.windowStart)
        .sort((a: Recording, b: Recording): number => recordingStartMs(a) - recordingStartMs(b));
      this.draw();
      this.updateCursorElement();
    } catch (error) {
      // keep the current view when a refresh fails
    } finally {
      this.refreshInProgress = false;
    }
  }

  private stopParrotTimers(): void {
    if (this.parrotFlashTimer) {
      window.clearInterval(this.parrotFlashTimer);
      this.parrotFlashTimer = 0;
    }
  }

  private updateParrotButton(): void {
    if (this.parrotButton) {
      this.parrotButton.classList.toggle("active", this.parrotActivated);
    }

    if (this.parrotImageElement) {
      const iconName: string = this.parrotActivated && this.parrotFlashRed ? "parrotred" : "parrot";
      this.parrotImageElement.dataset["icon"] = iconName;
      const url: string | undefined = this.iconUrls[iconName];
      if (url) this.parrotImageElement.src = url;
    }
  }

  private resetParrotPlayback(stopAudio: boolean): void {
    if (stopAudio) this.audioService?.stop();
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.setCursorTime(this.windowEnd);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.scheduleHistoryState();
  }

  private onControlEvent = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    if (!detail?.action) return;
    if (detail.repeaterId && detail.repeaterId !== this.repeaterId) return;

    switch (detail.action) {
      case "advance": this.gotoAdvance(); break;
      case "pause": this.gotoPause(); break;
      case "stop": this.gotoStop(); break;
      case "center": this.gotoCenter(); break;
      case "next": this.gotoAdjacent(1); break;
      case "prior": this.gotoAdjacent(-1); break;
      case "nextBlock": this.gotoBlock(1); break;
      case "priorBlock": this.gotoBlock(-1); break;
      default: break;
    }
  };

  private scheduleHistoryState(): void {
    this.persistTimelineState();
    if (this.replayTimer) return;
    this.replayTimer = window.setTimeout((): void => {
      this.replayTimer = 0;
      void this.updateHistoryState();
    }, 100);
  }

  private async updateHistoryState(): Promise<void> {
    const repeaterId: string | null = this.repeaterId;
    if (!repeaterId) return;

    if (this.playState !== "playing" || this.cursorTime === null) {
      this.dispatchHistoryState({
        repeaterId: repeaterId,
        active: false,
        state: null,
        at: null,
        audioSource: null,
        parrotActive: false
      });
      return;
    }

    const requestedAt: number = this.cursorTime;
    const bucketStart: number = Math.floor(requestedAt / TelemetryBucketMilliseconds) * TelemetryBucketMilliseconds;

    try {
      const entries: TelemetryEntry[] = await this.getTelemetryBucket(bucketStart);
      if (repeaterId !== this.repeaterId) return;
      if (this.playState !== "playing" || this.cursorTime === null) {
        this.dispatchHistoryState({
          repeaterId: repeaterId,
          active: false,
          state: null,
          at: null,
          audioSource: null,
          parrotActive: false
        });
        return;
      }

      const currentAt: number = this.cursorTime;
      if (Math.floor(currentAt / TelemetryBucketMilliseconds) * TelemetryBucketMilliseconds !== bucketStart) {
        this.scheduleHistoryState();
        return;
      }

      let state: TelemetryState = reconstructTelemetryState(entries, currentAt);
      if (!state.available && bucketStart > this.windowStart) {
        const previousEntries: TelemetryEntry[] = await this.getTelemetryBucket(bucketStart - TelemetryBucketMilliseconds);
        if (repeaterId !== this.repeaterId) return;
        state = reconstructTelemetryState([...previousEntries, ...entries], currentAt);
      }

      this.dispatchHistoryState({
        repeaterId: repeaterId,
        active: true,
        state: state,
        at: currentAt,
        audioSource: this.currentAudioSource(),
        parrotActive: this.parrotActivated
      });
    } catch (error) {
      this.dispatchHistoryState({
        repeaterId: repeaterId,
        active: true,
        state: null,
        at: requestedAt,
        audioSource: this.currentAudioSource(),
        parrotActive: this.parrotActivated
      });
    }
  }

  private currentAudioSource(): RepeaterHistoryAudioSource | null {
    const recording: Recording | null = this.currentRecording;
    if (!recording || this.cursorTime === null) return null;

    for (const segment of recording.segments ?? []) {
      const start: number = Date.parse(segment.start);
      const end: number = Date.parse(segment.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      if (this.cursorTime >= start && this.cursorTime < end) {
        return segment.source === "echolink" ? "echolink" : "receiver";
      }
    }

    return null;
  }

  private getTelemetryBucket(bucketStart: number): Promise<TelemetryEntry[]> {
    const cached: TelemetryEntry[] | undefined = this.telemetryCache.get(bucketStart);
    if (cached) return Promise.resolve(cached);

    const loading: Promise<TelemetryEntry[]> | undefined = this.telemetryLoads.get(bucketStart);
    if (loading) return loading;

    const promise: Promise<TelemetryEntry[]> = this.requestTelemetry(
      bucketStart,
      bucketStart + TelemetryBucketMilliseconds
    ).then((entries: TelemetryEntry[]): TelemetryEntry[] => {
      this.telemetryCache.set(bucketStart, entries);
      this.telemetryLoads.delete(bucketStart);
      return entries;
    }).catch((error: unknown): never => {
      this.telemetryLoads.delete(bucketStart);
      throw error;
    });

    this.telemetryLoads.set(bucketStart, promise);
    return promise;
  }

  private dispatchHistoryState(detail: RepeaterHistoryStateDetail): void {
    const key: string = detail.active
      ? JSON.stringify([
        detail.state ? detail.state.events : null,
        detail.audioSource,
        detail.parrotActive
      ])
      : "inactive";
    if (key === this.lastReplayKey) return;
    this.lastReplayKey = key;
    window.dispatchEvent(new CustomEvent(RepeaterHistoryStateEventName, { detail: detail }));
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    for (const node of event.composedPath()) {
      if (!(node instanceof HTMLElement)) continue;
      const tagName: string = node.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT" || tagName === "BUTTON" || node.isContentEditable) {
        return;
      }
    }

    const key: string = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    let handled: boolean = true;

    switch (key) {
      case " ":
        this.gotoAdvance();
        break;
      case "p":
        this.gotoPause();
        break;
      case "q":
        this.gotoStop();
        break;
      case "c":
        this.gotoCenter();
        break;
      case "z":
        this.gotoAdjacent(1);
        break;
      case "x":
        this.gotoAdjacent(-1);
        break;
      case "a":
        this.gotoBlock(1);
        break;
      case "s":
        this.gotoBlock(-1);
        break;
      default:
        handled = false;
        break;
    }

    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  private get timelineSessionStorageKey(): string | null {
    const repeaterId: string | null = this.repeaterId;
    return repeaterId === null ? null : TimelineSessionStoragePrefix + repeaterId;
  }

  private readTimelineSessionState(): PersistedTimelineSessionState | null {
    const key: string | null = this.timelineSessionStorageKey;
    if (key === null) return null;

    try {
      const raw: string | null = window.sessionStorage.getItem(key);
      if (!raw) return null;
      const parsed: any = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      if (parsed.playState !== "stopped" && parsed.playState !== "playing" && parsed.playState !== "paused") {
        return null;
      }

      return {
        playState: parsed.playState,
        cursorTime: typeof parsed.cursorTime === "number" && Number.isFinite(parsed.cursorTime)
          ? parsed.cursorTime
          : null,
        currentRecordingId: typeof parsed.currentRecordingId === "string" ? parsed.currentRecordingId : null,
        autoFollow: typeof parsed.autoFollow === "boolean" ? parsed.autoFollow : true,
        viewStartTime: typeof parsed.viewStartTime === "number" && Number.isFinite(parsed.viewStartTime)
          ? parsed.viewStartTime
          : null,
        audioTimeSeconds: typeof parsed.audioTimeSeconds === "number" && Number.isFinite(parsed.audioTimeSeconds)
          ? parsed.audioTimeSeconds
          : null,
        parrot: parsePersistedParrotSessionState(parsed.parrot)
      };
    } catch (error) {
      return null;
    }
  }

  private persistTimelineState(): void {
    const key: string | null = this.timelineSessionStorageKey;
    if (key === null) return;

    const audio: HTMLAudioElement | null = this.audioService?.getAudioElement() ?? null;
    const audioTimeSeconds: number | null = audio !== null &&
      this.currentRecording !== null &&
      this.pendingSeekWall === null &&
      (this.playState === "playing" || this.playState === "paused") &&
      audio.readyState > 0 &&
      Number.isFinite(audio.currentTime)
      ? audio.currentTime
      : null;

    const state: PersistedTimelineSessionState = {
      playState: this.playState,
      cursorTime: this.cursorTime,
      currentRecordingId: this.currentRecording?.id ?? null,
      autoFollow: this.autoFollow,
      viewStartTime: this.scrollView ? this.xToTime(this.scrollView.offsetX) : null,
      audioTimeSeconds: audioTimeSeconds,
      parrot: this.parrotActivated && this.parrotPlayer !== null
        ? this.parrotPlayer.captureSessionState()
        : null
    };

    try {
      window.sessionStorage.setItem(key, JSON.stringify(state));
    } catch (error) {
      // storage may be unavailable
    }
  }

  private async restoreTimelineSession(saved: PersistedTimelineSessionState | null): Promise<void> {
    await this.loadRecordings();
    if (!this.isPluginAttached || this.repeaterId === null) return;

    if (saved === null) {
      this.restoreViewPosition(null);
      return;
    }

    const savedCursor: number | null = saved.cursorTime !== null && Number.isFinite(saved.cursorTime)
      ? saved.cursorTime
      : null;

    if (saved.parrot !== null && saved.parrot.enabled && this.parrotPlayer !== null) {
      this.parrotActivated = true;
      this.parrotFlashRed = false;
      setRepeaterAudioStreamSuppressedByParrot(true);

      let playbackWallMs: number | null = savedCursor;
      if (saved.audioTimeSeconds !== null && saved.currentRecordingId !== null) {
        const activeRecording: Recording | null = this.recordings.find((candidate: Recording): boolean =>
          candidate.id === saved.currentRecordingId) ?? null;
        if (activeRecording !== null) {
          const wallFromAudio: number | null = this.audioToWall(activeRecording, saved.audioTimeSeconds);
          if (wallFromAudio !== null && Number.isFinite(wallFromAudio)) {
            playbackWallMs = wallFromAudio;
          }
        }
      }

      this.parrotPlayer.restoreSessionState(saved.parrot, this.recordings, playbackWallMs);
      this.synchronizeParrotWithLiveState();
      this.startParrotFlashTimer();
      this.updateParrotButton();

      if (this.playState !== "playing") {
        this.audioService?.stop();
        this.currentRecording = null;
        this.playState = "stopped";
        this.pendingSeekWall = null;
        this.pendingSeekOffset = null;
        if (savedCursor !== null) this.setCursorTime(savedCursor);
        this.updateButtonStates();
        this.draw();
      }

      this.restoreViewPosition(saved);
      this.scheduleHistoryState();
      return;
    }

    const recording: Recording | null = saved.currentRecordingId !== null
      ? this.recordings.find((candidate: Recording): boolean =>
        candidate.id === saved.currentRecordingId) ?? null
      : null;

    if (recording !== null && savedCursor !== null &&
        (saved.playState === "playing" || saved.playState === "paused")) {
      let restoredWall: number = savedCursor;
      if (saved.audioTimeSeconds !== null && Number.isFinite(saved.audioTimeSeconds)) {
        const wallFromAudio: number | null = this.audioToWall(recording, saved.audioTimeSeconds);
        if (wallFromAudio !== null && Number.isFinite(wallFromAudio)) {
          restoredWall = wallFromAudio;
        }
      }

      if (saved.playState === "playing") {
        this.startPlayback(recording, restoredWall, false);
        this.restoreViewPosition(saved);
        return;
      }

      await this.restorePausedPlayback(recording, restoredWall);
      if (!this.isPluginAttached || this.repeaterId === null) return;
      this.restoreViewPosition(saved);
      return;
    }

    this.audioService?.stop();
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    if (savedCursor !== null) {
      this.setCursorTime(savedCursor);
    }
    this.updateButtonStates();
    this.draw();
    this.restoreAudioStreamAfterPlayback();
    this.restoreViewPosition(saved);
    this.scheduleHistoryState();
  }

  private async restorePausedPlayback(recording: Recording, wallTimeMs: number): Promise<void> {
    if (!this.audioService) return;

    this.pauseAudioStreamForPlayback();
    const position: WallAudioPosition = this.wallToAudio(recording, wallTimeMs);
    this.currentRecording = recording;
    this.playState = "paused";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.playbackStartedAt = Date.now();
    this.setCursorTime(position.wallMs);
    this.updateButtonStates();
    this.draw();

    try {
      const url: string = await this.requestRecordingUrl(recording.id, recording.audioUrl);
      if (!this.audioService || this.currentRecording?.id !== recording.id) return;
      await this.audioService.loadRecording(url, position.offsetSeconds);
    } catch (error) {
      if (this.currentRecording?.id !== recording.id) return;
      this.audioService.stop();
      this.currentRecording = null;
      this.playState = "stopped";
      this.updateButtonStates();
      this.draw();
      this.restoreAudioStreamAfterPlayback();
      this.scheduleHistoryState();
      return;
    }

    if (!this.isPluginAttached || this.currentRecording?.id !== recording.id || this.playState !== "paused") return;
    this.scheduleHistoryState();
  }

  private restoreViewPosition(saved: PersistedTimelineSessionState | null): void {
    if (saved === null || saved.autoFollow) {
      this.autoFollow = true;
      this.centerCursor(0);
      return;
    }

    this.autoFollow = false;
    if (saved.viewStartTime !== null && Number.isFinite(saved.viewStartTime)) {
      const maximumOffset: number = Math.max(0, this.canvasWidth - this.getTimelineViewWidth());
      const target: number = Math.max(0, Math.min(maximumOffset, this.timeToX(saved.viewStartTime)));
      this.scrollView?.scrollTo(target, 0, 0);
      this.updateArrowVisibility();
    }
  }

  private async loadRecordings(): Promise<void> {
    if (this.repeaterId === null) return;

    try {
      this.recordings = await this.requestHistory(this.windowStart, this.windowEnd);
      this.recordings.sort((a: Recording, b: Recording): number =>
        recordingStartMs(a) - recordingStartMs(b));
      this.draw();
      this.updateCursorElement();
      if (this.autoFollow) this.centerCursor(0);
    } catch (error) {
      this.recordings = [];
      this.draw();
    }
  }

  private getTimelineViewWidth(): number {
    const timeline: HTMLElement | null = this.timelineElement;
    if (timeline && timeline.clientWidth > 0) return timeline.clientWidth;
    return Math.max(100, this.getBoundingClientRect().width - this.getFontSizePixels() * 7.5);
  }

  private getFontSizePixels(): number {
    const computed = getComputedStyle(this);
    const fontSize: number = parseFloat(computed.fontSize);
    return Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
  }

  private getCanvasHeight(): number {
    const timeline: HTMLElement | null = this.timelineElement;
    const height: number = Math.round(timeline ? timeline.clientHeight : this.getBoundingClientRect().height);
    return height > 0 ? height : TimelineHeight;
  }

  private timeToX(timeMs: number): number {
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    return ((timeMs - this.windowStart) / span) * this.canvasWidth;
  }

  private xToTime(x: number): number {
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    const ratio: number = Math.max(0, Math.min(1, x / Math.max(1, this.canvasWidth)));
    return this.windowStart + ratio * span;
  }

  private draw(): void {
    const canvas: HTMLCanvasElement | null = this.canvas;
    if (!canvas) return;

    const height: number = this.getCanvasHeight();
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    const hours: number = Math.max(1, Math.round(span / HourMilliseconds));
    const width: number = Math.max(1600, Math.round(this.getTimelineViewWidth() * hours));
    this.canvasWidth = width;

    canvas.style.width = width + "px";
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (!context) return;

    this.drawWaveform(context, width, height, span);
    this.scrollView?.refresh();
    this.updateCursorElement();
    this.updateHoverElement();
    this.updateArrowVisibility();
  }

  private drawWaveform(context: CanvasRenderingContext2D, width: number, height: number, span: number): void {
    const spanSeconds: number = span / 1000;
    const scale: WaveformScale = {
      canvasWidth: width,
      pixelsPerSecond: width / Math.max(1, spanSeconds),
      baselineY: (WaveformBaselineY / WaveformViewBoxHeight) * height,
      halfHeightScale: height / WaveformViewBoxHeight
    };
    const bandTop: number = (3 / WaveformViewBoxHeight) * height;
    const bandHeight: number = ((WaveformViewBoxHeight - 6) / WaveformViewBoxHeight) * height;
    const isDefaultTheme: boolean = getRepeaterTheme() !== "pc7x-blue";
    const ink: string = getRepeaterThemeColor("--repeater-color-timeline-waveform-ink", "#f5f5f5");
    const receiverLight: string = getRepeaterThemeColor("--repeater-color-timeline-waveform-receiver-light", "#60cf8c");
    const receiverDark: string = getRepeaterThemeColor("--repeater-color-timeline-waveform-receiver-dark", "#24a88a");
    const echolinkLight: string = getRepeaterThemeColor("--repeater-color-timeline-waveform-echolink-light", "#c860cf");
    const echolinkDark: string = getRepeaterThemeColor("--repeater-color-timeline-waveform-echolink-dark", "#a324a8");
    const pendingColor: string = getRepeaterThemeColor("--repeater-color-timeline-waveform-pending", "#888888");

    context.save();
    context.clearRect(0, 0, width, height);
    context.fillStyle = getRepeaterThemeColor("--repeater-color-timeline-bg", "#212121");
    context.fillRect(0, 0, width, height);
    context.fillStyle = ink;
    context.globalAlpha = 0.025;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = ink;
    context.lineWidth = 1;
    context.globalAlpha = 0.12;
    context.beginPath();
    for (let time = Math.ceil(this.windowStart / WaveformGridMilliseconds) * WaveformGridMilliseconds;
      time < this.windowEnd;
      time += WaveformGridMilliseconds) {
      const x: number = Math.round(((time - this.windowStart) / 1000) * scale.pixelsPerSecond) + 0.5;
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    context.stroke();

    context.globalAlpha = 0.15;
    context.beginPath();
    const centerBaseline: number = Math.round(scale.baselineY) + 0.5;
    context.moveTo(0, centerBaseline);
    context.lineTo(width, centerBaseline);
    context.stroke();

    const segmentColors: Map<RecordingSegment, string> = new Map<RecordingSegment, string>();
    const recordingColors: Map<Recording, string> = new Map<Recording, string>();
    let receiverRun: number = 0;
    let echolinkRun: number = 0;
    const nextColor = (source: WaveformSource): string => {
      if (source === "echolink") {
        receiverRun = 0;
        echolinkRun++;
        return echolinkRun % 2 === 1 ? echolinkLight : echolinkDark;
      }

      echolinkRun = 0;
      receiverRun++;
      return receiverRun % 2 === 1 ? receiverLight : receiverDark;
    };

    for (const recording of this.recordings) {
      const start: number = recordingStartMs(recording);
      const end: number = Date.parse(recording.end);
      const segments = recording.segments ?? [];

      if (segments.length === 0) {
        const duration: number = Number.isFinite(recording.duration) ? recording.duration : 0;
        const durationSeconds: number = Number.isFinite(end)
          ? Math.min(duration, (end - start) / 1000)
          : duration;
        if (Number.isFinite(start) && Number.isFinite(durationSeconds)) {
          const color: string = isDefaultTheme
            ? (recording.ready ? "#1867c0" : "#888")
            : nextColor("receiver");
          recordingColors.set(recording, color);
          const x: number = ((start - this.windowStart) / 1000) * scale.pixelsPerSecond;
          context.fillStyle = isDefaultTheme ? color : (recording.ready ? color : pendingColor);
          context.globalAlpha = isDefaultTheme
            ? (recording.ready ? 0.08 : 0.2)
            : (recording.ready ? 0.15 : 0.2);
          context.fillRect(x, bandTop, durationSeconds * scale.pixelsPerSecond, bandHeight);
        }
      } else {
        for (const segment of segments) {
          const segmentStart: number = Date.parse(segment.start);
          const segmentEnd: number = Date.parse(segment.end);
          if (!Number.isFinite(segmentStart) || !Number.isFinite(segmentEnd)) continue;

          const source: WaveformSource = segment.source === "echolink" ? "echolink" : "receiver";
          const color: string = isDefaultTheme
            ? (source === "echolink" ? "#ab47bc" : "#1867c0")
            : nextColor(source);
          segmentColors.set(segment, color);
          const x: number = ((segmentStart - this.windowStart) / 1000) * scale.pixelsPerSecond;
          const segmentWidth: number = ((segmentEnd - segmentStart) / 1000) * scale.pixelsPerSecond;
          context.fillStyle = color;
          context.globalAlpha = 0.15;
          context.fillRect(x, bandTop, segmentWidth, bandHeight);
        }
      }
    }

    this.drawWaveformPeaks(context, scale, segmentColors, recordingColors, receiverLight, isDefaultTheme);
    this.drawHourLabels(context, height, scale.pixelsPerSecond);
    context.restore();
  }

  private drawHourLabels(
    context: CanvasRenderingContext2D,
    height: number,
    pixelsPerSecond: number
  ): void {
    if (!isRepeaterMobilePlatform()) return;

    const fontSize: number = Math.max(10, Math.round(height / 9));
    context.font = Math.round(fontSize * 0.85) + "px Verdana";
    context.fillStyle = getRepeaterThemeColor("--repeater-color-audio-levels-text", "#f5f5f5");
    context.textAlign = "center";
    context.textBaseline = "bottom";
    context.globalAlpha = 1;
    const y: number = height - Math.max(1, Math.round(height * 0.03));
    for (let time = Math.ceil(this.windowStart / HourMilliseconds) * HourMilliseconds;
      time < this.windowEnd;
      time += HourMilliseconds) {
      const x: number = ((time - this.windowStart) / 1000) * pixelsPerSecond;
      const date: Date = new Date(time);
      const label: string = String(date.getHours()).padStart(2, "0") + ":" +
        String(date.getMinutes()).padStart(2, "0");
      context.fillText(label, x, y);
    }
  }

  private drawWaveformPeaks(
    context: CanvasRenderingContext2D,
    scale: WaveformScale,
    segmentColors: Map<RecordingSegment, string>,
    recordingColors: Map<Recording, string>,
    fallbackColor: string,
    isDefaultTheme: boolean
  ): void {
    const batches: Map<string, WaveformPeakLine[]> = new Map<string, WaveformPeakLine[]>();

    for (const recording of this.recordings) {
      const peaks: number[] = recording.peaks ?? [];
      if (peaks.length === 0) continue;

      const duration: number = recording.duration ?? 0;
      const segments = recording.segments ?? [];

      for (let i = 0; i < peaks.length; i++) {
        const audioOffset: number = i + Math.min(1, Math.max(0, duration - i)) / 2;
        const segment = segments.find((candidate): boolean =>
          audioOffset >= candidate.offset && audioOffset < candidate.offset + candidate.duration);
        const color: string = isDefaultTheme
          ? (segment?.source === "echolink" ? "#ab47bc" : "#42a5f5")
          : (segment
            ? segmentColors.get(segment) ?? fallbackColor
            : recordingColors.get(recording) ?? fallbackColor);

        const wallMs: number = waveformAudioToWall(recording, audioOffset);
        if (!Number.isFinite(wallMs)) continue;

        const x: number = ((wallMs - this.windowStart) / 1000) * scale.pixelsPerSecond;
        if (x < -1 || x > scale.canvasWidth + 1) continue;
        const halfHeight: number = Math.max(0.6, Math.min(1, peaks[i]) * WaveformPeakHalfHeight) * scale.halfHeightScale;
        const lines: WaveformPeakLine[] | undefined = batches.get(color);
        const line: WaveformPeakLine = { x: isDefaultTheme ? x : Math.round(x) + 0.5, halfHeight: halfHeight };
        if (lines) {
          lines.push(line);
        } else {
          batches.set(color, [line]);
        }
      }
    }

    context.globalAlpha = 1;
    context.lineWidth = 1;
    const colors: Iterable<string> = isDefaultTheme
      ? ["#ab47bc", "#42a5f5"].filter((color: string): boolean => batches.has(color))
      : batches.keys();
    for (const color of colors) {
      const lines: WaveformPeakLine[] | undefined = batches.get(color);
      if (!lines) continue;
      context.strokeStyle = color;
      context.beginPath();
      for (const line of lines) {
        context.moveTo(line.x, scale.baselineY - line.halfHeight);
        context.lineTo(line.x, scale.baselineY + line.halfHeight);
      }
      context.stroke();
    }
  }

  private setHover(timeMs: number, clientX: number): void {
    this.hoverTime = timeMs;
    this.hoverClientX = clientX;
    this.updateHoverElement();
  }

  private clearHover(): void {
    if (this.hoverTime === null) return;
    this.hoverTime = null;
    this.updateHoverElement();
  }

  private updateHoverElement(): void {
    const hoverLine: HTMLElement | null = this.hoverLineElement;
    const hoverTime: HTMLElement | null = this.hoverTimeElement;
    if (!hoverLine || !hoverTime) return;

    const visible: boolean = this.hoverTime !== null;
    hoverLine.style.display = visible ? "block" : "none";
    hoverTime.style.display = visible ? "block" : "none";
    if (!visible || this.hoverTime === null) return;

    hoverLine.style.left = Math.round(this.timeToX(this.hoverTime)) + "px";
    hoverTime.textContent = formatTimelineTime(new Date(this.hoverTime));

    const timeline: HTMLElement | null = this.timelineElement;
    if (!timeline) return;
    const rect: DOMRect = timeline.getBoundingClientRect();
    const margin: number = Math.min(60, rect.width / 2);
    const left: number = Math.max(margin, Math.min(rect.width - margin, this.hoverClientX - rect.left));
    hoverTime.style.left = left + "px";
  }

  private updateCursorElement(): void {
    const cursor: HTMLElement | null = this.cursorElement;
    if (!cursor) return;

    if (this.cursorTime === null) {
      cursor.style.display = "none";
      return;
    }

    cursor.style.display = "block";
    const x: number = Math.round(this.timeToX(this.cursorTime));
    cursor.style.left = x <= 0 ? "0.125em" : x >= this.canvasWidth ? "calc(100% - 0.125em)" : x + "px";
  }

  private setCursorTime(timeMs: number): void {
    this.cursorTime = Math.max(this.windowStart, Math.min(this.windowEnd, timeMs));
    this.updateCursorElement();
  }

  private centerCursor(durationMilliseconds: number = 0): void {
    if (this.cursorTime === null) return;
    const cursorX: number = this.timeToX(this.cursorTime);
    const viewWidth: number = this.getTimelineViewWidth();
    const maximumOffset: number = Math.max(0, this.canvasWidth - viewWidth);
    const target: number = Math.max(0, Math.min(maximumOffset, cursorX - viewWidth / 2));
    this.scrollView?.scrollTo(target, 0, durationMilliseconds);
    this.updateArrowVisibility();
  }

  private scrollTimelineByHour(direction: -1 | 1): void {
    if (!this.scrollView) return;
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    const hourPixels: number = (this.canvasWidth * HourMilliseconds) / span;
    const maximumOffset: number = Math.max(0, this.canvasWidth - this.getTimelineViewWidth());
    const target: number = Math.max(0, Math.min(maximumOffset, this.scrollView.offsetX + direction * hourPixels));
    this.autoFollow = false;
    this.scrollView.scrollTo(target, 0, 0);
    this.updateArrowVisibility();
    this.persistTimelineState();
  }

  private updateArrowVisibility(): void {
    const back: HTMLElement | null = this.backArrowElement;
    const forward: HTMLElement | null = this.forwardArrowElement;
    if (!back || !forward) return;

    const offset: number = this.scrollView?.offsetX ?? 0;
    const maximumOffset: number = Math.max(0, this.canvasWidth - this.getTimelineViewWidth());
    back.classList.toggle("visible", offset > 1);
    forward.classList.toggle("visible", offset < maximumOffset - 1);
  }

  private updateButtonStates(): void {
    this.playButton?.classList.toggle("active", this.playState === "playing");
    this.pauseButton?.classList.toggle("active", this.playState === "paused");
    this.stopButton?.classList.toggle("active", this.playState === "stopped");
    this.audioStreamButton?.classList.toggle("active", isRepeaterAudioStreamEnabled());
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.pointerStart = {
      x: event.clientX,
      y: event.clientY,
      offsetX: this.scrollView?.offsetX ?? 0,
      time: Date.now()
    };
    if (this.canvas) this.canvas.style.cursor = "grabbing";
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.canvas) return;
    const rect: DOMRect = this.canvas.getBoundingClientRect();
    const x: number = (event.clientX - rect.left) / Math.max(1, rect.width) * this.canvasWidth;
    if (event.pointerType !== "touch") {
      this.setHover(this.xToTime(x), event.clientX);
    }
  }

  private onPointerLeave = (): void => {
    this.clearHover();
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.canvas) this.canvas.style.cursor = "crosshair";
    if (event.pointerType === "touch") this.clearHover();
    const start = this.pointerStart;
    this.pointerStart = null;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return;
    if (Date.now() - start.time > 600) return;
    if (Math.abs((this.scrollView?.offsetX ?? 0) - start.offsetX) > 3) return;
    this.lastPointerHandledAt = Date.now();
    this.handleTimelineTap(event.clientX);
  };

  private onPointerCancel = (): void => {
    this.pointerStart = null;
    this.clearHover();
    if (this.canvas) this.canvas.style.cursor = "crosshair";
  };

  private onCanvasClick(event: MouseEvent): void {
    if (Date.now() - this.lastPointerHandledAt < 500) return;
    this.handleTimelineTap(event.clientX);
  }

  private clientXToTime(clientX: number): number {
    if (!this.canvas) return this.windowEnd;
    const rect: DOMRect = this.canvas.getBoundingClientRect();
    const x: number = (clientX - rect.left) / Math.max(1, rect.width) * this.canvasWidth;
    return this.xToTime(x);
  }

  private handleTimelineTap(clientX: number): void {
    this.deactivateParrot();
    const clickedTime: number = this.clientXToTime(clientX);
    const recording: Recording | null = this.findRecordingAt(clickedTime);

    if (recording) {
      this.startPlayback(recording, clickedTime, true);
      return;
    }

    this.audioService?.stop();
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.setCursorTime(clickedTime);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.restoreAudioStreamAfterPlayback();
    this.scheduleHistoryState();
  }

  private findRecordingAt(timeMs: number): Recording | null {
    const containing: Recording | undefined = this.recordings.find((recording: Recording): boolean => {
      return recordingStartMs(recording) <= timeMs && timeMs < recordingEndMs(recording);
    });

    if (containing) return containing;

    let nearest: Recording | null = null;
    let nearestDistance: number = Number.POSITIVE_INFINITY;
    for (const recording of this.recordings) {
      const start: number = recordingStartMs(recording);
      const end: number = recordingEndMs(recording);
      const distance: number = timeMs < start ? start - timeMs : timeMs > end ? timeMs - end : 0;
      if (distance < nearestDistance) {
        nearest = recording;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private wallToAudio(recording: Recording, wallMs: number): WallAudioPosition {
    const segments = (recording.segments ?? []).slice().sort((a, b): number =>
      Date.parse(a.start) - Date.parse(b.start));

    if (segments.length > 0) {
      for (const segment of segments) {
        const segmentStart: number = Date.parse(segment.start);
        const segmentEnd: number = Date.parse(segment.end);
        if (wallMs >= segmentStart && wallMs < segmentEnd) {
          return {
            offsetSeconds: segment.offset + (wallMs - segmentStart) / 1000,
            wallMs: wallMs
          };
        }
      }

      for (const segment of segments) {
        const segmentStart: number = Date.parse(segment.start);
        if (segmentStart > wallMs) {
          return { offsetSeconds: segment.offset, wallMs: segmentStart };
        }
      }

      const last = segments[segments.length - 1];
      const lastEnd: number = Date.parse(last.end);
      return {
        offsetSeconds: Math.min(recording.duration, last.offset + last.duration),
        wallMs: lastEnd
      };
    }

    const start: number = recordingStartMs(recording);
    const end: number = recordingEndMs(recording);
    const offsetSeconds: number = Math.max(0, Math.min(recording.duration, (wallMs - start) / 1000));
    return {
      offsetSeconds: offsetSeconds,
      wallMs: Math.min(end, start + offsetSeconds * 1000)
    };
  }

  private audioToWall(recording: Recording, audioTimeSeconds: number): number | null {
    const segments = (recording.segments ?? []).slice().sort((a, b): number =>
      Date.parse(a.start) - Date.parse(b.start));

    if (segments.length > 0) {
      for (const segment of segments) {
        if (audioTimeSeconds >= segment.offset && audioTimeSeconds < segment.offset + segment.duration) {
          return Date.parse(segment.start) + (audioTimeSeconds - segment.offset) * 1000;
        }
      }

      if (audioTimeSeconds < segments[0].offset) {
        return Date.parse(segments[0].start);
      }

      let previousEnd: number | null = null;
      for (const segment of segments) {
        if (audioTimeSeconds < segment.offset) {
          return previousEnd ?? Date.parse(segment.start);
        }
        previousEnd = Date.parse(segment.end);
      }
      return previousEnd;
    }

    const start: number = recordingStartMs(recording);
    if (!Number.isFinite(start)) return null;
    return start + audioTimeSeconds * 1000;
  }

  private startPlayback(recording: Recording, timeMs: number, center: boolean): void {
    if (!this.audioService) return;

    this.pauseAudioStreamForPlayback();
    this.currentRecording = recording;
    const position: WallAudioPosition = this.wallToAudio(recording, timeMs);
    this.playState = "playing";
    this.pendingSeekOffset = position.offsetSeconds > 0 ? position.offsetSeconds : null;
    this.pendingSeekWall = position.offsetSeconds > 0 ? position.wallMs : null;
    this.playbackStartedAt = Date.now();
    this.setCursorTime(position.wallMs);
    this.updateButtonStates();
    this.draw();

    if (center) {
      this.autoFollow = true;
      this.centerCursor(0);
    }

    const audioService: RepeaterAudioService = this.audioService;
    const usesRecordingsEndpoint: boolean = !recording.audioUrl || recording.audioUrl.length === 0;
    void this.requestRecordingUrl(recording.id, recording.audioUrl).then((url: string): Promise<void> | void => {
      if (!this.isPluginAttached || this.audioService !== audioService || this.currentRecording?.id !== recording.id) {
        return;
      }
      return audioService.playRecording(url, position.offsetSeconds).then((): void => {
        if (usesRecordingsEndpoint && this.currentRecording?.id === recording.id) {
          setRepeaterClientEndpointOffline(this.repeaterEntry.id, "recordings", false);
        }
      });
    }).catch((): void => {
      if (this.currentRecording?.id !== recording.id) return;
      this.onPlaybackFailed();
    });
    this.scheduleHistoryState();
  }

  private onAudioPlaybackError = (): void => {
    if (!this.audioService) return;
    if (!this.audioService.getAudioElement().error) return;
    if (this.currentRecording && (!this.currentRecording.audioUrl || this.currentRecording.audioUrl.length === 0)) {
      setRepeaterClientEndpointOffline(this.repeaterEntry.id, "recordings", true);
    }
    this.onPlaybackFailed();
  };

  private onPlaybackFailed(): void {
    if (this.playState !== "playing") return;

    const failed: Recording | null = this.currentRecording;
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.audioService?.stop();

    if (failed && this.parrotPlayer?.notifyPlaybackEnded()) return;

    this.setCursorTime(this.windowEnd);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.restoreAudioStreamAfterPlayback();
    this.scheduleHistoryState();
  }

  private onTimeUpdate = (): void => {
    if (this.playState !== "playing" || !this.currentRecording || !this.audioService) return;
    const audio: HTMLAudioElement = this.audioService.getAudioElement();
    const currentTime: number = audio.currentTime;

    if (this.pendingSeekWall !== null && this.pendingSeekOffset !== null) {
      const seekReached: boolean = Math.abs(currentTime - this.pendingSeekOffset) < 1.0 ||
        currentTime > this.pendingSeekOffset + 1.0;
      const timedOut: boolean = Date.now() - this.playbackStartedAt > 2500;
      if (seekReached || timedOut) {
        this.pendingSeekWall = null;
        this.pendingSeekOffset = null;
      } else {
        this.setCursorTime(this.pendingSeekWall);
        return;
      }
    }

    const wallTime: number | null = this.audioToWall(this.currentRecording, currentTime);
    if (wallTime === null) return;

    this.setCursorTime(wallTime);
    this.scheduleHistoryState();
    if (this.autoFollow && !this.userScrolling) {
      this.centerCursor(0);
    }
  };

  private onAudioEnded(): void {
    if (this.playState !== "playing") return;

    const finished: Recording | null = this.currentRecording;
    if (finished) this.setCursorTime(recordingEndMs(finished));

    if (this.parrotPlayer?.notifyPlaybackEnded()) return;

    const next: Recording | null = finished ? this.findNextRecording(finished) : null;
    if (next) {
      this.startPlayback(next, recordingStartMs(next), this.autoFollow);
      return;
    }

    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.setCursorTime(this.windowEnd);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.restoreAudioStreamAfterPlayback();
    this.scheduleHistoryState();
  }

  private findNextRecording(recording: Recording): Recording | null {
    const index: number = this.recordings.findIndex((candidate: Recording): boolean =>
      candidate.id === recording.id);
    if (index < 0 || index + 1 >= this.recordings.length) return null;
    return this.recordings[index + 1];
  }

  private findPriorRecording(recording: Recording): Recording | null {
    const index: number = this.recordings.findIndex((candidate: Recording): boolean =>
      candidate.id === recording.id);
    if (index <= 0) return null;
    return this.recordings[index - 1];
  }

  private gotoAdvance(): void {
    if (this.parrotActivated) this.deactivateParrot();
    if (this.playState === "playing") {
      if (this.currentRecording) {
        const next: Recording | null = this.findNextRecording(this.currentRecording);
        if (next) {
          this.startPlayback(next, recordingStartMs(next), this.autoFollow);
          return;
        }
      }
      this.gotoPause();
      return;
    }

    if (this.playState === "paused" && this.currentRecording && this.audioService) {
      const audio: HTMLAudioElement = this.audioService.getAudioElement();
      if (audio.src) {
        this.playState = "playing";
        this.playbackStartedAt = Date.now();
        this.updateButtonStates();
        void audio.play().catch((): void => undefined);
        this.scheduleHistoryState();
        return;
      }
    }

    if (this.recordings.length === 0) return;

    const time: number = this.cursorTime ?? this.windowEnd;
    let recording: Recording | null = this.findRecordingAt(time);
    if (!recording) recording = this.recordings[this.recordings.length - 1];
    if (!recording) return;

    const clamped: number = Math.min(
      Math.max(time, recordingStartMs(recording)),
      recordingEndMs(recording));
    this.startPlayback(recording, clamped, true);
  }

  private gotoPause(): void {
    if (this.parrotActivated) this.deactivateParrot();
    if (!this.audioService) return;
    const audio: HTMLAudioElement = this.audioService.getAudioElement();

    if (this.playState === "playing") {
      audio.pause();
      this.playState = "paused";
      this.updateButtonStates();
      this.scheduleHistoryState();
    } else if (this.playState === "paused") {
      this.playState = "playing";
      this.playbackStartedAt = Date.now();
      this.updateButtonStates();
      void audio.play().catch((): void => undefined);
      this.scheduleHistoryState();
    }
  }

  private gotoStop(): void {
    if (this.playState === "stopped") {
      if (this.parrotActivated) return;
      const atEnd: boolean = this.cursorTime === null ||
        Math.abs(this.cursorTime - this.windowEnd) < 1000;
      this.setCursorTime(atEnd ? this.windowStart : this.windowEnd);
      this.centerCursor(0);
      return;
    }
    if (this.parrotActivated) {
      this.deactivateParrot();
      return;
    }

    this.audioService?.stop();
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.setCursorTime(this.windowEnd);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.restoreAudioStreamAfterPlayback();
    this.scheduleHistoryState();
  }

  private gotoCenter(): void {
    this.autoFollow = true;
    this.centerCursor(200);
  }

  private gotoAdjacent(direction: 1 | -1): void {
    if (this.parrotActivated) this.deactivateParrot();
    const wasPlaying: boolean = this.playState === "playing";
    let current: Recording | null = this.currentRecording;

    if (!current && this.cursorTime !== null) {
      current = this.findRecordingAt(this.cursorTime);
    }

    if (!current) {
      if (this.recordings.length === 0) return;
      current = direction > 0
        ? this.recordings[this.recordings.length - 1]
        : this.recordings[0];
    }

    const target: Recording | null = direction > 0
      ? this.findNextRecording(current)
      : this.findPriorRecording(current);

    if (!target) {
      this.audioService?.stop();
      this.currentRecording = null;
      this.playState = wasPlaying ? "paused" : "stopped";
      this.pendingSeekWall = null;
      this.pendingSeekOffset = null;
      this.setCursorTime(this.windowEnd);
      this.updateButtonStates();
      this.draw();
      this.autoFollow = true;
      this.centerCursor(0);
      this.restoreAudioStreamAfterPlayback();
      this.scheduleHistoryState();
      return;
    }

    const startTime: number = recordingStartMs(target);
    if (wasPlaying) {
      this.startPlayback(target, startTime, true);
      return;
    }

    this.audioService?.stop();
    this.currentRecording = target;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.setCursorTime(startTime);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.restoreAudioStreamAfterPlayback();
    this.scheduleHistoryState();
  }

  private buildBlocks(): Recording[][] {
    const blocks: Recording[][] = [];
    let currentBlock: Recording[] = [];

    for (const recording of this.recordings) {
      if (currentBlock.length === 0) {
        currentBlock = [recording];
        continue;
      }

      const previous: Recording = currentBlock[currentBlock.length - 1];
      const gap: number = recordingStartMs(recording) - recordingEndMs(previous);

      if (gap < BlockGapMilliseconds) {
        currentBlock.push(recording);
      } else {
        blocks.push(currentBlock);
        currentBlock = [recording];
      }
    }

    if (currentBlock.length > 0) blocks.push(currentBlock);

    return blocks.filter((block: Recording[]): boolean => {
      const start: number = recordingStartMs(block[0]);
      const end: number = recordingEndMs(block[block.length - 1]);
      return end - start > MinimumBlockDurationMilliseconds;
    });
  }

  private gotoBlock(direction: 1 | -1): void {
    if (this.parrotActivated) this.deactivateParrot();
    const blocks: Recording[][] = this.buildBlocks();
    if (blocks.length === 0) {
      this.gotoAdjacent(direction);
      return;
    }

    const wasPlaying: boolean = this.playState === "playing";
    let currentBlockIndex: number = -1;
    const reference: Recording | null = this.currentRecording ??
      (this.cursorTime !== null ? this.findRecordingAt(this.cursorTime) : null);

    if (reference) {
      currentBlockIndex = blocks.findIndex((block: Recording[]): boolean =>
        block.some((recording: Recording): boolean => recording.id === reference.id));
    }

    let targetBlockIndex: number = -1;
    if (currentBlockIndex < 0) {
      const targetTime: number = this.cursorTime ?? this.windowEnd;
      if (direction > 0) {
        targetBlockIndex = blocks.findIndex((block: Recording[]): boolean =>
          recordingStartMs(block[0]) > targetTime);
      } else {
        for (let i = 0; i < blocks.length; i++) {
          if (recordingStartMs(blocks[i][0]) < targetTime) targetBlockIndex = i;
        }
      }
    } else {
      targetBlockIndex = currentBlockIndex + direction;
    }

    const targetBlock: Recording[] | undefined = blocks[targetBlockIndex];
    if (!targetBlock) {
      this.gotoAdjacent(direction);
      return;
    }

    const target: Recording = targetBlock[0];
    const startTime: number = recordingStartMs(target);

    if (wasPlaying) {
      this.startPlayback(target, startTime, true);
      return;
    }

    this.audioService?.stop();
    this.currentRecording = target;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.pendingSeekOffset = null;
    this.setCursorTime(startTime);
    this.updateButtonStates();
    this.draw();
    this.autoFollow = true;
    this.centerCursor(0);
    this.restoreAudioStreamAfterPlayback();
    this.scheduleHistoryState();
  }
}

customElements.define("repeater-timeline-plugin", RepeaterTimelinePlugin);
