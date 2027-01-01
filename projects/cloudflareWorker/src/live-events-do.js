import { parseWorkerConfig } from "./config.js";
import { jsonResponse, sseHeaders } from "./http.js";
import { formatSseComment, formatSseData, SseParser } from "./sse.js";

const StateStorageKey = "liveEventsState";
const ClientHeartbeatMilliseconds = 15000;
const IdleGraceMilliseconds = 60000;
const UpstreamIdleTimeoutMilliseconds = 45000;
const ReconnectMinMilliseconds = 1000;
const ReconnectMaxMilliseconds = 30000;
const PersistIntervalMilliseconds = 2000;
const UpstreamUserAgent = "RepeatersCloudflareWorker/1.0";

const Encoder = new TextEncoder();

export class LiveEventsDurableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.clients = new Map();
    this.nextClientId = 1;
    this.eventsUrl = null;
    this.lastFrameRaw = null;
    this.lastPersistedRaw = null;
    this.lastEventId = null;
    this.lastPersistedEventId = null;
    this.serverRetryMs = null;
    this.reconnectAttempt = 0;
    this.upstreamRunning = false;
    this.upstreamOpen = false;
    this.upstreamAbort = null;
    this.active = false;
    this.sleepers = new Set();
    this.persistTimer = null;
    this.lastPersistAt = 0;

    const loading = this.loadState();
    this.ready = loading;
    this.ctx.blockConcurrencyWhile(() => loading);
  }

  async loadState() {
    try {
      const stored = await this.ctx.storage.get(StateStorageKey);
      if (!stored) return;
      const parsed = typeof stored === "string" ? JSON.parse(stored) : stored;
      if (parsed && typeof parsed.frameRaw === "string" && parsed.frameRaw !== "") {
        this.lastFrameRaw = parsed.frameRaw;
        this.lastPersistedRaw = parsed.frameRaw;
        this.lastPersistAt = Number(parsed.receivedAt ?? 0);
      }
      if (parsed && typeof parsed.lastEventId === "string" && parsed.lastEventId !== "") {
        this.lastEventId = parsed.lastEventId;
      }
    } catch (error) {
    }
  }

  async fetch(request) {
    await this.ready;

    if (request.method !== "GET") {
      return jsonResponse({ error: "method not allowed" }, 405, { Allow: "GET" });
    }

    let config;
    try {
      config = parseWorkerConfig(this.env);
    } catch (error) {
      return jsonResponse({ error: "invalid worker config" }, 503);
    }

    const url = new URL(request.url);
    const repeaterId = url.searchParams.get("repeaterId") ?? "";
    const repeater = config.repeaters.find((entry) => entry.id === repeaterId);
    if (!repeater) {
      return jsonResponse({ error: "unknown repeater" }, 404);
    }

    const urlChanged = this.eventsUrl !== repeater.eventsUrl;
    this.eventsUrl = repeater.eventsUrl;
    this.active = true;
    if (urlChanged) {
      this.reconnectAttempt = 0;
      if (this.upstreamAbort) {
        try { this.upstreamAbort.abort(); } catch (error) { }
      }
      this.wakeSleepers();
    } else if (!this.upstreamOpen) {
      this.wakeSleepers();
    }
    this.ensureUpstreamLoop();

    return this.createClientResponse(request);
  }

  async alarm() {
    await this.ready;
    if (this.clients.size > 0) return;
    if (this.active) {
      await this.shutdown();
    }
  }

  createClientResponse(request) {
    let client = null;
    const stream = new ReadableStream({
      start: (controller) => {
        client = this.addClient(controller, request.signal);
        if (this.lastFrameRaw) {
          this.sendToClient(client, formatSseData(this.lastFrameRaw));
        }
      },
      cancel: () => {
        if (client) this.removeClient(client);
      }
    });

    return new Response(stream, { status: 200, headers: sseHeaders() });
  }

  addClient(controller, signal) {
    const client = {
      id: this.nextClientId++,
      controller,
      closed: false,
      heartbeatTimer: null,
      signal: signal ?? null,
      onAbort: null
    };

    client.heartbeatTimer = setInterval(() => {
      if (client.closed) return;
      this.sendToClient(client, formatSseComment("keepalive"));
    }, ClientHeartbeatMilliseconds);

    this.clients.set(client.id, client);

    if (client.signal && typeof client.signal.addEventListener === "function") {
      client.onAbort = () => this.removeClient(client);
      if (client.signal.aborted) {
        this.removeClient(client);
      } else {
        client.signal.addEventListener("abort", client.onAbort, { once: true });
      }
    }

    return client;
  }

  removeClient(client) {
    if (!client || client.closed) return;
    client.closed = true;
    if (client.heartbeatTimer !== null) {
      clearInterval(client.heartbeatTimer);
      client.heartbeatTimer = null;
    }
    this.clients.delete(client.id);
    if (client.signal && client.onAbort) {
      try { client.signal.removeEventListener("abort", client.onAbort); } catch (error) { }
    }
    if (this.clients.size === 0 && this.active) {
      this.ctx.storage.setAlarm(Date.now() + IdleGraceMilliseconds).catch(() => { });
    }
  }

  sendToClient(client, text) {
    if (!client || client.closed) return;
    try {
      const desired = client.controller.desiredSize;
      if (desired !== null && desired <= 0) return;
      client.controller.enqueue(Encoder.encode(text));
    } catch (error) {
      this.removeClient(client);
    }
  }

  broadcast(rawFrame) {
    if (this.clients.size === 0) return;
    const text = formatSseData(rawFrame);
    for (const client of this.clients.values()) {
      this.sendToClient(client, text);
    }
  }

  ensureUpstreamLoop() {
    if (this.upstreamRunning) return;
    this.upstreamRunning = true;
    this.runUpstreamLoop()
      .catch(() => { })
      .finally(() => {
        this.upstreamRunning = false;
        if (this.active) {
          this.ensureUpstreamLoop();
        }
      });
  }

  async runUpstreamLoop() {
    while (this.active) {
      const controller = new AbortController();
      this.upstreamAbort = controller;
      let idleTimer = null;
      const resetIdleTimer = () => {
        if (idleTimer !== null) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          try { controller.abort(); } catch (error) { }
        }, UpstreamIdleTimeoutMilliseconds);
      };

      try {
        const headers = new Headers();
        headers.set("Accept", "text/event-stream");
        headers.set("Cache-Control", "no-cache");
        headers.set("User-Agent", UpstreamUserAgent);
        if (this.lastEventId) headers.set("Last-Event-ID", this.lastEventId);

        const response = await fetch(this.eventsUrl, {
          method: "GET",
          headers,
          signal: controller.signal,
          cache: "no-store",
          redirect: "follow"
        });

        if (!response.ok || !response.body) {
          if (response.body) {
            try { await response.body.cancel(); } catch (cancelError) { }
          }
          throw new Error("upstream returned " + response.status);
        }

        this.upstreamOpen = true;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parser = new SseParser();
        resetIdleTimer();

        while (this.active) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            resetIdleTimer();
            parser.feed(decoder.decode(value, { stream: true }), (event) => this.handleUpstreamEvent(event));
            if (parser.retry !== null && Number.isFinite(parser.retry)) {
              this.serverRetryMs = Math.min(ReconnectMaxMilliseconds, Math.max(250, parser.retry));
            }
          }
        }

        try { await reader.cancel(); } catch (error) { }
      } catch (error) {
      } finally {
        if (idleTimer !== null) clearTimeout(idleTimer);
        if (this.upstreamAbort === controller) this.upstreamAbort = null;
        this.upstreamOpen = false;
      }

      if (!this.active) break;
      await this.sleep(this.nextReconnectDelay());
    }
  }

  handleUpstreamEvent(event) {
    if (event.id !== undefined) {
      this.lastEventId = event.id;
    }
    if (typeof event.data !== "string") return;

    let frame;
    try {
      frame = JSON.parse(event.data);
    } catch (error) {
      return;
    }

    if (!frame || typeof frame !== "object" || Array.isArray(frame) ||
      !frame.events || typeof frame.events !== "object" || Array.isArray(frame.events)) {
      return;
    }

    const raw = event.data.includes("\n") ? JSON.stringify(frame) : event.data;
    this.reconnectAttempt = 0;
    this.lastFrameRaw = raw;
    this.receivedAt = Date.now();
    this.broadcast(raw);

    if (raw !== this.lastPersistedRaw || this.lastEventId !== this.lastPersistedEventId) {
      this.schedulePersist();
    }
  }

  schedulePersist() {
    if (this.persistTimer !== null) return;
    const elapsed = Date.now() - this.lastPersistAt;
    const delay = Math.max(0, PersistIntervalMilliseconds - elapsed);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persist();
    }, delay);
  }

  async persist() {
    const raw = this.lastFrameRaw;
    if (!raw) return;
    if (raw === this.lastPersistedRaw && this.lastEventId === this.lastPersistedEventId) return;
    this.lastPersistedRaw = raw;
    this.lastPersistedEventId = this.lastEventId;
    this.lastPersistAt = Date.now();
    try {
      await this.ctx.storage.put(StateStorageKey, JSON.stringify({
        frameRaw: raw,
        receivedAt: this.receivedAt ?? Date.now(),
        lastEventId: this.lastEventId
      }));
    } catch (error) {
    }
  }

  async persistNow() {
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    await this.persist();
  }

  nextReconnectDelay() {
    const base = this.serverRetryMs ?? ReconnectMinMilliseconds;
    const attempt = this.reconnectAttempt++;
    return Math.min(ReconnectMaxMilliseconds, base * Math.pow(2, Math.min(attempt, 10)));
  }

  sleep(milliseconds) {
    return new Promise((resolve) => {
      const entry = {
        resolve,
        timer: setTimeout(() => {
          this.sleepers.delete(entry);
          resolve();
        }, milliseconds)
      };
      this.sleepers.add(entry);
    });
  }

  wakeSleepers() {
    for (const entry of Array.from(this.sleepers)) {
      this.sleepers.delete(entry);
      clearTimeout(entry.timer);
      entry.resolve();
    }
  }

  async shutdown() {
    this.active = false;
    this.wakeSleepers();
    if (this.upstreamAbort) {
      try { this.upstreamAbort.abort(); } catch (error) { }
      this.upstreamAbort = null;
    }
    this.upstreamOpen = false;
    await this.persistNow();
    try { await this.ctx.storage.deleteAlarm(); } catch (error) { }
  }
}
