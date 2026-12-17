const siteRoot = "/";

export const WorkerLocations = {
    get serviceworker(): string { return siteRoot + "src/serviceworker/serviceworker.js"; },
    get apiworker(): string { return siteRoot + "src/apiworker/apiworker.js"; },
};
