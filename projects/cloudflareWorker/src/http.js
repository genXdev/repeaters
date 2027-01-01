export const HopByHopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
];

export function jsonResponse(value, status = 200, extraHeaders = null) {
  const headers = new Headers(extraHeaders ?? undefined);
  headers.set("Content-Type", "application/json; charset=UTF-8");
  return new Response(JSON.stringify(value), { status, headers });
}

export function sseHeaders() {
  const headers = new Headers();
  headers.set("Content-Type", "text/event-stream");
  headers.set("Cache-Control", "no-cache, no-transform");
  headers.set("X-Accel-Buffering", "no");
  return headers;
}

export function normalizeOrigin(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "";
  try {
    const url = new URL(text);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return url.origin.toLowerCase();
    }
  } catch (error) {
  }
  return text.replace(/\/+$/, "").toLowerCase();
}

export function isOriginAllowed(origin, allowedOrigins) {
  if (!origin) return false;
  if (allowedOrigins.includes("*")) return true;
  const normalizedOrigin = normalizeOrigin(origin);
  if (normalizedOrigin === "") return false;
  return allowedOrigins.some((allowed) => normalizeOrigin(allowed) === normalizedOrigin);
}

export function applyCorsHeaders(headers, request, allowedOrigins) {
  headers.delete("Access-Control-Allow-Origin");
  headers.delete("Access-Control-Allow-Credentials");
  headers.delete("Access-Control-Expose-Headers");
  headers.delete("Access-Control-Allow-Methods");
  headers.delete("Access-Control-Allow-Headers");

  const origin = request.headers.get("Origin");
  if (!origin || !isOriginAllowed(origin, allowedOrigins)) return;

  if (allowedOrigins.includes("*")) {
    headers.set("Access-Control-Allow-Origin", "*");
  } else {
    headers.set("Access-Control-Allow-Origin", origin);
    appendVary(headers, "Origin");
  }
  headers.set("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges, ETag, Last-Modified");
}

export function isRefererAllowed(referer, allowedReferers) {
  if (!referer) return true;
  if (!Array.isArray(allowedReferers) || allowedReferers.length === 0) return true;
  if (allowedReferers.includes("*")) return true;

  let refererUrl;
  try {
    refererUrl = new URL(referer);
  } catch (error) {
    return false;
  }
  if (refererUrl.protocol !== "http:" && refererUrl.protocol !== "https:") return false;

  for (const allowed of allowedReferers) {
    let allowedUrl;
    try {
      allowedUrl = new URL(String(allowed).trim());
    } catch (error) {
      continue;
    }
    if (allowedUrl.origin.toLowerCase() !== refererUrl.origin.toLowerCase()) continue;
    let allowedPath = allowedUrl.pathname || "/";
    if (!allowedPath.endsWith("/")) allowedPath += "/";
    const refererPath = refererUrl.pathname || "/";
    if (allowedPath === "/" || refererPath === allowedPath || refererPath.startsWith(allowedPath)) {
      return true;
    }
  }
  return false;
}

export function withCors(response, request, allowedOrigins) {
  const headers = new Headers(response.headers);
  applyCorsHeaders(headers, request, allowedOrigins);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export function preflightResponse(request, allowedOrigins) {
  if (request.method !== "OPTIONS") return null;

  const headers = new Headers();
  const origin = request.headers.get("Origin");
  if (origin && isOriginAllowed(origin, allowedOrigins)) {
    applyCorsHeaders(headers, request, allowedOrigins);
    headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
    const requestedHeaders = request.headers.get("Access-Control-Request-Headers");
    headers.set(
      "Access-Control-Allow-Headers",
      requestedHeaders && requestedHeaders.trim() !== ""
        ? requestedHeaders
        : "Content-Type, Range, Last-Event-ID, Accept");
    headers.set("Access-Control-Max-Age", "86400");
  }

  return new Response(null, { status: 204, headers });
}

function appendVary(headers, value) {
  const existing = headers.get("Vary");
  if (!existing || existing.trim() === "") {
    headers.set("Vary", value);
    return;
  }
  const items = existing.split(",").map((entry) => entry.trim().toLowerCase());
  if (!items.includes(value.toLowerCase())) {
    headers.set("Vary", existing + ", " + value);
  }
}
