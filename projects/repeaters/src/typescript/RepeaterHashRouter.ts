export type RepeaterRouteKind = "map-google" | "map-reload" | "init";

export interface RepeaterRoute {
  kind: RepeaterRouteKind;
  repeaterId: string | null;
}

export type RepeaterRouteListener = (route: RepeaterRoute) => void;

export class RepeaterHashRouter {

  private listener: RepeaterRouteListener | null = null;

  constructor(
    private readonly knownRepeaterIds: string[],
    private readonly defaultRepeaterId: string
  ) {
  }

  public start(listener: RepeaterRouteListener): void {
    this.listener = listener;
    window.addEventListener("hashchange", this.onHashChange);
    this.emitCurrentRoute();
  }

  public stop(): void {
    window.removeEventListener("hashchange", this.onHashChange);
    this.listener = null;
  }

  public navigate(path: string): void {
    const hash: string = "#" + (path.startsWith("/") ? path : "/" + path);

    if (window.location.hash !== hash) {
      window.location.hash = hash;
      return;
    }

    this.emitCurrentRoute();
  }

  private onHashChange = (): void => {
    this.emitCurrentRoute();
  };

  private emitCurrentRoute(): void {
    const route: RepeaterRoute = this.resolveRoute();

    if (this.listener !== null) {
      this.listener(route);
    }
  }

  private resolveRoute(): RepeaterRoute {
    const rawHash: string = window.location.hash.replace(/^#/, "");
    const pathOnly: string = rawHash.split("?")[0];
    const segments: string[] = pathOnly.split("/").filter((segment: string): boolean => segment.length > 0);
    const normalized: string[] = segments.map((segment: string): string => segment.toLowerCase());

    if (normalized.length === 0) {
      return this.redirectToDefaultMap();
    }

    if (normalized[0] === "init") {
      return { kind: "init", repeaterId: null };
    }

    if (normalized[0] === "statistics") {
      return this.redirectToDefaultMap();
    }

    if (normalized[0] === "map" && normalized[1] === "google") {
      return this.resolveMapRoute("map-google", normalized[2]);
    }

    if (normalized[0] === "map" && normalized[1] === "reload") {
      return this.resolveMapRoute("map-reload", normalized[2]);
    }

    return this.redirectToDefaultMap();
  }

  private resolveMapRoute(kind: RepeaterRouteKind, repeaterId: string | undefined): RepeaterRoute {
    const requested: string | undefined = repeaterId;

    if (requested && this.knownRepeaterIds.includes(requested)) {
      return { kind: kind, repeaterId: requested };
    }

    return this.redirectToDefaultMap();
  }

  private redirectToDefaultMap(): RepeaterRoute {
    const targetHash: string = "#/map/google/" + this.defaultRepeaterId;

    if (window.location.hash !== targetHash) {
      window.location.replace(targetHash);
    }

    return { kind: "map-google", repeaterId: this.defaultRepeaterId };
  }
}
