import type {
  ApiConfig,
  HistoryIndex,
  HistoryResponse,
  Recording,
  RecordingsBucket,
  RepeaterConfigEntry,
  RepeaterEndpointKey,
  TelemetryBucket,
  TelemetryEntry,
  TelemetryHistoryResponse
} from "../typescript/shared/RepeaterModels.js";
import { buildRepeaterEndpointUrl } from "../typescript/shared/RepeaterUrlBuilder.js";
import { sharedHistoryCache } from "./RepeaterHistoryCache.js";
import type { HistoryCacheEntry } from "./RepeaterHistoryCache.js";
import type { RepeaterEndpointStatusTracker } from "./RepeaterEndpointStatusTracker.js";

const BucketMilliseconds: number = 5 * 60 * 1000;
const MaxApiHistoryRangeMilliseconds: number = 6 * 60 * 60 * 1000;
const MaxApiTelemetryRangeMilliseconds: number = 5 * 60 * 1000;
const IndexMaximumAgeMilliseconds: number = 30 * 1000;
const RecentBucketMaximumAgeMilliseconds: number = 5 * 1000;
const FrozenBucketMaximumAgeMilliseconds: number = 30 * 24 * 60 * 60 * 1000;
const ApiTimeoutMilliseconds: number = 10 * 1000;
const BucketConcurrency: number = 12;

export class RepeaterHistoryService {

  private indexPromise: Promise<HistoryIndex | null> | null = null;
  private configPromise: Promise<ApiConfig | null> | null = null;
  private readonly bucketPromises: Map<string, Promise<unknown>> = new Map<string, Promise<unknown>>();

  constructor(
    private readonly applicationRoot: string,
    private readonly repeater: RepeaterConfigEntry,
    private readonly endpointStatus?: RepeaterEndpointStatusTracker
  ) {
  }

  public async getConfig(): Promise<ApiConfig | null> {
    if (this.configPromise === null) {
      const url = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, "config");
      this.configPromise = this.fetchJson<ApiConfig>(url, 30 * 1000, "config").catch((): null => null);
    }

    return this.configPromise;
  }

  public async getHistoryIndex(): Promise<HistoryIndex | null> {
    if (this.indexPromise !== null) {
      return await this.indexPromise;
    }

    const promise: Promise<HistoryIndex | null> = this.fetchHistoryIndex();
    this.indexPromise = promise;

    try {
      return await promise;
    } finally {
      if (this.indexPromise === promise) this.indexPromise = null;
    }
  }

  public async getRecordings(fromIso: string, toIso: string): Promise<Recording[]> {
    const fromMs: number = Date.parse(fromIso);
    const toMs: number = Date.parse(toIso);

    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) {
      return [];
    }

    const staticRecordings = await this.fetchRecordingsViaStaticHistory(fromMs, toMs);
    if (staticRecordings !== null) return staticRecordings;

    try {
      return await this.fetchRecordingsViaApi(fromMs, toMs);
    } catch (error) {
      return [];
    }
  }

  public async getTelemetry(fromIso: string, toIso: string): Promise<TelemetryEntry[]> {
    const fromMs: number = Date.parse(fromIso);
    const toMs: number = Date.parse(toIso);

    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) {
      return [];
    }

    const staticEntries = await this.fetchTelemetryViaStaticHistory(fromMs, toMs);
    if (staticEntries !== null) return staticEntries;

    try {
      return await this.fetchTelemetryViaApi(fromMs, toMs);
    } catch (error) {
      return [];
    }
  }

  public getRecordingUrl(recordingId: string, audioUrl?: string): string {
    if (audioUrl && audioUrl.length > 0) {
      const normalized: string = audioUrl.startsWith("/") ? audioUrl.substring(1) : audioUrl;
      return new URL(this.repeater.apiBase + normalized, this.applicationRoot).href;
    }

    return buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, "recordings", { id: recordingId });
  }

  private async fetchHistoryIndex(): Promise<HistoryIndex | null> {
    const cacheKey: string = "index:" + this.repeater.id;
    const cached: HistoryCacheEntry<HistoryIndex> | undefined = await sharedHistoryCache.get<HistoryIndex>(cacheKey);

    if (cached?.data && Date.now() - cached.fetchedAt < IndexMaximumAgeMilliseconds) {
      return cached.data;
    }

    try {
      const url: string = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, "historyIndex");
      const index: HistoryIndex = await this.fetchJson<HistoryIndex>(url, 10 * 1000, "historyIndex");
      await sharedHistoryCache.set(cacheKey, index);
      return index;
    } catch (error) {
      return cached?.data ?? null;
    }
  }

  private async fetchRecordingsViaStaticHistory(fromMs: number, toMs: number): Promise<Recording[] | null> {
    const index = await this.getHistoryIndex();
    if (!index) return null;

    const bucketValues: string[] = [];
    for (let bucketStart: number = Math.floor(fromMs / BucketMilliseconds) * BucketMilliseconds;
      bucketStart < toMs;
      bucketStart += BucketMilliseconds) {
      const bucketValue: string | undefined = index.buckets[String(bucketStart / 1000)];
      if (bucketValue) bucketValues.push(bucketValue);
    }

    if (bucketValues.length === 0) return null;

    const buckets: Array<RecordingsBucket | null> = await this.mapWithConcurrency<string, RecordingsBucket | null>(
      bucketValues,
      BucketConcurrency,
      (bucketValue: string): Promise<RecordingsBucket | null> => this.fetchCachedBucket<RecordingsBucket>(
        bucketValue, "recordings.json"));

    const recordings: Recording[] = [];
    for (const bucket of buckets) {
      if (bucket?.recordings) recordings.push(...bucket.recordings);
    }

    return this.dedupeRecordings(recordings)
      .filter((recording: Recording): boolean => this.overlaps(recording, fromMs, toMs))
      .sort((a: Recording, b: Recording): number => Date.parse(a.start) - Date.parse(b.start));
  }

  private async fetchRecordingsViaApi(fromMs: number, toMs: number): Promise<Recording[]> {
    const recordings: Recording[] = [];

    for (let chunkStart: number = fromMs; chunkStart < toMs; chunkStart += MaxApiHistoryRangeMilliseconds) {
      const chunkEnd: number = Math.min(toMs, chunkStart + MaxApiHistoryRangeMilliseconds);
      const url: string = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, "history") +
        "?from=" + encodeURIComponent(new Date(chunkStart).toISOString()) +
        "&to=" + encodeURIComponent(new Date(chunkEnd).toISOString());
      const response: HistoryResponse = await this.fetchJson<HistoryResponse>(url, ApiTimeoutMilliseconds, "history");
      recordings.push(...(response.recordings ?? []));
    }

    return this.dedupeRecordings(recordings)
      .filter((recording: Recording): boolean => this.overlaps(recording, fromMs, toMs))
      .sort((a: Recording, b: Recording): number => Date.parse(a.start) - Date.parse(b.start));
  }

  private async fetchTelemetryViaStaticHistory(fromMs: number, toMs: number): Promise<TelemetryEntry[] | null> {
    const index = await this.getHistoryIndex();
    if (!index) return null;

    let sawBucket: boolean = false;
    const bucketValues: string[] = [];

    for (let bucketStart: number = Math.floor(fromMs / BucketMilliseconds) * BucketMilliseconds;
      bucketStart < toMs;
      bucketStart += BucketMilliseconds) {
      const bucketValue: string | undefined = index.buckets[String(bucketStart / 1000)];
      if (!bucketValue) continue;

      sawBucket = true;
      bucketValues.push(bucketValue);
    }

    if (!sawBucket) return null;

    const buckets: Array<TelemetryBucket | null> = await this.mapWithConcurrency<string, TelemetryBucket | null>(
      bucketValues,
      BucketConcurrency,
      (bucketValue: string): Promise<TelemetryBucket | null> => this.fetchCachedBucket<TelemetryBucket>(
        bucketValue, "telemetry.json"));

    const entries: TelemetryEntry[] = [];
    for (const bucket of buckets) {
      if (bucket?.entries) entries.push(...bucket.entries);
    }

    return entries
      .filter((entry: TelemetryEntry): boolean => entry.at <= toMs)
      .sort((a: TelemetryEntry, b: TelemetryEntry): number => a.at - b.at);
  }

  private async fetchTelemetryViaApi(fromMs: number, toMs: number): Promise<TelemetryEntry[]> {
    const entries: TelemetryEntry[] = [];

    for (let chunkStart: number = fromMs; chunkStart < toMs; chunkStart += MaxApiTelemetryRangeMilliseconds) {
      const chunkEnd: number = Math.min(toMs, chunkStart + MaxApiTelemetryRangeMilliseconds);
      const url: string = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, "telemetryHistory") +
        "?from=" + encodeURIComponent(new Date(chunkStart).toISOString()) +
        "&to=" + encodeURIComponent(new Date(chunkEnd).toISOString());
      const response: TelemetryHistoryResponse = await this.fetchJson<TelemetryHistoryResponse>(
        url, ApiTimeoutMilliseconds, "telemetryHistory");
      entries.push(...(response.entries ?? []));
    }

    return entries
      .filter((entry: TelemetryEntry): boolean => entry.at <= toMs)
      .sort((a: TelemetryEntry, b: TelemetryEntry): number => a.at - b.at);
  }

  private fetchCachedBucket<TResult>(bucketValue: string, fileName: string): Promise<TResult | null> {
    const cacheKey: string = "bucket:" + this.repeater.id + ":" + bucketValue + ":" + fileName;
    const inFlightKey: string = cacheKey;
    const existing = this.bucketPromises.get(inFlightKey) as Promise<TResult | null> | undefined;
    if (existing) return existing;

    const maximumAge: number = bucketValue.startsWith("frozen/")
      ? FrozenBucketMaximumAgeMilliseconds
      : RecentBucketMaximumAgeMilliseconds;

    const promise: Promise<TResult | null> = (async (): Promise<TResult | null> => {
      const cached: HistoryCacheEntry<TResult> | undefined = await sharedHistoryCache.get<TResult>(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < maximumAge) {
        return cached.data;
      }

      const historyRootUrl: string = buildRepeaterEndpointUrl(this.applicationRoot, this.repeater, "historyRoot");
      const bucketUrl: string = new URL(bucketValue + "/" + fileName, historyRootUrl).href;

      const controller = new AbortController();
      const timeoutHandle: ReturnType<typeof setTimeout> = setTimeout((): void => controller.abort(), ApiTimeoutMilliseconds);

      try {
        const response: Response = await fetch(bucketUrl, { cache: "no-store", signal: controller.signal });

        if (response.status === 403 || response.status === 404) {
          this.endpointStatus?.reportSuccess("historyRoot");
          await sharedHistoryCache.set<TResult>(cacheKey, null);
          return null;
        }

        if (!response.ok) {
          this.endpointStatus?.reportFailure("historyRoot");
          return cached?.data ?? null;
        }

        const contentType: string = response.headers.get("content-type") ?? "";
        if (contentType.includes("html")) {
          this.endpointStatus?.reportSuccess("historyRoot");
          await sharedHistoryCache.set<TResult>(cacheKey, null);
          return null;
        }

        const data: TResult = await response.json() as TResult;
        this.endpointStatus?.reportSuccess("historyRoot");
        await sharedHistoryCache.set(cacheKey, data);
        return data;
      } catch (error) {
        this.endpointStatus?.reportFailure("historyRoot");
        return cached?.data ?? null;
      } finally {
        clearTimeout(timeoutHandle);
      }
    })().finally((): void => {
      this.bucketPromises.delete(inFlightKey);
    });

    this.bucketPromises.set(inFlightKey, promise);
    return promise;
  }

  private async mapWithConcurrency<TItem, TResult>(
    items: TItem[],
    concurrency: number,
    worker: (item: TItem) => Promise<TResult>
  ): Promise<TResult[]> {
    const results: TResult[] = new Array<TResult>(items.length);
    let nextIndex: number = 0;

    const run = async (): Promise<void> => {
      while (nextIndex < items.length) {
        const index: number = nextIndex++;
        results[index] = await worker(items[index]);
      }
    };

    const runners: Array<Promise<void>> = [];
    for (let i = 0; i < Math.min(concurrency, items.length); i++) {
      runners.push(run());
    }

    await Promise.all(runners);
    return results;
  }

  private dedupeRecordings(recordings: Recording[]): Recording[] {
    const byId: Map<string, Recording> = new Map<string, Recording>();

    for (const recording of recordings) {
      byId.set(recording.id, recording);
    }

    return Array.from(byId.values());
  }

  private overlaps(recording: Recording, fromMs: number, toMs: number): boolean {
    const start: number = Date.parse(recording.start);
    const end: number = Date.parse(recording.recordedEnd || recording.end);

    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      return false;
    }

    return start < toMs && end > fromMs;
  }

  private async fetchJson<TResult>(
    url: string,
    timeoutMilliseconds: number,
    endpointKey: RepeaterEndpointKey
  ): Promise<TResult> {
    const controller: AbortController = new AbortController();
    const timeoutHandle: ReturnType<typeof setTimeout> = setTimeout((): void => controller.abort(), timeoutMilliseconds);

    try {
      let response: Response;
      try {
        response = await fetch(url, { cache: "no-store", signal: controller.signal });
      } catch (error) {
        this.endpointStatus?.reportFailure(endpointKey);
        throw error;
      }

      if (!response.ok) {
        this.endpointStatus?.reportFailure(endpointKey);
        throw new Error("Request failed (" + response.status + "): " + url);
      }

      try {
        const data: TResult = await response.json() as TResult;
        this.endpointStatus?.reportSuccess(endpointKey);
        return data;
      } catch (error) {
        this.endpointStatus?.reportFailure(endpointKey);
        throw error;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
}
