export interface HistoryCacheEntry<TValue> {
  fetchedAt: number;
  data: TValue | null;
}

const DatabaseName: string = "repeaters.history.v1";
const StoreName: string = "entries";

export class RepeaterHistoryCache {

  private databasePromise: Promise<IDBDatabase | null> | null = null;
  private readonly memory: Map<string, HistoryCacheEntry<unknown>> = new Map<string, HistoryCacheEntry<unknown>>();

  public async get<TValue>(key: string): Promise<HistoryCacheEntry<TValue> | undefined> {
    const memoryEntry = this.memory.get(key) as unknown as HistoryCacheEntry<TValue> | undefined;
    if (memoryEntry) return memoryEntry;

    const database = await this.openDatabase();
    if (!database) return undefined;

    const entry = await new Promise<HistoryCacheEntry<TValue> | undefined>((resolve): void => {
      try {
        const request = database.transaction(StoreName, "readonly").objectStore(StoreName).get(key);
        request.onsuccess = (): void => resolve(request.result as HistoryCacheEntry<TValue> | undefined);
        request.onerror = (): void => resolve(undefined);
      } catch (error) {
        resolve(undefined);
      }
    });

    if (entry) this.memory.set(key, entry as unknown as HistoryCacheEntry<unknown>);
    return entry;
  }

  public async set<TValue>(key: string, data: TValue | null): Promise<void> {
    const entry: HistoryCacheEntry<TValue> = { fetchedAt: Date.now(), data: data };
    this.memory.set(key, entry as unknown as HistoryCacheEntry<unknown>);

    const database = await this.openDatabase();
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
  }

  private openDatabase(): Promise<IDBDatabase | null> {
    if (this.databasePromise !== null) return this.databasePromise;

    this.databasePromise = new Promise<IDBDatabase | null>((resolve): void => {
      if (typeof indexedDB === "undefined") {
        resolve(null);
        return;
      }

      try {
        const request: IDBOpenDBRequest = indexedDB.open(DatabaseName, 1);
        request.onupgradeneeded = (): void => {
          const database = request.result;
          if (!database.objectStoreNames.contains(StoreName)) {
            database.createObjectStore(StoreName);
          }
        };
        request.onsuccess = (): void => resolve(request.result);
        request.onerror = (): void => resolve(null);
        request.onblocked = (): void => resolve(null);
      } catch (error) {
        resolve(null);
      }
    });

    return this.databasePromise;
  }
}

export const sharedHistoryCache: RepeaterHistoryCache = new RepeaterHistoryCache();
