import type { RepeaterConfigEntry } from "../typescript/shared/RepeaterModels.js";
import type { HamnetFeatureCollection } from "../typescript/shared/HamnetGeoJson.js";
import { parseHamnetGeoJson } from "../typescript/shared/HamnetGeoJson.js";
import { buildRepeaterEndpointUrl } from "../typescript/shared/RepeaterUrlBuilder.js";
import { sharedPersistentCache } from "./RepeaterHistoryCache.js";

const HamnetRefreshMilliseconds: number = 300000;
const HamnetFetchTimeoutMilliseconds: number = 15000;
const HamnetCacheRetentionMilliseconds: number = 7 * 24 * 60 * 60 * 1000;

export interface RepeaterHamnetServiceCallbacks {
  onData(collection: HamnetFeatureCollection, receivedAt: number): void;
  onConnectionChanged(connected: boolean): void;
}

export class RepeaterHamnetService {

  private running: boolean = false;
  private generation: number = 0;
  private dataLoaded: boolean = false;
  private fetchController: AbortController | null = null;
  private fetchTimeout: ReturnType<typeof setTimeout> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly applicationRoot: string,
    private readonly entry: RepeaterConfigEntry,
    private readonly callbacks: RepeaterHamnetServiceCallbacks
  ) {
  }

  public start(): void {
    if (this.running) return;
    if (!this.entry.endpoints.hamnet) return;

    this.running = true;
    void this.fetchData();
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    this.generation++;
    this.dataLoaded = false;
    this.cancelPending();
  }

  private cacheKey(): string {
    return "metadata:hamnet:" + this.entry.id + "|" +
      buildRepeaterEndpointUrl(this.applicationRoot, this.entry, "hamnet");
  }

  private cancelPending(): void {
    this.fetchController?.abort();
    this.fetchController = null;
    if (this.fetchTimeout !== null) {
      clearTimeout(this.fetchTimeout);
      this.fetchTimeout = null;
    }
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private async fetchData(): Promise<void> {
    if (!this.running) return;

    const generation: number = ++this.generation;
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.fetchController?.abort();

    if (!this.dataLoaded) {
      try {
        const cached = await sharedPersistentCache.get<HamnetFeatureCollection>(this.cacheKey());
        if (!this.running || generation !== this.generation) return;
        if (cached && cached.data !== null) {
          this.dataLoaded = true;
          this.callbacks.onData(cached.data, cached.fetchedAt);
        }
      } catch (error) {
        // persistent cache is optional
      }
    }

    if (!this.running || generation !== this.generation) return;

    const controller: AbortController = new AbortController();
    this.fetchController = controller;
    this.fetchTimeout = setTimeout((): void => controller.abort(), HamnetFetchTimeoutMilliseconds);

    try {
      const url: string = buildRepeaterEndpointUrl(this.applicationRoot, this.entry, "hamnet");
      const response: Response = await fetch(url, { signal: controller.signal, cache: "no-cache" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const collection: HamnetFeatureCollection = parseHamnetGeoJson(await response.json());
      if (!this.running || generation !== this.generation) return;

      this.dataLoaded = true;
      this.callbacks.onConnectionChanged(true);
      this.callbacks.onData(collection, Date.now());
      await sharedPersistentCache.set(this.cacheKey(), collection, {
        retentionMilliseconds: HamnetCacheRetentionMilliseconds
      });
    } catch (error) {
      if (!this.running || generation !== this.generation) return;
      this.callbacks.onConnectionChanged(false);
    } finally {
      if (this.fetchController === controller) {
        if (this.fetchTimeout !== null) {
          clearTimeout(this.fetchTimeout);
          this.fetchTimeout = null;
        }
        this.fetchController = null;
      }
      if (this.running && generation === this.generation) {
        this.refreshTimer = setTimeout((): void => {
          this.refreshTimer = null;
          void this.fetchData();
        }, HamnetRefreshMilliseconds);
      }
    }
  }
}
