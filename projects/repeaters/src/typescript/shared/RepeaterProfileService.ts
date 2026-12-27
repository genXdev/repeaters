import type {
  AntennaInfo,
  MapBounds,
  MapOverlay,
  MapOverlayFrame,
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterLocationInfo,
  RepeaterProfile,
  TransmitterInfo
} from "./RepeaterModels.js";
import {
  loadRepeaterImageManifest,
  RepeaterImageResolver
} from "./RepeaterImageManifest.js";
import { isValidOverlayFrame } from "./RepeaterMapOverlayFrame.js";
import { getApplicationRoot } from "./RepeaterApplicationRoot.js";
import { getEffectiveOverlayImageName } from "./pj2nosHelper.js";

export interface ResolvedMapOverlay extends MapOverlay {
  resolvedImageUrl: string;
}

export interface ResolvedRepeaterProfile {
  raw: RepeaterProfile;
  entry: RepeaterConfigEntry;
  images: RepeaterImageResolver;
  defaultLocationImageUrl: string;
  locationImageUrls: Map<string, string>;
  coverageImageUrls: Map<string, string>;
  overlayImageUrls: Map<string, string>;
  overlays: ResolvedMapOverlay[];
  translations: Record<string, { name: string; menuItem: string }>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deepMergeProfile<TBase extends Record<string, unknown>>(
  base: TBase,
  overrides: Record<string, unknown> | undefined
): TBase {
  if (!overrides) return base;

  const result: Record<string, unknown> = { ...base };

  for (const [key, value] of Object.entries(overrides)) {
    const existing = result[key];

    if (isPlainObject(existing) && isPlainObject(value)) {
      result[key] = deepMergeProfile(existing, value);
    } else if (value !== undefined) {
      result[key] = value;
    }
  }

  return result as TBase;
}

export class RepeaterProfileService {

  public static async resolve(
    entry: RepeaterConfigEntry,
    profile: RepeaterProfile,
    info: RepeaterInfoResponse | null
  ): Promise<ResolvedRepeaterProfile> {
    const applicationRoot: string = getApplicationRoot();
    const manifest = await loadRepeaterImageManifest(applicationRoot);
    const images = new RepeaterImageResolver(applicationRoot, manifest);
    const merged: RepeaterProfile = entry.profileOverrides
      ? deepMergeProfile(profile as unknown as Record<string, unknown>, entry.profileOverrides) as unknown as RepeaterProfile
      : profile;

    const locationImageUrls: Map<string, string> = new Map<string, string>();
    const locations: Record<string, RepeaterLocationInfo> = merged.location ?? {};

    for (const [name, location] of Object.entries(locations)) {
      const imageName: string | undefined = location.map?.imageUrl;
      if (!imageName || /^unknown\.(jpe?g|png)$/i.test(imageName.trim())) continue;
      const resolvedImageUrl: string | null = images.tryResolve("stations", imageName);
      if (resolvedImageUrl) locationImageUrls.set(name, resolvedImageUrl);
    }

    const coverageImageUrls: Map<string, string> = new Map<string, string>();
    const transmitters: Record<string, TransmitterInfo> = merged.tx ?? {};

    for (const tx of Object.values(transmitters)) {
      const coverageSet = tx.map?.coverage?.set;

      if (!coverageSet) continue;

      for (const coverage of Object.values(coverageSet)) {
        const resolvedUrl: string | null = images.tryResolve("coveragemaps", coverage.imageUrl);
        if (resolvedUrl) coverageImageUrls.set(coverage.imageUrl, resolvedUrl);
      }
    }

    const overlayImageUrls: Map<string, string> = new Map<string, string>();
    const overlays: ResolvedMapOverlay[] = [];
    const overlayFrames: Record<string, MapOverlayFrame> = {};
    for (const [name, frame] of Object.entries(merged.map?.overlayFrames ?? {})) {
      if (isValidOverlayFrame(frame)) overlayFrames[name.toLowerCase()] = frame;
    }
    const overlayBounds: Record<string, MapBounds> = {};
    for (const [name, bounds] of Object.entries(merged.map?.overlayBounds ?? {})) {
      if (bounds && Number.isFinite(bounds.southWest?.lat) && Number.isFinite(bounds.southWest?.lon) &&
          Number.isFinite(bounds.northEast?.lat) && Number.isFinite(bounds.northEast?.lon)) {
        overlayBounds[name.toLowerCase()] = bounds;
      }
    }

    for (const overlay of merged.map?.overlays ?? []) {
      const overlayImageName: string = getEffectiveOverlayImageName(entry.id, overlay.imageUrl);
      const resolvedImageUrl: string = images.resolve("images", overlayImageName, false);
      overlayImageUrls.set(overlay.imageUrl, resolvedImageUrl);
      const rawName: string = overlay.imageUrl.trim();
      const fileName: string = (rawName.includes("/") ? rawName.substring(rawName.lastIndexOf("/") + 1) : rawName).toLowerCase();
      const resolved: ResolvedMapOverlay = { ...overlay, resolvedImageUrl: resolvedImageUrl };
      const configuredBounds: MapBounds | undefined = overlayBounds[fileName];
      if (configuredBounds) resolved.bounds = configuredBounds;
      const explicitFrame: MapOverlayFrame | undefined = isValidOverlayFrame(overlay.frame) ? overlay.frame : undefined;
      if (explicitFrame) {
        resolved.frame = explicitFrame;
      } else {
        const configuredFrame: MapOverlayFrame | undefined = overlayFrames[fileName];
        if (configuredFrame) resolved.frame = configuredFrame;
      }
      overlays.push(resolved);
    }

    return {
      raw: merged,
      entry: entry,
      images: images,
      defaultLocationImageUrl: images.resolve("stations", merged.map?.defLocImageUrl ?? null),
      locationImageUrls: locationImageUrls,
      coverageImageUrls: coverageImageUrls,
      overlayImageUrls: overlayImageUrls,
      overlays: overlays,
      translations: merged.map?.translations ?? {}
    };
  }

  public static applyOverlayBranding(profile: ResolvedRepeaterProfile): void {
    for (const overlay of profile.overlays) {
      const imageName: string = getEffectiveOverlayImageName(profile.entry.id, overlay.imageUrl);
      const resolvedImageUrl: string | null = profile.images.tryResolve("images", imageName);
      if (resolvedImageUrl) overlay.resolvedImageUrl = resolvedImageUrl;
    }
  }

  public static getAntennaForReceiver(profile: RepeaterProfile, receiverId: string): AntennaInfo | undefined {
    const receiver = profile.rx?.[receiverId];
    if (!receiver) return undefined;

    return profile.antenna?.[receiver.antenna];
  }
}
