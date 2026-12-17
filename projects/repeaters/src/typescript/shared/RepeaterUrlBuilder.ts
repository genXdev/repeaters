import type { RepeaterConfigEntry, RepeaterEndpoints } from "./RepeaterModels.js";

export type RepeaterEndpointKey = keyof RepeaterEndpoints;

export function buildRepeaterEndpointUrl(
  applicationRoot: string,
  repeater: RepeaterConfigEntry,
  endpointKey: RepeaterEndpointKey,
  replacements?: Record<string, string>
): string {
  const endpointPath = repeater.endpoints[endpointKey];

  if (endpointPath === undefined) {
    throw new Error("Repeater '" + repeater.id + "' has no endpoint '" + String(endpointKey) + "'");
  }

  let resolvedPath = endpointPath;

  if (replacements) {
    for (const [name, value] of Object.entries(replacements)) {
      resolvedPath = resolvedPath.replace("{" + name + "}", encodeURIComponent(value));
    }
  }

  return new URL(repeater.basePath + resolvedPath, applicationRoot).href;
}

export function buildRepeaterBaseUrl(applicationRoot: string, repeater: RepeaterConfigEntry): string {
  return new URL(repeater.basePath, applicationRoot).href;
}
