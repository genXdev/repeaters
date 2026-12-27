import type { HamnetFeatureCollection } from "./HamnetGeoJson.js";
import type {
  RepeaterCachedState,
  RepeaterConnectionState,
  RepeaterEndpointKey,
  RepeaterRegistryFile
} from "./RepeaterModels.js";

export type RepeaterFeedId = "live" | "aprs" | "hamnet";

export type WorkerRequestMethod =
  | "getConfig"
  | "getInfo"
  | "getProfile"
  | "getHistoryIndex"
  | "getRecordings"
  | "getTelemetry"
  | "getRecordingUrl";

export type WorkerRequest =
  | { kind: "init"; applicationRoot: string; clientVersion: string }
  | { kind: "subscribe"; id: number; repeaterId: string; topics: string[]; feeds: RepeaterFeedId[] }
  | { kind: "unsubscribe"; id: number }
  | {
      kind: "request";
      requestId: number;
      repeaterId: string;
      method: WorkerRequestMethod;
      params?: unknown;
    }
  | { kind: "heartbeat" }
  | { kind: "disconnect" };

export type WorkerResponse =
  | { kind: "registry"; registry: RepeaterRegistryFile }
  | { kind: "registry-error"; error: string }
  | { kind: "snapshot"; repeaterId: string; state: RepeaterCachedState }
  | {
      kind: "event";
      repeaterId: string;
      topic: string;
      payload: unknown;
      timestamp: number;
    }
  | {
      kind: "response";
      requestId: number;
      ok: boolean;
      result?: unknown;
      error?: string;
    }
  | {
      kind: "hamnet-data";
      repeaterId: string;
      collection: HamnetFeatureCollection;
      receivedAt: number;
    }
  | { kind: "connection-state"; repeaterId: string; state: RepeaterConnectionState }
  | { kind: "endpoint-status"; repeaterId: string; offlineEndpoints: RepeaterEndpointKey[] }
  | { kind: "error"; repeaterId: string; error: string };

export const AllTopics: string = "*";
export const HeartbeatIntervalMilliseconds: number = 15000;
export const SessionExpiryMilliseconds: number = 120000;
