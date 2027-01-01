import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:sockets") {
      return {
        shortCircuit: true,
        url: new URL("./cloudflare-sockets-stub.js", import.meta.url).href
      };
    }
    return nextResolve(specifier, context);
  }
});

const workerModule = await import("../src/worker.js");
const { LiveEventsDurableObject } = await import("../src/live-events-do.js");
const { AprsDurableObject } = await import("../src/aprs-do.js");
const { FlvRelayDurableObject } = await import("../src/flv-relay-do.js");

const worker = workerModule.default;
const Encoder = new TextEncoder();

function createFakeStorage() {
  const data = new Map();
  let alarm = null;
  return {
    data,
    async get(key) { return data.get(key); },
    async put(key, value) { data.set(key, value); },
    async delete(key) { data.delete(key); },
    async setAlarm(time) { alarm = time; },
    async deleteAlarm() { alarm = null; },
    async getAlarm() { return alarm; },
    alarmValue() { return alarm; }
  };
}

function createFakeCtx(storage) {
  return {
    storage,
    blockConcurrencyWhile(callback) {
      return Promise.resolve(callback());
    }
  };
}

function evictAprsInstance(instance) {
  instance.ingestActive = false;
  instance.ingestGeneration++;
  const records = Array.from(instance.sourceConnections.entries());
  instance.sourceConnections.clear();
  for (const [key, record] of records) {
    instance.closeSourceRecord(key, record);
  }
  instance.connecting.clear();
  if (instance.flushTimer !== null) {
    clearTimeout(instance.flushTimer);
    instance.flushTimer = null;
  }
  if (instance.persistTimer !== null) {
    clearTimeout(instance.persistTimer);
    instance.persistTimer = null;
  }
}

async function readUntil(streamReaderState, predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate(streamReaderState.text)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error("Timed out reading stream; received: " + streamReaderState.text);
    }
    const readPromise = streamReaderState.reader.read();
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Timed out reading stream; received: " + streamReaderState.text)), remaining);
    });
    let result;
    try {
      result = await Promise.race([readPromise, timeoutPromise]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    const { value, done } = result;
    if (done) break;
    streamReaderState.text += streamReaderState.decoder.decode(value, { stream: true });
  }
}

function startReading(response) {
  const state = {
    text: "",
    reader: response.body.getReader(),
    decoder: new TextDecoder()
  };
  return state;
}

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function flushMicrotasks() {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function createUpstreamSseMock() {
  const calls = [];
  const streams = [];
  const fetchMock = async (url, init) => {
    calls.push({ url: String(url), init });
    const stream = new ReadableStream({
      start(controller) {
        streams.push(controller);
        const signal = init?.signal;
        if (signal) {
          const onAbort = () => {
            try { controller.error(new Error("aborted")); } catch (error) { }
          };
          if (signal.aborted) onAbort();
          else signal.addEventListener("abort", onAbort, { once: true });
        }
      }
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" }
    });
  };
  return { calls, streams, fetchMock };
}

test("worker routes proxies, live events, APRS, CORS, and preflight", async () => {
  const defaultsRaw = await readFile(new URL("../config/worker.defaults.json", import.meta.url), "utf8");
  const defaults = JSON.parse(defaultsRaw);
  const workerConfig = JSON.stringify({
    allowedOrigins: ["https://app.test"],
    allowedReferers: ["https://app.test/"],
    repeaters: [
      { id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" },
      { id: "pi3utr", prefix: "/pi3utr/", upstream: "https://pi3utr.hamnet.nl/" }
    ],
    aprs: { ...defaults.aprs, bannedAPRSStations: [], bannedAPRSTrackStations: [], repeaters: {} }
  });

  const doCalls = [];
  const makeNamespace = (label) => ({
    idFromName(name) { return name; },
    get(id) {
      return {
        async fetch(request) {
          const url = new URL(request.url);
          doCalls.push({ label, id, pathname: url.pathname, search: url.search });
          return new Response("do:" + label + ":" + id + ":" + url.pathname, {
            status: 200,
            headers: { "Content-Type": "text/plain" }
          });
        }
      };
    }
  });

  const env = {
    WORKER_CONFIG: workerConfig,
    LIVE_EVENTS: makeNamespace("live"),
    APRS: makeNamespace("aprs"),
    FLV_RELAY: makeNamespace("flv")
  };

  const originalFetch = globalThis.fetch;
  const upstreamCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    let body = init.body;
    if (body instanceof ReadableStream) {
      body = await new Response(body).text();
    }
    upstreamCalls.push({ url: String(url), init, body });
    if (String(url).includes("/history/fail")) {
      throw new Error("network down");
    }
    return new Response(JSON.stringify({ url: String(url), method: init.method ?? "GET" }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    });
  };

  try {
    const infoResponse = await worker.fetch(new Request("https://edge.test/api/info?x=1", {
      headers: { Origin: "https://app.test", "User-Agent": "TestAgent/1.0" }
    }), env);
    assert.equal(infoResponse.status, 200);
    assert.equal(infoResponse.headers.get("Access-Control-Allow-Origin"), "https://app.test");
    assert.match(infoResponse.headers.get("Vary"), /Origin/);
    const infoBody = await infoResponse.json();
    assert.equal(infoBody.url, "https://pi2nos.hamnet.nl/api/info?x=1");
    assert.equal(upstreamCalls[0].init.headers.get("User-Agent"), "TestAgent/1.0");

    const whepResponse = await worker.fetch(new Request("https://edge.test/api/live/whep", {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: "v=0"
    }), env);
    assert.equal(whepResponse.status, 200);
    assert.equal(upstreamCalls[1].init.method, "POST");
    assert.equal(upstreamCalls[1].body, "v=0");

    await worker.fetch(new Request("https://edge.test/pi3utr/repeater-info.json"), env);
    assert.equal(upstreamCalls[2].url, "https://pi3utr.hamnet.nl/repeater-info.json");

    await worker.fetch(new Request("https://edge.test/history/index.json"), env);
    assert.equal(upstreamCalls[3].url, "https://pi2nos.hamnet.nl/history/index.json");

    await worker.fetch(new Request("https://edge.test/metadata/hamnet.json"), env);
    assert.equal(upstreamCalls[4].url, "https://pi2nos.hamnet.nl/metadata/hamnet.json");

    const liveResponse = await worker.fetch(new Request("https://edge.test/api/events"), env);
    assert.equal(await liveResponse.text(), "do:live:pi2nos:/events");
    const live3u = await worker.fetch(new Request("https://edge.test/pi3utr/api/events"), env);
    assert.equal(await live3u.text(), "do:live:pi3utr:/events");

    const aprsEvents = await worker.fetch(new Request("https://edge.test/api/aprs/events?since=5", {
      headers: { "Last-Event-ID": "4" }
    }), env);
    assert.equal(await aprsEvents.text(), "do:aprs:aprs:/api/aprs/events");
    const aprs3u = await worker.fetch(new Request("https://edge.test/pi3utr/api/aprs/stations"), env);
    assert.equal(await aprs3u.text(), "do:aprs:aprs:/pi3utr/api/aprs/stations");

    const flvResponse = await worker.fetch(new Request("https://edge.test/api/live/flv"), env);
    assert.equal(await flvResponse.text(), "do:flv:pi2nos:/flv");
    const flv3u = await worker.fetch(new Request("https://edge.test/pi3utr/api/live/flv"), env);
    assert.equal(await flv3u.text(), "do:flv:pi3utr:/flv");

    assert.equal(doCalls.filter((call) => call.label === "live").map((call) => call.id).join(","), "pi2nos,pi3utr");
    assert.equal(doCalls.filter((call) => call.label === "aprs").length, 2);
    assert.equal(doCalls.filter((call) => call.label === "flv").map((call) => call.id).join(","), "pi2nos,pi3utr");

    const preflight = await worker.fetch(new Request("https://edge.test/api/live/whep", {
      method: "OPTIONS",
      headers: {
        Origin: "https://app.test",
        "Access-Control-Request-Headers": "content-type"
      }
    }), env);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "https://app.test");

    const notFound = await worker.fetch(new Request("https://edge.test/some/static/file"), env);
    assert.equal(notFound.status, 404);

    const failed = await worker.fetch(new Request("https://edge.test/history/fail"), env);
    assert.equal(failed.status, 502);

    const disallowedOrigin = await worker.fetch(new Request("https://edge.test/api/info", {
      headers: { Origin: "https://other.test" }
    }), env);
    assert.equal(disallowedOrigin.headers.get("Access-Control-Allow-Origin"), null);

    const invalid = await worker.fetch(new Request("https://edge.test/api/info"), {});
    assert.equal(invalid.status, 503);

    const allowedReferer = await worker.fetch(new Request("https://edge.test/api/info", {
      headers: { Referer: "https://app.test/#/map/pi2nos" }
    }), env);
    assert.equal(allowedReferer.status, 200);

    const disallowedReferer = await worker.fetch(new Request("https://edge.test/api/info", {
      headers: { Referer: "https://evil.test/" }
    }), env);
    assert.equal(disallowedReferer.status, 403);
    assert.equal((await disallowedReferer.json()).error, "forbidden");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("live events Durable Object fans out one upstream connection and recovers", async () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [
        { id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }
      ]
    })
  };
  const storage = createFakeStorage();
  const ctx = createFakeCtx(storage);
  const upstream = createUpstreamSseMock();
  const originalFetch = globalThis.fetch;
  let rejectNext = false;
  globalThis.fetch = async (url, init) => {
    if (rejectNext) {
      rejectNext = false;
      upstream.calls.push({ url: String(url), init, failed: true });
      throw new Error("upstream offline");
    }
    return upstream.fetchMock(url, init);
  };

  try {
    const live = new LiveEventsDurableObject(ctx, env);
    const responseA = await live.fetch(new Request("https://live-events.internal/events?repeaterId=pi2nos"));
    assert.equal(responseA.status, 200);
    assert.equal(responseA.headers.get("Content-Type"), "text/event-stream");
    assert.equal(responseA.headers.get("Cache-Control"), "no-cache, no-transform");

    await waitFor(() => upstream.calls.length === 1);
    assert.equal(upstream.calls[0].url, "https://pi2nos.hamnet.nl/api/events");
    assert.equal(upstream.calls[0].init.headers.get("Accept"), "text/event-stream");

    const readerA = startReading(responseA);
    const frame1 = JSON.stringify({
      connected: true,
      events: { "Logic:transmit": { event: "Logic:transmit", time: "1", tx: "0" } },
      updated: "2027-01-01T12:00:00Z"
    });
    upstream.streams[0].enqueue(Encoder.encode("data: " + frame1 + "\n\n"));
    await readUntil(readerA, (text) => text.includes(frame1));

    const responseB = await live.fetch(new Request("https://live-events.internal/events?repeaterId=pi2nos"));
    const readerB = startReading(responseB);
    await readUntil(readerB, (text) => text.includes(frame1));

    const frame2 = JSON.stringify({
      connected: true,
      events: { "Logic:transmit": { event: "Logic:transmit", time: "2", tx: "1" } },
      updated: "2027-01-01T12:00:01Z"
    });
    upstream.streams[0].enqueue(Encoder.encode("data: " + frame2 + "\n\n"));
    await readUntil(readerA, (text) => text.includes(frame2));
    await readUntil(readerB, (text) => text.includes(frame2));
    assert.equal(upstream.calls.length, 1);

    await readerA.reader.cancel();
    await readerB.reader.cancel();
    await flushMicrotasks();
    assert.equal(typeof storage.alarmValue(), "number");
    await live.alarm();
    assert.equal(live.active, false);
    assert.equal(storage.alarmValue(), null);

    const persisted = JSON.parse(await storage.get("liveEventsState"));
    assert.equal(persisted.frameRaw, frame2);

    rejectNext = true;
    const cold = new LiveEventsDurableObject(ctx, env);
    const responseC = await cold.fetch(new Request("https://live-events.internal/events?repeaterId=pi2nos"));
    const readerC = startReading(responseC);
    await readUntil(readerC, (text) => text.includes(frame2));
    await waitFor(() => upstream.calls.length === 2);
    await waitFor(() => upstream.calls.length === 3, 3000);
    assert.equal(upstream.calls[2].url, "https://pi2nos.hamnet.nl/api/events");
    assert.equal(upstream.calls[2].init.headers.get("Last-Event-ID"), null);

    const frame3 = JSON.stringify({
      connected: true,
      events: { "Logic:transmit": { event: "Logic:transmit", time: "3", tx: "0" } },
      updated: "2027-01-01T12:00:02Z"
    });
    upstream.streams[1].enqueue(Encoder.encode("id: 42\ndata: " + frame3 + "\n\n"));
    await readUntil(readerC, (text) => text.includes(frame3));

    upstream.streams[1].close();
    await waitFor(() => upstream.calls.length === 4, 3000);
    assert.equal(upstream.calls[3].init.headers.get("Last-Event-ID"), "42");

    await readerC.reader.cancel();
    await cold.alarm();
    assert.equal(cold.active, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function createFakeSocket() {
  let readableController = null;
  const written = [];
  const readable = new ReadableStream({
    start(controller) {
      readableController = controller;
    }
  });
  const writable = new WritableStream({
    write(chunk) {
      written.push(new TextDecoder().decode(chunk));
    }
  });
  let closed = false;
  return {
    opened: Promise.resolve(),
    closed: new Promise(() => { }),
    readable,
    writable,
    written,
    push(text) {
      readableController.enqueue(Encoder.encode(text));
    },
    close() {
      if (closed) return;
      closed = true;
      try { readableController.close(); } catch (error) { }
    }
  };
}

test("APRS Durable Object ingests sockets, serves snapshots and SSE, and persists", async () => {
  const defaultsRaw = await readFile(new URL("../config/worker.defaults.json", import.meta.url), "utf8");
  const defaults = JSON.parse(defaultsRaw);
  const aprsConfig = {
    ...defaults.aprs,
    sources: [{ host: "rotate.aprs2.net", port: 14580, filter: "r/52/05/300", callsign: "pc7x" }],
    bannedAPRSStations: ["B4NN3D"],
    bannedAPRSTrackStations: [],
    sseMaxDurationSeconds: 2,
    heartbeatSeconds: 1,
    idleShutdownMilliseconds: 300000
  };
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }],
      aprs: aprsConfig
    })
  };

  const sockets = [];
  const connectOptions = [];
  globalThis.__cloudflareSocketsConnect = (options) => {
    connectOptions.push(options);
    const socket = createFakeSocket();
    sockets.push(socket);
    return socket;
  };

  const storage = createFakeStorage();
  const ctx = createFakeCtx(storage);
  let doInstance = null;
  let coldInstance = null;

  try {
    doInstance = new AprsDurableObject(ctx, env);
    const initialStations = await doInstance.fetch(new Request("https://worker.test/api/aprs/stations"));
    assert.equal(initialStations.status, 200);
    const initialBody = await initialStations.json();
    assert.equal(initialBody.event, "Proxy:stationList");
    assert.deepEqual(initialBody.aprsQrvList, []);

    await waitFor(() => sockets.length === 1);
    await waitFor(() => doInstance.sourceConnections.size === 1);
    assert.equal(sockets[0].written[0], "user pc7x -1 pc7x.repeaters 1.0 filter r/52/05/300\r\n");
    assert.deepEqual(connectOptions[0], { hostname: "rotate.aprs2.net", port: 14580 });

    const health = await doInstance.fetch(new Request("https://worker.test/api/aprs/health"));
    const healthBody = await health.json();
    assert.equal(healthBody.hasSnapshot, true);
    assert.equal(healthBody.sources.length, 1);
    assert.equal(healthBody.sources[0].connected, true);
    assert.equal(healthBody.sources[0].host, "rotate.aprs2.net");
    assert.equal(typeof healthBody.ingestAliveAgeSeconds, "number");
    assert.equal(healthBody.ingestActive, true);
    assert.equal(healthBody.ingestDesired, true);
    assert.equal(typeof healthBody.lastDemandAt, "string");
    assert.equal(typeof healthBody.lastDemandAgeSeconds, "number");
    assert.equal(typeof healthBody.lastCleanupAt, "string");
    assert.equal(typeof healthBody.lastCleanupAgeSeconds, "number");
    assert.equal(typeof healthBody.lastPersistAt, "string");
    assert.equal(typeof healthBody.lastPersistAgeSeconds, "number");
    assert.equal(healthBody.lastPersistError, null);
    assert.equal(typeof healthBody.nextAlarmAt, "string");
    assert.equal(typeof healthBody.nextAlarmInSeconds, "number");
    assert.equal(healthBody.trackedStationCount, 0);
    assert.equal(healthBody.waypointCount, 0);
    assert.equal(healthBody.qrvStationCount, 0);

    sockets[0].push("PC7X>APRS:!4903.50N/07201.75W-pi2nos voice\r\n");
    await flushMicrotasks();

    const stations = await doInstance.fetch(new Request("https://worker.test/api/aprs/stations"));
    const stationsBody = await stations.json();
    assert.equal(stationsBody.aprsQrvList.length, 1);
    assert.equal(stationsBody.aprsQrvList[0].call, "PC7X");
    assert.equal(stationsBody.aprsQrvList[0].repeater, "pi2nos");
    assert.equal(stationsBody.aprsTrackedList.length, 1);

    const populatedHealth = await (await doInstance.fetch(
      new Request("https://worker.test/api/aprs/health"))).json();
    assert.equal(populatedHealth.trackedStationCount, 1);
    assert.equal(populatedHealth.waypointCount, 1);
    assert.equal(populatedHealth.qrvStationCount, 1);

    const eventsResponse = await doInstance.fetch(new Request("https://worker.test/api/aprs/events", {
      headers: { "Last-Event-ID": "1" }
    }));
    assert.equal(eventsResponse.status, 200);
    assert.equal(eventsResponse.headers.get("Content-Type"), "text/event-stream");
    assert.equal(eventsResponse.headers.get("Cache-Control"), "no-cache, no-transform");
    const eventReader = startReading(eventsResponse);
    await readUntil(eventReader, (text) =>
      text.startsWith("retry: 1000\n\n") &&
      text.includes("id: 2\ndata:") &&
      text.includes("\"event\":\"Proxy:trackUpdate\""));

    sockets[0].push("PC7X>APRS:!4903.50N/07201.75W-pi2nos qrt\r\n");
    await readUntil(eventReader, (text) => text.includes("\"event\":\"Proxy:qrtStation\""));
    await eventReader.reader.cancel();
    await flushMicrotasks();
    assert.equal(doInstance.clients.size, 0);

    assert.equal(typeof storage.alarmValue(), "number");
    await doInstance.stopIngest();
    assert.equal(storage.alarmValue(), null);

    const persisted = JSON.parse(await storage.get("aprsState"));
    assert.ok(Array.isArray(persisted.events));
    assert.equal(persisted.ingestDesired, false);
    assert.ok(JSON.stringify(persisted.snapshot).includes("PC7X"));

    coldInstance = new AprsDurableObject(ctx, env);
    const coldStations = await coldInstance.fetch(new Request("https://worker.test/api/aprs/stations"));
    const coldBody = await coldStations.json();
    assert.equal(coldBody.aprsTrackedList.length, 1);
    await coldInstance.stopIngest();

    sockets[0].close();
  } finally {
    if (doInstance && doInstance.ingestActive) {
      try { await doInstance.stopIngest(); } catch (error) { }
    }
    if (coldInstance && coldInstance.ingestActive) {
      try { await coldInstance.stopIngest(); } catch (error) { }
    }
    for (const socket of sockets) {
      try { socket.close(); } catch (error) { }
    }
    delete globalThis.__cloudflareSocketsConnect;
  }
});

test("APRS Durable Object alarm resumes ingest after eviction and honors stopped state", async () => {
  const defaultsRaw = await readFile(new URL("../config/worker.defaults.json", import.meta.url), "utf8");
  const defaults = JSON.parse(defaultsRaw);
  const aprsConfig = {
    ...defaults.aprs,
    sources: [{ host: "rotate.aprs2.net", port: 14580, filter: "r/52/05/300", callsign: "pc7x" }],
    bannedAPRSStations: [],
    bannedAPRSTrackStations: [],
    sseMaxDurationSeconds: 2,
    heartbeatSeconds: 1,
    idleShutdownMilliseconds: 300000
  };
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }],
      aprs: aprsConfig
    })
  };

  const sockets = [];
  globalThis.__cloudflareSocketsConnect = () => {
    const socket = createFakeSocket();
    sockets.push(socket);
    return socket;
  };

  const storage = createFakeStorage();
  const ctx = createFakeCtx(storage);
  let first = null;
  let resumed = null;
  let afterStop = null;

  try {
    first = new AprsDurableObject(ctx, env);
    await first.fetch(new Request("https://worker.test/api/aprs/stations"));
    await waitFor(() => sockets.length === 1);
    await waitFor(() => first.sourceConnections.size === 1);
    const activeState = JSON.parse(await storage.get("aprsState"));
    assert.equal(activeState.ingestDesired, true);
    assert.equal(typeof storage.alarmValue(), "number");

    evictAprsInstance(first);
    resumed = new AprsDurableObject(ctx, env);
    assert.equal(resumed.ingestActive, false);
    await resumed.alarm();
    assert.equal(resumed.ingestActive, true);
    await waitFor(() => sockets.length === 2);
    await waitFor(() => resumed.sourceConnections.size === 1);

    sockets[1].push("PC7X>APRS:!4903.50N/07201.75W-pi2nos voice\r\n");
    await flushMicrotasks();
    const stationsBody = await (await resumed.fetch(
      new Request("https://worker.test/api/aprs/stations"))).json();
    assert.equal(stationsBody.aprsTrackedList.length, 1);

    await resumed.stopIngest();
    assert.equal(JSON.parse(await storage.get("aprsState")).ingestDesired, false);
    assert.equal(storage.alarmValue(), null);

    afterStop = new AprsDurableObject(ctx, env);
    await afterStop.alarm();
    assert.equal(afterStop.ingestActive, false);
    assert.equal(sockets.length, 2);

    await afterStop.fetch(new Request("https://worker.test/api/aprs/stations"));
    await waitFor(() => sockets.length === 3);
    assert.equal(afterStop.ingestActive, true);
    await afterStop.stopIngest();
  } finally {
    for (const instance of [first, resumed, afterStop]) {
      if (instance && instance.ingestActive) {
        try { await instance.stopIngest(); } catch (error) { }
      }
    }
    for (const socket of sockets) {
      try { socket.close(); } catch (error) { }
    }
    delete globalThis.__cloudflareSocketsConnect;
  }
});

test("APRS Durable Object alarm runs cleanup and idle shutdown clears desired ingest", async () => {
  const defaultsRaw = await readFile(new URL("../config/worker.defaults.json", import.meta.url), "utf8");
  const defaults = JSON.parse(defaultsRaw);
  const makeEnv = (idleShutdownMilliseconds) => ({
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }],
      aprs: {
        ...defaults.aprs,
        sources: [{ host: "rotate.aprs2.net", port: 14580, filter: "r/52/05/300", callsign: "pc7x" }],
        bannedAPRSStations: [],
        bannedAPRSTrackStations: [],
        sseMaxDurationSeconds: 2,
        heartbeatSeconds: 1,
        idleShutdownMilliseconds
      }
    })
  });

  const sockets = [];
  globalThis.__cloudflareSocketsConnect = () => {
    const socket = createFakeSocket();
    sockets.push(socket);
    return socket;
  };

  const storage = createFakeStorage();
  const ctx = createFakeCtx(storage);
  let cleanupInstance = null;
  let idleInstance = null;
  let coldIdleInstance = null;
  let expiredInstance = null;
  let coldExpiredInstance = null;

  try {
    cleanupInstance = new AprsDurableObject(ctx, makeEnv(0));
    await cleanupInstance.fetch(new Request("https://worker.test/api/aprs/stations"));
    await waitFor(() => sockets.length === 1);
    await waitFor(() => cleanupInstance.sourceConnections.size === 1);
    sockets[0].push("PC7X>APRS:!4903.50N/07201.75W-pi2nos voice\r\n");
    await flushMicrotasks();
    const station = cleanupInstance.state.tracker.tracked[0];
    const oldMoment = Date.now() - defaults.aprs.stationExpiryMilliseconds - 1000;
    station.mom = oldMoment;
    station.mom0 = oldMoment;
    if (cleanupInstance.state.tracker.tracked[0].pos?.length) {
      cleanupInstance.state.tracker.tracked[0].pos[0].mom = oldMoment;
    }
    cleanupInstance.state.tracker.qrv.pi2nos[0].mom = oldMoment;
    cleanupInstance.lastCleanupSec = 0;
    await cleanupInstance.alarm();

    assert.equal(cleanupInstance.state.tracker.tracked.length, 0);
    assert.equal(cleanupInstance.state.tracker.qrv.pi2nos.length, 0);
    assert.ok(cleanupInstance.lastCleanupAt > 0);
    const cleanupHealth = await (await cleanupInstance.fetch(
      new Request("https://worker.test/api/aprs/health"))).json();
    assert.equal(cleanupHealth.trackedStationCount, 0);
    assert.equal(cleanupHealth.waypointCount, 0);
    assert.equal(cleanupHealth.qrvStationCount, 0);
    assert.equal(typeof cleanupHealth.lastCleanupAt, "string");
    assert.equal(typeof cleanupHealth.lastCleanupAgeSeconds, "number");
    await cleanupInstance.stopIngest();

    idleInstance = new AprsDurableObject(ctx, makeEnv(50));
    await idleInstance.fetch(new Request("https://worker.test/api/aprs/stations"));
    await waitFor(() => sockets.length === 2);
    await waitFor(() => idleInstance.sourceConnections.size === 1);
    idleInstance.lastDemandAt = Date.now() - 100;
    idleInstance.state.lastDemandAtMs = idleInstance.lastDemandAt;
    await idleInstance.alarm();
    assert.equal(idleInstance.ingestActive, false);
    assert.equal(storage.alarmValue(), null);
    assert.equal(JSON.parse(await storage.get("aprsState")).ingestDesired, false);

    coldIdleInstance = new AprsDurableObject(ctx, makeEnv(50));
    await coldIdleInstance.alarm();
    assert.equal(coldIdleInstance.ingestActive, false);
    assert.equal(sockets.length, 2);

    expiredInstance = new AprsDurableObject(ctx, makeEnv(50));
    await expiredInstance.fetch(new Request("https://worker.test/api/aprs/stations"));
    await waitFor(() => sockets.length === 3);
    await waitFor(() => expiredInstance.sourceConnections.size === 1);
    expiredInstance.lastDemandAt = Date.now() - 1000;
    expiredInstance.state.lastDemandAtMs = expiredInstance.lastDemandAt;
    await expiredInstance.persist();
    evictAprsInstance(expiredInstance);

    coldExpiredInstance = new AprsDurableObject(ctx, makeEnv(50));
    await coldExpiredInstance.alarm();
    assert.equal(coldExpiredInstance.ingestActive, false);
    assert.equal(storage.alarmValue(), null);
    assert.equal(sockets.length, 3);
    assert.equal(JSON.parse(await storage.get("aprsState")).ingestDesired, false);
  } finally {
    for (const instance of [
      cleanupInstance, idleInstance, coldIdleInstance,
      expiredInstance, coldExpiredInstance
    ]) {
      if (instance && instance.ingestActive) {
        try { await instance.stopIngest(); } catch (error) { }
      }
    }
    for (const socket of sockets) {
      try { socket.close(); } catch (error) { }
    }
    delete globalThis.__cloudflareSocketsConnect;
  }
});

function createFakeCache() {
  const store = new Map();
  let puts = 0;
  const keyOf = (key) => typeof key === "string" ? key : key.url;
  return {
    store,
    get puts() { return puts; },
    async match(key) {
      const entry = store.get(keyOf(key));
      return entry ? entry.clone() : undefined;
    },
    async put(key, response) {
      const buffer = await response.arrayBuffer();
      store.set(keyOf(key), new Response(buffer, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      }));
      puts++;
    },
    async delete(key) {
      store.delete(keyOf(key));
    }
  };
}

function createBackgroundCtx(storage = null) {
  const pending = [];
  const ctx = {
    storage: storage ?? createFakeStorage(),
    blockConcurrencyWhile(callback) {
      return Promise.resolve(callback());
    },
    waitUntil(promise) {
      pending.push(Promise.resolve(promise));
    },
    async flush() {
      await Promise.allSettled(pending.splice(0));
    }
  };
  return ctx;
}

test("worker edge-caches metadata, profile data, and audio with range support", async () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }]
    })
  };

  let hamnetCalls = 0;
  let infoCalls = 0;
  let audioCalls = 0;
  let configCalls = 0;
  const upstreamRequests = [];
  const originalFetch = globalThis.fetch;
  const previousCaches = globalThis.caches;
  const fakeCache = createFakeCache();
  globalThis.caches = { default: fakeCache };

  const audioBytes = new Uint8Array(100);
  for (let index = 0; index < audioBytes.length; index++) audioBytes[index] = index;

  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    const headers = init.headers instanceof Headers ? init.headers : new Headers(init.headers ?? {});
    upstreamRequests.push({ url: target, method: init.method ?? "GET", headers });
    const pathname = new URL(target).pathname;

    if (pathname.endsWith("/metadata/hamnet.json")) {
      hamnetCalls++;
      return new Response(JSON.stringify({ type: "FeatureCollection", features: [], sequence: hamnetCalls }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-cache",
          "Vary": "Accept-Encoding",
          "ETag": "\"hamnet-1\""
        }
      });
    }
    if (pathname.endsWith("/api/info")) {
      infoCalls++;
      return new Response(JSON.stringify({ sequence: infoCalls }), {
        status: 200,
        headers: { "Content-Type": "application/json", "ETag": "\"info-1\"" }
      });
    }
    if (pathname.endsWith("/history/audio/test.mp3")) {
      audioCalls++;
      return new Response(audioBytes, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=0",
          "ETag": "\"audio-1\""
        }
      });
    }
    if (pathname.endsWith("/api/config")) {
      configCalls++;
      return new Response("server error", { status: 500, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("not found", { status: 404 });
  };

  try {
    const ctx = createBackgroundCtx();

    const hamnetFirst = await worker.fetch(new Request("https://edge.test/metadata/hamnet.json", {
      headers: { Origin: "https://app.test" }
    }), env, ctx);
    assert.equal(hamnetFirst.status, 200);
    assert.equal(hamnetFirst.headers.get("Cache-Control"), "public, max-age=300");
    assert.equal(hamnetFirst.headers.get("Vary"), null);
    assert.equal(hamnetFirst.headers.get("Access-Control-Allow-Origin"), "*");
    assert.equal((await hamnetFirst.json()).sequence, 1);
    await ctx.flush();
    assert.equal(fakeCache.puts, 1);
    assert.ok(fakeCache.store.has("https://edge.test/metadata/hamnet.json"));
    assert.equal(upstreamRequests[0].headers.get("Accept-Encoding"), "identity");

    const hamnetSecond = await worker.fetch(new Request("https://edge.test/metadata/hamnet.json"), env, ctx);
    assert.equal((await hamnetSecond.json()).sequence, 1);
    assert.equal(hamnetCalls, 1);

    const hamnetConditional = await worker.fetch(new Request("https://edge.test/metadata/hamnet.json", {
      headers: { "If-None-Match": "\"hamnet-1\"" }
    }), env, ctx);
    assert.equal(hamnetConditional.status, 304);
    assert.equal(hamnetConditional.headers.get("ETag"), "\"hamnet-1\"");
    assert.equal(hamnetCalls, 1);

    const configErrorOne = await worker.fetch(new Request("https://edge.test/api/config"), env, ctx);
    const configErrorTwo = await worker.fetch(new Request("https://edge.test/api/config"), env, ctx);
    assert.equal(configErrorOne.status, 500);
    assert.equal(configErrorTwo.status, 500);
    assert.equal(configCalls, 2);

    const infoPostOne = await worker.fetch(new Request("https://edge.test/api/info", { method: "POST" }), env, ctx);
    const infoPostTwo = await worker.fetch(new Request("https://edge.test/api/info", { method: "POST" }), env, ctx);
    assert.equal(infoPostOne.status, 200);
    assert.equal(infoPostTwo.status, 200);
    assert.equal(infoCalls, 2);

    const firstRange = await worker.fetch(new Request("https://edge.test/history/audio/test.mp3", {
      headers: { Range: "bytes=10-19" }
    }), env, ctx);
    assert.equal(firstRange.status, 206);
    assert.equal(firstRange.headers.get("Content-Range"), "bytes 10-19/100");
    assert.equal(firstRange.headers.get("Content-Length"), "10");
    assert.match(firstRange.headers.get("Cache-Control"), /max-age=28800, immutable/);
    assert.deepEqual(Array.from(new Uint8Array(await firstRange.arrayBuffer())), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    await ctx.flush();
    assert.equal(audioCalls, 1);
    const audioRequest = upstreamRequests.find((entry) => entry.url.endsWith("/history/audio/test.mp3"));
    assert.equal(audioRequest.headers.get("Range"), null);
    assert.equal(audioRequest.headers.get("Accept-Encoding"), "identity");

    const secondRange = await worker.fetch(new Request("https://edge.test/history/audio/test.mp3", {
      headers: { Range: "bytes=90-" }
    }), env, ctx);
    assert.equal(secondRange.status, 206);
    assert.equal(secondRange.headers.get("Content-Range"), "bytes 90-99/100");
    assert.deepEqual(Array.from(new Uint8Array(await secondRange.arrayBuffer())), [90, 91, 92, 93, 94, 95, 96, 97, 98, 99]);
    assert.equal(audioCalls, 1);

    const fullAudio = await worker.fetch(new Request("https://edge.test/history/audio/test.mp3"), env, ctx);
    assert.equal(fullAudio.status, 200);
    assert.equal(fullAudio.headers.get("Accept-Ranges"), "bytes");
    assert.equal((await fullAudio.arrayBuffer()).byteLength, 100);
    assert.equal(audioCalls, 1);

    const invalidRange = await worker.fetch(new Request("https://edge.test/history/audio/test.mp3", {
      headers: { Range: "bytes=200-300" }
    }), env, ctx);
    assert.equal(invalidRange.status, 416);
    assert.equal(invalidRange.headers.get("Content-Range"), "bytes */100");

    const headAudio = await worker.fetch(new Request("https://edge.test/history/audio/test.mp3", { method: "HEAD" }), env, ctx);
    assert.equal(headAudio.status, 200);
    assert.equal(headAudio.body, null);
    assert.equal(audioCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousCaches === undefined) delete globalThis.caches;
    else globalThis.caches = previousCaches;
  }
});

test("worker caches remaining API and metadata paths and skips expired audio probing", async () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }]
    })
  };

  const originalFetch = globalThis.fetch;
  const previousCaches = globalThis.caches;
  const fakeCache = createFakeCache();
  globalThis.caches = { default: fakeCache };
  const upstreamRequests = [];
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    const headers = init.headers instanceof Headers ? init.headers : new Headers(init.headers ?? {});
    upstreamRequests.push({ url: target, headers });
    if (target.endsWith("/history/audio/1000000000.mp3")) {
      const hasRange = headers.has("Range");
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: hasRange ? 206 : 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=3600",
          "Accept-Ranges": "bytes"
        }
      });
    }
    return new Response(JSON.stringify({ url: target }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const ctx = createBackgroundCtx();
    const upstreamBefore = upstreamRequests.length;
    const expiredRange = await worker.fetch(new Request("https://edge.test/history/audio/1000000000.mp3", {
      headers: { Range: "bytes=0-1" }
    }), env, ctx);
    assert.equal(expiredRange.status, 206);
    assert.equal(upstreamRequests.length - upstreamBefore, 1);
    assert.equal(upstreamRequests[upstreamBefore].headers.get("Range"), "bytes=0-1");
    assert.equal(fakeCache.puts, 0);

    const expiredFull = await worker.fetch(new Request("https://edge.test/history/audio/1000000000.mp3"), env, ctx);
    assert.equal(expiredFull.status, 200);
    assert.equal(expiredFull.headers.get("Cache-Control"), "no-store");
    assert.equal(upstreamRequests.length - upstreamBefore, 2);
    assert.equal(fakeCache.puts, 0);

    const historyUrl = "https://edge.test/api/history?from=a&to=b";
    await worker.fetch(new Request(historyUrl), env, ctx);
    await ctx.flush();
    const historySecond = await worker.fetch(new Request(historyUrl), env, ctx);
    assert.equal(historySecond.status, 200);
    assert.equal(historySecond.headers.get("Cache-Control"), "public, max-age=10");
    assert.equal(upstreamRequests.filter((entry) => entry.url.includes("/api/history?")).length, 1);

    await worker.fetch(new Request("https://edge.test/api/history?from=c&to=d"), env, ctx);
    assert.equal(upstreamRequests.filter((entry) => entry.url.includes("/api/history?")).length, 2);

    await worker.fetch(new Request("https://edge.test/metadata/other.json"), env, ctx);
    await ctx.flush();
    const metadataSecond = await worker.fetch(new Request("https://edge.test/metadata/other.json"), env, ctx);
    assert.equal(metadataSecond.status, 200);
    assert.equal(metadataSecond.headers.get("Cache-Control"), "public, max-age=300");
    assert.equal(upstreamRequests.filter((entry) => entry.url.endsWith("/metadata/other.json")).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousCaches === undefined) delete globalThis.caches;
    else globalThis.caches = previousCaches;
  }
});

test("worker coalesces concurrent cache misses into one upstream request", async () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }]
    })
  };

  const originalFetch = globalThis.fetch;
  const previousCaches = globalThis.caches;
  const fakeCache = createFakeCache();
  globalThis.caches = { default: fakeCache };
  let upstreamCalls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async () => {
    upstreamCalls++;
    await gate;
    return new Response(JSON.stringify({ sequence: upstreamCalls }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const ctx = createBackgroundCtx();
    const url = "https://edge.test/api/history?from=1&to=2";
    const first = worker.fetch(new Request(url), env, ctx);
    const second = worker.fetch(new Request(url), env, ctx);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(upstreamCalls, 1);
    release();
    const responses = await Promise.all([first, second]);
    await ctx.flush();
    assert.equal(upstreamCalls, 1);
    assert.equal(fakeCache.puts, 1);
    assert.equal(responses[0].status, 200);
    assert.equal(responses[1].status, 200);
    assert.deepEqual(await responses[0].json(), { sequence: 1 });
    assert.deepEqual(await responses[1].json(), { sequence: 1 });
  } finally {
    globalThis.fetch = originalFetch;
    if (previousCaches === undefined) delete globalThis.caches;
    else globalThis.caches = previousCaches;
  }
});

function createFlvHeader() {
  return new Uint8Array([0x46, 0x4C, 0x56, 0x01, 0x04, 0, 0, 0, 9, 0, 0, 0, 0]);
}

function createFlvTag(type, timestamp, data) {
  const size = data.length;
  const tag = new Uint8Array(11 + size + 4);
  tag[0] = type & 0x1F;
  tag[1] = (size >>> 16) & 0xFF;
  tag[2] = (size >>> 8) & 0xFF;
  tag[3] = size & 0xFF;
  tag[4] = (timestamp >>> 16) & 0xFF;
  tag[5] = (timestamp >>> 8) & 0xFF;
  tag[6] = timestamp & 0xFF;
  tag[7] = (timestamp >>> 24) & 0xFF;
  tag.set(data, 11);
  const previousTagSize = 11 + size;
  tag[11 + size] = (previousTagSize >>> 24) & 0xFF;
  tag[12 + size] = (previousTagSize >>> 16) & 0xFF;
  tag[13 + size] = (previousTagSize >>> 8) & 0xFF;
  tag[14 + size] = previousTagSize & 0xFF;
  return tag;
}

function concatUint8Arrays(arrays) {
  const total = arrays.reduce((sum, array) => sum + array.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const array of arrays) {
    result.set(array, offset);
    offset += array.length;
  }
  return result;
}

function parseFlvStream(bytes) {
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2]), "FLV");
  const dataOffset = ((bytes[5] << 24) | (bytes[6] << 16) | (bytes[7] << 8) | bytes[8]) >>> 0;
  let offset = dataOffset + 4;
  const tags = [];
  while (offset + 11 <= bytes.length) {
    const type = bytes[offset] & 0x1F;
    const size = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    const total = 11 + size + 4;
    if (offset + total > bytes.length) break;
    const timestamp = (((bytes[offset + 7] << 24) >>> 0) |
      (bytes[offset + 4] << 16) |
      (bytes[offset + 5] << 8) |
      bytes[offset + 6]) >>> 0;
    tags.push({
      type,
      timestamp,
      data: Array.from(bytes.slice(offset + 11, offset + 11 + size))
    });
    offset += total;
  }
  return { headerLength: dataOffset + 4, tags, remaining: bytes.length - offset };
}

function startBinaryReading(response) {
  return {
    bytes: new Uint8Array(0),
    reader: response.body.getReader()
  };
}

async function readBinaryUntil(state, predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate(state.bytes)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error("Timed out reading binary stream; received " + state.bytes.length + " bytes");
    }
    const readPromise = state.reader.read();
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Timed out reading binary stream")), remaining);
    });
    let result;
    try {
      result = await Promise.race([readPromise, timeoutPromise]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    if (result.done) break;
    state.bytes = concatUint8Arrays([state.bytes, result.value]);
  }
}

test("FLV relay shares one upstream stream and replays FLV init tags to later clients", async () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }]
    })
  };

  const upstreamCalls = [];
  const upstreamStreams = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    upstreamCalls.push({ url: String(url), init });
    const stream = new ReadableStream({
      start(controller) {
        upstreamStreams.push(controller);
        const signal = init?.signal;
        if (signal) {
          const onAbort = () => {
            try { controller.error(new Error("aborted")); } catch (error) { }
          };
          if (signal.aborted) onAbort();
          else signal.addEventListener("abort", onAbort, { once: true });
        }
      }
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "video/x-flv" }
    });
  };

  try {
    const storage = createFakeStorage();
    const ctx = createFakeCtx(storage);
    const relay = new FlvRelayDurableObject(ctx, env);

    const responseA = await relay.fetch(new Request("https://flv-relay.internal/flv?repeaterId=pi2nos"));
    assert.equal(responseA.status, 200);
    assert.equal(responseA.headers.get("Content-Type"), "video/x-flv");
    assert.equal(responseA.headers.get("Cache-Control"), "no-cache, no-transform");
    assert.equal(upstreamCalls.length, 1);
    assert.equal(upstreamCalls[0].url, "https://pi2nos.hamnet.nl/api/live/flv");

    const readerA = startBinaryReading(responseA);

    const headerBytes = createFlvHeader();
    const scriptTag = createFlvTag(18, 0, new Uint8Array([0x02, 0x00, 0x0A]));
    const aacSequenceHeader = createFlvTag(8, 0, new Uint8Array([0xAF, 0x00, 0x12, 0x10]));
    const aacFrameOne = createFlvTag(8, 1000, new Uint8Array([0xAF, 0x01, 0x11, 0x22]));
    const aacFrameTwo = createFlvTag(8, 2000, new Uint8Array([0xAF, 0x01, 0x33, 0x44]));
    const aacFrameThree = createFlvTag(8, 2500, new Uint8Array([0xAF, 0x01, 0x55, 0x66]));

    const firstBatch = concatUint8Arrays([headerBytes, scriptTag, aacSequenceHeader]);
    const splitPoint = headerBytes.length + scriptTag.length + 5;
    upstreamStreams[0].enqueue(firstBatch.slice(0, splitPoint));
    await flushMicrotasks();
    upstreamStreams[0].enqueue(concatUint8Arrays([firstBatch.slice(splitPoint), aacFrameOne]));

    const expectedAInitLength = headerBytes.length + scriptTag.length + aacSequenceHeader.length + aacFrameOne.length;
    await readBinaryUntil(readerA, (bytes) => bytes.length >= expectedAInitLength);
    const parsedA = parseFlvStream(readerA.bytes);
    assert.equal(parsedA.remaining, 0);
    assert.deepEqual(parsedA.tags.map((tag) => tag.type), [18, 8, 8]);
    assert.deepEqual(parsedA.tags.map((tag) => tag.timestamp), [0, 0, 1000]);

    const responseB = await relay.fetch(new Request("https://flv-relay.internal/flv?repeaterId=pi2nos"));
    const readerB = startBinaryReading(responseB);
    assert.equal(upstreamCalls.length, 1);

    const initLengthB = headerBytes.length + scriptTag.length + aacSequenceHeader.length;
    await readBinaryUntil(readerB, (bytes) => bytes.length >= initLengthB);
    const parsedBInit = parseFlvStream(readerB.bytes);
    assert.equal(parsedBInit.remaining, 0);
    assert.deepEqual(parsedBInit.tags.map((tag) => tag.type), [18, 8]);
    assert.deepEqual(parsedBInit.tags.map((tag) => tag.timestamp), [0, 0]);
    assert.deepEqual(parsedBInit.tags[1].data, [0xAF, 0x00, 0x12, 0x10]);

    upstreamStreams[0].enqueue(concatUint8Arrays([aacFrameTwo, aacFrameThree]));

    const expectedALength = expectedAInitLength + aacFrameTwo.length + aacFrameThree.length;
    await readBinaryUntil(readerA, (bytes) => bytes.length >= expectedALength);
    const parsedAFinal = parseFlvStream(readerA.bytes);
    assert.deepEqual(parsedAFinal.tags.map((tag) => tag.timestamp), [0, 0, 1000, 2000, 2500]);

    const expectedBLength = initLengthB + aacFrameTwo.length + aacFrameThree.length;
    await readBinaryUntil(readerB, (bytes) => bytes.length >= expectedBLength);
    const parsedBFinal = parseFlvStream(readerB.bytes);
    assert.deepEqual(parsedBFinal.tags.map((tag) => tag.type), [18, 8, 8, 8]);
    assert.deepEqual(parsedBFinal.tags.map((tag) => tag.timestamp), [0, 0, 0, 500]);
    assert.deepEqual(parsedBFinal.tags[3].data, [0xAF, 0x01, 0x55, 0x66]);
    assert.equal(upstreamCalls.length, 1);

    await readerA.reader.cancel();
    await readerB.reader.cancel();
    await flushMicrotasks();
    assert.equal(typeof storage.alarmValue(), "number");
    await relay.alarm();
    assert.equal(relay.active, false);
    assert.equal(storage.alarmValue(), null);
    await waitFor(() => upstreamCalls[0].init.signal.aborted);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("FLV relay returns 502 when the upstream stream is unavailable", async () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: ["*"],
      repeaters: [{ id: "pi2nos", prefix: "/", upstream: "https://pi2nos.hamnet.nl/" }]
    })
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("stream unavailable", { status: 502 });

  try {
    const relay = new FlvRelayDurableObject(createFakeCtx(createFakeStorage()), env);
    const response = await relay.fetch(new Request("https://flv-relay.internal/flv?repeaterId=pi2nos"));
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "upstream unavailable");
    assert.equal(relay.active, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
