export class WorkerConfigError extends Error {
}

export const DefaultAllowedOrigins = [
  "https://pi2nos.hamnet.nl/",
  "https://pi3utr.hamnet.nl/",
  "https://source-repeaters.genxdev.net/",
  "https://repeaters.genxdev.net/"
];
export const DefaultAllowedReferers = DefaultAllowedOrigins.slice();
export const DefaultAudioWindowSeconds = 28800;

export function parseWorkerConfig(env) {
  const raw = env?.WORKER_CONFIG;
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new WorkerConfigError("WORKER_CONFIG binding is missing");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new WorkerConfigError("WORKER_CONFIG is not valid JSON");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new WorkerConfigError("WORKER_CONFIG must be a JSON object");
  }

  const allowedOrigins = normalizeAllowedOrigins(parsed.allowedOrigins);
  const allowedReferers = normalizeAllowedReferers(parsed.allowedReferers);
  const rawRepeaters = Array.isArray(parsed.repeaters) ? parsed.repeaters : [];
  if (rawRepeaters.length === 0) {
    throw new WorkerConfigError("WORKER_CONFIG has no repeaters");
  }

  const seenIds = new Set();
  const repeaters = rawRepeaters.map((entry) => {
    if (!entry || typeof entry !== "object") {
      throw new WorkerConfigError("WORKER_CONFIG contains an invalid repeater");
    }

    const id = String(entry.id ?? "").trim();
    if (id === "" || seenIds.has(id)) {
      throw new WorkerConfigError("WORKER_CONFIG contains an invalid or duplicate repeater id");
    }
    seenIds.add(id);

    const prefix = normalizePrefix(entry.prefix);
    const upstream = normalizeUpstream(entry.upstream);

    return {
      id,
      prefix,
      upstream,
      eventsUrl: upstream + "api/events"
    };
  });

  repeaters.sort((first, second) => second.prefix.length - first.prefix.length);

  const rawCache = parsed.cache && typeof parsed.cache === "object" && !Array.isArray(parsed.cache)
    ? parsed.cache
    : {};

  return {
    allowedOrigins,
    allowedReferers,
    cache: {
      audioWindowSeconds: Math.max(0, Math.trunc(Number(rawCache.audioWindowSeconds ?? DefaultAudioWindowSeconds)))
    },
    repeaters,
    aprs: parsed.aprs && typeof parsed.aprs === "object" ? parsed.aprs : null
  };
}

export function parseAprsConfig(workerConfig) {
  const aprs = workerConfig?.aprs;
  if (!aprs || typeof aprs !== "object" || Array.isArray(aprs)) {
    throw new WorkerConfigError("invalid APRS config");
  }

  if (!Array.isArray(aprs.sources)) {
    throw new WorkerConfigError("invalid APRS config");
  }

  const sources = aprs.sources
    .filter((source) => source && typeof source === "object")
    .map((source) => ({
      host: String(source.host ?? ""),
      port: Math.trunc(Number(source.port ?? 0)),
      filter: String(source.filter ?? ""),
      callsign: String(source.callsign ?? "pc7x")
    }));

  const repeaters = aprs.repeaters && typeof aprs.repeaters === "object" ? aprs.repeaters : {};
  const bannedAPRSStations = Array.isArray(aprs.bannedAPRSStations) ? aprs.bannedAPRSStations : [];
  const bannedAPRSTrackStations = Array.isArray(aprs.bannedAPRSTrackStations) ? aprs.bannedAPRSTrackStations : [];

  const ringBufferSize = Math.max(1, Math.trunc(Number(aprs.ringBufferSize ?? 500)));
  const reconnectBackoffSeconds = Math.max(1, Math.trunc(Number(aprs.reconnectBackoffSeconds ?? 5)));

  return {
    sources,
    repeaters,
    bannedAPRSStations,
    bannedAPRSTrackStations,
    stationExpiryMilliseconds: Math.max(0, Math.trunc(Number(aprs.stationExpiryMilliseconds ?? 900000))),
    heartbeatSeconds: Math.max(1, Math.trunc(Number(aprs.heartbeatSeconds ?? 20))),
    sseMaxDurationSeconds: Math.trunc(Number(aprs.sseMaxDurationSeconds ?? 25)),
    ringBufferSize,
    connectTimeoutSeconds: Math.max(1, Math.trunc(Number(aprs.connectTimeoutSeconds ?? 5))),
    sourceIdleTimeoutSeconds: Math.max(0, Math.trunc(Number(aprs.sourceIdleTimeoutSeconds ?? 300))),
    sourceMaxAgeSeconds: Math.max(0, Math.trunc(Number(aprs.sourceMaxAgeSeconds ?? 21600))),
    reconnectBackoffSeconds,
    reconnectBackoffMaximumSeconds: Math.max(reconnectBackoffSeconds, Math.trunc(Number(aprs.reconnectBackoffMaximumSeconds ?? 60))),
    maxTrackPositionsPerStation: Math.max(10, Math.trunc(Number(aprs.maxTrackPositionsPerStation ?? 720))),
    minimumWaypointChangeMeters: nonNegativeNumber(aprs.minimumWaypointChangeMeters, 20),
    waypointAppendDistanceMeters: nonNegativeNumber(aprs.waypointAppendDistanceMeters, 50),
    maxWaypointJumpMeters: nonNegativeNumber(aprs.maxWaypointJumpMeters, 3000),
    flushIntervalMilliseconds: Math.max(50, Math.trunc(Number(aprs.flushIntervalMilliseconds ?? 200))),
    workerTickMilliseconds: Math.max(1000, Math.trunc(Number(aprs.workerTickMilliseconds ?? 5000))),
    storagePersistIntervalMilliseconds: Math.max(500, Math.trunc(Number(aprs.storagePersistIntervalMilliseconds ?? 2000))),
    idleShutdownMilliseconds: Math.max(0, Math.trunc(Number(aprs.idleShutdownMilliseconds ?? 300000)))
  };
}

function nonNegativeNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function normalizeAllowedOrigins(value) {
  return normalizeAllowedValues(value, DefaultAllowedOrigins);
}

export function normalizeAllowedReferers(value) {
  return normalizeAllowedValues(value, DefaultAllowedReferers);
}

function normalizeAllowedValues(value, defaults) {
  if (value === undefined || value === null) return defaults.slice();
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return defaults.slice();
    if (trimmed === "*") return ["*"];
    const entries = trimmed.split(/[;,]/).map((entry) => entry.trim()).filter((entry) => entry !== "");
    if (entries.includes("*")) return ["*"];
    return entries;
  }
  if (Array.isArray(value)) {
    const entries = value
      .map((entry) => String(entry ?? "").trim())
      .filter((entry) => entry !== "");
    if (entries.includes("*")) return ["*"];
    return entries;
  }
  return defaults.slice();
}

function normalizePrefix(value) {
  let prefix = String(value ?? "").trim();
  if (prefix === "" || prefix === "/") return "/";
  if (!prefix.startsWith("/")) prefix = "/" + prefix;
  if (!prefix.endsWith("/")) prefix += "/";
  return prefix;
}

function normalizeUpstream(value) {
  const upstream = String(value ?? "").trim();
  let url;
  try {
    url = new URL(upstream);
  } catch (error) {
    throw new WorkerConfigError("Invalid upstream origin: " + upstream);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new WorkerConfigError("Invalid upstream origin: " + upstream);
  }
  let normalized = url.href;
  if (!normalized.endsWith("/")) normalized += "/";
  return normalized;
}

export function formatIso(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const seconds = String(date.getUTCSeconds()).padStart(2, "0");
  return year + "-" + month + "-" + day + "T" + hours + ":" + minutes + ":" + seconds + "+00:00";
}
