import type { Recording, RecordingSegment } from "../../shared/RepeaterModels.js";
import { getRepeaterTheme, getRepeaterThemeColor } from "../../theming/RepeaterTheme.js";
import { isRepeaterMobilePlatform } from "../../shared/RepeaterPlatform.js";
import { HourMilliseconds, recordingStartMs, waveformAudioToWall } from "./RepeaterTimelineTime.js";
import { clamp } from "../../shared/RepeaterMath.js";

const WaveformGridMilliseconds: number = 5 * 60 * 1000;
const WaveformViewBoxHeight: number = 120;
const WaveformBaselineY: number = 60;
const WaveformPeakHalfHeight: number = 48;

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

export class RepeaterTimelineWaveformRenderer {

  public static calculateWidth(viewWidth: number, windowStart: number, windowEnd: number): number {
    const span: number = Math.max(1, windowEnd - windowStart);
    const hours: number = Math.max(1, Math.round(span / HourMilliseconds));
    return Math.max(1600, Math.round(viewWidth * hours));
  }

  public render(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    windowStart: number,
    windowEnd: number,
    recordings: Recording[]
  ): boolean {
    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (!context) return false;

    const span: number = Math.max(1, windowEnd - windowStart);
    this.drawWaveform(context, width, height, span, windowStart, windowEnd, recordings);
    return true;
  }

  private drawWaveform(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    span: number,
    windowStart: number,
    windowEnd: number,
    recordings: Recording[]
  ): void {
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
    for (let time = Math.ceil(windowStart / WaveformGridMilliseconds) * WaveformGridMilliseconds;
      time < windowEnd;
      time += WaveformGridMilliseconds) {
      const x: number = Math.round(((time - windowStart) / 1000) * scale.pixelsPerSecond) + 0.5;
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

    for (const recording of recordings) {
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
          const x: number = ((start - windowStart) / 1000) * scale.pixelsPerSecond;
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
          const x: number = ((segmentStart - windowStart) / 1000) * scale.pixelsPerSecond;
          const segmentWidth: number = ((segmentEnd - segmentStart) / 1000) * scale.pixelsPerSecond;
          context.fillStyle = color;
          context.globalAlpha = 0.15;
          context.fillRect(x, bandTop, segmentWidth, bandHeight);
        }
      }
    }

    this.drawWaveformPeaks(
      context, scale, segmentColors, recordingColors, receiverLight, isDefaultTheme,
      windowStart, recordings);
    this.drawHourLabels(context, height, scale.pixelsPerSecond, windowStart, windowEnd);
    context.restore();
  }

  private drawHourLabels(
    context: CanvasRenderingContext2D,
    height: number,
    pixelsPerSecond: number,
    windowStart: number,
    windowEnd: number
  ): void {
    if (!isRepeaterMobilePlatform()) return;

    const fontSize: number = Math.max(10, Math.round(height / 9));
    context.font = Math.round(fontSize * 0.85) + "px Verdana";
    context.fillStyle = getRepeaterThemeColor("--repeater-color-audio-levels-text", "#f5f5f5");
    context.textAlign = "center";
    context.textBaseline = "bottom";
    context.globalAlpha = 1;
    const y: number = height - Math.max(1, Math.round(height * 0.03));
    for (let time = Math.ceil(windowStart / HourMilliseconds) * HourMilliseconds;
      time < windowEnd;
      time += HourMilliseconds) {
      const x: number = ((time - windowStart) / 1000) * pixelsPerSecond;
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
    isDefaultTheme: boolean,
    windowStart: number,
    recordings: Recording[]
  ): void {
    const batches: Map<string, WaveformPeakLine[]> = new Map<string, WaveformPeakLine[]>();

    for (const recording of recordings) {
      const peaks: number[] = recording.peaks ?? [];
      if (peaks.length === 0) continue;

      const duration: number = recording.duration ?? 0;
      const segments = recording.segments ?? [];

      for (let i = 0; i < peaks.length; i++) {
        const audioOffset: number = i + clamp(duration - i, 0, 1) / 2;
        const segment = segments.find((candidate): boolean =>
          audioOffset >= candidate.offset && audioOffset < candidate.offset + candidate.duration);
        const color: string = isDefaultTheme
          ? (segment?.source === "echolink" ? "#ab47bc" : "#42a5f5")
          : (segment
            ? segmentColors.get(segment) ?? fallbackColor
            : recordingColors.get(recording) ?? fallbackColor);

        const wallMs: number = waveformAudioToWall(recording, audioOffset);
        if (!Number.isFinite(wallMs)) continue;

        const x: number = ((wallMs - windowStart) / 1000) * scale.pixelsPerSecond;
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
}
