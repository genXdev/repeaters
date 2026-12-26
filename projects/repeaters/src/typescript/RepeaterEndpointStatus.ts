import type { RepeaterEndpointKey } from "./shared/RepeaterModels.js";

export const RepeaterEndpointStatusChangedEventName: string = "repeater-endpoint-status-changed";

export type RepeaterServiceKey =
  | "aprs"
  | "signal"
  | "timeline"
  | "audio"
  | "audiolevel"
  | "hamnet"
  | "profile"
  | "info"
  | "config";

export interface RepeaterEndpointStatusDetail {
  repeaterId: string;
  offlineEndpoints: RepeaterEndpointKey[];
}

const endpointServiceKeys: Record<RepeaterEndpointKey, RepeaterServiceKey> = {
  aprsEvents: "aprs",
  aprsStations: "aprs",
  events: "signal",
  history: "timeline",
  telemetryHistory: "timeline",
  historyIndex: "timeline",
  historyRoot: "timeline",
  recordings: "timeline",
  whep: "audio",
  flv: "audio",
  hamnet: "hamnet",
  profile: "profile",
  info: "info",
  config: "config"
};

const serviceOrder: ReadonlyArray<RepeaterServiceKey> = [
  "aprs", "signal", "timeline", "audio", "audiolevel", "hamnet", "profile", "info", "config"
];

const ClientFailureConfirmationCount: number = 2;

const serverOfflineEndpoints: Map<string, Set<RepeaterEndpointKey>> = new Map<string, Set<RepeaterEndpointKey>>();
const clientOfflineEndpoints: Map<string, Set<RepeaterEndpointKey>> = new Map<string, Set<RepeaterEndpointKey>>();
const clientFailureCounts: Map<string, Map<RepeaterEndpointKey, number>> =
  new Map<string, Map<RepeaterEndpointKey, number>>();
const audioLevelOfflineRepeaters: Set<string> = new Set<string>();

function normalizeRepeaterId(repeaterId: string): string {
  return repeaterId.toLowerCase();
}

function getCombinedOfflineEndpoints(repeaterId: string): RepeaterEndpointKey[] {
  const key: string = normalizeRepeaterId(repeaterId);
  const combined: Set<RepeaterEndpointKey> = new Set<RepeaterEndpointKey>();

  for (const endpoint of serverOfflineEndpoints.get(key) ?? []) combined.add(endpoint);
  for (const endpoint of clientOfflineEndpoints.get(key) ?? []) combined.add(endpoint);

  return Array.from(combined);
}

function endpointsEqual(left: RepeaterEndpointKey[], right: RepeaterEndpointKey[]): boolean {
  return left.length === right.length &&
    left.every((endpoint: RepeaterEndpointKey): boolean => right.includes(endpoint));
}

function servicesEqual(left: RepeaterServiceKey[], right: RepeaterServiceKey[]): boolean {
  return left.length === right.length &&
    left.every((service: RepeaterServiceKey): boolean => right.includes(service));
}

function getCombinedOfflineServices(repeaterId: string): RepeaterServiceKey[] {
  const key: string = normalizeRepeaterId(repeaterId);
  const services: Set<RepeaterServiceKey> = new Set<RepeaterServiceKey>();

  for (const endpoint of getCombinedOfflineEndpoints(key)) {
    services.add(endpointServiceKeys[endpoint]);
  }

  if (audioLevelOfflineRepeaters.has(key)) services.add("audiolevel");

  return serviceOrder.filter((service: RepeaterServiceKey): boolean => services.has(service));
}

interface CombinedStatus {
  endpoints: RepeaterEndpointKey[];
  services: RepeaterServiceKey[];
}

function getCombinedStatus(repeaterId: string): CombinedStatus {
  return {
    endpoints: getCombinedOfflineEndpoints(repeaterId),
    services: getCombinedOfflineServices(repeaterId)
  };
}

function notifyIfChanged(repeaterId: string, previous: CombinedStatus): void {
  const next: CombinedStatus = getCombinedStatus(repeaterId);
  if (endpointsEqual(previous.endpoints, next.endpoints) &&
      servicesEqual(previous.services, next.services)) {
    return;
  }
  if (typeof window === "undefined") return;

  window.dispatchEvent(new CustomEvent<RepeaterEndpointStatusDetail>(RepeaterEndpointStatusChangedEventName, {
    detail: {
      repeaterId: normalizeRepeaterId(repeaterId),
      offlineEndpoints: next.endpoints
    }
  }));
}

export function setRepeaterServerOfflineEndpoints(
  repeaterId: string,
  offlineEndpoints: ReadonlyArray<RepeaterEndpointKey>
): void {
  const key: string = normalizeRepeaterId(repeaterId);
  const previous: CombinedStatus = getCombinedStatus(key);

  if (offlineEndpoints.length === 0) {
    serverOfflineEndpoints.delete(key);
  } else {
    serverOfflineEndpoints.set(key, new Set<RepeaterEndpointKey>(offlineEndpoints));
  }

  notifyIfChanged(key, previous);
}

export function setRepeaterClientEndpointOffline(
  repeaterId: string,
  endpoint: RepeaterEndpointKey,
  offline: boolean
): void {
  const key: string = normalizeRepeaterId(repeaterId);
  const previous: CombinedStatus = getCombinedStatus(key);

  if (offline) {
    let failureCounts: Map<RepeaterEndpointKey, number> | undefined = clientFailureCounts.get(key);
    if (failureCounts === undefined) {
      failureCounts = new Map<RepeaterEndpointKey, number>();
      clientFailureCounts.set(key, failureCounts);
    }

    const failures: number = (failureCounts.get(endpoint) ?? 0) + 1;
    failureCounts.set(endpoint, failures);
    if (failures < ClientFailureConfirmationCount) return;

    let endpoints: Set<RepeaterEndpointKey> | undefined = clientOfflineEndpoints.get(key);
    if (endpoints === undefined) {
      endpoints = new Set<RepeaterEndpointKey>();
      clientOfflineEndpoints.set(key, endpoints);
    }
    if (endpoints.has(endpoint)) return;

    endpoints.add(endpoint);
  } else {
    const failureCounts: Map<RepeaterEndpointKey, number> | undefined = clientFailureCounts.get(key);
    if (failureCounts !== undefined) {
      failureCounts.delete(endpoint);
      if (failureCounts.size === 0) clientFailureCounts.delete(key);
    }

    const endpoints: Set<RepeaterEndpointKey> | undefined = clientOfflineEndpoints.get(key);
    if (endpoints === undefined || !endpoints.has(endpoint)) return;
    endpoints.delete(endpoint);
    if (endpoints.size === 0) clientOfflineEndpoints.delete(key);
  }

  notifyIfChanged(key, previous);
}

export function setRepeaterAudioLevelOffline(repeaterId: string, offline: boolean): void {
  const key: string = normalizeRepeaterId(repeaterId);
  const previous: CombinedStatus = getCombinedStatus(key);

  if (offline) {
    audioLevelOfflineRepeaters.add(key);
  } else {
    audioLevelOfflineRepeaters.delete(key);
  }

  notifyIfChanged(key, previous);
}

export function resetRepeaterClientEndpointStatuses(): void {
  const affected: Set<string> = new Set<string>([
    ...clientOfflineEndpoints.keys(),
    ...clientFailureCounts.keys(),
    ...audioLevelOfflineRepeaters
  ]);
  const previous: Map<string, CombinedStatus> = new Map<string, CombinedStatus>();

  for (const key of affected) {
    previous.set(key, getCombinedStatus(key));
  }

  clientOfflineEndpoints.clear();
  clientFailureCounts.clear();
  audioLevelOfflineRepeaters.clear();

  for (const [key, before] of previous) {
    notifyIfChanged(key, before);
  }
}

export function getRepeaterOfflineEndpoints(repeaterId: string): RepeaterEndpointKey[] {
  return getCombinedOfflineEndpoints(repeaterId);
}

export function getRepeaterOfflineServices(repeaterId: string): RepeaterServiceKey[] {
  return getCombinedOfflineServices(repeaterId);
}
