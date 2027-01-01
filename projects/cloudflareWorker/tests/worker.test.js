import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { AprsPacketTypes, PacketDecoder } from "../src/aprs-packet-parser.js";
import { AprsStationTracker } from "../src/aprs-station-tracker.js";
import { SseParser } from "../src/sse.js";
import {
  formatIso,
  normalizeAllowedOrigins,
  parseAprsConfig,
  parseWorkerConfig,
  WorkerConfigError
} from "../src/config.js";
import { filterAprsSnapshot } from "../src/aprs-filter.js";
import { isOriginAllowed, isRefererAllowed, jsonResponse, preflightResponse, withCors } from "../src/http.js";
import {
  createCacheKey,
  createNotModifiedResponse,
  createRangeResponse,
  matchesIfNoneMatch,
  parseByteRange,
  prepareCacheHeaders,
  getResponseCachePolicy,
  isKnownWindowExpired,
  resolveWindowedCacheHeaders
} from "../src/cache.js";

function withFakeNow(startMs, run) {
  const originalNow = Date.now;
  let current = startMs;
  Date.now = () => current;
  try {
    return run((next) => { current = next; });
  } finally {
    Date.now = originalNow;
  }
}

test("decodes uncompressed position packets", () => {
  const result = PacketDecoder.decodePacket("PC7X>APRS,WIDE1-1:!4903.50N/07201.75W-Test 001234");
  assert.equal(result.type, AprsPacketTypes.Position);
  const packet = result.packet;
  assert.equal(packet.Station, "PC7X");
  assert.equal(packet.Lat, 49.058333333);
  assert.equal(packet.Lon, -72.029166667);
  assert.equal(packet.SymC, 12);
  assert.equal(packet.SymA, false);
  assert.equal(packet.SymO, null);
  assert.equal(packet.Cmt, "Test 001234");
  assert.equal(packet.isMobileStation(), false);
});

test("decodes uncompressed course, speed, altitude and comment", () => {
  const result = PacketDecoder.decodePacket("PC7X>APRS:!4903.50N/07201.75W>123/045/A=001000Test");
  assert.equal(result.type, AprsPacketTypes.Position);
  assert.equal(result.packet.Alt, 304.8);
  assert.equal(result.packet.Crs, 123);
  assert.equal(result.packet.Spd, 83.3);
  assert.equal(result.packet.Cmt, "Test");
  assert.equal(result.packet.isMobileStation(), true);
  assert.equal(result.packet.isMobileTrackSymbol(), true);
});

test("decodes timestamped position packets", () => {
  const result = PacketDecoder.decodePacket("PC7X>APRS:/092345z4903.50N/07201.75W>Test");
  assert.equal(result.type, AprsPacketTypes.Position);
  assert.equal(result.packet.Lat, 49.058333333);
  assert.equal(result.packet.Lon, -72.029166667);
  assert.equal(result.packet.SymC, 29);
  assert.equal(result.packet.Cmt, "Test");
  const moment = new Date(result.packet.Mom);
  assert.equal(moment.getUTCDate(), 9);
  assert.equal(moment.getUTCHours(), 23);
  assert.equal(moment.getUTCMinutes(), 45);
});

test("decodes compressed position packets", () => {
  const result = PacketDecoder.decodePacket("PC7X>APRS:!/5L!!<*e7>7P[");
  assert.equal(result.type, AprsPacketTypes.Position);
  assert.equal(result.packet.Lat, 49.5);
  assert.equal(result.packet.Lon, -72.750003938);
  assert.equal(result.packet.Prc, 0.12192);
  assert.equal(result.packet.SymC, 29);
  assert.equal(result.packet.Alt, 18.3);
  assert.equal(result.packet.isMobileTrackSymbol(), true);
});

test("decodes Mic-E position packets", () => {
  const result = PacketDecoder.decodePacket("K7RYO-14>6Y4X2T,APRS:`c3a!<6=/hello");
  assert.equal(result.type, AprsPacketTypes.Position);
  const packet = result.packet;
  assert.equal(packet.Station, "K7RYO-14");
  assert.equal(packet.Lat, 69.804);
  assert.equal(packet.Lon, -71.394833333);
  assert.equal(packet.SymC, 28);
  assert.equal(packet.SymA, false);
  assert.equal(packet.Prc, -1);
  assert.equal(packet.Crs, 26);
  assert.equal(packet.Spd, 29.6);
  assert.equal(packet.Cmt, "hello");
});

test("returns invalid or unknown packet types for unusable packets", () => {
  assert.equal(PacketDecoder.decodePacket("PC7X>APRS:!abc").type, AprsPacketTypes.InvalidPosition);
  assert.equal(PacketDecoder.decodePacket("PC7X>APRS:>hello").type, AprsPacketTypes.Unknown);
  assert.equal(PacketDecoder.decodePacket("PC7X:!4903.50N/07201.75W-Test 001234").type, AprsPacketTypes.Unknown);
  assert.equal(PacketDecoder.decodePacket("no header here").type, AprsPacketTypes.Unknown);
});

async function loadDefaults() {
  const raw = await readFile(new URL("../config/worker.defaults.json", import.meta.url), "utf8");
  const defaults = JSON.parse(raw);
  return {
    ...defaults.aprs,
    bannedAPRSStations: [],
    bannedAPRSTrackStations: []
  };
}

test("tracker matches QRV/QRT rules and emits station events", async () => {
  const config = await loadDefaults();
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const start = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(start, (setNow) => {
    const qrv = tracker.processLine("PC7X>APRS:!4903.50N/07201.75W-pi2nos voice", state, start);
    assert.deepEqual(qrv.events.map((event) => event.event), ["Proxy:qrvStation", "Proxy:trackUpdate"]);
    assert.equal(qrv.changed, true);

    setNow(start + 1000);
    const qrt = tracker.processLine("PC7X>APRS:!4903.50N/07201.75W-pi2nos qrt", state, start + 1000);
    assert.deepEqual(qrt.events.map((event) => event.event), ["Proxy:qrtStation"]);
    assert.equal(state.qrv.pi2nos.length, 0);

    const snapshot = tracker.buildSnapshot(state, start + 2000);
    assert.equal(snapshot.event, "Proxy:stationList");
    assert.equal(snapshot.aprsQrvList.length, 0);
    assert.equal(snapshot.aprsTrackedList.length, 1);
  });
});

test("tracker honours rule frequency, forbidden text, exclusions, and banned stations", async () => {
  const config = await loadDefaults();
  config.bannedAPRSStations = ["b4nn3d"];
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const now = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(now, () => {
    const frequencyMatch = tracker.processLine("PA1ABC>APRS:430.125 VOICE calling pi2nos", state, now);
    assert.ok(frequencyMatch.events.some((event) => event.event === "Proxy:qrvStation" && event.repeater === "pi2nos"));

    const excluded = tracker.processLine("PI2NOS>APRS:430.125 VOICE calling pi2nos", state, now);
    assert.equal(excluded.events.some((event) => event.event === "Proxy:qrvStation"), false);

    const banned = tracker.processLine("B4NN3D>APRS:430.125 VOICE calling pi2nos", state, now);
    assert.equal(banned.events.some((event) => event.event === "Proxy:qrvStation"), false);

    const forbidden = tracker.processLine("PA2DEF>APRS:430.275 VOICE www.coversity.nl", state, now);
    assert.equal(forbidden.events.some((event) => event.event === "Proxy:qrvStation" && event.repeater === "pi2non"), false);
  });
});

test("tracker appends, replaces, and resets mobile track positions", async () => {
  const config = await loadDefaults();
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const start = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(start, (setNow) => {
    const first = tracker.processLine("PA1ABC>APRS:430.125 VOICE pi2nos", state, start);
    assert.ok(first.events.some((event) => event.event === "Proxy:qrvStation"));

    const position = (lat, lon) => "PA1ABC>APRS:!" + lat + "N/" + lon + "W>tracked";

    setNow(start + 1000);
    tracker.processLine(position("5200.00", "00500.00"), state, start + 1000);
    assert.equal(state.tracked.length, 1);
    assert.equal(state.tracked[0].pos.length, 1);

    setNow(start + 61000);
    const appendResult = tracker.processLine(position("5200.06", "00500.00"), state, start + 61000);
    assert.ok(appendResult.events.some((event) => event.event === "Proxy:trackUpdate" && event.reset !== true));
    assert.equal(state.tracked[0].pos.length, 2);

    setNow(start + 66000);
    const replaceResult = tracker.processLine(position("5200.07", "00500.00"), state, start + 66000);
    const replaceEvent = replaceResult.events.find((event) => event.event === "Proxy:trackUpdate");
    assert.equal(replaceEvent.pos.repl, true);
    assert.equal(state.tracked[0].pos.length, 2);
    assert.equal(state.tracked[0].pos[1].repl, false);

    setNow(start + 71000);
    tracker.processLine(position("5200.09", "00500.00"), state, start + 71000);
    assert.equal(state.tracked[0].pos.length, 3);

    setNow(start + 76000);
    tracker.processLine("PA2XYZ>APRS:430.125 VOICE pi2nos", state, start + 76000);
    tracker.processLine("PA2XYZ>APRS:!5200.00N/00500.00W-test comment", state, start + 76000);
    const nonMobile = tracker.processLine("PA2XYZ>APRS:!5201.00N/00500.00W-test comment", state, start + 76000);
    const resetEvent = nonMobile.events.find((event) => event.event === "Proxy:trackUpdate");
    assert.equal(resetEvent.reset, true);
    const nonMobileStation = state.tracked.find((station) => station.call === "PA2XYZ");
    assert.equal(nonMobileStation.pos.length, 1);
    assert.equal(nonMobileStation.pos[0].lat, 52.016666667);
  });
});

test("tracker rejects North Sea restricted positions and expires old stations", async () => {
  const config = await loadDefaults();
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const start = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(start, (setNow) => {
    tracker.processLine("PA1ABC>APRS:430.125 VOICE pi2nos", state, start);
    const restricted = tracker.processLine("PA1ABC>APRS:!5200.00N/00300.00E>tracked", state, start);
    assert.equal(restricted.events.some((event) => event.event === "Proxy:trackUpdate"), false);

    setNow(start + 1000);
    tracker.processLine("PA1ABC>APRS:!5000.00N/00500.00W>tracked", state, start + 1000);
    assert.equal(state.tracked.length, 1);

    const expiry = config.stationExpiryMilliseconds;
    const expiredAt = start + 1000 + expiry + 1;
    assert.equal(tracker.buildSnapshot(state, expiredAt).aprsTrackedList.length, 0);
    assert.equal(tracker.cleanup(state, expiredAt), true);
    assert.equal(state.tracked.length, 0);
    assert.equal(state.qrv.pi2nos.length, 0);
  });
});

test("tracker resets only the jumping SSID track and sanitizes existing jumps", async () => {
  const config = await loadDefaults();
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const start = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(start, (setNow) => {
    setNow(start);
    tracker.processLine("PA1ABC-7>APRS:!5200.00N/00500.00W>tracked", state, start);
    tracker.processLine("PA1ABC-9>APRS:!5100.00N/00400.00W>tracked", state, start);

    setNow(start + 61000);
    tracker.processLine("PA1ABC-7>APRS:!5200.60N/00500.00W>tracked", state, start + 61000);
    assert.equal(state.tracked.find((station) => station.call === "PA1ABC-7").pos.length, 2);

    setNow(start + 121000);
    const jump = tracker.processLine(
      "PA1ABC-7>APRS:!5203.00N/00500.00W>tracked", state, start + 121000);
    const jumpEvent = jump.events.find((event) => event.event === "Proxy:trackUpdate");
    assert.equal(jumpEvent.reset, true);
    assert.equal(jumpEvent.pos.repl, false);
    const jumpTrack = state.tracked.find((station) => station.call === "PA1ABC-7");
    assert.equal(jumpTrack.pos.length, 1);
    assert.equal(jumpTrack.pos[0].lat, 52.05);

    const otherSsid = state.tracked.find((station) => station.call === "PA1ABC-9");
    assert.equal(otherSsid.pos.length, 1);
    assert.equal(otherSsid.pos[0].lat, 51.0);

    setNow(start + 181000);
    tracker.processLine("PA1ABC-7>APRS:!5203.60N/00500.00W>tracked", state, start + 181000);
    assert.equal(jumpTrack.pos.length, 2);

    const persistedJump = {
      call: "PA1DEF-7",
      mom: start + 181000,
      mom0: start,
      pos: [
        { lat: 52.0, lon: 5.0, mom: start, symA: false, symC: 29, symO: null, repl: false },
        { lat: 52.05, lon: 5.0, mom: start + 1000, symA: false, symC: 29, symO: null, repl: false },
        { lat: 52.051, lon: 5.0, mom: start + 61000, symA: false, symC: 29, symO: null, repl: false }
      ]
    };
    const snapshot = tracker.buildSnapshot({ qrv: {}, tracked: [persistedJump], echolink: [] }, start + 62000);
    assert.equal(snapshot.aprsTrackedList[0].pos.length, 2);
    assert.equal(snapshot.aprsTrackedList[0].pos[0].lat, 52.05);
  });
});

test("tracker cleanup prunes old waypoints and caps track history", async () => {
  const config = await loadDefaults();
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const now = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(now, () => {
    tracker.processLine("PA1ABC>APRS:430.125 VOICE pi2nos", state, now);
    tracker.processLine("PA1ABC>APRS:!5200.00N/00500.00W>tracked", state, now);
    assert.equal(state.tracked.length, 1);
    const station = state.tracked[0];
    const base = station.pos[0];
    station.mom0 = now - 1000;
    station.mom = now;
    station.pos = [
      { ...base, mom: now - 7200000, lat: 52.0, lon: 5.0 },
      { ...base, mom: now - 3600001, lat: 52.01, lon: 5.0 },
      { ...base, mom: now, lat: 52.02, lon: 5.0 }
    ];

    assert.equal(tracker.cleanup(state, now), true);
    assert.equal(state.tracked[0].pos.length, 1);
    assert.equal(state.tracked[0].pos[0].lat, 52.02);

    const positions = [];
    for (let index = 0; index < 730; index++) {
      positions.push({
        ...base,
        mom: now - (730 - index) * 1000,
        lat: 52 + index * 0.00001,
        lon: 5.0
      });
    }
    state.tracked[0].pos = positions;
    tracker.cleanup(state, now);
    assert.equal(state.tracked[0].pos.length, 720);
    assert.equal(state.tracked[0].pos[0].lat, positions[10].lat);
  });
});

test("tracker filters station lists and keeps snapshot shape", async () => {
  const config = await loadDefaults();
  const tracker = new AprsStationTracker(config);
  const state = tracker.emptyState();
  const now = Date.UTC(2027, 0, 1, 12, 0, 0);

  withFakeNow(now, () => {
    tracker.processLine("PC7X>APRS:!4903.50N/07201.75W-pi2nos Test", state, now);
    const snapshot = tracker.buildSnapshot(state, now);
    assert.deepEqual(Object.keys(snapshot), ["event", "echolinkList", "aprsQrvList", "aprsTrackedList"]);
    assert.equal(snapshot.aprsQrvList[0].repeater, "pi2nos");
  });
});

test("SSE parser handles chunking, comments, multi-line data, ids, and retry", () => {
  const parser = new SseParser();
  const events = [];

  parser.feed(": comment\r\ndata: {\"a\":", (event) => events.push(event));
  assert.equal(events.length, 0);
  parser.feed("1}\r\n\r\n", (event) => events.push(event));
  assert.equal(events.length, 1);
  assert.equal(events[0].data, "{\"a\":1}");
  assert.equal(events[0].id, undefined);

  parser.feed("id: 7\r\nretry: 1500\r\ndata: second line\r\n\r\n", (event) => events.push(event));
  assert.equal(events.length, 2);
  assert.equal(events[1].data, "second line");
  assert.equal(events[1].id, "7");
  assert.equal(parser.retry, 1500);
  assert.equal(parser.lastEventId, "7");

  parser.feed("data: one\ndata: two\n\ndata: three\n\n", (event) => events.push(event));
  assert.equal(events.length, 4);
  assert.equal(events[2].data, "one\ntwo");
  assert.equal(events[3].data, "three");
});

test("worker config parses repeaters, prefixes, origins, and APRS settings", () => {
  const env = {
    WORKER_CONFIG: JSON.stringify({
      allowedOrigins: "https://a.test; https://b.test",
      repeaters: [
        { id: "pi2nos", prefix: "", upstream: "https://pi2nos.hamnet.nl" },
        { id: "pi3utr", prefix: "pi3utr/", upstream: "https://pi3utr.hamnet.nl/" }
      ],
      aprs: {
        sources: [
          { host: "rotate.aprs2.net", port: 14580, filter: "r/52/05/300", callsign: "pc7x" }
        ],
        repeaters: { pi2nos: { qrRules: [] } },
        bannedAPRSStations: ["B4NN3D"],
        bannedAPRSTrackStations: ["PI4NOS"]
      }
    })
  };

  const config = parseWorkerConfig(env);
  assert.deepEqual(config.allowedOrigins, ["https://a.test", "https://b.test"]);
  assert.deepEqual(config.repeaters.map((entry) => entry.id), ["pi3utr", "pi2nos"]);
  assert.equal(config.repeaters[0].prefix, "/pi3utr/");
  assert.equal(config.repeaters[1].prefix, "/");
  assert.equal(config.repeaters[0].eventsUrl, "https://pi3utr.hamnet.nl/api/events");

  const aprs = parseAprsConfig(config);
  assert.equal("passcode" in aprs.sources[0], false);
  assert.equal(aprs.heartbeatSeconds, 20);
  assert.equal(aprs.sseMaxDurationSeconds, 25);
  assert.equal(aprs.bannedAPRSStations[0], "B4NN3D");
  assert.equal(aprs.bannedAPRSTrackStations[0], "PI4NOS");
  assert.equal(aprs.maxTrackPositionsPerStation, 720);
  assert.equal(aprs.minimumWaypointChangeMeters, 20);
  assert.equal(aprs.waypointAppendDistanceMeters, 50);
  assert.equal(aprs.maxWaypointJumpMeters, 3000);
});

test("worker config validation rejects invalid configurations", () => {
  assert.throws(() => parseWorkerConfig({}), WorkerConfigError);
  assert.throws(() => parseWorkerConfig({ WORKER_CONFIG: "not json" }), WorkerConfigError);
  assert.throws(() => parseWorkerConfig({ WORKER_CONFIG: JSON.stringify({ repeaters: [] }) }), WorkerConfigError);
  assert.throws(() => parseAprsConfig({ aprs: null }), WorkerConfigError);
  assert.deepEqual(normalizeAllowedOrigins(["*", "https://a.test"]), ["*"]);
  assert.deepEqual(normalizeAllowedOrigins(undefined), [
    "https://pi2nos.hamnet.nl/",
    "https://pi3utr.hamnet.nl/",
    "https://source-repeaters.genxdev.net/",
    "https://repeaters.genxdev.net/"
  ]);
  assert.equal(formatIso(new Date(Date.UTC(2027, 0, 1, 11, 20, 5))), "2027-01-01T11:20:05+00:00");
  assert.equal(isOriginAllowed("https://repeaters.genxdev.net", ["https://repeaters.genxdev.net/"]), true);
  assert.equal(isOriginAllowed("https://evil.test", ["https://repeaters.genxdev.net/"]), false);
  assert.equal(isRefererAllowed("https://repeaters.genxdev.net/#/map/pi2nos", ["https://repeaters.genxdev.net/"]), true);
  assert.equal(isRefererAllowed("https://sub.repeaters.genxdev.net/", ["https://repeaters.genxdev.net/"]), false);
  assert.equal(isRefererAllowed("https://evil.test/", ["https://repeaters.genxdev.net/"]), false);
  assert.equal(isRefererAllowed("", ["https://repeaters.genxdev.net/"]), true);
  assert.equal(isRefererAllowed("https://evil.test/", ["*"]), true);
});

test("APRS snapshot filtering applies station expiry", () => {
  const snapshot = {
    event: "Proxy:stationList",
    echolinkList: ["PC7X"],
    aprsQrvList: [
      { call: "OLD", mom: 1000 },
      { call: "NEW", mom: 9000 }
    ],
    aprsTrackedList: [
      { call: "OLD", mom: 1000 },
      { call: "NEW", mom: 9000 }
    ]
  };
  const filtered = filterAprsSnapshot(snapshot, 10000, 5000);
  assert.deepEqual(filtered.aprsQrvList.map((station) => station.call), ["NEW"]);
  assert.deepEqual(filtered.aprsTrackedList.map((station) => station.call), ["NEW"]);
  assert.deepEqual(filtered.echolinkList, ["PC7X"]);
  assert.equal(snapshot.aprsQrvList.length, 2);
});

test("HTTP helpers apply CORS, preflight, and JSON headers", () => {
  const allowed = ["https://app.test"];
  const request = new Request("https://worker.test/api/info", {
    method: "OPTIONS",
    headers: {
      Origin: "https://app.test",
      "Access-Control-Request-Headers": "content-type"
    }
  });
  const preflight = preflightResponse(request, allowed);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "https://app.test");
  assert.equal(preflight.headers.get("Access-Control-Allow-Headers"), "content-type");
  assert.match(preflight.headers.get("Vary"), /Origin/);

  const disallowed = preflightResponse(new Request("https://worker.test/", {
    method: "OPTIONS",
    headers: { Origin: "https://other.test" }
  }), allowed);
  assert.equal(disallowed.headers.get("Access-Control-Allow-Origin"), null);

  const upstream = new Response("{}", { status: 200, headers: { "Access-Control-Allow-Origin": "*" } });
  const corsResponse = withCors(upstream, new Request("https://worker.test/api/info", {
    headers: { Origin: "https://other.test" }
  }), allowed);
  assert.equal(corsResponse.headers.get("Access-Control-Allow-Origin"), null);

  const json = jsonResponse({ error: "not found" }, 404);
  assert.equal(json.status, 404);
  assert.equal(json.headers.get("Content-Type"), "application/json; charset=UTF-8");
});


test("cache policy selects cached endpoints, TTLs, and range support", () => {
  const get = (path) => getResponseCachePolicy(path, { method: "GET" });

  assert.equal(get("repeater-info.json").ttlSeconds, 300);
  assert.equal(get("api/info").ttlSeconds, 300);
  assert.equal(get("api/config").ttlSeconds, 300);
  assert.equal(get("api/history").ttlSeconds, 10);
  assert.equal(get("api/telemetry/history").ttlSeconds, 10);
  assert.equal(get("api/other").ttlSeconds, 10);
  assert.equal(get("metadata/hamnet.json").ttlSeconds, 300);
  assert.equal(get("metadata/other.json").ttlSeconds, 300);
  assert.equal(get("history/index.json").ttlSeconds, 30);
  assert.equal(get("history/recent/123/recordings.json").ttlSeconds, 10);
  assert.equal(get("history/frozen/123/recordings.json").ttlSeconds, 2592000);
  assert.equal(get("history/frozen/123/recordings.json").range, false);

  const audio = get("history/audio/test.mp3");
  assert.equal(audio.ttlSeconds, 28800);
  assert.equal(audio.windowed, true);
  assert.equal(audio.range, true);
  assert.match(audio.cacheControl, /immutable/);

  const recording = get("api/recordings/abc");
  assert.equal(recording.ttlSeconds, 28800);
  assert.equal(recording.windowed, true);
  assert.equal(recording.range, true);

  assert.equal(getResponseCachePolicy("history/audio/test.mp3", { method: "GET" }, { audioWindowSeconds: 0 }), null);
  assert.equal(getResponseCachePolicy("history/audio/test.mp3", { method: "GET" }, { audioWindowSeconds: 3600 }).ttlSeconds, 3600);
  assert.equal(getResponseCachePolicy("history/frozen/1798197600/recordings.json", { method: "GET" }).ttlSeconds, 2592000);

  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const fresh = resolveWindowedCacheHeaders({
    "Last-Modified": new Date(nowMs - 2 * 3600 * 1000).toUTCString()
  }, audio, nowMs);
  assert.equal(fresh.cacheable, true);
  assert.equal(fresh.ttlSeconds, 6 * 3600);
  assert.match(fresh.headers.get("Cache-Control"), /max-age=21600/);
  const old = resolveWindowedCacheHeaders({
    "Last-Modified": new Date(nowMs - 9 * 3600 * 1000).toUTCString()
  }, audio, nowMs);
  assert.equal(old.cacheable, false);
  const bucketOld = getResponseCachePolicy("history/audio/1798000000.mp3", { method: "GET" });
  assert.equal(resolveWindowedCacheHeaders({}, bucketOld, nowMs).cacheable, false);
  assert.equal(isKnownWindowExpired(bucketOld, nowMs), true);
  const freshSeconds = Math.floor((nowMs - 3600 * 1000) / 1000);
  const bucketFresh = getResponseCachePolicy("history/audio/" + freshSeconds + ".mp3", { method: "GET" });
  assert.equal(isKnownWindowExpired(bucketFresh, nowMs), false);
  assert.equal(isKnownWindowExpired(recording, nowMs), false);

  assert.equal(get("api/events"), null);
  assert.equal(get("api/live/flv"), null);
  assert.equal(get("api/live/whep"), null);
  assert.equal(get("api/aprs/health"), null);
  assert.equal(getResponseCachePolicy("api/info", { method: "POST" }), null);
  assert.equal(getResponseCachePolicy("api/info", { method: "HEAD" }).ttlSeconds, 300);
});

test("cache headers override upstream cache directives for edge storage", () => {
  const policy = getResponseCachePolicy("metadata/hamnet.json", { method: "GET" });
  const headers = prepareCacheHeaders({
    "Cache-Control": "no-cache",
    "Vary": "Accept-Encoding",
    "ETag": "\"v1\""
  }, policy);
  assert.equal(headers.get("Cache-Control"), "public, max-age=300");
  assert.equal(headers.get("Vary"), null);
  assert.equal(headers.get("ETag"), "\"v1\"");

  const audioPolicy = getResponseCachePolicy("history/audio/a.mp3", { method: "GET" });
  const audioHeaders = prepareCacheHeaders({ "Content-Type": "audio/mpeg" }, audioPolicy);
  assert.equal(audioHeaders.get("Accept-Ranges"), "bytes");
  assert.match(audioHeaders.get("Cache-Control"), /immutable/);
});

test("byte range parsing and range responses handle audio seeking", () => {
  const full = new Uint8Array(100);
  for (let index = 0; index < full.length; index++) full[index] = index;

  assert.deepEqual(parseByteRange("bytes=10-19", 100), { start: 10, end: 19 });
  assert.deepEqual(parseByteRange("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange("bytes=90-200", 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange("bytes=200-300", 100), { invalid: true });
  assert.deepEqual(parseByteRange("bytes=0-1,5-6", 100), { unsupported: true });
  assert.deepEqual(parseByteRange("items=0-1", 100), { unsupported: true });

  const headers = { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=60", "ETag": "\"a\"" };
  const partial = createRangeResponse(full.buffer, headers, "bytes=10-19");
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("Content-Range"), "bytes 10-19/100");
  assert.equal(partial.headers.get("Content-Length"), "10");
  assert.equal(partial.headers.get("Accept-Ranges"), "bytes");

  const invalid = createRangeResponse(full.buffer, headers, "bytes=200-300");
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("Content-Range"), "bytes */100");

  const unsupported = createRangeResponse(full.buffer, headers, "bytes=0-1,5-6");
  assert.equal(unsupported, null);
});

test("conditional requests match weak etags", () => {
  const cached = new Response("x", { headers: { ETag: "\"abc\"" } });
  assert.equal(matchesIfNoneMatch(new Request("https://edge.test/x", { headers: { "If-None-Match": "\"abc\"" } }), cached), true);
  assert.equal(matchesIfNoneMatch(new Request("https://edge.test/x", { headers: { "If-None-Match": "W/\"abc\"" } }), cached), true);
  assert.equal(matchesIfNoneMatch(new Request("https://edge.test/x", { headers: { "If-None-Match": "\"other\"" } }), cached), false);
  const notModified = createNotModifiedResponse(cached);
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get("ETag"), "\"abc\"");
  assert.equal(createCacheKey(new URL("https://edge.test/api/info?x=1")).url, "https://edge.test/api/info?x=1");
});
