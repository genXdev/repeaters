import type {
  RepeaterConfigEntry,
  RepeaterEndpoints,
  RepeaterMapProviderId,
  RepeaterRegistryFile
} from "./RepeaterModels.js";
import { isRecord } from "./RepeaterJson.js";

export interface IRepeaterConfigSource {
  load(applicationRoot: string): Promise<RepeaterRegistryFile>;
}

const requiredEndpointKeys: ReadonlyArray<keyof RepeaterEndpoints> = [
  "config",
  "info",
  "events",
  "history",
  "telemetryHistory",
  "recordings",
  "historyIndex",
  "historyRoot",
  "profile",
  "whep",
  "flv"
];

function requireRecord(value: unknown, description: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error("Invalid repeaters.json: " + description + " must be an object");
  }

  return value;
}

function requireString(value: unknown, description: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("Invalid repeaters.json: " + description + " must be a non-empty string");
  }

  return value;
}

function parseRepeaterEntry(value: unknown, index: number): RepeaterConfigEntry {
  const entry = requireRecord(value, "repeaters[" + index + "]");
  const id = requireString(entry.id, "repeaters[" + index + "].id").toLowerCase();
  const callsign = requireString(entry.callsign, "repeaters[" + index + "].callsign");
  const name = requireString(entry.name, "repeaters[" + index + "].name");
  const rawApiBase = entry.apiBase === undefined ? "" : entry.apiBase;

  if (typeof rawApiBase !== "string") {
    throw new Error("Invalid repeaters.json: repeaters[" + index + "].apiBase must be a string");
  }

  const apiBase = rawApiBase.length === 0 || rawApiBase.endsWith("/")
    ? rawApiBase
    : rawApiBase + "/";

  const endpointsRecord = requireRecord(entry.endpoints, "repeaters[" + index + "].endpoints");
  const endpoints = {} as RepeaterEndpoints;

  for (const key of requiredEndpointKeys) {
    (endpoints as unknown as Record<string, string>)[key] =
      requireString(endpointsRecord[key], "repeaters[" + index + "].endpoints." + key);
  }

  for (const optionalKey of ["hamnet", "aprsEvents", "aprsStations"] as const) {
    if (endpointsRecord[optionalKey] !== undefined) {
      (endpoints as unknown as Record<string, string>)[optionalKey] =
        requireString(endpointsRecord[optionalKey], "repeaters[" + index + "].endpoints." + optionalKey);
    }
  }

  const parsed: RepeaterConfigEntry = {
    id: id,
    callsign: callsign,
    name: name,
    apiBase: apiBase,
    endpoints: endpoints
  };

  if (entry.googleMapsApiKey !== undefined) {
    parsed.googleMapsApiKey = requireString(entry.googleMapsApiKey, "repeaters[" + index + "].googleMapsApiKey");
  }

  if (entry.names !== undefined) {
    parsed.names = requireRecord(entry.names, "repeaters[" + index + "].names") as Record<string, string>;
  }

  if (entry.profileOverrides !== undefined) {
    parsed.profileOverrides = requireRecord(entry.profileOverrides, "repeaters[" + index + "].profileOverrides");
  }

  if (entry.pluginDefaults !== undefined) {
    parsed.pluginDefaults = requireRecord(
      entry.pluginDefaults,
      "repeaters[" + index + "].pluginDefaults") as Record<string, boolean | string | number>;
  }

  return parsed;
}

export function parseRepeaterRegistryFile(value: unknown): RepeaterRegistryFile {
  const root = requireRecord(value, "root");
  const rawRepeaters = root.repeaters;

  if (!Array.isArray(rawRepeaters) || rawRepeaters.length === 0) {
    throw new Error("Invalid repeaters.json: repeaters must be a non-empty array");
  }

  const repeaters: RepeaterConfigEntry[] = [];
  const seenIds: Set<string> = new Set<string>();

  for (let index: number = 0; index < rawRepeaters.length; index++) {
    const entry = parseRepeaterEntry(rawRepeaters[index], index);

    if (seenIds.has(entry.id)) {
      throw new Error("Invalid repeaters.json: duplicate repeater id '" + entry.id + "'");
    }

    seenIds.add(entry.id);
    repeaters.push(entry);
  }

  const result: RepeaterRegistryFile = { repeaters: repeaters };

  let mapProvider: RepeaterMapProviderId = "openfreemap";
  if (root.mapProvider !== undefined) {
    const parsedMapProvider: string = requireString(root.mapProvider, "mapProvider").trim().toLowerCase();
    if (parsedMapProvider !== "google" && parsedMapProvider !== "openfreemap") {
      throw new Error("Invalid repeaters.json: mapProvider must be 'google' or 'openfreemap'");
    }
    mapProvider = parsedMapProvider as RepeaterMapProviderId;
  }
  result.mapProvider = mapProvider;

  if (root.defaultRepeaterId !== undefined) {
    const defaultRepeaterId = requireString(root.defaultRepeaterId, "defaultRepeaterId").toLowerCase();

    if (!seenIds.has(defaultRepeaterId)) {
      throw new Error("Invalid repeaters.json: defaultRepeaterId '" + defaultRepeaterId + "' is not configured");
    }

    result.defaultRepeaterId = defaultRepeaterId;
  }

  return result;
}

export class RepeaterConfigSource implements IRepeaterConfigSource {

  constructor(private readonly configFileUrl: string = "repeaters.json") {
  }

  public async load(applicationRoot: string): Promise<RepeaterRegistryFile> {
    const url = new URL(this.configFileUrl, applicationRoot).href;
    const response = await fetch(url, { cache: "no-cache" });

    if (!response.ok) {
      throw new Error("Unable to load repeater configuration (" + response.status + "): " + url);
    }

    return parseRepeaterRegistryFile(await response.json());
  }
}
