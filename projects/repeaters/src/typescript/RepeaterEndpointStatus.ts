import type { RepeaterEndpointKey } from "./shared/RepeaterModels.js";

export const RepeaterEndpointStatusChangedEventName: string = "repeater-endpoint-status-changed";

export type RepeaterServiceKey = "aprs" | "signal" | "timeline" | "audio" | "profile" | "info" | "config";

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
  profile: "profile",
  info: "info",
  config: "config"
};

const serviceOrder: ReadonlyArray<RepeaterServiceKey> = [
  "aprs", "signal", "timeline", "audio", "profile", "info", "config"
];

const ClientFailureConfirmationCount: number = 2;

const serverOfflineEndpoints: Map<string, Set<RepeaterEndpointKey>> = new Map<string, Set<RepeaterEndpointKey>>();
const clientOfflineEndpoints: Map<string, Set<RepeaterEndpointKey>> = new Map<string, Set<RepeaterEndpointKey>>();
const clientFailureCounts: Map<string, Map<RepeaterEndpointKey, number>> =
  new Map<string, Map<RepeaterEndpointKey, number>>();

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

function notifyIfChanged(repeaterId: string, previous: RepeaterEndpointKey[]): void {
  const next: RepeaterEndpointKey[] = getCombinedOfflineEndpoints(repeaterId);
  if (endpointsEqual(previous, next)) return;
  if (typeof window === "undefined") return;

  window.dispatchEvent(new CustomEvent<RepeaterEndpointStatusDetail>(RepeaterEndpointStatusChangedEventName, {
    detail: {
      repeaterId: normalizeRepeaterId(repeaterId),
      offlineEndpoints: next
    }
  }));
}

export function setRepeaterServerOfflineEndpoints(
  repeaterId: string,
  offlineEndpoints: ReadonlyArray<RepeaterEndpointKey>
): void {
  const key: string = normalizeRepeaterId(repeaterId);
  const previous: RepeaterEndpointKey[] = getCombinedOfflineEndpoints(key);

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
  const previous: RepeaterEndpointKey[] = getCombinedOfflineEndpoints(key);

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

export function resetRepeaterClientEndpointStatuses(): void {
  const affected: Set<string> = new Set<string>([
    ...clientOfflineEndpoints.keys(),
    ...clientFailureCounts.keys()
  ]);
  const previous: Map<string, RepeaterEndpointKey[]> = new Map<string, RepeaterEndpointKey[]>();

  for (const key of affected) {
    previous.set(key, getCombinedOfflineEndpoints(key));
  }

  clientOfflineEndpoints.clear();
  clientFailureCounts.clear();

  for (const [key, before] of previous) {
    notifyIfChanged(key, before);
  }
}

export function getRepeaterOfflineEndpoints(repeaterId: string): RepeaterEndpointKey[] {
  return getCombinedOfflineEndpoints(repeaterId);
}

export function getRepeaterOfflineServices(repeaterId: string): RepeaterServiceKey[] {
  const services: Set<RepeaterServiceKey> = new Set<RepeaterServiceKey>();

  for (const endpoint of getCombinedOfflineEndpoints(repeaterId)) {
    services.add(endpointServiceKeys[endpoint]);
  }

  return serviceOrder.filter((service: RepeaterServiceKey): boolean => services.has(service));
}
