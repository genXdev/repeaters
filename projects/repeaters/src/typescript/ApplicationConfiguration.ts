import { WorkerLocations } from "./WorkerLocations.js";

export const ApplicationConfiguration = {
    AutoReloadOnServiceWorkerUpdate: true,
    KeepWakelock: true,
    AutoInstall: true,
    Scope: "/",
    ProjectName: "repeaters",
    ServiceWorkerUrl: WorkerLocations.serviceworker
};
