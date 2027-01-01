import { connect } from "cloudflare:sockets";
import { formatIso, parseAprsConfig, parseWorkerConfig } from "./config.js";
import { jsonResponse, sseHeaders } from "./http.js";
import { formatSseComment, formatSseEvent } from "./sse.js";
import { filterAprsSnapshot } from "./aprs-filter.js";
import { AprsStationTracker } from "./aprs-station-tracker.js";

const StateStorageKey = "aprsState";
const MaxSourceLineLength = 8192;
const Encoder = new TextEncoder();

export class AprsDurableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.config = null;
    this.configLoaded = false;
    this.configError = null;
    this.tracker = null;
    this.state = null;
    this.lastPersistedStateSerialized = null;

    this.clients = new Map();
    this.nextClientId = 1;
    this.sourceConnections = new Map();
    this.sourceStatus = new Map();
    this.connecting = new Set();
    this.nextConnectAt = new Map();
    this.backoff = new Map();

    this.ingestInitialized = false;
    this.ingestActive = false;
    this.ingestGeneration = 0;
    this.dirty = false;
    this.snapshotDirty = false;
    this.storageDirty = false;
    this.flushTimer = null;
    this.persistTimer = null;
    this.lastFlushAt = 0;
    this.lastPersistAt = 0;
    this.lastAliveTouchSec = 0;
    this.lastCleanupSec = 0;
    this.lastCleanupAt = 0;
    this.lastDemandAt = 0;
    this.lastPersistSucceededAt = 0;
    this.lastPersistError = null;

    const loading = this.loadState();
    this.ready = loading;
    this.ctx.blockConcurrencyWhile(() => loading);
  }

  async loadState() {
    try {
      const stored = await this.ctx.storage.get(StateStorageKey);
      if (typeof stored === "string" && stored !== "") {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          this.state = parsed;
          this.lastPersistedStateSerialized = stored;
        }
      }
    } catch (error) {
    }

    this.normalizeState();
    this.lastDemandAt = Number(this.state.lastDemandAtMs ?? 0) || 0;
  }

  normalizeState() {
    if (!this.state) {
      this.state = {
        snapshot: null,
        events: [],
        nextEventId: 1,
        updatedAt: null,
        ingestAliveAt: null,
        ingestDesired: false,
        lastDemandAtMs: null,
        sources: []
      };
      this.ingestInitialized = false;
      return;
    }

    if (!("snapshot" in this.state)) this.state.snapshot = null;
    if (!Array.isArray(this.state.events)) this.state.events = [];
    this.state.nextEventId = Number(this.state.nextEventId ?? 1);
    if (!("updatedAt" in this.state)) this.state.updatedAt = null;
    if (!("ingestAliveAt" in this.state)) this.state.ingestAliveAt = null;
    if (typeof this.state.ingestDesired !== "boolean") this.state.ingestDesired = false;
    if (!("lastDemandAtMs" in this.state)) this.state.lastDemandAtMs = null;
    if (!Array.isArray(this.state.sources)) this.state.sources = [];
  }

  async ensureReady() {
    await this.ready;
    if (this.configLoaded) return;
    this.configLoaded = true;
    try {
      const workerConfig = parseWorkerConfig(this.env);
      this.config = parseAprsConfig(workerConfig);
      this.tracker = new AprsStationTracker(this.config);
    } catch (error) {
      this.config = null;
      this.configError = error instanceof Error ? error.message : String(error);
    }
  }

  async fetch(request) {
    await this.ensureReady();
    if (!this.config) {
      return jsonResponse({ error: "invalid APRS config" }, 503);
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const isEvents = path.endsWith("/api/aprs/events");
    const isStations = path.endsWith("/api/aprs/stations");
    const isHealth = path.endsWith("/api/aprs/health");

    if (!isEvents && !isStations && !isHealth) {
      return jsonResponse({ error: "not found" }, 404);
    }

    this.lastDemandAt = Date.now();
    this.state.lastDemandAtMs = this.lastDemandAt;
    this.dirty = true;
    await this.ensureIngest();
    this.scheduleFlush();

    if (isEvents) return this.handleEvents(request, url);
    if (isStations) return this.handleStations();
    return this.handleHealth();
  }

  async alarm() {
    await this.ensureReady();
    if (!this.config) return;

    if (!this.ingestActive) {
      if (!this.state || !this.state.ingestDesired) return;
      const now = Date.now();
      const lastDemandAt = Number(this.state.lastDemandAtMs ?? this.lastDemandAt ?? 0);
      this.lastDemandAt = lastDemandAt > 0 ? lastDemandAt : now;
      if (this.config.idleShutdownMilliseconds > 0 &&
        this.clients.size === 0 &&
        now - this.lastDemandAt >= this.config.idleShutdownMilliseconds) {
        this.state.ingestDesired = false;
        this.dirty = true;
        await this.persist();
        try {
          await this.ctx.storage.deleteAlarm();
        } catch (error) {
        }
        return;
      }
      await this.ensureIngest();
    }

    await this.tick();
  }

  async ensureIngest() {
    if (this.ingestActive) return;

    this.ingestGeneration++;
    this.initializeIngestState();
    this.state.ingestDesired = true;
    this.ingestActive = true;
    this.ingestInitialized = true;
    this.flush();
    await this.persist();

    try {
      await this.ctx.storage.setAlarm(Date.now() + this.config.workerTickMilliseconds);
    } catch (error) {
    }

    for (const [index, source] of this.config.sources.entries()) {
      void this.attemptConnect("source-" + index, source);
    }
  }

  initializeIngestState() {
    this.normalizeState();
    this.tracker.config = this.config;
    this.tracker.bannedAPRSStations = this.config.bannedAPRSStations.map((entry) => String(entry).trim().toUpperCase());
    this.tracker.bannedAPRSTrackStations = this.config.bannedAPRSTrackStations.map((entry) => String(entry).trim().toUpperCase());
    this.tracker.stationExpiryMs = this.config.stationExpiryMilliseconds;
    this.tracker.maxTrackPositions = Math.max(10, this.config.maxTrackPositionsPerStation);
    this.tracker.repeaters = this.config.repeaters ?? {};

    if (!this.state.tracker || typeof this.state.tracker !== "object") {
      this.state.tracker = this.tracker.emptyState();
    }

    const nowMs = Date.now();
    try {
      this.tracker.cleanup(this.state.tracker, nowMs);
    } catch (error) {
      console.error("APRS cleanup failed: " + messageOf(error));
    }
    this.lastCleanupAt = nowMs;
    this.state.snapshot = this.tracker.buildSnapshot(this.state.tracker, nowMs);
    this.state.updatedAt = formatIso(new Date(nowMs));
    this.snapshotDirty = false;
    this.dirty = true;
    this.flush();

    for (const [key, record] of Array.from(this.sourceConnections.entries())) {
      this.closeSourceRecord(key, record);
    }
    this.sourceConnections.clear();
    this.sourceStatus = new Map();
    this.connecting.clear();
    this.nextConnectAt = new Map();
    this.backoff = new Map();

    for (const [index, source] of this.config.sources.entries()) {
      const key = "source-" + index;
      this.sourceStatus.set(key, {
        source: key,
        host: String(source.host ?? ""),
        port: Math.trunc(Number(source.port ?? 0)),
        filter: String(source.filter ?? ""),
        connected: false,
        connectedAtMs: null,
        lastDataAtMs: null,
        lastError: null
      });
    }

    this.updateSources();
    this.lastCleanupSec = Math.floor(nowMs / 1000);
    this.lastAliveTouchSec = 0;
    this.touchAlive(nowMs);
  }

  async stopIngest() {
    if (!this.ingestActive) return;
    this.ingestActive = false;
    this.ingestGeneration++;
    if (this.state) this.state.ingestDesired = false;

    for (const [key, record] of Array.from(this.sourceConnections.entries())) {
      this.closeSourceRecord(key, record);
    }
    this.sourceConnections.clear();
    this.connecting.clear();

    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }

    this.flush();
    await this.persist();
    try {
      await this.ctx.storage.deleteAlarm();
    } catch (error) {
    }
  }

  async tick() {
    if (!this.ingestActive) return;
    const config = this.config;
    const now = Date.now();

    this.checkSourceHealth(now);

    for (const [index, source] of config.sources.entries()) {
      const key = "source-" + index;
      if (this.sourceConnections.has(key) || this.connecting.has(key)) continue;
      if (now < (this.nextConnectAt.get(key) ?? 0)) continue;
      void this.attemptConnect(key, source);
    }

    this.touchAlive(now);

    const nowSec = Math.floor(now / 1000);
    if (nowSec - this.lastCleanupSec >= 30) {
      this.lastCleanupSec = nowSec;
      try {
        this.cleanup();
      } catch (error) {
        console.error("APRS cleanup failed: " + messageOf(error));
      }
    }

    if (this.dirty) {
      this.flush();
    }

    if (this.storageDirty && now - this.lastPersistAt >= config.storagePersistIntervalMilliseconds) {
      if (this.persistTimer !== null) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      void this.persist();
    }

    if (config.idleShutdownMilliseconds > 0 &&
      this.clients.size === 0 &&
      (now - this.lastDemandAt) >= config.idleShutdownMilliseconds) {
      await this.stopIngest();
      return;
    }

    if (this.ingestActive) {
      try {
        await this.ctx.storage.setAlarm(Date.now() + config.workerTickMilliseconds);
      } catch (error) {
      }
    }
  }

  checkSourceHealth(now) {
    const config = this.config;
    for (const key of Array.from(this.sourceConnections.keys())) {
      const record = this.sourceConnections.get(key);
      if (!record) continue;

      if (config.sourceIdleTimeoutSeconds > 0 &&
        now - record.lastDataAtMs >= config.sourceIdleTimeoutSeconds * 1000) {
        this.disconnectSource(key, "no data for " + config.sourceIdleTimeoutSeconds + "s", record);
        continue;
      }

      if (config.sourceMaxAgeSeconds > 0 &&
        now - record.connectedAtMs >= config.sourceMaxAgeSeconds * 1000) {
        this.disconnectSource(key, "connection age reached " + config.sourceMaxAgeSeconds + "s", record);
      }
    }
  }

  async attemptConnect(key, source) {
    if (this.connecting.has(key) || this.sourceConnections.has(key)) return;

    const host = String(source?.host ?? "");
    const port = Math.trunc(Number(source?.port ?? 0));
    if (host === "" || port <= 0) {
      this.updateSourceStatus(key, { lastError: "invalid source host or port" });
      this.scheduleReconnect(key);
      return;
    }

    this.connecting.add(key);
    const generation = this.ingestGeneration;
    let socket = null;
    let connected = false;

    try {
      socket = connect({ hostname: host, port });
      socket.closed.catch(() => { });
      await withTimeout(socket.opened, this.config.connectTimeoutSeconds * 1000);
      if (!this.ingestActive || generation !== this.ingestGeneration) {
        try { socket.close(); } catch (closeError) { }
        return;
      }

      const callsign = String(source?.callsign ?? "pc7x");
      const filter = String(source?.filter ?? "");
      const login = "user " + callsign + " -1 pc7x.repeaters 1.0" +
        (filter !== "" ? " filter " + filter : "") + "\r\n";

      const writer = socket.writable.getWriter();
      await withTimeout(writer.write(Encoder.encode(login)), this.config.connectTimeoutSeconds * 1000);
      if (!this.ingestActive || generation !== this.ingestGeneration) {
        try { socket.close(); } catch (closeError) { }
        return;
      }

      const now = Date.now();
      const record = {
        key,
        socket,
        writer,
        reader: socket.readable.getReader(),
        decoder: new TextDecoder("latin1"),
        buffer: "",
        connectedAtMs: now,
        lastDataAtMs: now
      };
      this.sourceConnections.set(key, record);
      this.nextConnectAt.delete(key);
      this.backoff.set(key, 0);
      this.updateSourceStatus(key, {
        connected: true,
        connectedAtMs: now,
        lastDataAtMs: now,
        lastError: null
      });
      connected = true;
      void this.readSource(key, record);
    } catch (error) {
      if (socket !== null) {
        try { socket.close(); } catch (closeError) { }
      }
      if (!connected && this.ingestActive && generation === this.ingestGeneration) {
        this.updateSourceStatus(key, { lastError: messageOf(error) });
        this.scheduleReconnect(key);
      }
    } finally {
      if (generation === this.ingestGeneration) {
        this.connecting.delete(key);
      }
    }
  }

  async readSource(key, record) {
    try {
      while (this.sourceConnections.get(key) === record) {
        const { value, done } = await record.reader.read();
        if (this.sourceConnections.get(key) !== record) return;
        if (done) {
          this.disconnectSource(key, "connection closed by peer", record);
          return;
        }
        if (!value || value.length === 0) continue;

        record.lastDataAtMs = Date.now();
        let text;
        try {
          text = record.decoder.decode(value, { stream: true });
        } catch (error) {
          continue;
        }

        let buffer = record.buffer + text;
        let newline;
        while ((newline = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          try {
            this.processLine(line);
          } catch (error) {
            console.error("APRS line processing failed: " + messageOf(error));
          }
        }

        if (buffer.length > MaxSourceLineLength) {
          console.warn("APRS line buffer exceeded limit on " + key + ", dropping buffer");
          buffer = "";
        }
        record.buffer = buffer;
      }
    } catch (error) {
      if (this.sourceConnections.get(key) === record) {
        this.disconnectSource(key, "read failed", record);
      }
    }
  }

  disconnectSource(key, reason, record) {
    const current = this.sourceConnections.get(key);
    if (!record || current !== record) return;

    this.sourceConnections.delete(key);
    this.closeSourceRecord(key, record);

    this.updateSourceStatus(key, {
      connected: false,
      connectedAtMs: record.connectedAtMs,
      lastDataAtMs: record.lastDataAtMs,
      lastError: reason
    });
    this.backoff.set(key, 0);
    this.scheduleReconnect(key);
  }

  closeSourceRecord(key, record) {
    if (!record) return;
    try { record.reader.cancel().catch(() => { }); } catch (error) { }
    try { record.socket.close(); } catch (error) { }
  }

  scheduleReconnect(key) {
    const previous = this.backoff.get(key) ?? 0;
    const next = previous > 0
      ? Math.min(this.config.reconnectBackoffMaximumSeconds, previous * 2)
      : this.config.reconnectBackoffSeconds;
    this.backoff.set(key, next);
    this.nextConnectAt.set(key, Date.now() + next * 1000);
  }

  processLine(line) {
    const nowMs = Date.now();
    if (!this.state.tracker) this.state.tracker = this.tracker.emptyState();

    const result = this.tracker.processLine(line, this.state.tracker, nowMs);
    if (!result.changed && result.events.length === 0) return;

    let nextId = Number(this.state.nextEventId ?? 1);
    this.snapshotDirty = true;
    const created = [];
    for (const payload of result.events) {
      const event = { id: nextId++, at: nowMs, payload };
      this.state.events.push(event);
      created.push(event);
    }
    this.state.nextEventId = nextId;
    this.dirty = true;
    this.scheduleFlush();

    for (const event of created) {
      this.broadcastAprsEvent(event);
    }
  }

  cleanup() {
    const nowMs = Date.now();
    this.lastCleanupAt = nowMs;
    if (!this.state.tracker) return;
    if (!this.tracker.cleanup(this.state.tracker, nowMs)) return;

    this.state.snapshot = this.tracker.buildSnapshot(this.state.tracker, nowMs);
    this.snapshotDirty = false;
    const nextId = Number(this.state.nextEventId ?? 1);
    const event = { id: nextId, at: nowMs, payload: this.state.snapshot };
    this.state.events = [event];
    this.state.nextEventId = nextId + 1;
    this.state.updatedAt = formatIso(new Date(nowMs));
    this.dirty = true;
    this.scheduleFlush();
    this.broadcastAprsEvent(event);
  }

  touchAlive(nowMs) {
    const nowSec = Math.floor(nowMs / 1000);
    if (nowSec - this.lastAliveTouchSec < 10) return;
    this.lastAliveTouchSec = nowSec;
    this.state.ingestAliveAt = formatIso(new Date(nowMs));
    this.updateSources();
  }

  updateSourceStatus(key, changes) {
    if (!this.sourceStatus.has(key)) {
      this.sourceStatus.set(key, {
        source: key,
        host: "",
        port: 0,
        filter: "",
        connected: false,
        connectedAtMs: null,
        lastDataAtMs: null,
        lastError: null
      });
    }

    const existing = this.sourceStatus.get(key);
    this.sourceStatus.set(key, { ...existing, ...changes });
    this.updateSources();
  }

  updateSources() {
    const entries = [];
    for (const [key, status] of this.sourceStatus) {
      const record = this.sourceConnections.get(key);
      const connected = record ? true : Boolean(status.connected ?? false);
      const connectedAtMs = record ? record.connectedAtMs : status.connectedAtMs;
      const lastDataAtMs = record ? record.lastDataAtMs : status.lastDataAtMs;
      entries.push({
        source: String(status.source ?? key),
        host: String(status.host ?? ""),
        port: Number(status.port ?? 0),
        filter: String(status.filter ?? ""),
        connected,
        connectedAt: formatTimestamp(connectedAtMs),
        lastDataAt: formatTimestamp(lastDataAtMs),
        lastError: status.lastError ?? null
      });
    }

    this.state.sources = entries;
    this.dirty = true;
    this.scheduleFlush();
  }

  scheduleFlush() {
    if (this.flushTimer !== null) return;
    const elapsed = Date.now() - this.lastFlushAt;
    const delay = Math.max(0, this.config.flushIntervalMilliseconds - elapsed);
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, delay);
  }

  flush() {
    if (!this.dirty) return;
    this.lastFlushAt = Date.now();

    if (this.snapshotDirty) {
      const nowMs = Date.now();
      this.state.snapshot = this.tracker.buildSnapshot(this.state.tracker, nowMs);
      this.state.updatedAt = formatIso(new Date(nowMs));
      this.snapshotDirty = false;
    }

    let events = Array.isArray(this.state.events) ? this.state.events : [];
    let lastSnapshotIndex = -1;
    for (let i = 0; i < events.length; i++) {
      if (events[i]?.payload?.event === "Proxy:stationList") {
        lastSnapshotIndex = i;
      }
    }
    if (lastSnapshotIndex > 0) {
      events = events.slice(lastSnapshotIndex);
    }
    if (events.length > this.config.ringBufferSize) {
      events = events.slice(-this.config.ringBufferSize);
    }
    this.state.events = events;
    this.dirty = false;
    this.storageDirty = true;
    this.schedulePersist();
  }

  schedulePersist() {
    if (this.persistTimer !== null) return;
    const elapsed = Date.now() - this.lastPersistAt;
    const delay = Math.max(0, this.config.storagePersistIntervalMilliseconds - elapsed);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persist();
    }, delay);
  }

  async persist() {
    if (!this.state) return;
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }

    const serialized = JSON.stringify(this.state);
    if (serialized === this.lastPersistedStateSerialized) {
      this.storageDirty = false;
      return;
    }

    this.lastPersistAt = Date.now();
    try {
      await this.ctx.storage.put(StateStorageKey, serialized);
      this.lastPersistedStateSerialized = serialized;
      this.lastPersistSucceededAt = Date.now();
      this.lastPersistError = null;
      if (JSON.stringify(this.state) === serialized) {
        this.storageDirty = false;
      } else {
        this.storageDirty = true;
        this.schedulePersist();
      }
    } catch (error) {
      this.lastPersistError = messageOf(error);
      this.storageDirty = true;
      this.schedulePersist();
    }
  }

  handleEvents(request, url) {
    if (this.dirty) {
      this.flush();
    }

    const expiryMs = this.config.stationExpiryMilliseconds;
    const heartbeatSeconds = this.config.heartbeatSeconds;
    const maxDurationSeconds = this.config.sseMaxDurationSeconds;

    const headerLastEventId = request.headers.get("Last-Event-ID") ?? "";
    const hasSinceParam = url.searchParams.has("since");
    const hasCursor = headerLastEventId !== "" || hasSinceParam;
    let cursor = 0;
    if (headerLastEventId !== "") {
      cursor = phpInt(headerLastEventId);
    }
    if (cursor === 0 && hasSinceParam) {
      cursor = phpInt(url.searchParams.get("since"));
    }

    const latestEventId = Number(this.state.nextEventId ?? 1) - 1;
    if (!hasCursor) {
      cursor = latestEventId;
    }

    let client = null;
    const stream = new ReadableStream({
      start: (controller) => {
        client = this.registerClient(controller, request.signal, cursor);
        this.sendRaw(client, "retry: 1000\n\n");

        if (this.state.snapshot && typeof this.state.snapshot === "object") {
          const snapshot = filterAprsSnapshot(this.state.snapshot, Date.now(), expiryMs);
          this.sendRaw(client, formatSseEvent(latestEventId, JSON.stringify(snapshot)));
        }

        for (const event of Array.isArray(this.state.events) ? this.state.events : []) {
          if (!event || typeof event !== "object") continue;
          if ((event.id ?? 0) > client.cursor) {
            client.cursor = Number(event.id);
            if (Number(event.at ?? 0) < Date.now() - expiryMs) continue;
            let payload = event.payload;
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
            if (payload.event === "Proxy:stationList") {
              payload = filterAprsSnapshot(payload, Date.now(), expiryMs);
            }
            this.sendRaw(client, formatSseEvent(client.cursor, JSON.stringify(payload)));
          }
        }
      },
      cancel: () => {
        if (client) this.removeClient(client);
      }
    });

    return new Response(stream, { status: 200, headers: sseHeaders() });
  }

  registerClient(controller, signal, cursor) {
    const client = {
      id: this.nextClientId++,
      controller,
      cursor,
      closed: false,
      heartbeatTimer: null,
      closeTimer: null,
      signal: signal ?? null,
      onAbort: null
    };

    const heartbeatMilliseconds = Math.max(1000, this.config.heartbeatSeconds * 1000);
    client.heartbeatTimer = setInterval(() => {
      if (client.closed) return;
      this.sendComment(client, formatSseComment("keepalive"));
    }, heartbeatMilliseconds);

    const maxDurationSeconds = this.config.sseMaxDurationSeconds;
    if (maxDurationSeconds > 0) {
      client.closeTimer = setTimeout(() => {
        this.closeClient(client);
      }, maxDurationSeconds * 1000);
    }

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
    if (client.closeTimer !== null) {
      clearTimeout(client.closeTimer);
      client.closeTimer = null;
    }
    this.clients.delete(client.id);
    if (client.signal && client.onAbort) {
      try { client.signal.removeEventListener("abort", client.onAbort); } catch (error) { }
    }
  }

  closeClient(client) {
    if (!client || client.closed) return;
    this.removeClient(client);
    try {
      client.controller.close();
    } catch (error) {
    }
  }

  sendRaw(client, text) {
    if (!client || client.closed) return;
    try {
      client.controller.enqueue(Encoder.encode(text));
    } catch (error) {
      this.removeClient(client);
    }
  }

  sendComment(client, text) {
    if (!client || client.closed) return;
    try {
      const desired = client.controller.desiredSize;
      if (desired !== null && desired <= 0) return;
      client.controller.enqueue(Encoder.encode(text));
    } catch (error) {
      this.removeClient(client);
    }
  }

  broadcastAprsEvent(event) {
    if (this.clients.size === 0) return;
    const nowMs = Date.now();
    const expiryMs = this.config.stationExpiryMilliseconds;

    for (const client of this.clients.values()) {
      if (client.closed) continue;
      if ((event.id ?? 0) <= client.cursor) continue;
      client.cursor = Number(event.id);
      if (Number(event.at ?? 0) < nowMs - expiryMs) continue;
      let payload = event.payload;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
      if (payload.event === "Proxy:stationList") {
        payload = filterAprsSnapshot(payload, nowMs, expiryMs);
      }
      this.sendRaw(client, formatSseEvent(client.cursor, JSON.stringify(payload)));
    }
  }

  handleStations() {
    if (this.dirty) {
      this.flush();
    }

    let snapshot = this.state.snapshot ?? {
      event: "Proxy:stationList",
      echolinkList: [],
      aprsQrvList: [],
      aprsTrackedList: []
    };
    if (snapshot && typeof snapshot === "object") {
      snapshot = filterAprsSnapshot(snapshot, Date.now(), this.config.stationExpiryMilliseconds);
    }
    return jsonResponse(snapshot, 200, { "Cache-Control": "no-cache" });
  }

  async handleHealth() {
    if (this.dirty) {
      this.flush();
    }

    const now = Date.now();
    const ingestAliveAt = this.state.ingestAliveAt ?? null;
    let ingestAliveAgeSeconds = null;
    if (typeof ingestAliveAt === "string" && ingestAliveAt !== "") {
      const aliveTimestamp = Date.parse(ingestAliveAt);
      if (!Number.isNaN(aliveTimestamp)) {
        ingestAliveAgeSeconds = Math.max(
          0,
          Math.floor(now / 1000) - Math.floor(aliveTimestamp / 1000));
      }
    }

    let nextAlarmAt = null;
    if (this.ctx?.storage && typeof this.ctx.storage.getAlarm === "function") {
      try {
        const alarm = await this.ctx.storage.getAlarm();
        if (typeof alarm === "number" && Number.isFinite(alarm)) {
          nextAlarmAt = alarm;
        }
      } catch (error) {
      }
    }

    const trackerState = this.state.tracker;
    const tracked = Array.isArray(trackerState?.tracked) ? trackerState.tracked : [];
    let waypointCount = 0;
    for (const station of tracked) {
      waypointCount += Array.isArray(station?.pos) ? station.pos.length : 0;
    }
    let qrvStationCount = 0;
    for (const stations of Object.values(trackerState?.qrv ?? {})) {
      if (Array.isArray(stations)) qrvStationCount += stations.length;
    }

    const lastCleanupAt = this.lastCleanupAt > 0 ? this.lastCleanupAt : null;
    const lastPersistAt = this.lastPersistSucceededAt > 0
      ? this.lastPersistSucceededAt
      : null;
    const lastDemandAt = this.lastDemandAt > 0 ? this.lastDemandAt : null;

    return jsonResponse({
      updatedAt: this.state.updatedAt ?? null,
      ingestAliveAt,
      ingestAliveAgeSeconds,
      ingestActive: Boolean(this.ingestActive),
      ingestDesired: Boolean(this.state.ingestDesired),
      lastDemandAt: formatTimestamp(lastDemandAt),
      lastDemandAgeSeconds: ageSeconds(lastDemandAt, now),
      lastCleanupAt: formatTimestamp(lastCleanupAt),
      lastCleanupAgeSeconds: ageSeconds(lastCleanupAt, now),
      lastPersistAt: formatTimestamp(lastPersistAt),
      lastPersistAgeSeconds: ageSeconds(lastPersistAt, now),
      lastPersistError: this.lastPersistError ?? null,
      nextAlarmAt: formatTimestamp(nextAlarmAt),
      nextAlarmInSeconds: typeof nextAlarmAt === "number"
        ? Math.max(0, Math.ceil((nextAlarmAt - now) / 1000))
        : null,
      eventCount: Array.isArray(this.state.events) ? this.state.events.length : 0,
      hasSnapshot: (this.state.snapshot ?? null) !== null,
      trackedStationCount: tracked.length,
      waypointCount,
      qrvStationCount,
      sources: this.state.sources ?? []
    });
  }
}

function formatTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return formatIso(new Date(Math.floor(value / 1000) * 1000));
  }
  if (typeof value === "string" && value !== "") return value;
  return null;
}

function ageSeconds(timestamp, nowMs) {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }
  return Math.max(0, Math.floor((nowMs - timestamp) / 1000));
}

function phpInt(value) {
  const parsed = parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function withTimeout(promise, milliseconds) {
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("connect timeout")), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
