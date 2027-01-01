import type {
  ApiConfig,
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterProfile
} from "../typescript/shared/RepeaterModels.js";
import { buildRepeaterEndpointUrl } from "../typescript/shared/RepeaterUrlBuilder.js";
import type { RepeaterEndpointStatusTracker } from "./RepeaterEndpointStatusTracker.js";
import { sharedPersistentCache } from "./RepeaterHistoryCache.js";

const FreshCacheMilliseconds: number = 5 * 60 * 1000;
const CacheRetentionMilliseconds: number = 7 * 24 * 60 * 60 * 1000;

interface FreshCacheEntry {
  value: unknown;
  freshUntil: number;
}

export class RepeaterApiClient {

  private readonly memory: Map<string, FreshCacheEntry> = new Map<string, FreshCacheEntry>();
  private readonly pending: Map<string, Promise<unknown>> = new Map<string, Promise<unknown>>();

  constructor(
    private readonly applicationRoot: string,
    private readonly repeater: RepeaterConfigEntry,
    private readonly endpointStatus?: RepeaterEndpointStatusTracker
  ) {
  }

  public getConfig(): Promise<ApiConfig> {
    return this.fetchCached<ApiConfig>("config");
  }

  public getInfo(): Promise<RepeaterInfoResponse> {
    return this.fetchCached<RepeaterInfoResponse>("info");
  }

  public getProfile(): Promise<RepeaterProfile> {
    return this.fetchCached<RepeaterProfile>("profile");
  }

  private fetchCached<TResult>(endpointKey: "config" | "info" | "profile"): Promise<TResult> {
    const url = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, endpointKey);
    const cacheKey: string = "api:" + endpointKey + ":" + url;
    const memoryEntry: FreshCacheEntry | undefined = this.memory.get(cacheKey);

    if (memoryEntry && Date.now() < memoryEntry.freshUntil) {
      this.endpointStatus?.reportSuccess(endpointKey);
      return Promise.resolve(memoryEntry.value as TResult);
    }

    const existing = this.pending.get(cacheKey) as Promise<TResult> | undefined;
    if (existing) return existing;

    const promise: Promise<TResult> = this.loadCached<TResult>(
      cacheKey,
      url,
      endpointKey,
      memoryEntry?.value as TResult | undefined
    ).finally((): void => {
      this.pending.delete(cacheKey);
    });

    this.pending.set(cacheKey, promise);
    return promise;
  }

  private async loadCached<TResult>(
    cacheKey: string,
    url: string,
    endpointKey: "config" | "info" | "profile",
    staleValue: TResult | undefined
  ): Promise<TResult> {
    let stale: TResult | undefined = staleValue;

    try {
      const persisted = await sharedPersistentCache.get<TResult>(cacheKey);
      if (persisted && persisted.data !== null) {
        stale = persisted.data;
        if (Date.now() - persisted.fetchedAt < FreshCacheMilliseconds) {
          this.memory.set(cacheKey, {
            value: persisted.data,
            freshUntil: persisted.fetchedAt + FreshCacheMilliseconds
          });
          this.endpointStatus?.reportSuccess(endpointKey);
          return persisted.data;
        }
      }
    } catch (error) {
      // persistent cache is optional
    }

    try {
      const result: TResult = await this.fetchJson<TResult>(url);
      const now: number = Date.now();
      this.memory.set(cacheKey, { value: result, freshUntil: now + FreshCacheMilliseconds });
      await sharedPersistentCache.set(cacheKey, result, {
        retentionMilliseconds: CacheRetentionMilliseconds
      });
      this.endpointStatus?.reportSuccess(endpointKey);
      return result;
    } catch (error) {
      this.endpointStatus?.reportFailure(endpointKey);
      if (stale !== undefined) return stale;
      throw error;
    }
  }

  private async fetchJson<TResult>(url: string): Promise<TResult> {
    const response = await fetch(url, { cache: "no-store" });

    if (!response.ok) {
      throw new Error("Request failed (" + response.status + "): " + url);
    }

    return await response.json() as TResult;
  }
}
