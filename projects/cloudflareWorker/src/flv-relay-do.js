import { parseWorkerConfig } from "./config.js";
import { jsonResponse } from "./http.js";

const UpstreamUserAgent = "RepeatersCloudflareWorker/1.0";
const IdleGraceMilliseconds = 60000;
const MaxFlvTagDataSize = 16 * 1024 * 1024;
const MaxClientBufferedBytes = 512 * 1024;
const DefaultContentType = "video/x-flv";

export class FlvRelayDurableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.clients = new Map();
    this.nextClientId = 1;
    this.flvUrl = null;
    this.upstreamContentType = DefaultContentType;
    this.active = false;
    this.upstreamConnected = false;
    this.upstreamGeneration = 0;
    this.upstreamAbort = null;
    this.upstreamReader = null;
    this.connectPromise = null;
    this.pumpRunning = false;
    this.flvMode = "header";
    this.flvBuffer = new Uint8Array(0);
    this.flvHeaderBytes = null;
    this.flvInitTags = [];
  }

  async fetch(request) {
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

    const flvUrl = repeater.upstream + "api/live/flv";
    if (this.flvUrl !== flvUrl) {
      this.abortUpstream();
      this.closeAllClients();
      this.resetFlvParser();
      this.flvUrl = flvUrl;
    }

    this.active = true;
    try {
      await this.ensureUpstream();
    } catch (error) {
      if (this.clients.size === 0) this.active = false;
      return jsonResponse({ error: "upstream unavailable" }, 502);
    }

    const response = this.createClientResponse(request);
    this.startPump();
    return response;
  }

  async alarm() {
    if (this.clients.size > 0) return;
    if (this.active) {
      await this.shutdown();
    }
  }

  async ensureUpstream() {
    if (this.upstreamConnected) return;
    if (this.connectPromise === null) {
      this.connectPromise = this.connectUpstream().finally(() => {
        this.connectPromise = null;
      });
    }
    await this.connectPromise;
  }

  async connectUpstream() {
    const generation = ++this.upstreamGeneration;
    const abort = new AbortController();
    this.upstreamAbort = abort;
    this.resetFlvParser();

    try {
      const headers = new Headers();
      headers.set("Accept", "*/*");
      headers.set("Cache-Control", "no-cache");
      headers.set("User-Agent", UpstreamUserAgent);

      const response = await fetch(this.flvUrl, {
        method: "GET",
        headers,
        signal: abort.signal,
        cache: "no-store",
        redirect: "follow"
      });

      if (generation !== this.upstreamGeneration) {
        if (response.body) {
          try { await response.body.cancel(); } catch (error) { }
        }
        throw new Error("superseded");
      }

      if (!response.ok || !response.body) {
        if (response.body) {
          try { await response.body.cancel(); } catch (error) { }
        }
        throw new Error("upstream returned " + response.status);
      }

      const contentType = response.headers.get("Content-Type") ?? "";
      this.upstreamContentType = /flv/i.test(contentType) ? contentType : DefaultContentType;
      this.upstreamReader = response.body.getReader();
      this.upstreamConnected = true;
    } catch (error) {
      if (this.upstreamAbort === abort) this.upstreamAbort = null;
      this.upstreamConnected = false;
      throw error;
    }
  }

  startPump() {
    if (this.pumpRunning || !this.upstreamReader) return;
    this.pumpRunning = true;

    const generation = this.upstreamGeneration;
    const reader = this.upstreamReader;
    this.pumpUpstream(reader, generation)
      .catch(() => { })
      .finally(() => {
        this.pumpRunning = false;
      });
  }

  async pumpUpstream(reader, generation) {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          this.processUpstreamBytes(value);
        }
      }
    } catch (error) {
    } finally {
      if (generation === this.upstreamGeneration) {
        this.upstreamConnected = false;
        this.upstreamReader = null;
        this.upstreamAbort = null;
        this.active = false;
        this.resetFlvParser();
        this.closeAllClients();
      }
    }
  }

  createClientResponse(request) {
    let client = null;
    const stream = new ReadableStream({
      start: (controller) => {
        client = this.addClient(controller, request.signal);
        this.sendInitialState(client);
      },
      cancel: () => {
        if (client) this.removeClient(client);
      }
    });

    const headers = new Headers();
    headers.set("Content-Type", this.upstreamContentType || DefaultContentType);
    headers.set("Cache-Control", "no-cache, no-transform");
    headers.set("X-Accel-Buffering", "no");
    return new Response(stream, { status: 200, headers });
  }

  addClient(controller, signal) {
    const client = {
      id: this.nextClientId++,
      controller,
      closed: false,
      baseTimestamp: null,
      bufferedBytes: 0,
      signal: signal ?? null,
      onAbort: null
    };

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

  sendInitialState(client) {
    if (!client || client.closed) return;
    if (this.flvHeaderBytes) {
      this.enqueue(client, this.flvHeaderBytes.slice());
    }
    for (const tag of this.flvInitTags) {
      this.enqueue(client, tag.slice());
    }
  }

  removeClient(client) {
    if (!client || client.closed) return;
    client.closed = true;
    this.clients.delete(client.id);
    if (client.signal && client.onAbort) {
      try { client.signal.removeEventListener("abort", client.onAbort); } catch (error) { }
    }
    if (this.clients.size === 0 && this.active) {
      this.ctx.storage.setAlarm(Date.now() + IdleGraceMilliseconds).catch(() => { });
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

  closeAllClients() {
    for (const client of Array.from(this.clients.values())) {
      this.closeClient(client);
    }
  }

  dropSlowClient(client) {
    if (!client || client.closed) return;
    this.removeClient(client);
    try {
      client.controller.error(new Error("FLV client backlog exceeded"));
    } catch (error) {
    }
  }

  enqueue(client, bytes) {
    if (!client || client.closed) return;
    try {
      const desired = client.controller.desiredSize;
      if (desired !== null && desired <= 0) {
        client.bufferedBytes += bytes.byteLength;
        if (client.bufferedBytes > MaxClientBufferedBytes) {
          this.dropSlowClient(client);
          return;
        }
      } else {
        client.bufferedBytes = 0;
      }
      client.controller.enqueue(bytes);
    } catch (error) {
      this.removeClient(client);
    }
  }

  processUpstreamBytes(value) {
    const incoming = value instanceof Uint8Array ? value : new Uint8Array(value);

    if (this.flvMode === "passthrough") {
      this.broadcastRaw(incoming);
      return;
    }

    let buffer = this.flvBuffer.length === 0
      ? incoming.slice()
      : concatBytes(this.flvBuffer, incoming);
    let offset = 0;

    if (this.flvMode === "header") {
      if (buffer.length < 3) {
        this.flvBuffer = buffer;
        return;
      }
      if (buffer[0] !== 0x46 || buffer[1] !== 0x4C || buffer[2] !== 0x56) {
        this.flvMode = "passthrough";
        this.broadcastRaw(buffer);
        this.flvBuffer = new Uint8Array(0);
        return;
      }
      if (buffer.length < 9) {
        this.flvBuffer = buffer;
        return;
      }
      const dataOffset = readUint32BE(buffer, 5);
      if (dataOffset < 9 || dataOffset > 1024 * 1024) {
        this.flvMode = "passthrough";
        this.broadcastRaw(buffer);
        this.flvBuffer = new Uint8Array(0);
        return;
      }
      const headerLength = dataOffset + 4;
      if (buffer.length < headerLength) {
        this.flvBuffer = buffer;
        return;
      }
      const headerBytes = buffer.slice(0, headerLength);
      offset = headerLength;
      this.flvHeaderBytes = headerBytes.slice();
      this.broadcastRaw(headerBytes);
      this.flvMode = "tags";
    }

    while (this.flvMode === "tags") {
      const remaining = buffer.length - offset;
      if (remaining < 11) break;

      const tagType = buffer[offset] & 0x1F;
      const dataSize = (buffer[offset + 1] << 16) | (buffer[offset + 2] << 8) | buffer[offset + 3];
      if ((tagType !== 8 && tagType !== 9 && tagType !== 18) || dataSize > MaxFlvTagDataSize) {
        this.flvMode = "passthrough";
        this.broadcastRaw(buffer.slice(offset));
        offset = buffer.length;
        break;
      }

      const totalLength = 11 + dataSize + 4;
      if (remaining < totalLength) break;

      const tagBytes = buffer.slice(offset, offset + totalLength);
      offset += totalLength;
      this.processTag(tagBytes);
    }

    this.flvBuffer = offset === 0
      ? buffer
      : offset >= buffer.length ? new Uint8Array(0) : buffer.slice(offset);
  }

  processTag(tagBytes) {
    const originalTimestamp = readTagTimestamp(tagBytes);
    if (isInitTag(tagBytes)) {
      const normalized = tagBytes.slice();
      writeTagTimestamp(normalized, 0);
      this.flvInitTags.push(normalized);
    }
    this.broadcastTag(tagBytes, originalTimestamp);
  }

  broadcastTag(tagBytes, originalTimestamp) {
    if (this.clients.size === 0) return;
    for (const client of this.clients.values()) {
      if (client.closed) continue;
      if (client.baseTimestamp === null) {
        client.baseTimestamp = originalTimestamp;
      }
      const relativeTimestamp = (originalTimestamp - client.baseTimestamp) >>> 0;
      const copy = tagBytes.slice();
      writeTagTimestamp(copy, relativeTimestamp);
      this.enqueue(client, copy);
    }
  }

  broadcastRaw(bytes) {
    if (this.clients.size === 0) return;
    for (const client of this.clients.values()) {
      this.enqueue(client, bytes.slice());
    }
  }

  resetFlvParser() {
    this.flvMode = "header";
    this.flvBuffer = new Uint8Array(0);
    this.flvHeaderBytes = null;
    this.flvInitTags = [];
  }

  abortUpstream() {
    this.upstreamConnected = false;
    this.upstreamReader = null;
    if (this.upstreamAbort) {
      try { this.upstreamAbort.abort(); } catch (error) { }
      this.upstreamAbort = null;
    }
  }

  async shutdown() {
    this.active = false;
    this.abortUpstream();
    try { await this.ctx.storage.deleteAlarm(); } catch (error) { }
  }
}

function concatBytes(first, second) {
  const result = new Uint8Array(first.length + second.length);
  result.set(first, 0);
  result.set(second, first.length);
  return result;
}

function readUint32BE(bytes, offset) {
  return (((bytes[offset] << 24) >>> 0) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>> 0;
}

function readTagTimestamp(tagBytes) {
  return (((tagBytes[7] << 24) >>> 0) |
    (tagBytes[4] << 16) |
    (tagBytes[5] << 8) |
    tagBytes[6]) >>> 0;
}

function writeTagTimestamp(tagBytes, timestamp) {
  const value = timestamp >>> 0;
  tagBytes[4] = (value >>> 16) & 0xFF;
  tagBytes[5] = (value >>> 8) & 0xFF;
  tagBytes[6] = value & 0xFF;
  tagBytes[7] = (value >>> 24) & 0xFF;
}

function isInitTag(tagBytes) {
  const tagType = tagBytes[0] & 0x1F;
  if (tagType === 18) return true;

  const dataSize = (tagBytes[1] << 16) | (tagBytes[2] << 8) | tagBytes[3];
  if (dataSize < 2) return false;
  const dataOffset = 11;

  if (tagType === 8) {
    const soundFormat = (tagBytes[dataOffset] >> 4) & 0x0F;
    return soundFormat === 10 && tagBytes[dataOffset + 1] === 0;
  }

  if (tagType === 9) {
    const codecId = tagBytes[dataOffset] & 0x0F;
    return (codecId === 7 || codecId === 12) && tagBytes[dataOffset + 1] === 0;
  }

  return false;
}
