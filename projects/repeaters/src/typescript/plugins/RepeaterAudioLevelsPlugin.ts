import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import type { AudioLevelEvent, TelemetryState } from "../shared/RepeaterModels.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import type { RepeaterFeedId } from "../shared/RepeaterWorkerProtocol.js";
import { RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import { subscribeRepeaterAudioLevels } from "../RepeaterAudioLevelMeter.js";
import type { MeasuredAudioLevel } from "../RepeaterAudioLevelMeter.js";
import {
  isRepeaterAudioStreamEnabled,
  RepeaterAudioStreamChangedEventName
} from "../RepeaterAudioStream.js";
import { setRepeaterAudioLevelOffline } from "../RepeaterEndpointStatus.js";
import { getRepeaterThemeColor, RepeaterThemeEventName } from "../RepeaterTheme.js";

const audioLevelsStyles: string = `
:host {
    box-sizing: border-box;
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3em;
    z-index: 4700;
    display: block;
    background-color: var(--repeater-color-audio-levels-bg);
}

:host(.audio-side) {
    left: auto;
    width: var(--repeater-audio-levels-side-width, clamp(15em, 28vw, 22em));
    height: 5em;
    border-left: 1px solid var(--repeater-color-timeline-panel-border);
}

canvas {
    position: relative;
    width: 100%;
    height: 100%;
    display: block;
}
`;

const maxValue: number = 32767;
const AudioLevelOfflineConfirmationMilliseconds: number = 8000;

const zeroLevel: AudioLevelEvent = {
  event: "Audio:level",
  avg: 0,
  peak: 0,
  top: 0
};

export class RepeaterAudioLevelsPlugin extends RepeaterMapPluginComponentBase {

  protected get subscribedTopics(): string[] {
    return ["Audio:level"];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    return ["live"];
  }

  protected static get ownStyles(): ReadonlyArray<string> {
    return [audioLevelsStyles];
  }

  private canvas: HTMLCanvasElement | null = null;
  private levelTop: number = 0;
  private levelAvg: number = 0;
  private levelPeak: number = 0;
  private historyRms: number[] = [];
  private historyPeak: number[] = [];
  private animationFrame: number = 0;
  private meterUnsubscribe: (() => void) | null = null;
  private meterActive: boolean = false;
  private historical: boolean = false;
  private lastLiveLevel: AudioLevelEvent | null = null;
  private lastHistoricalLevel: AudioLevelEvent | null = null;
  private lastLiveLevelAt: number | null = null;
  private audioLevelStatusTimer: number = 0;
  private audioLevelOffline: boolean = false;
  private resizeObserver: ResizeObserver | null = null;
  private resizeHandler: (() => void) | null = null;
  private resizeFrame: number = 0;

  protected render(): void {
    if (this.canvas) return;
    const canvas: HTMLCanvasElement = h("canvas", null) as HTMLCanvasElement;
    this.canvas = canvas;
    this.Shadow.replaceChildren(canvas);
    this.draw();
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.meterUnsubscribe = subscribeRepeaterAudioLevels(this.onMeasuredLevel);
    this.onWindow(RepeaterHistoryStateEventName, this.onHistoryState);
    this.onWindow(RepeaterThemeEventName, this.onThemeChanged);
    this.onWindow(RepeaterAudioStreamChangedEventName, this.onAudioStreamChanged);
    this.scheduleAudioLevelStatusCheck();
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
  }

  protected onPluginDetached(): void {
    this.meterUnsubscribe?.();
    this.meterUnsubscribe = null;
    this.clearAudioLevelStatusTimer();
    this.setAudioLevelOffline(false);
    this.historical = false;
    this.meterActive = false;
    this.lastHistoricalLevel = null;
    this.lastLiveLevelAt = null;
    this.resizeHandler = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.resizeFrame) {
      cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = 0;
    }

    if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = 0;
  }

  private onThemeChanged = (): void => {
    this.draw();
  };

  private onAudioStreamChanged = (): void => {
    this.scheduleAudioLevelStatusCheck();
  };

  private onMeasuredLevel = (level: MeasuredAudioLevel | null): void => {
    if (level) {
      this.meterActive = true;
      this.applyLevel(level);
      this.scheduleAudioLevelStatusCheck();
      return;
    }

    if (!this.meterActive) return;
    this.meterActive = false;
    this.applyFallbackLevel();
    this.scheduleAudioLevelStatusCheck();
  };

  private onHistoryState = (event: Event): void => {
    const detail: RepeaterHistoryStateDetail = (event as CustomEvent<RepeaterHistoryStateDetail>).detail;
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    this.historical = detail.active;
    if (detail.active) {
      const state: TelemetryState | null = detail.state;
      const audioEvent: AudioLevelEvent | undefined = state?.available
        ? state.events["Audio:level"] as AudioLevelEvent | undefined
        : undefined;
      this.lastHistoricalLevel = audioEvent ?? null;
    } else {
      this.lastHistoricalLevel = null;
    }

    if (!this.meterActive) this.applyFallbackLevel();
    this.scheduleAudioLevelStatusCheck();
  };

  private applyFallbackLevel(): void {
    const fallback: AudioLevelEvent | null = this.historical
      ? this.lastHistoricalLevel
      : this.lastLiveLevel;
    this.applyLevel(fallback ?? zeroLevel);
  }

  protected onAudioLevel(repeaterId: string, payload: AudioLevelEvent): void {
    this.lastLiveLevel = payload;
    this.lastLiveLevelAt = Date.now();
    this.scheduleAudioLevelStatusCheck();
    if (!this.historical && !this.meterActive) {
      this.applyLevel(payload);
    }
  }

  private shouldCheckAudioLevelStatus(): boolean {
    return this.isPluginAttached &&
      this.repeaterId !== null &&
      !this.historical &&
      !this.meterActive &&
      !isRepeaterAudioStreamEnabled();
  }

  private scheduleAudioLevelStatusCheck(): void {
    this.clearAudioLevelStatusTimer();
    if (!this.shouldCheckAudioLevelStatus()) {
      this.setAudioLevelOffline(false);
      return;
    }

    const now: number = Date.now();
    const elapsed: number = this.lastLiveLevelAt === null
      ? 0
      : Math.max(0, now - this.lastLiveLevelAt);
    const delay: number = Math.max(0, AudioLevelOfflineConfirmationMilliseconds - elapsed);
    this.audioLevelStatusTimer = window.setTimeout((): void => {
      this.audioLevelStatusTimer = 0;
      this.checkAudioLevelStatus();
    }, delay);
  }

  private checkAudioLevelStatus(): void {
    if (!this.shouldCheckAudioLevelStatus()) {
      this.setAudioLevelOffline(false);
      return;
    }

    if (this.lastLiveLevelAt !== null &&
        Date.now() - this.lastLiveLevelAt < AudioLevelOfflineConfirmationMilliseconds) {
      this.scheduleAudioLevelStatusCheck();
      return;
    }

    this.setAudioLevelOffline(true);
  }

  private setAudioLevelOffline(offline: boolean): void {
    if (this.audioLevelOffline === offline) return;

    this.audioLevelOffline = offline;
    const repeaterId: string | null = this.repeaterId;
    if (repeaterId !== null && repeaterId.length > 0) {
      setRepeaterAudioLevelOffline(repeaterId, offline);
    }
  }

  private clearAudioLevelStatusTimer(): void {
    if (this.audioLevelStatusTimer) {
      window.clearTimeout(this.audioLevelStatusTimer);
      this.audioLevelStatusTimer = 0;
    }
  }

  private applyLevel(level: Pick<AudioLevelEvent, "avg" | "peak" | "top">): void {
    this.levelTop = Math.min(maxValue, Math.max(0, Number(level.top ?? 0)));
    this.levelAvg = Math.min(maxValue, Math.max(0, Number(level.avg ?? 0)));
    this.levelPeak = Math.min(maxValue, Math.max(0, Number(level.peak ?? 0)));
    this.historyRms.push(this.levelAvg);
    this.historyPeak.push(this.levelPeak);
    while (this.historyRms.length > 160) {
      this.historyRms.shift();
      this.historyPeak.shift();
    }
    if (!this.animationFrame) {
      this.animationFrame = requestAnimationFrame((): void => {
        this.animationFrame = 0;
        this.draw();
      });
    }
  }

  private draw(): void {
    const canvas: HTMLCanvasElement | null = this.canvas;
    if (!canvas) return;

    const width: number = Math.max(160, Math.round(canvas.clientWidth || 800));
    const height: number = Math.max(24, Math.round(canvas.clientHeight || 80));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (!context) return;

    const textColor: string = getRepeaterThemeColor("--repeater-color-audio-levels-text", "#ffffff");
    const trackColor: string = getRepeaterThemeColor("--repeater-color-audio-levels-track", "rgba(255,255,255,0.12)");
    const borderColor: string = getRepeaterThemeColor("--repeater-color-audio-levels-border", "rgba(196,214,233,0.55)");

    context.clearRect(0, 0, width, height);
    context.fillStyle = getRepeaterThemeColor("--repeater-color-audio-levels-bg", "rgb(15,55,95)");
    context.fillRect(0, 0, width, height);

    const fontSize: number = Math.max(10, Math.round(height / 9));
    const barHeight: number = Math.max(8, Math.round(height * 0.15));
    const avgY: number = Math.round(height * 0.24);
    const peakY: number = Math.round(height * 0.53);
    const scaleY: number = Math.round(height - fontSize * 1.05);
    const edgePadding: number = Math.max(2, Math.round(fontSize * 0.2));
    const labelGap: number = Math.max(2, Math.round(fontSize * 0.35));
    const hostFontSize: number = parseFloat(getComputedStyle(this).fontSize);
    const outerPadding: number = edgePadding +
      Math.round(Number.isFinite(hostFontSize) && hostFontSize > 0 ? hostFontSize : 16);

    context.font = Math.round(fontSize * 0.85) + "px Verdana";
    const labelWidth: number = Math.ceil(Math.max(
      context.measureText("rms").width,
      context.measureText("peak").width));
    const valueWidth: number = Math.ceil(Math.max(
      context.measureText("-60.0 dBFS").width,
      context.measureText("−∞ dBFS").width));
    const labelRight: number = outerPadding + labelWidth;
    const barLeft: number = labelRight + labelGap;
    const valueRight: number = width - outerPadding;
    const barRight: number = Math.max(barLeft + 40, valueRight - valueWidth - labelGap);
    const barWidth: number = barRight - barLeft;

    context.textBaseline = "middle";
    context.textAlign = "right";
    context.fillStyle = textColor;
    context.fillText("rms", labelRight, avgY + barHeight / 2);
    context.fillText("peak", labelRight, peakY + barHeight / 2);

    const drawBar = (y: number, value: number, showHold: boolean): void => {
      const normalized: number = Math.max(0, Math.min(1, value / maxValue));
      const db: number = normalized > 0 ? 20 * Math.log10(normalized) : -Infinity;
      const percent: number = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      const fillColor: string = AudioLevelsPluginDbColor(db);

      context.fillStyle = trackColor;
      context.fillRect(barLeft, y, barWidth, barHeight);
      context.strokeStyle = borderColor;
      context.lineWidth = 1;
      context.strokeRect(barLeft + 0.5, y + 0.5, barWidth - 1, barHeight - 1);

      const fillWidth: number = Math.round((barWidth * percent) / 100);
      if (fillWidth > 0) {
        context.fillStyle = fillColor;
        context.fillRect(barLeft, y, fillWidth, barHeight);
      }

      if (showHold && this.levelTop > 0) {
        const holdX: number = barLeft + Math.round((barWidth * AudioLevelsPluginDbPercent(this.levelTop)) / 100);
        context.strokeStyle = textColor;
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(holdX, y - 2);
        context.lineTo(holdX, y + barHeight + 2);
        context.stroke();
      }

      context.textAlign = "right";
      context.fillStyle = textColor;
      const valueText: string = normalized > 0 ? db.toFixed(1) + " dBFS" : "−∞ dBFS";
      context.fillText(valueText, valueRight, y + barHeight / 2);
    };

    drawBar(avgY, this.levelAvg, false);
    drawBar(peakY, this.levelPeak, true);

    context.font = Math.round(fontSize * 0.75) + "px Verdana";
    context.fillStyle = getRepeaterThemeColor("--repeater-color-audio-levels-scale", "#C4D6E9");
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const tick of [-60, -48, -36, -24, -12, 0]) {
      const x: number = barLeft + Math.round(((tick + 60) / 60) * barWidth);
      context.beginPath();
      context.strokeStyle = getRepeaterThemeColor("--repeater-color-audio-levels-tick", "rgba(196,214,233,0.7)");
      context.lineWidth = 1;
      context.moveTo(x, peakY + barHeight + 2);
      context.lineTo(x, peakY + barHeight + Math.round(fontSize * 0.35));
      context.stroke();
      context.fillText(String(tick), x, scaleY);
    }
  }
}

function AudioLevelsPluginDbPercent(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const normalized: number = Math.max(0, Math.min(1, value / maxValue));
  const db: number = normalized > 0 ? 20 * Math.log10(normalized) : -Infinity;
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

function AudioLevelsPluginDbColor(db: number): string {
  if (db >= -1) return "#b00020";
  if (db >= -6) return "#fb8c00";
  return "#2e7d32";
}

customElements.define("repeater-audiolevels-plugin", RepeaterAudioLevelsPlugin);
