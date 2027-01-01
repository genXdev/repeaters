import { HopByHopHeaders } from "./http.js";

const ProfileCacheSeconds = 300;
const MetadataCacheSeconds = 300;
const ApiCacheSeconds = 10;
const HistoryIndexCacheSeconds = 30;
const HistoryRecentCacheSeconds = 10;
const HistoryFrozenCacheSeconds = 30 * 24 * 60 * 60;
export const DefaultAudioWindowSeconds = 8 * 60 * 60;
const AudioFilePattern = /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i;
const HistoryBucketTimestampPattern = /^history\/(?:(?:frozen|audio)\/)?(\d{10,13})(?:[\/.]|$)/;

export function getResponseCachePolicy(remainder, request, options = {}) {
  if (!request || (request.method !== "GET" && request.method !== "HEAD")) return null;

  const audioWindowSeconds = Math.max(
    0,
    Math.trunc(Number(options.audioWindowSeconds ?? DefaultAudioWindowSeconds)));

  if (remainder === "repeater-info.json" || remainder === "api/info" || remainder === "api/config") {
    return createPolicy(ProfileCacheSeconds, false, false);
  }

  if (remainder === "metadata/hamnet.json") {
    return createPolicy(MetadataCacheSeconds, false, false);
  }

  if (remainder.startsWith("metadata/")) {
    return createPolicy(MetadataCacheSeconds, false, false);
  }

  if (remainder === "history/index.json") {
    return createPolicy(HistoryIndexCacheSeconds, false, false);
  }

  if (remainder.startsWith("api/recordings/")) {
    return createAudioPolicy(audioWindowSeconds, remainder);
  }

  if (remainder.startsWith("history/")) {
    if (remainder.startsWith("history/audio/") || AudioFilePattern.test(remainder)) {
      return createAudioPolicy(audioWindowSeconds, remainder);
    }
    if (remainder.startsWith("history/frozen/")) {
      return createPolicy(HistoryFrozenCacheSeconds, false, true);
    }
    return createPolicy(HistoryRecentCacheSeconds, false, false);
  }

  if (remainder === "api/events" ||
    remainder.startsWith("api/live/") ||
    remainder.startsWith("api/aprs/")) {
    return null;
  }

  if (remainder.startsWith("api/")) {
    return createPolicy(ApiCacheSeconds, false, false);
  }

  return null;
}

function createPolicy(ttlSeconds, range, immutable) {
  return {
    ttlSeconds,
    range,
    immutable,
    windowed: false,
    cacheControl: immutable
      ? "public, max-age=" + ttlSeconds + ", immutable"
      : "public, max-age=" + ttlSeconds
  };
}

function createAudioPolicy(audioWindowSeconds, remainder) {
  if (audioWindowSeconds <= 0) return null;
  return {
    ttlSeconds: audioWindowSeconds,
    range: true,
    immutable: true,
    windowed: true,
    windowSeconds: audioWindowSeconds,
    sourceTimestampMs: getHistoryBucketTimestampMs(remainder),
    cacheControl: "public, max-age=" + audioWindowSeconds + ", immutable"
  };
}

export function getHistoryBucketTimestampMs(remainder) {
  const match = HistoryBucketTimestampPattern.exec(remainder);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  return match[1].length <= 10 ? value * 1000 : value;
}

export function isKnownWindowExpired(policy, nowMs = Date.now()) {
  if (!policy || !policy.windowed || !Number.isFinite(policy.sourceTimestampMs)) return false;
  const windowMilliseconds = policy.windowSeconds * 1000;
  const ageMilliseconds = nowMs - policy.sourceTimestampMs;
  if (ageMilliseconds >= windowMilliseconds) return true;
  return Math.floor((windowMilliseconds - ageMilliseconds) / 1000) < 1;
}

export function resolveWindowedCacheHeaders(sourceHeaders, policy, nowMs = Date.now()) {
  const headers = new Headers(sourceHeaders);
  headers.delete("Vary");

  let referenceMs = null;
  if (Number.isFinite(policy.sourceTimestampMs)) {
    referenceMs = policy.sourceTimestampMs;
  } else {
    const lastModified = headers.get("Last-Modified");
    if (lastModified) {
      const parsed = Date.parse(lastModified);
      if (Number.isFinite(parsed)) referenceMs = parsed;
    }
  }

  let ttlSeconds = policy.ttlSeconds;
  if (referenceMs !== null) {
    const windowMilliseconds = policy.windowSeconds * 1000;
    const ageMilliseconds = nowMs - referenceMs;
    if (ageMilliseconds >= windowMilliseconds) {
      return { cacheable: false, ttlSeconds: 0, headers: headers };
    }
    const remainingSeconds = Math.floor((windowMilliseconds - ageMilliseconds) / 1000);
    if (remainingSeconds < 1) {
      return { cacheable: false, ttlSeconds: 0, headers: headers };
    }
    ttlSeconds = Math.min(ttlSeconds, remainingSeconds);
  }

  headers.set("Cache-Control", policy.immutable
    ? "public, max-age=" + ttlSeconds + ", immutable"
    : "public, max-age=" + ttlSeconds);
  if (policy.range) {
    headers.set("Accept-Ranges", "bytes");
  }
  return { cacheable: true, ttlSeconds, headers };
}

export function getDefaultCache() {
  try {
    if (typeof caches === "undefined" || !caches || !caches.default) return null;
    return caches.default;
  } catch (error) {
    return null;
  }
}

export function createCacheKey(url) {
  return new Request(url.href, { method: "GET" });
}

export function cloneResponseHeaders(sourceHeaders) {
  const headers = new Headers(sourceHeaders);
  for (const name of HopByHopHeaders) {
    headers.delete(name);
  }
  return headers;
}

export function prepareCacheHeaders(sourceHeaders, policy) {
  const headers = new Headers(sourceHeaders);
  headers.delete("Vary");
  headers.set("Cache-Control", policy.cacheControl);
  if (policy.range) {
    headers.set("Accept-Ranges", "bytes");
  }
  return headers;
}

export function parseByteRange(rangeHeader, totalLength) {
  if (typeof rangeHeader !== "string" || !rangeHeader.trim().toLowerCase().startsWith("bytes=")) {
    return { unsupported: true };
  }

  const value = rangeHeader.trim().slice("bytes=".length).trim();
  if (value === "" || value.includes(",")) {
    return { unsupported: true };
  }

  const match = /^(\d*)-(\d*)$/.exec(value);
  if (!match) return { unsupported: true };

  const startText = match[1];
  const endText = match[2];
  if (startText === "" && endText === "") return { unsupported: true };

  if (totalLength <= 0) return { invalid: true };

  let start;
  let end;
  if (startText === "") {
    const suffixLength = parseInt(endText, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return { invalid: true };
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  } else {
    start = parseInt(startText, 10);
    end = endText === "" ? totalLength - 1 : parseInt(endText, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { invalid: true };
    if (end >= totalLength) end = totalLength - 1;
  }

  if (start < 0 || start >= totalLength || end < start) return { invalid: true };
  return { start, end };
}

export function matchesIfNoneMatch(request, cachedResponse) {
  const ifNoneMatch = request.headers.get("If-None-Match");
  const etag = cachedResponse.headers.get("ETag");
  if (!ifNoneMatch || !etag) return false;

  const normalizedEtag = etag.trim().replace(/^W\//i, "");
  for (const candidate of ifNoneMatch.split(",")) {
    const trimmed = candidate.trim();
    if (trimmed === "*") return true;
    if (trimmed.replace(/^W\//i, "") === normalizedEtag) return true;
  }
  return false;
}

export function createRangeResponse(buffer, headers, rangeHeader, method = "GET") {
  const parsed = parseByteRange(rangeHeader, buffer.byteLength);
  if (parsed.unsupported) return null;

  if (parsed.invalid) {
    const invalidHeaders = new Headers(headers);
    invalidHeaders.set("Content-Range", "bytes */" + buffer.byteLength);
    invalidHeaders.set("Accept-Ranges", "bytes");
    invalidHeaders.delete("Content-Length");
    invalidHeaders.delete("Content-Encoding");
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: invalidHeaders
    });
  }

  const sliced = buffer.slice(parsed.start, parsed.end + 1);
  const rangeHeaders = new Headers(headers);
  rangeHeaders.set("Content-Range", "bytes " + parsed.start + "-" + parsed.end + "/" + buffer.byteLength);
  rangeHeaders.set("Content-Length", String(sliced.byteLength));
  rangeHeaders.set("Accept-Ranges", "bytes");
  rangeHeaders.delete("Content-Encoding");

  return new Response(method === "HEAD" ? null : sliced, {
    status: 206,
    statusText: "Partial Content",
    headers: rangeHeaders
  });
}

export function createNotModifiedResponse(cachedResponse) {
  const headers = new Headers();
  for (const name of ["ETag", "Last-Modified", "Cache-Control", "Expires", "Date"]) {
    const value = cachedResponse.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Response(null, { status: 304, statusText: "Not Modified", headers });
}
