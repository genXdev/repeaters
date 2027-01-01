export interface PersistentCacheEntry<TValue> {
  fetchedAt: number;
  expiresAt: number;
  data: TValue | null;
}

export interface PersistentCacheSetOptions {
  retentionMilliseconds?: number;
}

const DatabaseName: string = "repeaters.cache.v1";
const LegacyDatabaseName: string = "repeaters.history.v1";
const StoreName: string = "entries";
const DefaultRetentionMilliseconds: number = 30 * 24 * 60 * 60 * 1000;
const MaximumEntries: number = 2000;
const MaintenanceIntervalMilliseconds: number = 5 * 60 * 1000;

export class RepeaterPersistentCache {

  private databasePromise: Promise<IDBDatabase | null> | null = null;
  private maintenanceTimer: ReturnType<typeof setInterval> | null = null;
  private prunePromise: Promise<void> | null = null;
  private lastMaintenanceAt: number = 0;
  private legacyDatabaseDeletionRequested: boolean = false;
  private readonly memory: Map<string, PersistentCacheEntry<unknown>> = new Map<string, PersistentCacheEntry<unknown>>();

  public async get<TValue>(key: string): Promise<PersistentCacheEntry<TValue> | undefined> {
    const now: number = Date.now();
    const memoryEntry: PersistentCacheEntry<unknown> | undefined = this.memory.get(key);
    if (memoryEntry) {
      if (this.isExpired(memoryEntry, now)) {
        this.memory.delete(key);
        await this.deleteFromDatabase(key);
        return undefined;
      }
      return memoryEntry as PersistentCacheEntry<TValue>;
    }

    const database: IDBDatabase | null = await this.openDatabase();
    if (!database) return undefined;

    const stored = await new Promise<unknown>((resolve): void => {
      try {
        const request: IDBRequest = database.transaction(StoreName, "readonly").objectStore(StoreName).get(key);
        request.onsuccess = (): void => resolve(request.result);
        request.onerror = (): void => resolve(undefined);
      } catch (error) {
        resolve(undefined);
      }
    });
    const entry: PersistentCacheEntry<unknown> | null = this.normalizeEntry(stored);
    if (!entry) {
      if (stored !== undefined) await this.deleteFromDatabase(key);
      return undefined;
    }
    if (this.isExpired(entry, now)) {
      await this.deleteFromDatabase(key);
      return undefined;
    }

    this.memory.set(key, entry);
    return entry as PersistentCacheEntry<TValue>;
  }

  public async set<TValue>(
    key: string,
    data: TValue | null,
    options?: PersistentCacheSetOptions
  ): Promise<void> {
    const now: number = Date.now();
    const retentionMilliseconds: number = Math.max(
      1,
      options?.retentionMilliseconds ?? DefaultRetentionMilliseconds);
    const entry: PersistentCacheEntry<TValue> = {
      fetchedAt: now,
      expiresAt: now + retentionMilliseconds,
      data: data
    };
    this.memory.set(key, entry as unknown as PersistentCacheEntry<unknown>);
    if (this.memory.size > MaximumEntries) {
      let oldestKey: string | null = null;
      let oldestFetchedAt: number = Number.POSITIVE_INFINITY;
      for (const [candidateKey, candidate] of this.memory.entries()) {
        if (candidate.fetchedAt < oldestFetchedAt) {
          oldestFetchedAt = candidate.fetchedAt;
          oldestKey = candidateKey;
        }
      }
      if (oldestKey !== null) this.memory.delete(oldestKey);
    }

    const database: IDBDatabase | null = await this.openDatabase();
    if (!database) return;

    await new Promise<void>((resolve): void => {
      try {
        const transaction = database.transaction(StoreName, "readwrite");
        transaction.objectStore(StoreName).put(entry, key);
        transaction.oncomplete = (): void => resolve();
        transaction.onerror = (): void => resolve();
        transaction.onabort = (): void => resolve();
      } catch (error) {
        resolve();
      }
    });

    if (now - this.lastMaintenanceAt >= MaintenanceIntervalMilliseconds) {
      void this.pruneExpired();
    }
  }

  public async delete(key: string): Promise<void> {
    this.memory.delete(key);
    await this.deleteFromDatabase(key);
  }

  public async pruneExpired(): Promise<void> {
    if (this.prunePromise === null) {
      this.prunePromise = this.pruneExpiredCore().finally((): void => {
        this.prunePromise = null;
      });
    }
    return this.prunePromise;
  }

  private async pruneExpiredCore(): Promise<void> {
    const now: number = Date.now();
    for (const [key, entry] of Array.from(this.memory.entries())) {
      if (this.isExpired(entry, now)) this.memory.delete(key);
    }

    const database: IDBDatabase | null = await this.openDatabase();
    if (!database) return;

    const expiredKeys: string[] = [];
    const validEntries: Array<{ key: string; fetchedAt: number }> = [];
    await new Promise<void>((resolve): void => {
      try {
        const request = database.transaction(StoreName, "readonly").objectStore(StoreName).openCursor();
        request.onsuccess = (): void => {
          const cursor = request.result;
          if (!cursor) {
            resolve();
            return;
          }
          const key: string = String(cursor.key);
          const entry: PersistentCacheEntry<unknown> | null = this.normalizeEntry(cursor.value);
          if (!entry || this.isExpired(entry, now)) {
            expiredKeys.push(key);
          } else {
            validEntries.push({ key: key, fetchedAt: entry.fetchedAt });
          }
          cursor.continue();
        };
        request.onerror = (): void => resolve();
      } catch (error) {
        resolve();
      }
    });

    if (validEntries.length > MaximumEntries) {
      validEntries.sort((left, right): number => left.fetchedAt - right.fetchedAt);
      const overflow: number = validEntries.length - MaximumEntries;
      for (let index: number = 0; index < overflow; index++) {
        expiredKeys.push(validEntries[index].key);
      }
    }

    if (expiredKeys.length > 0) {
      await new Promise<void>((resolve): void => {
        try {
          const transaction = database.transaction(StoreName, "readwrite");
          const store = transaction.objectStore(StoreName);
          for (const key of expiredKeys) {
            store.delete(key);
            this.memory.delete(key);
          }
          transaction.oncomplete = (): void => resolve();
          transaction.onerror = (): void => resolve();
          transaction.onabort = (): void => resolve();
        } catch (error) {
          resolve();
        }
      });
    }

    this.lastMaintenanceAt = now;
  }

  private async deleteFromDatabase(key: string): Promise<void> {
    const database: IDBDatabase | null = await this.openDatabase();
    if (!database) return;

    await new Promise<void>((resolve): void => {
      try {
        const transaction = database.transaction(StoreName, "readwrite");
        transaction.objectStore(StoreName).delete(key);
        transaction.oncomplete = (): void => resolve();
        transaction.onerror = (): void => resolve();
        transaction.onabort = (): void => resolve();
      } catch (error) {
        resolve();
      }
    });
  }

  private isExpired(entry: PersistentCacheEntry<unknown>, now: number): boolean {
    return now >= entry.expiresAt;
  }

  private normalizeEntry(value: unknown): PersistentCacheEntry<unknown> | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Partial<PersistentCacheEntry<unknown>>;
    if (typeof record.fetchedAt !== "number" || !("data" in record)) return null;
    return {
      fetchedAt: record.fetchedAt,
      expiresAt: typeof record.expiresAt === "number"
        ? record.expiresAt
        : record.fetchedAt + DefaultRetentionMilliseconds,
      data: record.data === undefined ? null : record.data
    };
  }

  private scheduleMaintenance(): void {
    if (this.maintenanceTimer !== null || typeof setInterval !== "function") return;
    this.maintenanceTimer = setInterval((): void => {
      void this.pruneExpired();
    }, MaintenanceIntervalMilliseconds);
  }

  private requestLegacyDatabaseDeletion(): void {
    if (this.legacyDatabaseDeletionRequested) return;
    this.legacyDatabaseDeletionRequested = true;
    try {
      const request: IDBOpenDBRequest = indexedDB.deleteDatabase(LegacyDatabaseName);
      request.onerror = (): void => undefined;
      request.onblocked = (): void => undefined;
    } catch (error) {
      // legacy database deletion is best-effort
    }
  }

  private openDatabase(): Promise<IDBDatabase | null> {
    if (this.databasePromise !== null) return this.databasePromise;

    this.databasePromise = new Promise<IDBDatabase | null>((resolve): void => {
      if (typeof indexedDB === "undefined") {
        resolve(null);
        return;
      }

      try {
        this.requestLegacyDatabaseDeletion();
        const request: IDBOpenDBRequest = indexedDB.open(DatabaseName, 1);
        request.onupgradeneeded = (): void => {
          const database = request.result;
          if (!database.objectStoreNames.contains(StoreName)) {
            database.createObjectStore(StoreName);
          }
        };
        request.onsuccess = (): void => {
          const database = request.result;
          this.scheduleMaintenance();
          resolve(database);
          void this.pruneExpired();
        };
        request.onerror = (): void => resolve(null);
        request.onblocked = (): void => resolve(null);
      } catch (error) {
        resolve(null);
      }
    });

    return this.databasePromise;
  }
}

export const sharedPersistentCache: RepeaterPersistentCache = new RepeaterPersistentCache();
