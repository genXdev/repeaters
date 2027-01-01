import { parseWorkerConfig } from "./config.js";
import { HopByHopHeaders, isRefererAllowed, jsonResponse, preflightResponse, withCors } from "./http.js";
import {
  cloneResponseHeaders,
  createCacheKey,
  createNotModifiedResponse,
  createRangeResponse,
  getDefaultCache,
  getResponseCachePolicy,
  isKnownWindowExpired,
  matchesIfNoneMatch,
  prepareCacheHeaders,
  resolveWindowedCacheHeaders
} from "./cache.js";

export { LiveEventsDurableObject } from "./live-events-do.js";
export { AprsDurableObject } from "./aprs-do.js";
export { FlvRelayDurableObject } from "./flv-relay-do.js";

const UpstreamUserAgent = "RepeatersCloudflareWorker/1.0";
const inFlightCacheMisses = new Map();
const RequestHeadersToDrop = [
  "host",
  "cdn-loop",
  "cf-connecting-ip",
  "cf-ew-via",
  "cf-ipcountry",
  "cf-ray",
  "cf-visitor",
  "cf-worker",
  "origin",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip"
];

export default {
  async fetch(request, env, ctx) {
    let config;
    try {
      config = parseWorkerConfig(env);
    } catch (error) {
      return withCors(
        jsonResponse({ error: "invalid worker config" }, 503),
        request,
        []);
    }

    const preflight = preflightResponse(request, config.allowedOrigins);
    if (preflight) return preflight;

    if (!isRefererAllowed(request.headers.get("Referer"), config.allowedReferers)) {
      return withCors(
        jsonResponse({ error: "forbidden" }, 403),
        request,
        config.allowedOrigins);
    }

    let response;
    try {
      response = await routeRequest(request, env, config, ctx);
    } catch (error) {
      console.error("Cloudflare Worker request failed: " + messageOf(error));
      response = jsonResponse({ error: "worker error" }, 502);
    }

    return withCors(response, request, config.allowedOrigins);
  }
};

async function routeRequest(request, env, config, ctx) {
  const url = new URL(request.url);
  const repeater = findRepeater(config.repeaters, url.pathname);
  if (!repeater) {
    return jsonResponse({ error: "not found" }, 404);
  }

  const remainder = url.pathname.slice(repeater.prefix.length);

  if (remainder.startsWith("api/aprs/")) {
    if (!env.APRS) {
      return jsonResponse({ error: "APRS binding unavailable" }, 503);
    }
    const stub = env.APRS.get(env.APRS.idFromName("aprs"));
    return stub.fetch(request);
  }

  if (remainder === "api/events") {
    if (request.method !== "GET") {
      return jsonResponse({ error: "method not allowed" }, 405, { Allow: "GET" });
    }
    if (!env.LIVE_EVENTS) {
      return jsonResponse({ error: "live events binding unavailable" }, 503);
    }
    const stub = env.LIVE_EVENTS.get(env.LIVE_EVENTS.idFromName(repeater.id));
    const internalUrl = "https://live-events.internal/events?repeaterId=" + encodeURIComponent(repeater.id);
    return stub.fetch(new Request(internalUrl, {
      method: "GET",
      headers: { Accept: "text/event-stream" }
    }));
  }

  if (remainder === "api/live/flv") {
    if (request.method !== "GET") {
      return jsonResponse({ error: "method not allowed" }, 405, { Allow: "GET" });
    }
    if (!env.FLV_RELAY) {
      return jsonResponse({ error: "FLV relay binding unavailable" }, 503);
    }
    const stub = env.FLV_RELAY.get(env.FLV_RELAY.idFromName(repeater.id));
    const internalUrl = "https://flv-relay.internal/flv?repeaterId=" + encodeURIComponent(repeater.id);
    return stub.fetch(new Request(internalUrl, {
      method: "GET",
      headers: { Accept: "*/*" }
    }));
  }

  if (remainder.includes("\\") || remainder.split("/").some((segment) => segment === "." || segment === "..")) {
    return jsonResponse({ error: "not found" }, 404);
  }

  const isRepeaterInfo = remainder === "repeater-info.json";
  const isApi = remainder.startsWith("api/");
  const isHistory = remainder.startsWith("history/");
  const isMetadata = remainder.startsWith("metadata/");

  if (!isRepeaterInfo && !isApi && !isHistory && !isMetadata) {
    return jsonResponse({ error: "not found" }, 404);
  }

  const allowedMethods = isApi ? ["GET", "HEAD", "POST"] : ["GET", "HEAD"];
  if (!allowedMethods.includes(request.method)) {
    return jsonResponse({ error: "method not allowed" }, 405, { Allow: allowedMethods.join(", ") });
  }

  return proxyToUpstream(request, url, repeater, remainder, ctx, config.cache);
}

function findRepeater(repeaters, pathname) {
  for (const repeater of repeaters) {
    if (pathname.startsWith(repeater.prefix)) {
      return repeater;
    }
  }
  return null;
}

function resolveUpstreamUrl(url, repeater, remainder) {
  let target;
  try {
    target = new URL(remainder + url.search, repeater.upstream);
  } catch (error) {
    return null;
  }
  const upstreamOrigin = new URL(repeater.upstream).origin;
  return target.origin === upstreamOrigin ? target : null;
}

function buildUpstreamInit(request, identityEncoding, stripCacheHeaders) {
  const headers = new Headers(request.headers);
  for (const name of RequestHeadersToDrop) {
    headers.delete(name);
  }
  for (const name of HopByHopHeaders) {
    headers.delete(name);
  }
  headers.delete("accept-encoding");
  if (identityEncoding) {
    headers.set("Accept-Encoding", "identity");
  }
  if (stripCacheHeaders) {
    for (const name of ["range", "if-range", "if-none-match", "if-modified-since"]) {
      headers.delete(name);
    }
  }
  if (!headers.get("User-Agent")) {
    headers.set("User-Agent", UpstreamUserAgent);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init = {
    method: request.method,
    headers,
    redirect: "follow"
  };
  if (hasBody) {
    init.body = request.body;
    init.duplex = "half";
  }
  return init;
}

async function proxyToUpstream(request, url, repeater, remainder, ctx, cacheConfig = {}) {
  const target = resolveUpstreamUrl(url, repeater, remainder);
  if (!target) {
    return jsonResponse({ error: "invalid upstream request" }, 400);
  }

  const policy = getResponseCachePolicy(remainder, request, cacheConfig);
  const cache = policy ? getDefaultCache() : null;
  if (cache && policy) {
    try {
      const cachedResponse = await handleCacheRequest(request, url, target, repeater, remainder, policy, cache, ctx);
      if (cachedResponse) return cachedResponse;
    } catch (error) {
      // fall back to a direct upstream request when the Cache API is unavailable
    }
  }

  return proxyRequest(request, target, false, false);
}

async function handleCacheRequest(request, url, target, repeater, remainder, policy, cache, ctx) {
  const cacheKey = createCacheKey(url);
  const cached = await matchCache(cache, cacheKey);
  if (cached && cached.status === 200) {
    return serveCachedResponse(request, cached, policy);
  }

  if (request.method === "HEAD") {
    return null;
  }

  if (isKnownWindowExpired(policy)) {
    return proxyKnownExpired(request, target, policy);
  }

  const pending = inFlightCacheMisses.get(cacheKey.url);
  if (pending) {
    try {
      await pending;
    } catch (error) {
    }
    const filled = await matchCache(cache, cacheKey);
    if (filled && filled.status === 200) {
      return serveCachedResponse(request, filled, policy);
    }
  }

  return fillCacheEntry(request, target, cache, cacheKey, policy, ctx);
}

async function matchCache(cache, cacheKey) {
  try {
    return await cache.match(cacheKey);
  } catch (error) {
    return null;
  }
}

async function serveCachedResponse(request, cached, policy) {
  if (request.method === "HEAD") {
    return new Response(null, { status: 200, statusText: cached.statusText, headers: cached.headers });
  }
  if (!request.headers.has("Range") && matchesIfNoneMatch(request, cached)) {
    return createNotModifiedResponse(cached);
  }
  if (policy.range && request.headers.has("Range")) {
    const buffer = await cached.arrayBuffer();
    const rangeResponse = createRangeResponse(buffer, cached.headers, request.headers.get("Range"), request.method);
    if (rangeResponse) return rangeResponse;
    return new Response(buffer, { status: 200, statusText: cached.statusText, headers: cached.headers });
  }
  return cached;
}

async function proxyKnownExpired(request, target, policy) {
  if (policy.range && request.headers.has("Range")) {
    return proxyRequest(request, target, false, false);
  }
  const upstream = await proxyRequest(request, target, true, true);
  if (upstream.status !== 200) {
    return upstream;
  }
  const headers = new Headers(upstream.headers);
  headers.delete("Vary");
  headers.set("Cache-Control", "no-store");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers
  });
}

async function fillCacheEntry(request, target, cache, cacheKey, policy, ctx) {
  const fillUrl = cacheKey.url;
  let resolveFill;
  const fillPromise = new Promise((resolve) => { resolveFill = resolve; });
  inFlightCacheMisses.set(fillUrl, fillPromise);
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    if (inFlightCacheMisses.get(fillUrl) === fillPromise) {
      inFlightCacheMisses.delete(fillUrl);
    }
    resolveFill();
  };
  let handedOff = false;
  const handOff = () => {
    handedOff = true;
    return finish;
  };
  try {
    return await fetchAndCacheMiss(request, target, cache, cacheKey, policy, ctx, handOff);
  } finally {
    if (!handedOff) {
      finish();
    }
  }
}

async function fetchAndCacheMiss(request, target, cache, cacheKey, policy, ctx, handOff) {
  const upstream = await proxyRequest(request, target, true, true);
  if (upstream.status !== 200) {
    return upstream;
  }

  const responseHeaders = cloneResponseHeaders(upstream.headers);
  const contentEncoding = responseHeaders.get("Content-Encoding");
  if (contentEncoding && contentEncoding.toLowerCase() !== "identity") {
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders
    });
  }

  let cacheHeaders;
  if (policy.windowed) {
    const windowResult = resolveWindowedCacheHeaders(responseHeaders, policy, Date.now());
    if (!windowResult.cacheable) {
      if (request.headers.has("Range") && policy.range) {
        if (upstream.body) {
          try { await upstream.body.cancel(); } catch (cancelError) { }
        }
        return proxyRequest(request, target, false, false);
      }
      windowResult.headers.set("Cache-Control", "no-store");
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: windowResult.headers
      });
    }
    cacheHeaders = windowResult.headers;
  } else {
    cacheHeaders = prepareCacheHeaders(responseHeaders, policy);
  }

  if (policy.range && request.headers.has("Range")) {
    const buffer = await upstream.arrayBuffer();
    const fullResponse = new Response(buffer, { status: 200, statusText: upstream.statusText, headers: cacheHeaders });
    storeInCache(cache, cacheKey, fullResponse.clone(), ctx, handOff());
    const rangeResponse = createRangeResponse(buffer, cacheHeaders, request.headers.get("Range"), request.method);
    return rangeResponse ?? fullResponse;
  }

  const response = new Response(upstream.body, {
    status: 200,
    statusText: upstream.statusText,
    headers: cacheHeaders
  });
  storeInCache(cache, cacheKey, response.clone(), ctx, handOff());
  return response;
}

function storeInCache(cache, cacheKey, response, ctx, onSettled) {
  let put;
  try {
    put = cache.put(cacheKey, response).catch(() => { }).finally(() => {
      if (onSettled) onSettled();
    });
  } catch (error) {
    if (onSettled) onSettled();
    return;
  }
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(put);
  }
}

async function proxyRequest(request, target, identityEncoding, stripCacheHeaders) {
  const init = buildUpstreamInit(request, identityEncoding, stripCacheHeaders);
  let upstream;
  try {
    upstream = await fetch(target.href, init);
  } catch (error) {
    console.error("Upstream request failed: " + messageOf(error));
    return jsonResponse({ error: "upstream unavailable" }, 502);
  }

  const responseHeaders = cloneResponseHeaders(upstream.headers);
  const body = upstream.status === 204 || upstream.status === 304 ? null : upstream.body;
  return new Response(body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders
  });
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
