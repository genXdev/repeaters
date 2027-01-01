export function connect(options) {
  const handler = globalThis.__cloudflareSocketsConnect;
  if (typeof handler !== "function") {
    throw new Error("No cloudflare:sockets test handler registered");
  }
  return handler(options);
}
