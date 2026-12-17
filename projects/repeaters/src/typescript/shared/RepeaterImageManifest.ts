export interface RepeaterImageManifest {
  generatedAt?: string;
  stations: Record<string, string>;
  coveragemaps: Record<string, string>;
  images: Record<string, string>;
}

export type RepeaterImageCategory = "stations" | "coveragemaps" | "images";

const ManifestUrlLiteral: string = "assets/images/image-manifest.json";

const manifestPromises: Map<string, Promise<RepeaterImageManifest>> = new Map<string, Promise<RepeaterImageManifest>>();

const emptyManifest: RepeaterImageManifest = { stations: {}, coveragemaps: {}, images: {} };

export function loadRepeaterImageManifest(applicationRoot: string): Promise<RepeaterImageManifest> {
  const existing = manifestPromises.get(applicationRoot);
  if (existing) return existing;

  const manifestUrl = new URL(ManifestUrlLiteral, applicationRoot).href;
  const promise = fetch(manifestUrl, { cache: "no-cache" })
    .then(async (response: Response): Promise<RepeaterImageManifest> => {
      if (!response.ok) return emptyManifest;

      const parsed = await response.json() as Partial<RepeaterImageManifest>;

      return {
        generatedAt: parsed.generatedAt,
        stations: parsed.stations ?? {},
        coveragemaps: parsed.coveragemaps ?? {},
        images: parsed.images ?? {}
      };
    })
    .catch((): RepeaterImageManifest => emptyManifest);

  manifestPromises.set(applicationRoot, promise);
  return promise;
}

export class RepeaterImageResolver {

  private readonly lowerCaseCategories: Record<RepeaterImageCategory, Map<string, string>> = {
    stations: new Map<string, string>(),
    coveragemaps: new Map<string, string>(),
    images: new Map<string, string>()
  };

  constructor(
    private readonly applicationRoot: string,
    private readonly manifest: RepeaterImageManifest
  ) {
    for (const category of ["stations", "coveragemaps", "images"] as RepeaterImageCategory[]) {
      for (const [name, path] of Object.entries(manifest[category])) {
        this.lowerCaseCategories[category].set(name.toLowerCase(), path);
      }
    }
  }

  public tryResolve(category: RepeaterImageCategory, fileName: string | null | undefined): string | null {
    const rawName: string = (fileName ?? "").trim();
    const trimmed: string = rawName.includes("/") ? rawName.substring(rawName.lastIndexOf("/") + 1) : rawName;
    const mapped: string | undefined = trimmed.length > 0
      ? this.lowerCaseCategories[category].get(trimmed.toLowerCase())
      : undefined;

    return mapped ? new URL(mapped, this.applicationRoot).href : null;
  }

  public resolve(category: RepeaterImageCategory, fileName: string | null | undefined, fallbackToUnknown: boolean = true): string {
    const rawName: string = (fileName ?? "").trim();
    const trimmed: string = rawName.includes("/") ? rawName.substring(rawName.lastIndexOf("/") + 1) : rawName;
    const mapped: string | null = this.tryResolve(category, fileName);

    if (mapped) {
      return mapped;
    }

    if (fallbackToUnknown && trimmed.toLowerCase() !== "unknown.png") {
      const unknown: string | undefined = this.lowerCaseCategories[category].get("unknown.png")
        ?? this.lowerCaseCategories.images.get("unknown.png");

      if (unknown) return new URL(unknown, this.applicationRoot).href;
    }

    const folder: string = category === "images" ? "" : category + "/";
    return new URL("assets/images/" + folder + (trimmed.length > 0 ? trimmed : "unknown.png"), this.applicationRoot).href;
  }

  public resolveRootImage(fileName: string, fallbackToUnknown: boolean = true): string {
    return this.resolve("images", fileName, fallbackToUnknown);
  }
}
