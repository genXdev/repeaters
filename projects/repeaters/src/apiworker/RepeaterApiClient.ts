import type {
  ApiConfig,
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterProfile
} from "../typescript/shared/RepeaterModels.js";
import { buildRepeaterEndpointUrl } from "../typescript/shared/RepeaterUrlBuilder.js";
import type { RepeaterEndpointStatusTracker } from "./RepeaterEndpointStatusTracker.js";

export class RepeaterApiClient {

  private readonly cache: Map<string, Promise<unknown>> = new Map<string, Promise<unknown>>();

  constructor(
    private readonly applicationRoot: string,
    private readonly repeater: RepeaterConfigEntry,
    private readonly endpointStatus?: RepeaterEndpointStatusTracker
  ) {
  }

  public getConfig(): Promise<ApiConfig> {
    return this.fetchCached<ApiConfig>("config", "config");
  }

  public getInfo(): Promise<RepeaterInfoResponse> {
    return this.fetchCached<RepeaterInfoResponse>("info", "info");
  }

  public getProfile(): Promise<RepeaterProfile> {
    return this.fetchCached<RepeaterProfile>("profile", "profile");
  }

  private fetchCached<TResult>(
    cacheKey: string,
    endpointKey: "config" | "info" | "profile"
  ): Promise<TResult> {
    const existing = this.cache.get(cacheKey) as Promise<TResult> | undefined;

    if (existing) return existing;

    const url = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, endpointKey);
    const promise = this.fetchJson<TResult>(url).then(
      (result: TResult): TResult => {
        this.endpointStatus?.reportSuccess(endpointKey);
        return result;
      },
      (error: unknown): never => {
        this.endpointStatus?.reportFailure(endpointKey);
        this.cache.delete(cacheKey);
        throw error;
      }
    );

    this.cache.set(cacheKey, promise);
    return promise;
  }

  private async fetchJson<TResult>(url: string): Promise<TResult> {
    const response = await fetch(url, { cache: "no-store" });

    if (!response.ok) {
      throw new Error("Request failed (" + response.status + "): " + url);
    }

    return await response.json() as TResult;
  }
}
