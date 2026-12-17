import { ServiceWorkerBase, attachServiceWorkerListeners } from "./ServiceWorkerBase.js";

const CACHE_VERSION = "[![PWAVersion]!]";
const CACHE_FILELIST = "[%PWAFileList%]";

// A build replaces both macros with a version and a JSON array of files. While
// they are still here the worker runs from the source tree: nothing is
// precached, and the fetch handler caches each file on demand instead.
const FROM_SOURCE = CACHE_FILELIST.startsWith("[%");

class GenXdevServiceWorker extends ServiceWorkerBase {

  constructor() {

    super(FROM_SOURCE ? "source" : CACHE_VERSION, FROM_SOURCE ? [] : JSON.parse(CACHE_FILELIST));
  }

  public async initialize(): Promise<void> {

    await super.initialize();
  }

  protected onInitialized(): void {

  }

  protected handleCustomMessage(message: any, source?: Client): void {

  }

  protected async handleSync(e: any): Promise<void> {

  }
}

// Create and initialize the worker
const worker = new GenXdevServiceWorker();
attachServiceWorkerListeners(worker);