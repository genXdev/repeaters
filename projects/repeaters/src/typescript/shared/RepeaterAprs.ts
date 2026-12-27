export interface AprsSymbolPosition {
  symA?: boolean | null;
  symC?: number | string | null;
  symO?: string | null;
}

export interface AprsSymbolStation {
  call?: string;
  pos?: ReadonlyArray<AprsSymbolPosition> | null;
}

export function getAprsBaseCall(call: string): string {
  return call.split("-")[0];
}

export function normalizeAprsCallsign(call: string): string {
  return call.trim().toUpperCase();
}

export function aprsSymbolTypeKey(position: AprsSymbolPosition | null | undefined): string {
  return (position?.symA ? "A" : "P") + "|" + String(position?.symC ?? "") + "|" + String(position?.symO ?? "");
}

export function trackedStationKey(call: string, position: AprsSymbolPosition | null | undefined): string {
  return call + "|" + aprsSymbolTypeKey(position);
}

export function stationTrackedKey(station: { call: string; pos: ReadonlyArray<AprsSymbolPosition> }): string {
  return trackedStationKey(station.call, station.pos[station.pos.length - 1]);
}

export function aprsStationMatchesSymbol(
  station: AprsSymbolStation | null | undefined,
  position: AprsSymbolPosition | null | undefined
): boolean {
  const positions: ReadonlyArray<AprsSymbolPosition> | null | undefined = station?.pos;
  if (!Array.isArray(positions) || positions.length === 0) return false;
  return aprsSymbolTypeKey(positions[positions.length - 1]) === aprsSymbolTypeKey(position);
}
