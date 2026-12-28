export interface MeasuredAudioLevel {
  avg: number;
  peak: number;
  top: number;
}

export type MeasuredAudioLevelListener = (level: MeasuredAudioLevel | null) => void;

interface MeterElementEntry {
  element: HTMLAudioElement;
  context: AudioContext | null;
  analyser: AnalyserNode | null;
  buffer: Float32Array<ArrayBuffer> | null;
  mediaElementSource: MediaElementAudioSourceNode | null;
  streamSource: MediaStreamAudioSourceNode | null;
  stream: MediaStream | null;
  peaks: Array<{ at: number; value: number }>;
  lastPlayed: number;
  seekingHandler: () => void;
}

class RepeaterAudioLevelMeter {

  private readonly entries: Map<HTMLAudioElement, MeterElementEntry> = new Map<HTMLAudioElement, MeterElementEntry>();
  private readonly listeners: Set<MeasuredAudioLevelListener> = new Set<MeasuredAudioLevelListener>();
  private intervalHandle: number = 0;
  private playCounter: number = 0;
  private lastEmittedNull: boolean = true;

  public registerAudioElement(element: HTMLAudioElement): void {
    if (this.entries.has(element)) return;

    const entry: MeterElementEntry = {
      element: element,
      context: null,
      analyser: null,
      buffer: null,
      mediaElementSource: null,
      streamSource: null,
      stream: null,
      peaks: [],
      lastPlayed: 0,
      seekingHandler: (): void => {
        entry.peaks = [];
      }
    };

    element.addEventListener("play", (): void => {
      entry.lastPlayed = ++this.playCounter;
    });
    element.addEventListener("playing", (): void => {
      if (entry.streamSource) {
        entry.streamSource.disconnect();
        entry.streamSource = null;
      }
      entry.stream = null;
      if (this.ensureAnalyser(entry) && entry.context) {
        void entry.context.resume().catch((): void => undefined);
      }
    });
    element.addEventListener("seeking", entry.seekingHandler);
    this.entries.set(element, entry);
  }

  public prepare(): void {
    for (const entry of this.entries.values()) {
      const context: AudioContext | null = this.ensureContext(entry);
      if (context && context.state === "suspended") {
        void context.resume().catch((): void => undefined);
      }
    }
  }

  public subscribe(listener: MeasuredAudioLevelListener): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();

    return (): void => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size === 0) this.stop();
    };
  }

  private start(): void {
    if (this.intervalHandle !== 0) return;
    this.intervalHandle = window.setInterval((): void => this.tick(), 50);
  }

  private stop(): void {
    if (this.intervalHandle !== 0) {
      window.clearInterval(this.intervalHandle);
      this.intervalHandle = 0;
    }
  }

  private tick(): void {
    const active: MeterElementEntry | null = this.findActiveEntry();

    if (!active) {
      if (!this.lastEmittedNull) {
        this.lastEmittedNull = true;
        for (const listener of Array.from(this.listeners)) listener(null);
      }
      return;
    }

    const level: MeasuredAudioLevel | null = this.readLevel(active);
    if (!level) return;

    this.lastEmittedNull = false;
    for (const listener of Array.from(this.listeners)) listener(level);
  }

  private findActiveEntry(): MeterElementEntry | null {
    let selected: MeterElementEntry | null = null;

    for (const entry of this.entries.values()) {
      const element: HTMLAudioElement = entry.element;
      const hasStream: boolean = element.srcObject instanceof MediaStream;
      if (element.paused || element.ended) continue;
      if (!hasStream && element.readyState < 2) continue;
      if (!element.currentSrc && !element.srcObject) continue;

      if (hasStream) {
        const tracks: MediaStreamTrack[] = (element.srcObject as MediaStream).getAudioTracks();
        if (tracks.length === 0 || tracks.every((track: MediaStreamTrack): boolean => track.readyState !== "live")) {
          continue;
        }
      }

      if (selected === null || entry.lastPlayed > selected.lastPlayed) {
        selected = entry;
      }
    }

    return selected;
  }

  private readLevel(entry: MeterElementEntry): MeasuredAudioLevel | null {
    if (!this.ensureAnalyser(entry)) return null;

    const context: AudioContext = entry.context as AudioContext;
    const analyser: AnalyserNode = entry.analyser as AnalyserNode;
    const buffer: Float32Array<ArrayBuffer> = entry.buffer as Float32Array<ArrayBuffer>;

    if (context.state === "suspended") {
      void context.resume().catch((): void => undefined);
      return null;
    }

    analyser.getFloatTimeDomainData(buffer);

    let sum: number = 0;
    let peak: number = 0;
    for (let i = 0; i < buffer.length; i++) {
      const value: number = Math.min(1, Math.abs(buffer[i]));
      sum += value;
      if (value > peak) peak = value;
    }

    const avg: number = Math.round((buffer.length > 0 ? sum / buffer.length : 0) * 32767);
    const peakValue: number = Math.round(peak * 32767);
    const now: number = performance.now();
    entry.peaks = entry.peaks.filter((item: { at: number; value: number }): boolean => now - item.at < 1000);
    entry.peaks.push({ at: now, value: peakValue });
    const top: number = entry.peaks.reduce((highest: number, item: { value: number }): number =>
      Math.max(highest, item.value), peakValue);

    return { avg: avg, peak: peakValue, top: top };
  }

  private ensureContext(entry: MeterElementEntry): AudioContext | null {
    const windowWithWebkit: Window & { webkitAudioContext?: typeof AudioContext } = window;
    const AudioContextConstructor: typeof AudioContext | undefined =
      window.AudioContext ?? windowWithWebkit.webkitAudioContext;
    if (!AudioContextConstructor) return null;

    if (!entry.context) {
      try {
        entry.context = new AudioContextConstructor();
      } catch (error) {
        return null;
      }
    }

    return entry.context;
  }

  private ensureAnalyser(entry: MeterElementEntry): boolean {
    const context: AudioContext | null = this.ensureContext(entry);
    if (!context) return false;

    let analyser: AnalyserNode | null = entry.analyser;
    if (!analyser) {
      try {
        analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0;
        entry.analyser = analyser;
        entry.buffer = new Float32Array(analyser.fftSize);
      } catch (error) {
        return false;
      }
    }

    const element: HTMLAudioElement = entry.element;
    const stream: MediaStream | null = element.srcObject instanceof MediaStream ? element.srcObject : null;

    if (stream) {
      if (entry.mediaElementSource) {
        entry.stream = stream;
        return true;
      }

      if (entry.stream !== stream || !entry.streamSource) {
        try {
          entry.streamSource?.disconnect();
          entry.streamSource = context.createMediaStreamSource(stream);
          entry.streamSource.connect(analyser);
          entry.stream = stream;
        } catch (error) {
          return false;
        }
      }
      return true;
    }

    if (!entry.mediaElementSource) {
      try {
        entry.mediaElementSource = context.createMediaElementSource(element);
        entry.mediaElementSource.connect(analyser);
        analyser.connect(context.destination);
      } catch (error) {
        return false;
      }
    }

    return true;
  }
}

const meterInstance: RepeaterAudioLevelMeter = new RepeaterAudioLevelMeter();

export function registerRepeaterAudioElement(element: HTMLAudioElement): void {
  meterInstance.registerAudioElement(element);
}

export function prepareRepeaterAudioLevelMeter(): void {
  meterInstance.prepare();
}

export function subscribeRepeaterAudioLevels(listener: MeasuredAudioLevelListener): () => void {
  return meterInstance.subscribe(listener);
}
