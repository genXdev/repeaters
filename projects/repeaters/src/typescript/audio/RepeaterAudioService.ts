import type { RepeaterConfigEntry } from "../shared/RepeaterModels.js";
import { getApplicationRoot } from "../shared/RepeaterApplicationRoot.js";
import { buildRepeaterEndpointUrl } from "../shared/RepeaterUrlBuilder.js";
import { prepareRepeaterAudioLevelMeter, registerRepeaterAudioElement } from "./RepeaterAudioLevelMeter.js";
import { setRepeaterClientEndpointOffline } from "../core/RepeaterEndpointStatus.js";

export type AudioStateListener = (state: string) => void;

interface FlvJsMediaDataSource {
  type: "flv";
  url: string;
  isLive: boolean;
}

interface FlvJsConfig {
  enableStashBuffer: boolean;
  autoCleanupSourceBuffer: boolean;
}

interface FlvJsPlayer {
  attachMediaElement(element: HTMLMediaElement): void;
  load(): void;
  play(): Promise<void> | void;
  pause(): void;
  unload(): void;
  detachMediaElement(): void;
  destroy(): void;
}

interface FlvJsFactory {
  createPlayer(mediaDataSource: FlvJsMediaDataSource, config: FlvJsConfig): FlvJsPlayer;
}

interface WindowWithFlvJs extends Window {
  flvjs?: FlvJsFactory;
}

export class RepeaterAudioService {

  private readonly audio: HTMLAudioElement = new Audio();
  private peerConnection: RTCPeerConnection | null = null;
  private abortController: AbortController | null = null;
  private flvPlayer: FlvJsPlayer | null = null;

  constructor(private readonly entry: RepeaterConfigEntry) {
    this.audio.preload = "none";
    registerRepeaterAudioElement(this.audio);
  }

  public getAudioElement(): HTMLAudioElement {
    return this.audio;
  }

  public async startLive(onState: AudioStateListener): Promise<void> {
    this.stop();
    prepareRepeaterAudioLevelMeter();

    try {
      onState("Connecting live audio");
      await this.startWhep(onState);
    } catch (whepError) {
      const flvFactory: FlvJsFactory | undefined = (window as WindowWithFlvJs).flvjs;

      if (typeof flvFactory?.createPlayer === "function") {
        try {
          onState("Connecting HTTP-FLV fallback");
          this.startFlv(flvFactory, onState);
          return;
        } catch (flvError) {
          setRepeaterClientEndpointOffline(this.entry.id, "flv", true);
          onState("Live audio unavailable");
          throw flvError;
        }
      }

      onState("Live audio unavailable");
      throw whepError;
    }
  }

  private mediaWaitResolve: (() => void) | null = null;
  private playRequestId: number = 0;

  public async loadRecording(url: string, offsetSeconds: number = 0): Promise<void> {
    this.stop();
    prepareRepeaterAudioLevelMeter();
    const requestId: number = this.playRequestId;

    this.audio.src = url;
    this.audio.preload = "auto";

    if (offsetSeconds > 0) {
      if (this.audio.readyState < 1) {
        await this.waitForMediaEvent("loadedmetadata", 2500);
        if (requestId !== this.playRequestId) return;
      }

      if (this.audio.readyState < 3) {
        await this.waitForMediaEvent("canplay", 2500);
        if (requestId !== this.playRequestId) return;
      }

      try {
        this.audio.currentTime = offsetSeconds;
      } catch (error) {
        // seek may fail before the stream is ready
      }
      await this.waitForMediaEvent("seeked", 1200);
      if (requestId !== this.playRequestId) return;
      if (Math.abs(this.audio.currentTime - offsetSeconds) > 1.0) {
        try {
          this.audio.currentTime = offsetSeconds;
        } catch (error) {
          // keep the closest seek position
        }
      }
    }
  }

  public async playRecording(url: string, offsetSeconds: number = 0): Promise<void> {
    await this.loadRecording(url, offsetSeconds);
    await this.audio.play();
  }

  private waitForMediaEvent(eventName: string, timeoutMilliseconds: number): Promise<void> {
    return new Promise<void>((resolve): void => {
      let settled: boolean = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        this.audio.removeEventListener(eventName, finish);
        clearTimeout(timeoutHandle);
        if (this.mediaWaitResolve === finish) this.mediaWaitResolve = null;
        resolve();
      };
      const timeoutHandle: ReturnType<typeof setTimeout> = setTimeout(finish, timeoutMilliseconds);
      this.mediaWaitResolve = finish;
      this.audio.addEventListener(eventName, finish, { once: true });
    });
  }

  public stop(): void {
    this.playRequestId++;
    if (this.mediaWaitResolve) {
      const resolveWait = this.mediaWaitResolve;
      this.mediaWaitResolve = null;
      resolveWait();
    }

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    if (this.flvPlayer) {
      try {
        this.flvPlayer.pause();
        this.flvPlayer.unload();
        this.flvPlayer.detachMediaElement();
        this.flvPlayer.destroy();
      } catch (error) {
        // ignore teardown errors
      }
      this.flvPlayer = null;
    }

    if (this.peerConnection) {
      this.closePeerConnection(this.peerConnection);
    }

    try {
      this.audio.pause();
      this.audio.srcObject = null;
      this.audio.removeAttribute("src");
      this.audio.load();
    } catch (error) {
      // ignore teardown errors
    }
  }

  private async startWhep(onState: AudioStateListener): Promise<void> {
    if (typeof RTCPeerConnection === "undefined") {
      throw new Error("WebRTC is not supported by this browser");
    }

    const peerConnection = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require"
    });

    this.peerConnection = peerConnection;
    peerConnection.addTransceiver("audio", { direction: "recvonly" });
    peerConnection.ontrack = (event: RTCTrackEvent): void => {
      const stream: MediaStream | undefined = event.streams[0];

      if (stream) {
        this.audio.srcObject = stream;
        void this.audio.play().catch((): void => undefined);
        setRepeaterClientEndpointOffline(this.entry.id, "whep", false);
        onState("Connected (WebRTC)");
      }
    };
    peerConnection.oniceconnectionstatechange = (): void => {
      if (this.peerConnection !== peerConnection) return;

      if (peerConnection.iceConnectionState === "failed" || peerConnection.iceConnectionState === "disconnected") {
        setRepeaterClientEndpointOffline(this.entry.id, "whep", true);
        onState("Live audio disconnected");
      } else if (peerConnection.iceConnectionState === "connected" ||
          peerConnection.iceConnectionState === "completed") {
        setRepeaterClientEndpointOffline(this.entry.id, "whep", false);
      }
    };

    const offer: RTCSessionDescriptionInit = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);

    const abortController = new AbortController();
    this.abortController = abortController;
    const whepUrl: string = buildRepeaterEndpointUrl(getApplicationRoot(), this.entry, "whep");
    let response: Response;
    try {
      response = await fetch(whepUrl, {
        method: "POST",
        headers: { "Content-Type": "application/sdp" },
        body: offer.sdp ?? "",
        signal: abortController.signal
      });
    } catch (error) {
      this.closePeerConnection(peerConnection);
      if (!abortController.signal.aborted) {
        setRepeaterClientEndpointOffline(this.entry.id, "whep", true);
      }
      throw error;
    }

    if (!response.ok) {
      this.closePeerConnection(peerConnection);
      setRepeaterClientEndpointOffline(this.entry.id, "whep", true);
      throw new Error("WHEP request failed (" + response.status + ")");
    }

    try {
      const answerSdp: string = await response.text();
      await peerConnection.setRemoteDescription({ type: "answer", sdp: answerSdp });
      setRepeaterClientEndpointOffline(this.entry.id, "whep", false);
    } catch (error) {
      this.closePeerConnection(peerConnection);
      setRepeaterClientEndpointOffline(this.entry.id, "whep", true);
      throw error;
    }
  }

  private closePeerConnection(peerConnection: RTCPeerConnection): void {
    try {
      peerConnection.close();
    } catch (error) {
      // ignore teardown errors
    }

    if (this.peerConnection === peerConnection) {
      this.peerConnection = null;
    }
  }

  private startFlv(flvFactory: FlvJsFactory, onState: AudioStateListener): void {
    const flvUrl: string = buildRepeaterEndpointUrl(getApplicationRoot(), this.entry, "flv");
    const player: FlvJsPlayer = flvFactory.createPlayer({
      type: "flv",
      url: flvUrl,
      isLive: true
    }, {
      enableStashBuffer: false,
      autoCleanupSourceBuffer: true
    });

    this.flvPlayer = player;
    player.attachMediaElement(this.audio);
    player.load();
    void Promise.resolve(player.play()).then((): void => {
      setRepeaterClientEndpointOffline(this.entry.id, "flv", false);
      onState("Connected (HTTP-FLV)");
    }).catch((error?: { name?: string }): void => {
      if (error?.name !== "NotAllowedError") {
        setRepeaterClientEndpointOffline(this.entry.id, "flv", true);
      }
      onState("HTTP-FLV playback blocked");
    });
  }
}
