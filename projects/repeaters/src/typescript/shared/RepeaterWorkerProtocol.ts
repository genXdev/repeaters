import type { HamnetFeatureCollection } from "./HamnetGeoJson.js";
import type {
  ApiConfig,
  HistoryIndex,
  Recording,
  RepeaterCachedState,
  RepeaterConnectionState,
  RepeaterEndpointKey,
  RepeaterEventPayload,
  RepeaterInfoResponse,
  RepeaterProfile,
  RepeaterRegistryFile,
  TelemetryEntry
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

export type WorkerRequestParams =
  | { fromIso: string; toIso: string }
  | { recordingId: string; audioUrl?: string };

export type WorkerResponseResult =
  | ApiConfig
  | RepeaterInfoResponse
  | RepeaterProfile
  | HistoryIndex
  | Recording[]
  | TelemetryEntry[]
  | string
  | null;

export type WorkerRequest =
  | { kind: "init"; applicationRoot: string; clientVersion: string }
  | { kind: "subscribe"; id: number; repeaterId: string; topics: string[]; feeds: RepeaterFeedId[] }
  | { kind: "unsubscribe"; id: number }
  | {
      kind: "request";
      requestId: number;
      repeaterId: string;
      method: WorkerRequestMethod;
      params?: WorkerRequestParams;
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
      payload: RepeaterEventPayload;
      timestamp: number;
    }
  | {
      kind: "response";
      requestId: number;
      ok: boolean;
      result?: WorkerResponseResult;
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
