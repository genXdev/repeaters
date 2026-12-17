export interface SseStreamCallbacks {
  onMessage(data: string): void;
  onConnectionChanged?(connected: boolean): void;
}

const ReconnectDelayMilliseconds: number = 3000;

export class SseStream {

  private abortController: AbortController | null = null;
  private stopped: boolean = true;
  private lastEventId: string | null = null;

  constructor(
    private readonly url: string,
    private readonly callbacks: SseStreamCallbacks
  ) {
  }

  public start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connectLoop();
  }

  public stop(): void {
    this.stopped = true;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private async connectLoop(): Promise<void> {
    while (!this.stopped) {
      const abortController = new AbortController();
      this.abortController = abortController;

      try {
        const headers: Record<string, string> = { Accept: "text/event-stream" };
        if (this.lastEventId !== null) {
          headers["Last-Event-ID"] = this.lastEventId;
        }

        const response: Response = await fetch(this.url, {
          headers: headers,
          cache: "no-store",
          signal: abortController.signal
        });

        if (!response.ok || !response.body) {
          throw new Error("SSE request failed (" + response.status + ")");
        }

        this.callbacks.onConnectionChanged?.(true);
        const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
        const decoder: TextDecoder = new TextDecoder();
        let buffer: string = "";

        while (!this.stopped) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value, { stream: true });
          buffer = buffer.replace(/\r\n/g, "\n");

          let separatorIndex: number = buffer.indexOf("\n\n");
          while (separatorIndex >= 0) {
            const block: string = buffer.substring(0, separatorIndex);
            buffer = buffer.substring(separatorIndex + 2);
            separatorIndex = buffer.indexOf("\n\n");

            const dataLines: string[] = [];
            for (const line of block.split("\n")) {
              if (line.startsWith("id:")) {
                const id: string = line.substring(3).trim();
                if (id.length > 0) this.lastEventId = id;
              } else if (line.startsWith("data:")) {
                dataLines.push(line.substring(5).trimStart());
              }
            }

            if (dataLines.length > 0) {
              this.callbacks.onMessage(dataLines.join("\n"));
            }
          }
        }
      } catch (error) {
        if (this.stopped) return;
      }

      this.callbacks.onConnectionChanged?.(false);
      if (this.stopped) return;

      await new Promise<void>((resolve): void => {
        setTimeout(resolve, ReconnectDelayMilliseconds);
      });
    }
  }
}
