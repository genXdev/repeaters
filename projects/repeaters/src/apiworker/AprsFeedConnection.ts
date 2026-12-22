import { SseStream } from "./SseStream.js";

export interface AprsFeedConnectionCallbacks {
  onEvent(topic: string, payload: any, timestamp: number): void;
  onConnectionChanged?(connected: boolean): void;
}

export class AprsFeedConnection {

  private readonly stream: SseStream;

  constructor(
    eventsUrl: string,
    private readonly callbacks: AprsFeedConnectionCallbacks
  ) {
    this.stream = new SseStream(eventsUrl, {
      onMessage: (data: string): void => this.onMessage(data),
      onConnectionChanged: (connected: boolean): void => this.callbacks.onConnectionChanged?.(connected)
    });
  }

  public start(): void {
    this.stream.start();
  }

  public stop(): void {
    this.stream.stop();
  }

  private onMessage(data: string): void {
    let payload: any;

    try {
      payload = JSON.parse(data);
    } catch (error) {
      return;
    }

    if (!payload || typeof payload.event !== "string") return;
    this.callbacks.onEvent(payload.event, payload, Date.now());
  }
}
