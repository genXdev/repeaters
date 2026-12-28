export type RepeaterMapProviderId = "google" | "openfreemap";

export type RepeaterEndpointKey = keyof RepeaterEndpoints;

export interface RepeaterEndpoints {
  config: string;
  info: string;
  events: string;
  history: string;
  telemetryHistory: string;
  recordings: string;
  historyIndex: string;
  historyRoot: string;
  profile: string;
  whep: string;
  flv: string;
  hamnet?: string;
  aprsEvents?: string;
  aprsStations?: string;
}

export interface RepeaterConfigEntry {
  id: string;
  callsign: string;
  name: string;
  names?: Record<string, string>;
  googleMapsApiKey?: string;
  apiBase: string;
  endpoints: RepeaterEndpoints;
  profileOverrides?: Record<string, unknown>;
  pluginDefaults?: Record<string, boolean | string | number>;
}

export interface RepeaterRegistryFile {
  defaultRepeaterId?: string;
  mapProvider?: RepeaterMapProviderId;
  repeaters: RepeaterConfigEntry[];
}

export interface ApiConfig {
  historyNow: string | null;
  retentionSeconds: number;
  staticHistory: boolean;
  timezone: string;
}

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface BarOffset {
  heading: number;
  distanceMeters: number;
  moveIt?: boolean;
}

export interface AntennaInfo {
  description: string;
  infoUrl: string;
  agl: number;
  asl: number;
  map?: { barOffset?: BarOffset };
}

export interface ReceiverInfo {
  name: string;
  description: string;
  make: string;
  model: string;
  infoUrl: string;
  antenna: string;
  location: string;
  type: string;
  input_freq?: number;
  ctcss_in?: number;
  map?: { barOffset?: BarOffset };
}

export interface RepeaterLocationInfo {
  name: string;
  lon: number;
  lat: number;
  map: { imageUrl: string; barOffset?: BarOffset };
}

export interface RepeaterInfoResponse {
  callsign: string;
  name: string;
  input_freq: number;
  output_freq: number;
  antenna: Record<string, AntennaInfo>;
  location: Record<string, RepeaterLocationInfo>;
  rx: Record<string, ReceiverInfo>;
  rxlist: string[];
}

export interface ProfileUri {
  homepage: string;
  map: {
    locationImageBaseUrl: string;
    coverageImageBaseUrl: string;
  };
}

export interface MapBounds {
  southWest: Coordinates;
  northEast: Coordinates;
}

export interface MapOverlayFrame {
  left: number;
  top: number;
  right: number;
  bottom: number;
  color?: string;
  strokeWeight?: number;
}

export interface MapOverlay {
  type: "Image";
  bounds: MapBounds;
  imageUrl: string;
  mapType?: string;
  frame?: MapOverlayFrame;
}

export interface AprsRelocation {
  name: string;
  source: { latMin: number; latMax: number; lonMin: number; lonMax: number };
  destination: { latMin: number; latMax: number; lonMin: number; lonMax: number };
}

export interface LayerProviderConfig {
  disabledPlugins: string[];
  enabledPlugins: string[];
  autoActivatedPlugins: string[];
}

export interface RepeaterProfileMapConfig {
  defLocImageUrl: string;
  translations: Record<string, { name: string; menuItem: string }>;
  overlays: MapOverlay[];
  overlayFrames?: Record<string, MapOverlayFrame>;
  overlayBounds?: Record<string, MapBounds>;
  aprs?: { relocations: AprsRelocation[] };
  plugins?: { layerProviders?: LayerProviderConfig };
}

export interface TransmitterInfo {
  name: string;
  description: string;
  make: string;
  model: string;
  infoUrl: string;
  antenna: string;
  location: string;
  type: string;
  map?: {
    coverage?: {
      bounds: MapBounds;
      setList: string[];
      set: Record<string, { type: string; agl: number; gaindBi: number; imageUrl: string }>;
    };
    txCircles?: {
      type: "Circle" | "Polyline";
      distanceKm: number;
      startHeading?: number;
      degrees?: number;
    }[];
  };
}

export interface RepeaterProfile {
  callsign: string;
  band: string;
  name: string;
  input_freq: number;
  output_freq: number;
  ctcss_in: number;
  ctcss_out: number;
  echolink_id: number;
  uri: ProfileUri;
  map: RepeaterProfileMapConfig;
  location: Record<string, RepeaterLocationInfo>;
  antenna: Record<string, AntennaInfo>;
  rxlist: string[];
  rx: Record<string, ReceiverInfo>;
  txlist: string[];
  tx: Record<string, TransmitterInfo>;
  rc_rxlist: string[];
}

export interface LiveEventBase {
  event: string;
  time?: string;
}

export interface ReceiverSqlState {
  lvl: number;
  sql: string;
}

export interface VoterSqlStateEvent extends LiveEventBase {
  event: "Voter:sql_state";
  time: string;
  rx: Record<string, ReceiverSqlState>;
}

export interface LogicTransmitEvent extends LiveEventBase {
  event: "Logic:transmit";
  time: string;
  tx: "0" | "1";
}

export interface EchoLinkReceivingEvent extends LiveEventBase {
  event: "EchoLink:is_receiving";
  time: string;
  client: string;
  rx: "0" | "1";
}

export interface AudioLevelEvent extends LiveEventBase {
  event: "Audio:level";
  top: number;
  avg: number;
  peak: number;
}

export interface DigitalSessionEvent extends LiveEventBase {
  event: "digital:session";
  receiver: string;
  session: unknown;
}

export type LiveEvent =
  | VoterSqlStateEvent
  | LogicTransmitEvent
  | EchoLinkReceivingEvent
  | AudioLevelEvent
  | DigitalSessionEvent;

export interface LiveEventMap {
  "Voter:sql_state"?: VoterSqlStateEvent;
  "Logic:transmit"?: LogicTransmitEvent;
  "EchoLink:is_receiving"?: EchoLinkReceivingEvent;
  "Audio:level"?: AudioLevelEvent;
  [key: string]: LiveEvent | undefined;
}

export interface LiveSnapshotFrame {
  connected: boolean;
  events: LiveEventMap;
  updated: string;
}

export type LiveConnectionStatus = "connecting" | "connected" | "disconnected" | "error";

export interface RepeaterConnectionState {
  live: LiveConnectionStatus;
  lastUpdated?: string;
}

export interface RepeaterCachedState {
  repeaterId: string;
  config?: ApiConfig;
  info?: RepeaterInfoResponse;
  profile?: RepeaterProfile;
  live?: LiveSnapshotFrame;
  aprs?: AprsStationListEvent;
  connection: RepeaterConnectionState;
  offlineEndpoints?: RepeaterEndpointKey[];
}

export interface RecordingSegment {
  start: string;
  end: string;
  offset: number;
  duration: number;
  source: string;
}

export interface Recording {
  id: string;
  start: string;
  end: string;
  recordedEnd: string;
  duration: number;
  activityDuration?: number;
  timing?: string;
  ready: boolean;
  peaks: number[];
  segments: RecordingSegment[];
  audioUrl?: string;
}

export interface HistoryIndex {
  buckets: Record<string, string>;
  generatedAt: string;
  earliest: string;
  latest: string;
  error: string;
}

export interface RecordingsBucket {
  recordings: Recording[];
}

export interface HistoryResponse {
  earliest: string;
  latest: string;
  scannedAt: string;
  error: string;
  recordings: Recording[];
}

export interface TelemetryState {
  available: boolean;
  events: LiveEventMap;
  info: RepeaterInfoResponse | null;
}

export interface TelemetryStateEntry {
  at: number;
  state: TelemetryState;
}

export interface TelemetryEventEntry {
  at: number;
  event: LiveEvent;
}

export interface TelemetryStopEntry {
  at: number;
  stop: true;
}

export type TelemetryEntry =
  | TelemetryStateEntry
  | TelemetryEventEntry
  | TelemetryStopEntry;

export interface TelemetryBucket {
  entries: TelemetryEntry[];
}

export interface TelemetryHistoryResponse {
  entries: TelemetryEntry[];
}

export interface AprsPosition {
  mom: number;
  lat: number;
  lon: number;
  symC: number;
  symA: boolean;
  symO: string | null;
  alt: number | null;
  crs: number | null;
  spd: number | null;
  repl: boolean;
}

export interface AprsQrvStation {
  call: string;
  mom: number;
  mom0: number;
  repeater?: string;
}

export interface AprsTrackedStation {
  call: string;
  mom: number;
  mom0: number;
  pos: AprsPosition[];
}

export interface AprsStationListEvent {
  event: "Proxy:stationList";
  echolinkList: string[];
  aprsQrvList: AprsQrvStation[];
  aprsTrackedList: AprsTrackedStation[];
}

export interface EchoLinkClientsEvent {
  clients?: string[];
}

export interface AprsStationUpdateEvent {
  event: "Proxy:qrvStation" | "Proxy:qrtStation";
  station: string;
  repeater?: string;
}

export interface AprsTrackUpdateEvent {
  event: "Proxy:trackUpdate";
  station: string;
  pos: AprsPosition;
  reset?: boolean;
}

export type AprsEvent =
  | AprsStationListEvent
  | AprsStationUpdateEvent
  | AprsTrackUpdateEvent;

export type RepeaterEventPayload =
  | LiveEvent
  | AprsEvent
  | EchoLinkClientsEvent;
