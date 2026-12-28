import { isRecord, stringField } from "../shared/RepeaterJson.js";
import { readStoredJson, readStoredString, writeStoredString } from "../shared/RepeaterStorage.js";

export const RepeaterMapViewStoragePrefix: string = "repeaters.mapAreaView.";
const RepeaterHighlightCountryStorageKey: string = "repeaters.mapnl";

export function readRepeaterHighlightCountry(): boolean {
  return readStoredString("local", RepeaterHighlightCountryStorageKey) !== "false";
}

export function writeRepeaterHighlightCountry(enabled: boolean): void {
  writeStoredString("local", RepeaterHighlightCountryStorageKey, String(enabled));
}

export function readRepeaterMapType(repeaterId: string): string {
  const mapType: string | undefined = readStoredJson(
    "local",
    RepeaterMapViewStoragePrefix + repeaterId,
    (value: unknown): string | undefined => isRecord(value) ? stringField(value, "mapType") : undefined);
  return mapType ?? "terrain";
}
