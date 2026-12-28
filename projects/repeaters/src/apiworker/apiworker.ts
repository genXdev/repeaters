import type { WorkerRequest, WorkerResponse } from "../typescript/shared/RepeaterWorkerProtocol.js";
import { RepeaterSignalWorker } from "./RepeaterSignalWorker.js";
import { RepeaterWorkerSession } from "./RepeaterWorkerSession.js";

interface RepeaterWorkerScope extends DedicatedWorkerGlobalScope {
  onconnect?: ((event: MessageEvent) => void) | null;
}

const signalWorker = new RepeaterSignalWorker();
const globalScope = self as unknown as RepeaterWorkerScope;

if (typeof globalScope.onconnect !== "undefined") {
  globalScope.onconnect = (event: MessageEvent): void => {
    const port: MessagePort = event.ports[0];

    const session: RepeaterWorkerSession = signalWorker.createSession(
      (message: WorkerResponse): void => port.postMessage(message)
    );

    port.onmessage = (messageEvent: MessageEvent): void => {
      session.handleMessage(messageEvent.data as WorkerRequest);
    };

    port.start();
  };
} else {
  const session: RepeaterWorkerSession = signalWorker.createSession(
    (message: WorkerResponse): void => {
      globalScope.postMessage(message);
    }
  );

  globalScope.onmessage = (event: MessageEvent): void => {
    session.handleMessage(event.data as WorkerRequest);
  };
}
