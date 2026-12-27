export const Pj2NosRepeaterId: string = "pi2nos";
export const Pj2NosCallsign: string = "PJ2NOS";
export const Pj2NosRepeaterName: string = "PJ2NOS repeater";
export const Pj2NosBrandingChangedEventName: string = "repeater-pj2nos-branding-changed";

const Pj2NosLogoImageName: string = "pi2nos.png";
const Pj2NosReplacementLogoImageName: string = "pj2nos.png";
const CloudflareTraceUrl: string = "https://www.cloudflare.com/cdn-cgi/trace";
const DetectionTimeoutMilliseconds: number = 5000;

interface Ipv4Range {
  start: number;
  end: number;
}

const Pj2NosIpv4Cidrs: ReadonlyArray<string> = [
  "190.88.128.0/17",
  "190.88.0.0/18",
  "190.88.64.0/18",
  "190.185.0.0/18",
  "190.4.128.0/19",
  "190.4.160.0/19",
  "161.0.80.0/20",
  "186.159.96.0/20",
  "190.4.64.0/20",
  "204.157.80.0/20",
  "201.229.0.0/17",
  "181.41.0.0/18",
  "186.189.0.0/18",
  "186.189.128.0/18",
  "190.12.224.0/19",
  "190.102.0.0/20",
  "190.102.16.0/20",
  "190.185.64.0/20",
  "190.185.80.0/20",
  "200.7.32.0/20",
  "201.220.0.0/20"
];

let detectionStarted: boolean = false;
let brandingActive: boolean = false;

function parseIpv4(value: string): number | null {
  const parts: string[] = value.trim().split(".");
  if (parts.length !== 4) return null;

  let result: number = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet: number = Number(part);
    if (octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result;
}

function parseIpv4Cidr(cidr: string): Ipv4Range | null {
  const parts: string[] = cidr.split("/");
  if (parts.length !== 2) return null;

  const address: number | null = parseIpv4(parts[0]);
  const prefixLength: number = Number(parts[1]);
  if (address === null || !Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > 32) {
    return null;
  }

  const mask: number = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
  const start: number = (address & mask) >>> 0;
  const end: number = (start | (~mask >>> 0)) >>> 0;
  return { start: start, end: end };
}

const Pj2NosIpv4Ranges: ReadonlyArray<Ipv4Range> = Pj2NosIpv4Cidrs
  .map(parseIpv4Cidr)
  .filter((range): range is Ipv4Range => range !== null);

function normalizeClientIp(rawIp: string): string {
  const ip: string = rawIp.trim().toLowerCase();
  return ip.startsWith("::ffff:") ? ip.substring(7) : ip;
}

export function isPj2NosClientIp(rawIp: string): boolean {
  const address: number | null = parseIpv4(normalizeClientIp(rawIp));
  if (address === null) return false;
  return Pj2NosIpv4Ranges.some((range: Ipv4Range): boolean =>
    address >= range.start && address <= range.end);
}

export function isPj2NosBrandingActive(): boolean {
  return brandingActive;
}

export function getEffectiveRepeaterCallsign(
  repeaterId: string | null | undefined,
  fallbackCallsign: string
): string {
  return brandingActive && repeaterId?.toLowerCase() === Pj2NosRepeaterId
    ? Pj2NosCallsign
    : fallbackCallsign;
}

export function getEffectiveRepeaterName(
  repeaterId: string | null | undefined,
  fallbackName: string
): string {
  return brandingActive && repeaterId?.toLowerCase() === Pj2NosRepeaterId
    ? Pj2NosRepeaterName
    : fallbackName;
}

export function getEffectiveDocumentTitle(originalTitle: string): string {
  if (!brandingActive) return originalTitle;
  if (/pi2nos/i.test(originalTitle)) return originalTitle.replace(/pi2nos/gi, Pj2NosCallsign);
  return Pj2NosCallsign;
}

export function getEffectiveOverlayImageName(
  repeaterId: string | null | undefined,
  imageName: string
): string {
  if (!brandingActive || repeaterId?.toLowerCase() !== Pj2NosRepeaterId) return imageName;

  const trimmed: string = imageName.trim();
  const fileName: string = trimmed.substring(trimmed.lastIndexOf("/") + 1).toLowerCase();
  return fileName === Pj2NosLogoImageName ? Pj2NosReplacementLogoImageName : imageName;
}

function parseClientIpFromTrace(trace: string): string {
  for (const line of trace.split(/\r?\n/)) {
    if (line.startsWith("ip=")) return line.substring(3).trim();
  }
  return "";
}

async function detectPj2NosClient(): Promise<void> {
  const controller: AbortController | null = typeof AbortController !== "undefined"
    ? new AbortController()
    : null;
  const timeout: ReturnType<typeof setTimeout> | null = controller !== null
    ? setTimeout((): void => controller.abort(), DetectionTimeoutMilliseconds)
    : null;

  try {
    const response: Response = await fetch(CloudflareTraceUrl, {
      cache: "no-store",
      signal: controller?.signal
    });
    if (!response.ok) return;

    const ip: string = parseClientIpFromTrace(await response.text());
    if (!isPj2NosClientIp(ip)) return;

    brandingActive = true;
    window.dispatchEvent(new CustomEvent(Pj2NosBrandingChangedEventName));
  } catch (error) {
    // Keep default PI2NOS branding when detection is unavailable.
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

export function startPj2NosDetection(): void {
  if (detectionStarted || typeof window === "undefined") return;
  detectionStarted = true;
  void detectPj2NosClient();
}
