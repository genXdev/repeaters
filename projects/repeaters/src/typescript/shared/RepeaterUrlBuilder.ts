import type { RepeaterConfigEntry, RepeaterEndpointKey } from "./RepeaterModels.js";

export type { RepeaterEndpointKey } from "./RepeaterModels.js";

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

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(resolvedPath)) {
    return new URL(resolvedPath).href;
  }

  return new URL(repeater.apiBase + resolvedPath, applicationRoot).href;
}

export function buildRepeaterBaseUrl(applicationRoot: string, repeater: RepeaterConfigEntry): string {
  return new URL(repeater.apiBase, applicationRoot).href;
}
