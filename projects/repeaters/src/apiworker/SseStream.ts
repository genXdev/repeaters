export interface SseStreamCallbacks {
  onMessage(data: string): void;
  onConnectionChanged?(connected: boolean): void;
}

const RetryDelayMilliseconds: number = 3000;
const MaximumRetryDelayMilliseconds: number = 30000;

export class SseStream {

  private eventSource: EventSource | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelayMilliseconds: number = RetryDelayMilliseconds;

  constructor(
    private readonly url: string,
    private readonly callbacks: SseStreamCallbacks
  ) {
  }

  public start(): void {
    if (this.eventSource !== null || this.retryTimer !== null) return;
    this.connect();
  }

  public stop(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const eventSource: EventSource | null = this.eventSource;
    if (eventSource === null) return;

    this.eventSource = null;
    eventSource.onopen = null;
    eventSource.onmessage = null;
    eventSource.onerror = null;
    eventSource.close();
  }

  private connect(): void {
    const eventSource: EventSource = new EventSource(this.url);
    this.eventSource = eventSource;

    eventSource.onopen = (): void => {
      if (this.eventSource !== eventSource) return;
      this.retryDelayMilliseconds = RetryDelayMilliseconds;
      this.callbacks.onConnectionChanged?.(true);
    };

    eventSource.onmessage = (event: MessageEvent): void => {
      if (this.eventSource !== eventSource) return;
      this.callbacks.onMessage(event.data as string);
    };

    eventSource.onerror = (): void => {
      if (this.eventSource !== eventSource) return;
      this.callbacks.onConnectionChanged?.(false);

      // EventSource retries network errors itself, but stops after HTTP error responses.
      if (eventSource.readyState === EventSource.CLOSED) {
        this.eventSource = null;
        eventSource.onopen = null;
        eventSource.onmessage = null;
        eventSource.onerror = null;
        eventSource.close();
        this.scheduleRetry();
      }
    };
  }

  private scheduleRetry(): void {
    const delayMilliseconds: number = this.retryDelayMilliseconds;
    this.retryDelayMilliseconds = Math.min(this.retryDelayMilliseconds * 2, MaximumRetryDelayMilliseconds);
    this.retryTimer = setTimeout((): void => {
      this.retryTimer = null;
      this.connect();
    }, delayMilliseconds);
  }
}
