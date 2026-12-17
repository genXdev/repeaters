import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import type {
  EchoLinkReceivingEvent,
  LogicTransmitEvent,
  Recording,
  TelemetryEntry,
  TelemetryState,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import { reconstructTelemetryState, RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import { buildRepeaterEndpointUrl } from "../shared/RepeaterUrlBuilder.js";
import { RepeaterAudioService } from "../RepeaterAudioService.js";
import { RepeaterParrotPlayer } from "./RepeaterParrotPlayer.js";
import { IScrollView, NativeScrollView } from "../IScrollView.js";
import type { RepeaterScrollView } from "../IScrollView.js";
import { isRepeaterMobilePlatform } from "../RepeaterPlatform.js";
import { loadRepeaterImageManifest, RepeaterImageResolver } from "../shared/RepeaterImageManifest.js";
import { translateRepeater } from "../RepeaterTranslations.js";
import { getRepeaterThemeColor, RepeaterThemeEventName } from "../RepeaterTheme.js";
import {
  isRepeaterAudioStreamEnabled,
  setRepeaterAudioStreamEnabled
} from "../RepeaterAudioStream.js";

const DefaultWindowHours: number = 8;
const WindowMilliseconds: number = DefaultWindowHours * 60 * 60 * 1000;
const HourMilliseconds: number = 60 * 60 * 1000;
const TelemetryBucketMilliseconds: number = 5 * 60 * 1000;
const QuarterHourMilliseconds: number = 15 * 60 * 1000;
const BlockGapMilliseconds: number = 15000;
const MinimumBlockDurationMilliseconds: number = 120000;
const TimelineRefreshMilliseconds: number = 5000;
const TimelineHeight: number = 80;

const timelineStyles: string = `
:host {
    left: 0;
    right: 0;
    bottom: 0;
    height: 5em;
    z-index: 4600;
    position: absolute;
    display: block;
    background-color: var(--repeater-color-timeline-bg);
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}

.timeline-buttons {
    box-sizing: border-box;
    background-color: var(--repeater-color-timeline-bg);
    width: 7.5em;
    height: 5em;
    position: absolute;
    bottom: 0;
    left: 0;
    overflow: hidden;
    box-shadow: 0.5em 0.1em 0em var(--repeater-color-timeline-button-shadow);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
}

.timeline-button {
    position: absolute;
    width: 2.5em;
    height: 2.5em;
    box-sizing: border-box;
    border-top: solid 2px var(--repeater-color-button-border-light);
    border-left: solid 2px var(--repeater-color-button-border-light);
    border-bottom: solid 2px var(--repeater-color-button-border-dark);
    border-right: solid 2px var(--repeater-color-button-border-dark);
    opacity: 0.75;
    background-color: transparent;
    padding: 0.2em;
    cursor: pointer;
    font: inherit;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
}

.timeline-button:hover {
    opacity: 1;
    background-color: var(--repeater-color-button-hover-bg);
}

.timeline-button:active {
    background-color: var(--repeater-color-button-border-dark);
    opacity: 0.85;
}

.timeline-button.active {
    background-color: var(--repeater-color-button-active-bg);
    opacity: 1;
    box-shadow: -0.15em -0.15em 1em 0px var(--repeater-color-timeline-active-shadow);
}

.timeline-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}

.parrot-button { left: 0; bottom: 0; width: 2.5em; height: 5em; }
.play-button { left: 2.5em; bottom: 2.5em; }
.pause-button { left: 5em; bottom: 2.5em; }
.stop-button { left: 2.5em; bottom: 0; }
.center-button { left: 5em; bottom: 0; }

.timeline {
    box-sizing: border-box;
    right: 0;
    height: 5em;
    background-color: var(--repeater-color-timeline-bg);
    position: absolute;
    bottom: 0;
    left: 7.5em;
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
    width: 0.25em;
    margin-left: -0.125em;
    background-color: var(--repeater-color-timeline-cursor);
    pointer-events: none;
    display: none;
}

canvas {
    display: block;
    height: 5em;
    cursor: crosshair;
    touch-action: pan-x;
}
`;

interface WallAudioPosition {
  offsetSeconds: number;
  wallMs: number;
}

type TimelinePlayState = "stopped" | "playing" | "paused";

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

function formatTimelineTime(date: Date, compact: boolean = false): string {
  const day: string = translateRepeater("dates.day." + dayKeys[date.getDay()], dayFallbacks[date.getDay()]);
  const hour: string = String(date.getHours()).padStart(2, "0");
  const minute: string = String(date.getMinutes()).padStart(2, "0");

  if (compact) {
    return day + " " + hour + ":" + minute;
  }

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

export class RepeaterTimelinePlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [timelineStyles];
  }

  private canvas: HTMLCanvasElement | null = null;
  private cursorElement: HTMLElement | null = null;
  private playButton: HTMLElement | null = null;
  private pauseButton: HTMLElement | null = null;
  private stopButton: HTMLElement | null = null;
  private parrotButton: HTMLElement | null = null;
  private parrotImageElement: HTMLImageElement | null = null;
  private parrotActivated: boolean = false;
  private parrotFlashRed: boolean = false;
  private parrotFlashTimer: number = 0;
  private parrotPlayer: RepeaterParrotPlayer | null = null;
  private parrotResumeAudioStream: boolean = false;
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
    const placeholder: string = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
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
    }, createIcon("parrotbutton"));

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
    this.parrotImageElement = parrotButton.querySelector("img") as HTMLImageElement;
    this.playButton = playButton;
    this.pauseButton = pauseButton;
    this.stopButton = stopButton;

    const canvas: HTMLCanvasElement = h("canvas", null) as HTMLCanvasElement;
    canvas.addEventListener("pointerdown", (event: PointerEvent): void => this.onPointerDown(event));
    canvas.addEventListener("pointermove", (event: PointerEvent): void => this.onPointerMove(event));
    canvas.addEventListener("pointerleave", (): void => {
      if (this.canvas) this.canvas.style.cursor = "crosshair";
    });
    canvas.addEventListener("click", (event: MouseEvent): void => this.onCanvasClick(event));
    this.canvas = canvas;

    const cursor: HTMLElement = h("div", { className: "timeline-audiocursor" });
    this.cursorElement = cursor;

    const scroller: HTMLElement = h("div", { className: "timeline-scroller" }, canvas, cursor);
    const timeline: HTMLElement = h("div", { className: "timeline" }, scroller);

    this.Shadow.replaceChildren(
      h("div", { className: "timeline-buttons" }, parrotButton, playButton, pauseButton, stopButton, centerButton),
      timeline
    );
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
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
    this.resizeHandler = (): void => {
      if (this.resizeFrame) return;
      this.resizeFrame = requestAnimationFrame((): void => {
        this.resizeFrame = 0;
        this.draw();
      });
    };
    window.addEventListener("resize", this.resizeHandler);
    window.addEventListener("orientationchange", this.resizeHandler);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(this.resizeHandler);
      this.resizeObserver.observe(this);
    }
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerCancel);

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

    this.keyHandler = (event: KeyboardEvent): void => this.onKeyDown(event);
    window.addEventListener("keydown", this.keyHandler, true);
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    window.addEventListener("repeater-timeline-control", this.onControlEvent);
    window.addEventListener(RepeaterThemeEventName, this.onThemeChanged);

    loadRepeaterImageManifest(new URL(".", document.baseURI).href).then((manifest): void => {
      const resolver = new RepeaterImageResolver(new URL(".", document.baseURI).href, manifest);
      const urls: Record<string, string> = {};
      for (const name of ["play", "pause", "stop", "center", "parrotbutton", "parrotbuttonred"]) {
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

    this.windowEnd = Date.now();
    this.windowStart = this.windowEnd - WindowMilliseconds;
    this.cursorTime = this.windowEnd;
    this.autoFollow = true;
    this.reattachScrollView();
    this.updateCursorElement();
    this.updateButtonStates();
    this.refreshTimer = window.setInterval((): void => {
      void this.refreshTimeline();
    }, TimelineRefreshMilliseconds);
    void this.goToMostRecent();
  }

  protected onPluginDetached(): void {
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerCancel);

    if (this.refreshTimer) {
      window.clearInterval(this.refreshTimer);
      this.refreshTimer = 0;
    }
    this.refreshInProgress = false;

    if (this.audioService) {
      const audio: HTMLAudioElement = this.audioService.getAudioElement();
      if (this.endedHandler) audio.removeEventListener("ended", this.endedHandler);
      if (this.timeUpdateHandler) audio.removeEventListener("timeupdate", this.timeUpdateHandler);
      if (this.audioErrorHandler) audio.removeEventListener("error", this.audioErrorHandler);
    }
    this.endedHandler = null;
    this.timeUpdateHandler = null;
    this.audioErrorHandler = null;

    if (this.keyHandler) {
      window.removeEventListener("keydown", this.keyHandler, true);
      this.keyHandler = null;
    }
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);
    window.removeEventListener("repeater-timeline-control", this.onControlEvent);
    window.removeEventListener(RepeaterThemeEventName, this.onThemeChanged);
    if (this.replayTimer) {
      window.clearTimeout(this.replayTimer);
      this.replayTimer = 0;
    }
    this.dispatchHistoryState({
      repeaterId: this.repeaterId ?? "",
      active: false,
      state: null,
      at: null
    });

    this.stopParrotTimers();
    this.parrotActivated = false;
    this.restoreAudioStreamAfterParrot();
    this.voterReceiversOpen = false;
    this.echoLinkReceiving = false;
    this.parrotPlayer?.dispose();
    this.parrotPlayer = null;
    this.audioService?.stop();
    this.audioService = null;
    this.currentRecording = null;
    this.playState = "stopped";
    this.pendingSeekWall = null;
    this.scrollView?.destroy();
    this.scrollView = null;

    if (this.resizeHandler) {
      window.removeEventListener("resize", this.resizeHandler);
      window.removeEventListener("orientationchange", this.resizeHandler);
      this.resizeHandler = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.resizeFrame) {
      cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = 0;
    }

    this.recordings = [];
  }

  private reattachScrollView(): void {
    const wrapper: HTMLElement | null = this.Shadow.querySelector(".timeline");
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
    });
    this.draw();
  }

  private onThemeChanged = (): void => {
    this.draw();
  };

  private onLanguageChanged = (): void => {
    const titles: Array<[string, string, string]> = [
      [".parrot-button", "timeline.parrotHint", "Enable/disable parrot"],
      [".play-button", "timeline.playHint", "Start playback (spacebar)"],
      [".pause-button", "timeline.pauseHint", "Pause playback (P)"],
      [".stop-button", "timeline.stopHint", "Stop playback (Q)"],
      [".center-button", "timeline.centerHint", "Center current position (C)"]
    ];
    for (const [selector, key, fallback] of titles) {
      const button: HTMLElement | null = this.Shadow.querySelector(selector);
      if (button) button.title = translateRepeater(key, fallback);
    }
    this.draw();
    this.updateCursorElement();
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

  private toggleParrot(): void {
    if (!this.parrotActivated) {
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
      this.parrotPlayer.enable();

      this.parrotActivated = true;
      this.parrotFlashRed = false;
      this.parrotResumeAudioStream = isRepeaterAudioStreamEnabled();
      if (this.parrotResumeAudioStream) setRepeaterAudioStreamEnabled(false);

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

      this.parrotFlashTimer = window.setInterval((): void => {
        this.parrotFlashRed = !this.parrotFlashRed;
        this.updateParrotButton();
      }, 1000);
      this.updateParrotButton();
      return;
    }

    this.deactivateParrot();
  }

  private deactivateParrot(): void {
    if (!this.parrotActivated) return;

    this.parrotActivated = false;
    this.stopParrotTimers();
    this.parrotPlayer?.disable();
    this.restoreAudioStreamAfterParrot();
    this.updateParrotButton();
  }

  private restoreAudioStreamAfterParrot(): void {
    if (!this.parrotResumeAudioStream) return;

    this.parrotResumeAudioStream = false;
    setRepeaterAudioStreamEnabled(true);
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
      const iconName: string = this.parrotActivated && this.parrotFlashRed ? "parrotbuttonred" : "parrotbutton";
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
      this.dispatchHistoryState({ repeaterId: repeaterId, active: false, state: null, at: null });
      return;
    }

    const requestedAt: number = this.cursorTime;
    const bucketStart: number = Math.floor(requestedAt / TelemetryBucketMilliseconds) * TelemetryBucketMilliseconds;

    try {
      const entries: TelemetryEntry[] = await this.getTelemetryBucket(bucketStart);
      if (repeaterId !== this.repeaterId) return;
      if (this.playState !== "playing" || this.cursorTime === null) {
        this.dispatchHistoryState({ repeaterId: repeaterId, active: false, state: null, at: null });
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

      this.dispatchHistoryState({ repeaterId: repeaterId, active: true, state: state, at: currentAt });
    } catch (error) {
      this.dispatchHistoryState({ repeaterId: repeaterId, active: true, state: null, at: requestedAt });
    }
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
    const key: string = detail.active && detail.state
      ? JSON.stringify(detail.state.events)
      : "inactive";
    if (key === this.lastReplayKey) return;
    this.lastReplayKey = key;
    window.dispatchEvent(new CustomEvent(RepeaterHistoryStateEventName, { detail: detail }));
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const target: HTMLElement | null = event.target as HTMLElement | null;
    if (target) {
      const tagName: string = target.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT" || target.isContentEditable) return;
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

  private async goToMostRecent(): Promise<void> {
    await this.loadRecordings();
  }

  private async loadRecordings(): Promise<void> {
    if (this.repeaterId === null) return;

    try {
      this.recordings = await this.requestHistory(this.windowStart, this.windowEnd);
      this.recordings.sort((a: Recording, b: Recording): number =>
        recordingStartMs(a) - recordingStartMs(b));
      this.draw();
      this.updateCursorElement();
    } catch (error) {
      this.recordings = [];
      this.draw();
    }
  }

  private getTimelineViewWidth(): number {
    const timeline: HTMLElement | null = this.Shadow.querySelector(".timeline");
    if (timeline && timeline.clientWidth > 0) return timeline.clientWidth;
    return Math.max(100, this.getBoundingClientRect().width - this.getFontSizePixels() * 7.5);
  }

  private getFontSizePixels(): number {
    const computed = getComputedStyle(this);
    const fontSize: number = parseFloat(computed.fontSize);
    return Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
  }

  private getCanvasHeight(): number {
    const height: number = Math.round(this.getBoundingClientRect().height);
    return height > 0 ? height : TimelineHeight;
  }

  private getDragbarHeight(fontSizePixels: number = this.getFontSizePixels()): number {
    return Math.round(fontSizePixels * 1.5);
  }

  private updateCanvasCursor(clientY: number, dragging: boolean = false): void {
    if (!this.canvas) return;
    const rect: DOMRect = this.canvas.getBoundingClientRect();
    const overDragbar: boolean = clientY >= rect.bottom - this.getDragbarHeight() && clientY <= rect.bottom;
    this.canvas.style.cursor = overDragbar ? (dragging ? "grabbing" : "grab") : "crosshair";
  }

  private timeToX(timeMs: number): number {
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    return ((this.windowEnd - timeMs) / span) * this.canvasWidth;
  }

  private xToTime(x: number): number {
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    const ratio: number = Math.max(0, Math.min(1, x / Math.max(1, this.canvasWidth)));
    return this.windowEnd - ratio * span;
  }

  private draw(): void {
    const canvas: HTMLCanvasElement | null = this.canvas;
    if (!canvas) return;

    const fontSize: number = this.getFontSizePixels();
    const height: number = this.getCanvasHeight();
    const span: number = Math.max(1, this.windowEnd - this.windowStart);
    const hours: number = Math.max(1, Math.round(span / HourMilliseconds));
    const width: number = Math.max(1600, Math.round(window.innerWidth * hours - fontSize * 7.5));
    this.canvasWidth = width;

    canvas.style.width = width + "px";
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (!context) return;

    context.clearRect(0, 0, width, height);
    context.fillStyle = getRepeaterThemeColor("--repeater-color-timeline-bg", "rgba(21,94,168,1)");
    context.fillRect(0, 0, width, height);

    for (const recording of this.recordings) {
      const start: number = recordingStartMs(recording);
      const end: number = recordingEndMs(recording);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

      const x0: number = Math.round(((this.windowEnd - end) / span) * width);
      const x1: number = Math.round(((this.windowEnd - start) / span) * width);
      if (x1 < 0 || x0 > width) continue;

      const left: number = Math.max(0, x0);
      const right: number = Math.min(width, Math.max(left + 1, x1));
      const active: boolean = this.currentRecording?.id === recording.id;

      context.fillStyle = active
        ? getRepeaterThemeColor("--repeater-color-timeline-block-active", "rgb(34,200,34)")
        : getRepeaterThemeColor("--repeater-color-timeline-block", "rgba(128,255,128,0.7)");
      context.fillRect(left, 0, right - left, height);

      const peaks: number[] = recording.peaks ?? [];
      if (peaks.length > 0) {
        context.fillStyle = active
          ? getRepeaterThemeColor("--repeater-color-timeline-peak-active", "rgba(255,255,255,0.35)")
          : getRepeaterThemeColor("--repeater-color-timeline-peak", "rgba(60,160,220,0.45)");
        const count: number = Math.max(1, Math.min(right - left, Math.round((right - left) / 2)));
        for (let i = 0; i < count; i++) {
          const peak: number = peaks[Math.floor(i * peaks.length / count)] ?? 0.5;
          const barHeight: number = Math.max(2, Math.round(height * Math.max(0.05, Math.min(1, peak))));
          context.fillRect(left + i * 2, height - barHeight, 1, barHeight);
        }
      }
    }

    const dragbarHeight: number = this.getDragbarHeight(fontSize);
    context.fillStyle = getRepeaterThemeColor("--repeater-color-timeline-dragbar", "rgba(105,164,220,0.5)");
    context.fillRect(0, height - dragbarHeight, width, dragbarHeight);
    context.fillStyle = getRepeaterThemeColor("--repeater-color-timeline-dragbar-border-dark", "rgba(0,0,0,0.5)");
    context.fillRect(0, height - Math.max(1, Math.round(fontSize * 0.1)), width, Math.max(1, Math.round(fontSize * 0.1)));
    context.fillStyle = getRepeaterThemeColor("--repeater-color-timeline-dragbar-border-light", "rgba(255,255,255,0.5)");
    context.fillRect(0, height - dragbarHeight, width, Math.max(1, Math.round(fontSize * 0.1)));

    const compactLabels: boolean = window.innerWidth <= 700 || window.innerHeight > window.innerWidth;
    const labelFontSize: number = Math.round(fontSize * (compactLabels ? 0.9 : 1));
    const fontFamily: string = getComputedStyle(this).fontFamily;
    context.font = "bold " + labelFontSize + "px " + fontFamily;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowColor = getRepeaterThemeColor("--repeater-color-timeline-label-shadow", "rgba(255,255,255,0.2)");
    context.shadowOffsetX = 2;
    context.shadowOffsetY = 2;
    context.fillStyle = getRepeaterThemeColor("--repeater-color-timeline-label", "#0F4072");

    const startLabelWidth: number = context.measureText(formatTimelineTime(new Date(this.windowStart), compactLabels)).width;
    const endLabelWidth: number = context.measureText(formatTimelineTime(new Date(Math.max(this.windowStart, this.windowEnd - 1)), compactLabels)).width;
    const minimumLabelSpacing: number = Math.max(startLabelWidth, endLabelWidth) + fontSize;
    const candidateIntervals: ReadonlyArray<number> = [
      QuarterHourMilliseconds,
      30 * 60 * 1000,
      HourMilliseconds,
      2 * HourMilliseconds,
      4 * HourMilliseconds
    ];
    let labelInterval: number = candidateIntervals[candidateIntervals.length - 1];
    for (const candidate of candidateIntervals) {
      if ((width * candidate) / span >= minimumLabelSpacing) {
        labelInterval = candidate;
        break;
      }
    }

    for (let time = Math.ceil(this.windowStart / labelInterval) * labelInterval;
      time < this.windowEnd;
      time += labelInterval) {
      const x: number = this.timeToX(time);
      if (x < -100 || x > width + 100) continue;
      const label: string = formatTimelineTime(new Date(time), compactLabels);
      context.fillText(label, x, height - dragbarHeight / 2);
    }

    context.shadowColor = "transparent";
    context.shadowOffsetX = 0;
    context.shadowOffsetY = 0;

    this.scrollView?.refresh();
    this.updateCursorElement();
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
  }

  private updateButtonStates(): void {
    this.playButton?.classList.toggle("active", this.playState === "playing");
    this.pauseButton?.classList.toggle("active", this.playState === "paused");
    this.stopButton?.classList.toggle("active", this.playState === "stopped");
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.pointerStart = {
      x: event.clientX,
      y: event.clientY,
      offsetX: this.scrollView?.offsetX ?? 0,
      time: Date.now()
    };
    this.updateCanvasCursor(event.clientY, true);
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.canvas) return;
    const rect: DOMRect = this.canvas.getBoundingClientRect();
    const x: number = (event.clientX - rect.left) / Math.max(1, rect.width) * this.canvasWidth;
    this.canvas.title = formatTimelineTime(new Date(this.xToTime(x)));
    this.updateCanvasCursor(event.clientY, this.pointerStart !== null);
  }

  private onPointerUp = (event: PointerEvent): void => {
    this.updateCanvasCursor(event.clientY, false);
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

  private getAudioUrl(recording: Recording): string {
    const applicationRoot: string = new URL(".", document.baseURI).href;

    if (recording.audioUrl && recording.audioUrl.length > 0) {
      const normalized: string = recording.audioUrl.startsWith("/")
        ? recording.audioUrl.substring(1)
        : recording.audioUrl;
      return new URL(this.repeaterEntry.basePath + normalized, applicationRoot).href;
    }

    return buildRepeaterEndpointUrl(applicationRoot, this.repeaterEntry, "recordings", { id: recording.id });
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

    const url: string = this.getAudioUrl(recording);
    void this.audioService.playRecording(url, position.offsetSeconds).catch((): void => {
      if (this.currentRecording?.id === recording.id) this.onPlaybackFailed();
    });
    this.scheduleHistoryState();
  }

  private onAudioPlaybackError = (): void => {
    if (!this.audioService) return;
    if (!this.audioService.getAudioElement().error) return;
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
    if (this.parrotActivated) this.deactivateParrot();
    if (this.playState === "stopped") {
      const atEnd: boolean = this.cursorTime === null ||
        Math.abs(this.cursorTime - this.windowEnd) < 1000;
      this.setCursorTime(atEnd ? this.windowStart : this.windowEnd);
      this.centerCursor(0);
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
    this.scheduleHistoryState();
  }
}

customElements.define("repeater-timeline-plugin", RepeaterTimelinePlugin);
