# GenXdev.PWA — PWAMetaPlugin

Part of the [GenXdev.PWA reference](./buildtools.md).

Generates application images, web app manifest, service worker configuration,
metadata, HTML `<head>` tags, oEmbed files, origin association files, web
server configuration, `robots.txt`, and `sitemap.xml`.

In this repository, the tracked defaults live in
[`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json).
During `-Deploy`, the repeaters `0.5` hook applies profile answers (site URL,
robots, virtual directory, service worker scope, redirects, CSP, proxy rules,
and shortcuts) to the live `PWAMetaPlugin` configuration. See
[buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md) and
[docs/README.md](./README.md).

## Contents

- [Top-level configuration](#top-level-configuration)
- [Generated outputs](#generated-outputs)
- [Application root and `-KeepProjectsBased`](#application-root-and--keepprojectsbased)
- [ApplicationConfiguration and ServiceWorker options](#applicationconfiguration-and-serviceworker-options)
- [AppMetaData options](#appmetadata-options)
- [AdditionalImageFolders](#additionalimagefolders)
- [Image generation](#image-generation)
- [Features](#features)
- [Robots](#robots)
- [Sitemap](#sitemap)
- [Viewport and theme colors](#viewport-and-theme-colors)
- [StructuredData](#structureddata)
- [ManifestExtensions](#manifestextensions)
- [FileHandlers, Shortcuts, and LaunchHandler](#filehandlers-shortcuts-and-launchhandler)
- [FormatDetection](#formatdetection)
- [AppleWebApp](#applewebapp)
- [ResourceHints](#resourcehints)
- [OpenGraph and TwitterCard](#opengraph-and-twittercard)
- [OEmbed](#oembed)
- [AdditionalPages](#additionalpages)
- [HTML head generation](#html-head-generation)
- [WebServer](#webserver)
- [See Also](#see-also)

## Top-level configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `AppMetaData` | object | required | Application identity and URL metadata. Must be present. |
| `ServiceWorker` | object | defaults | Runtime service worker and wake-lock configuration. |
| `ScopeExtensions` | string[] | `[]` | Origins added to `scope_extensions` in the web manifest. Each entry must be an absolute URI. Written as `{ "type": "origin", "origin": "..." }` with trailing slash removed. |
| `AssociatedWebAppsOptimized` | string[] | `[]` | Web app identities written to `.well-known/web-app-origin-association/index.json` for optimized builds. Entries receive `https://` if missing and have trailing slashes removed. |
| `AssociatedWebAppsUnoptimized` | string[] | `[]` | Same, used for unoptimized builds. |
| `AdditionalImageFolders` | object[] | `[]` | Extra image folders to generate. |
| `Features` | object | defaults | Feature switches for images, HTML tags, and web server files. |
| `WebServer` | object | defaults | IIS `web.config` and Apache `.htaccess` generation. |
| `Sitemap` | object | empty lists | Custom `sitemap.xml` entries split into `Optimized` and `Unoptimized` string lists. |
| `Viewport` | object | defaults | Viewport meta tag. |
| `ThemeColors` | object | disabled | Light/dark `theme-color` meta tags. |
| `StructuredData` | object | disabled | Schema.org JSON-LD structured data. |
| `ManifestExtensions` | object | enabled | Manifest `id`, `display`, and `display_override`. |
| `OEmbed` | object[] | `[]` | oEmbed discovery, endpoint JSON, and thumbnail settings. |
| `AdditionalPages` | object[] | `[]` | Per-page metadata overrides for additional HTML documents. |
| `Referrer` | string | `"strict-origin-when-cross-origin"` | Referrer policy meta tag. |
| `ColorScheme` | string | `"light dark"` | Color scheme meta tag. |
| `FormatDetection` | object | defaults | Format detection meta tag. |
| `AppleWebApp` | object | defaults | iOS/home screen meta tags. |
| `ResourceHints` | object | disabled | Preload/preconnect/DNS-prefetch/modulepreload link tags. |
| `OpenGraph` | object | defaults | Extra Open Graph fields. |
| `TwitterCard` | object | defaults | Extra Twitter/X card fields. |

The plugin requires `AppMetaData`. It warns when `SiteUrlOptimized` is empty,
when both `SiteName` and `ShortName` are empty, when `AppManifestFileName` is
empty, or when an enabled oEmbed entry has neither `Endpoint` nor
`EndpointPath`.

## Generated outputs

During preprocessing, the plugin writes `ApplicationConfiguration.ts` into the
first TypeScript target's source folder:

```ts
export const ApplicationConfiguration = {
    AutoReloadOnServiceWorkerUpdate: ...,
    KeepWakelock: ...,
    AutoInstall: ...,
    Scope: "...",
    ProjectName: "...",
    ServiceWorkerUrl: WorkerLocations.<service worker key>
};
```

During post-compilation, it generates:

- image assets under `<ProjectRoot>/<AssetsFolderName>/<ImageAssetsFolderName>/<folder>/`
- `<ProjectRoot>/<AppManifestFileName>` (default `pwa.webmanifest`)
- `.well-known/web-app-origin-association/index.json`
- oEmbed JSON files under their `EndpointPath`
- source-tree `web.config` when enabled
- source-tree `.htaccess` when enabled

During post-copy, it rewrites `<head>` in the output `index.html`, updates
output HTML pages matched by `AdditionalPages`, and generates output
`robots.txt` and `sitemap.xml` when their feature flags are enabled.

During post-processing, it registers replacement tokens and cache-busted URLs
for images/oEmbed, and performs the local-to-site application root replacement
when appropriate. During pre-deployment, it regenerates `web.config` and
`.htaccess` directly in the output folder.

## Application root and `-KeepProjectsBased`

The application root is `/` in a normal build. With `-KeepProjectsBased`, the
application root is the project's path below the output root, for example
`/projects/myapp/`.

The application root is used for:

- the generated `<base href>` in HTML
- `start_url` and `scope` in the web app manifest
- the default `ServiceWorker.Scope`
- `WorkerLocations` URLs

`VirtualDir` is appended to the application root for manifest URLs, canonical
URLs, and absolute asset URLs. It is normalized with leading and trailing
slashes when needed; an empty value means no virtual directory.

## ApplicationConfiguration and ServiceWorker options

| Option | Type | Default | Purpose |
|---|---|---|---|
| `AutoReloadOnServiceWorkerUpdate` | bool | `true` | Reload the page when a new service worker is installed for an already-controlled page; the initial service worker installation does not reload. |
| `KeepWakelock` | bool | `true` | Keep the screen awake using the Wake Lock API. |
| `AutoInstall` | bool | `false` | Enable automatic install prompt support in the generated configuration. |
| `Scope` | string | `""` | Service worker scope. Empty derives the application root. |

## AppMetaData options

| Option | Type | Default | Purpose |
|---|---|---|---|
| `Robots` | object | index/follow | Search engine directives. See [Robots](#robots). |
| `SiteUrlOptimized` | string | `null` | Public base URL for optimized builds and canonical/Open Graph/absolute URL generation. |
| `SiteUrlUnoptimized` | string | `null` | Public base URL for the unoptimized deployment flavour. Used as the host source for the `www` redirect in unoptimized builds. |
| `AppFileName` | string | `null` | Application file name used as the fallback optimized bundle name. |
| `AppManifestFileName` | string | `"pwa.webmanifest"` | Web app manifest file name, written in the project root and linked from HTML. An empty value disables manifest generation and linking. |
| `ContentSecurityPolicyOptimized` | string | `null` | CSP header value written to generated server configuration for optimized builds. |
| `ContentSecurityPolicyUnoptimized` | string | `null` | CSP header value for unoptimized builds. |
| `ContentSecurityPolicyDataStoreProxy` | string | `null` | Accepted DataStore proxy CSP field. The generated web server configuration builds its proxy CSP directives from the DataStore proxy configuration. |
| `OgType` | string | `"website"` | Open Graph type. Values include `website`, `article`, `book`, `profile`, `music.song`, `music.album`, `music.playlist`, `music.radio_station`, `video.movie`, `video.episode`, `video.tv_show`, `video.other`. |
| `Author` | string | `null` | Author meta tag and oEmbed fallback. |
| `Description` | string | `null` | Description meta tag, Open Graph/Twitter description, and manifest description fallback. |
| `LongDescription` | string | `null` | Longer description; used as manifest description when `Description` is empty. |
| `VirtualDir` | string | `null` | Virtual directory prefix for hosted subpaths. |
| `ThemeColor` | string | `null` | Theme color meta tag and manifest `theme_color`. |
| `BackgroundColor` | string | `null` | Manifest `background_color`. |
| `ShortName` | string | `null` | Manifest `short_name`, application name fallback, and Apple web app title fallback. |
| `Orientation` | string | `"any"` | Manifest orientation: `any`, `natural`, `landscape`, `landscape-primary`, `landscape-secondary`, `portrait`, `portrait-primary`, `portrait-secondary`. |
| `SiteName` | string | `null` | Manifest `name` and site name meta tag fallback. |
| `HandleLinks` | string | `null` | Manifest `handle_links`: `auto`, `preferred`, or `not-preferred`. |
| `IconImageFolderName` | string | `"icons"` | Source image folder name for manifest icons, under the images asset folder. |
| `ScreenshotImageFolderName` | string | `"screenshots"` | Source image folder name for manifest screenshots. |
| `SocialCardImageFolderName` | string | `null` (falls back to icons folder) | Source image folder for the social card image. |
| `FavIconFolderName` | string | `null` (falls back to icons folder) | Source image folder for favicon images. |
| `AppleTouchFolderName` | string | `null` (falls back to icons folder) | Source image folder for Apple touch images. |
| `ArticleTags` | string[] | `[]` | Manifest `categories` and HTML `article:tag` meta tags. |
| `FileHandlers` | object[] | `[]` | Manifest file association entries. |
| `Shortcuts` | object[] | `[]` | Manifest app shortcuts. |
| `LaunchHandler` | object | defaults | Manifest launch handler. |
| `IncludeInCatalog` | bool | `false` | Catalog metadata flag. Not consumed by the plugins documented here. |
| `CatalogIndex` | int | `-1` | Catalog ordering value. Not consumed by the plugins documented here. |

## AdditionalImageFolders

```json
"AdditionalImageFolders": [
  {
    "Name": "custom-icons",
    "Dimensions": [
      { "Width": 192, "Height": 192, "Maskable": false },
      { "Width": 512, "Height": 512, "Maskable": true }
    ]
  }
]
```

| Field | Purpose |
|---|---|
| `Name` | Output folder below `<AssetsFolderName>/<ImageAssetsFolderName>`. |
| `Dimensions` | List of target sizes. |
| `Dimensions.Width` | Output width in pixels. |
| `Dimensions.Height` | Output height in pixels. |
| `Dimensions.Maskable` | Adds a 21% margin around the square logo and writes the file with the `_maskable` suffix. |

`AdditionalImageFolders` only adds generation targets. Manifest `icons`,
`screenshots`, and `file_handlers` entries still use the built-in dimension
sets described under [Image generation](#image-generation).

## Image generation

For each needed image folder, the build reads source templates from:

```text
<ProjectRoot>/<AssetsFolderName>/<ImageAssetsFolderName>/<folder>/
```

It creates missing template files automatically:

| Template | Default size | Purpose |
|---|---|---|
| `.landscape.png` | 1920 x 1280 | Landscape background. |
| `.portrait.png` | 1280 x 1920 | Portrait background. |
| `.square.png` | 1920 x 1920 | Transparent square logo source. |

For each target dimension the build composites the square template over the
landscape background for wide images or the portrait background for tall
images. For maskable output, the square logo is fitted inside a 21% margin on
each side. Both PNG and JPEG versions are written as:

```text
<Width>x<Height>.png
<Width>x<Height>.jpeg
<Width>x<Height>_maskable.png
<Width>x<Height>_maskable.jpeg
```

Existing generated images are skipped unless `-Force` is used. With `-Force`,
previously generated dimension files are deleted and regenerated. The template
files and their cached JPEG versions are excluded from deployment.

Default dimension sets:

| Folder type | Dimensions |
|---|---|
| Manifest icons | 192x192, 512x512, 1200x630, 1920x1280, 1280x1920 |
| Screenshots | 1280x720, 1080x1920 |
| Social card | 1200x630 |
| Apple touch | 180x180 |
| Favicon | 16x16, 32x32, 48x48, 64x64, 128x128 |
| File handler icons | 16x16, 32x32, 48x48, 64x64, 128x128, 256x256, 512x512 |

Generation is driven by feature flags and configured folder names. Additional
pages with their own favicon, social card, or Apple touch folder add those
folders to image generation. Enabled oEmbed entries add their thumbnail size
unless their thumbnail is an external URL on another host.

## Features

| Feature | Default | Effect |
|---|---|---|
| `Favicon` | `true` | Generates favicon image sizes and injects favicon links. |
| `AppleTouchIcon` | `true` | Generates Apple touch icon and injects `apple-touch-icon` links. |
| `ManifestIcons` | `true` | Generates manifest icon images and writes the manifest `icons` array. |
| `Screenshots` | `true` | Generates screenshots and writes the manifest `screenshots` array. |
| `SocialCard` | `true` | Generates social card image and writes Open Graph/Twitter image tags. |
| `FormatDetection` | `true` | Injects the `format-detection` meta tag. |
| `ColorScheme` | `true` | Injects the `color-scheme` meta tag. |
| `Referrer` | `true` | Injects the `referrer` meta tag. |
| `AppleWebApp` | `true` | Injects Apple/mobile web app meta tags. |
| `ResourceHints` | `false` | Injects configured resource hint links and lets the HTML updater remove existing hint links. |
| `WebConfig` | `true` | Generates `web.config`. |
| `Htaccess` | `false` | Generates `.htaccess`. |
| `RobotsTxt` | `true` | Generates output `robots.txt` from `AppMetaData.Robots`. |
| `Sitemap` | `true` | Generates output `sitemap.xml` from `Sitemap.Optimized` / `Sitemap.Unoptimized`. |

## Robots

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Index` | bool? | `true` | `index` or `noindex`; `null` omits the token. |
| `Follow` | bool? | `true` | `follow` or `nofollow`; `null` omits the token. |
| `NoArchive` | bool | `false` | Adds `noarchive`. |
| `NoSnippet` | bool | `false` | Adds `nosnippet`. |
| `NoImageIndex` | bool | `false` | Adds `noimageindex`. |
| `NoTranslate` | bool | `false` | Adds `notranslate`. |
| `MaxSnippet` | int? | `null` | Adds `max-snippet:<n>`. |
| `MaxImagePreview` | string? | `null` | Adds `max-image-preview:<none|standard|large>`. |
| `MaxVideoPreview` | int? | `null` | Adds `max-video-preview:<n>`. |
| `GoogleBot` | object? | `null` | Nested `Robots` object emitted as a separate `googlebot` meta tag. |
| `RobotsTxtOptimized` | string[] | `[]` | `robots.txt` lines for optimized builds when `Features.RobotsTxt` is enabled and `Index` is true. |
| `RobotsTxtUnoptimized` | string[] | `[]` | `robots.txt` lines for unoptimized builds when `Features.RobotsTxt` is enabled and `Index` is true. |

- In this repository the tracked defaults set `Index` and `Follow` to `false`.
- During `-Deploy`, the repeaters `0.5` hook applies the selected profile's
  `Robots` answers to the live `PWAMetaPlugin` configuration.
- Production sites (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`) use
  `true`/`true`.
- Contributor staging and prototype sites use `false`/`false` so duplicate
  copies are not indexed.
- The question-tree defaults are `false`/`false`; set `Index`/`Follow` to true
  in profiles for production sites.

When `Features.RobotsTxt` is enabled, output `robots.txt` is generated during
post-copy. `Index = false` writes the deny-all file (`User-agent: *` and
`Disallow: /`). `Index = true` writes `RobotsTxtOptimized` or
`RobotsTxtUnoptimized` for the build flavor, falling back to the tracked
project-root `robots.txt` when the selected list is empty.

## Sitemap

`Sitemap` configuration:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Optimized` | string[] | `[]` | Custom sitemap entries for optimized builds. |
| `Unoptimized` | string[] | `[]` | Custom sitemap entries for unoptimized builds. |

When `Features.Sitemap` is enabled, output `sitemap.xml` is generated during
post-copy using the list for the build flavor:

- Each entry may be a relative path from the project root such as `/` or
  `/config` (resolved against the flavor's `AppMetaData.SiteUrlOptimized` or
  `SiteUrlUnoptimized` plus `VirtualDir`; a relative entry requires that site
  URL to be set), an absolute URL (wrapped as `<url><loc>...</loc></url>` with
  XML escaping), or a raw XML entry starting with `<`, including multiline
  `<url>` blocks.
- Non-empty entries are wrapped in the standard XML declaration and `<urlset
  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` root.
- Empty lists fall back to a tracked project-root `sitemap.xml` when present.
- When enabled, `PWAMetaPlugin` dynamically registers `sitemap.xml` (and
  `robots.txt` when `RobotsTxt` is enabled) in `FixedFilenames` during
  preprocessing so generated files are not content-hashed.

## Viewport and theme colors

`Viewport`:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables the viewport meta tag. |
| `Content` | string | `"width=device-width, initial-scale=1.0"` | Viewport content value. |

`ThemeColors`:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | When true, emits separate light and dark `theme-color` tags. |
| `Light` | string | `null` | Content for `media="(prefers-color-scheme: light)"`. |
| `Dark` | string | `null` | Content for `media="(prefers-color-scheme: dark)"`. |

When `ThemeColors.Enabled` is false, `AppMetaData.ThemeColor` produces one
`theme-color` meta tag.

## StructuredData

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | Enables JSON-LD output. |
| `ApplicationCategory` | string? | `null` | Schema.org `applicationCategory`, using the Google Play category enum values. |
| `OperatingSystem` | string? | `null` | Target operating systems. |
| `Price` | string | `"0"` | Price in the Schema.org offer. |
| `PriceCurrency` | string | `"USD"` | ISO 4217 currency code, for example `USD` or `EUR`. |
| `AggregateRating` | number? | `null` | Average rating value. |
| `RatingCount` | int? | `null` | Number of ratings. |

The JSON-LD object is `@type: "SoftwareApplication"`. Its name comes from
`AppMetaData.SiteName`, falling back to `ShortName`. An `Offer` is always
included; `AggregateRating` is included when either rating field is set.

Google Play category values used by `ApplicationCategory`:

```text
Art & Design            Auto & Vehicles         Beauty
Books & Reference       Business                Comics
Communication           Dating                  Education
Entertainment           Events                  Finance
Food & Drink            Games                   Health & Fitness
House & Home            Libraries & Demo        Lifestyle
Maps & Navigation       Medical                 Music & Audio
News & Magazines        Parenting               Personalization
Photography             Productivity            Shopping
Social                  Sports                  Tools
Travel & Local          Video Players & Editors Weather
```

## ManifestExtensions

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables `id`, `display`, and `display_override` in the manifest. |
| `IdOptimized` | string | `null` | Manifest `id` for optimized builds. |
| `IdUnoptimized` | string | `null` | Manifest `id` for unoptimized builds. |
| `Display` | string? | `null` | Primary manifest `display` mode. |
| `DisplayOverride` | string[] | `["window-controls-overlay", "standalone"]` | Manifest `display_override` list. |

Display mode values: `fullscreen`, `standalone`, `minimal-ui`, `browser`,
`window-controls-overlay`, `tabbed`, `borderless`.

## FileHandlers, Shortcuts, and LaunchHandler

`AppMetaData.FileHandlers` entries:

| Field | Type | Purpose |
|---|---|---|
| `Action` | string | Manifest route that receives opened files. |
| `Accept` | object | Map of MIME type to extension array, for example `{ "image/png": [".png"] }`. |
| `IconFolderName` | string | Image folder for file-handler icons. Defaults to the favicon folder. |
| `LaunchType` | string? | `single-client` or `multiple-clients`. |

Each file handler emits an `icons` array from the file-handler default icon
dimensions in its configured icon folder.

`AppMetaData.Shortcuts` entries:

| Field | Type | Purpose |
|---|---|---|
| `Url` | string | Shortcut target URL. |
| `Name` | string | Shortcut display name. |
| `Description` | string | Shortcut description. |

`AppMetaData.LaunchHandler.ClientMode` is an array of `auto`, `focus-existing`,
`navigate-new`, or `navigate-existing`.

## FormatDetection

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables the `format-detection` meta tag. |
| `Telephone` | bool? | `false` | `telephone=yes/no`; `null` omits it. |
| `Date` | bool? | `null` | `date=yes/no`; `null` omits it. |
| `Address` | bool? | `null` | `address=yes/no`; `null` omits it. |
| `Email` | bool? | `null` | `email=yes/no`; `null` omits it. |

Only configured fields are emitted, in the order telephone, date, address,
email, separated by commas.

## AppleWebApp

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables Apple/mobile web app tags. |
| `Capable` | bool | `true` | Emits `mobile-web-app-capable` with `yes` or `no`. |
| `Title` | string | `null` | Home screen title. Falls back to `ShortName`, then `SiteName`. |
| `StatusBarStyle` | string? | `null` | `default`, `black`, or `black-translucent`. |
| `StartupImages` | object[] | `[]` | Each entry has `Href` and optional `Media` and emits an `apple-touch-startup-image` link. |

## ResourceHints

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | Enables resource hint output. |
| `Items` | object[] | `[]` | Hint entries. |

Each item:

| Field | Type | Purpose |
|---|---|---|
| `Rel` | string? | `preload`, `preconnect`, `dns-prefetch`, or `modulepreload`. |
| `Href` | string | Target URL or asset. |
| `As` | string? | Destination for preload: `script`, `style`, `font`, `image`, `fetch`, `track`, `audio`, `video`, `worker`, `document`. |
| `Type` | string | MIME type. |
| `CrossOrigin` | bool? | Adds `crossorigin` when true. |

## OpenGraph and TwitterCard

`OpenGraph`:

| Field | Type | Purpose |
|---|---|---|
| `Locale` | string | `og:locale`. |
| `AlternateLocales` | string[] | Repeated `og:locale:alternate` tags. |
| `ImageWidth` | int? | `og:image:width`. |
| `ImageHeight` | int? | `og:image:height`. |
| `ImageType` | string | `og:image:type`. |
| `ImageAlt` | string | `og:image:alt`. |

`TwitterCard`:

| Field | Type | Purpose |
|---|---|---|
| `Site` | string | `twitter:site`. |
| `Creator` | string | `twitter:creator`. |
| `ImageAlt` | string | `twitter:image:alt`. |

With `Features.SocialCard` enabled, HTML receives Open Graph site name, type,
title, description, URL, and image tags, plus `twitter:card` set to
`summary_large_image` with title, description, URL, and image. The social card
image tag uses a cache-busted absolute URL when `SiteUrlOptimized` is set.
`ArticleTags` are emitted as `article:tag` entries in this block.

## OEmbed

Each entry supports:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | Enables the entry. |
| `EndpointPath` | string | `oembed/index.json` if empty | Output path for the generated oEmbed JSON, relative to the project root. |
| `ThumbnailImageDir` | string | icons folder if empty | Image folder for a locally generated thumbnail. |
| `Endpoint` | string | `null` | Absolute URL used in the HTML discovery `<link>`. If empty, generated from `SiteUrlOptimized`, `VirtualDir`, and the cache-busted endpoint path. |
| `EmbedUrl` | string | `SiteUrlOptimized` if empty | `src` of the oEmbed iframe HTML. |
| `Format` | string | `"json"` | `json` or `xml`. |
| `Type` | string | `"rich"` | `rich`, `video`, `photo`, or `link`. |
| `Version` | string | `"1.0"` | oEmbed version. |
| `Title` | string | `AppMetaData.Description` fallback | Resource title. |
| `AuthorName` | string | `AppMetaData.Author` fallback | Author name. |
| `AuthorUrl` | string | `SiteUrlOptimized` fallback | Author URL. |
| `ProviderName` | string | `AppMetaData.Author` fallback | Provider name. |
| `ProviderUrl` | string | `SiteUrlOptimized` fallback | Provider URL. |
| `CacheAge` | int? | `3600` | Suggested cache lifetime in seconds. |
| `Width` | int | `800` | Embed and thumbnail width fallback. |
| `Height` | int | `450` | Embed and thumbnail height fallback. |
| `ThumbnailUrl` | string | `null` | External thumbnail URL. If it is not an external URL, the build resolves it to a generated local cache-busted thumbnail. |
| `ThumbnailWidth` | int? | `Width` | Generated thumbnail width. |
| `ThumbnailHeight` | int? | `Height` | Generated thumbnail height. |
| `AllowDirectives` | string[] | `["autoplay", "fullscreen", "encrypted-media", "picture-in-picture"]` | Items in the iframe `allow` attribute. |
| `SandboxDirectives` | string[] | `[]` | Tokens in the iframe `sandbox` attribute. |

Allowed `AllowDirectives` values: `autoplay`, `camera`, `encrypted-media`,
`fullscreen`, `geolocation`, `microphone`, `payment`, `picture-in-picture`,
`clipboard-read`, `clipboard-write`, `display-capture`, `web-share`.

Allowed `SandboxDirectives` values: `allow-downloads`, `allow-forms`,
`allow-modals`, `allow-orientation-lock`, `allow-pointer-lock`,
`allow-popups`, `allow-popups-to-escape-sandbox`, `allow-presentation`,
`allow-same-origin`, `allow-scripts`, `allow-storage-access-by-user-activation`,
`allow-top-navigation`, `allow-top-navigation-by-user-activation`,
`allow-top-navigation-to-custom-protocols`.

The generated JSON contains `type`, `version`, `title`, `provider_name`,
`provider_url`, `author_name`, `author_url`, `cache_age`, `width`, `height`,
`thumbnail_url`, `thumbnail_width`, `thumbnail_height`, and `html`. The `html`
value is an iframe with the configured `EmbedUrl`, `Width`, `Height`,
`frameborder="0"`, optional `allow` and `sandbox` attributes, and
`allowfullscreen`.

If an enabled entry has both `Endpoint` and `EndpointPath` empty, it is
skipped with a warning. Only the first enabled entry's endpoint and thumbnail
placeholders are resolved to cache-busted absolute URLs during post-processing.

## AdditionalPages

Additional HTML pages are matched by output-relative path using glob patterns.
The root `index.html` is always processed. Every other output `.html` file is
processed when it matches at least one `IncludePatterns` entry and no
`ExcludePatterns` entry.

| Field | Type | Purpose |
|---|---|---|
| `IncludePatterns` | string[] | Glob patterns such as `offline.html` or `blog/*.html`. |
| `ExcludePatterns` | string[] | Glob patterns excluded from matching. |
| `Features` | object | Page-specific feature flags. Uses its own defaults when omitted. |
| `Title` | string? | Page `<title>` and `og:title`. |
| `Description` | string? | Description and social description. |
| `Author` | string? | Author meta tag. |
| `Robots` | object? | Page-specific crawler directives. |
| `OgType` | string? | Page-specific Open Graph type. |
| `IconImageFolderName` | string? | Page-specific icon folder. |
| `ScreenshotImageFolderName` | string? | Page-specific screenshot folder. |
| `SocialCardImageFolderName` | string? | Page-specific social card folder. |
| `FavIconFolderName` | string? | Page-specific favicon folder. |
| `AppleTouchFolderName` | string? | Page-specific Apple touch folder. |
| `ContentSecurityPolicy` | string? | Page-specific CSP value. |
| `ArticleTags` | string[]? | Page-specific `article:tag` entries. |
| `Viewport` | object? | Page-specific viewport settings. |
| `ThemeColors` | object? | Page-specific theme colors. |
| `StructuredData` | object? | Page-specific JSON-LD. |
| `OEmbed` | object? | Single page-specific oEmbed entry. |

Non-null properties replace the root values for matching pages. Null properties
inherit the root value. `Features` has its own default object, so a page without
explicit `Features` uses the page defaults listed in [Features](#features).

## HTML head generation

For each processed output HTML page, the plugin:

1. Removes all previously managed head tags.
2. Inserts a freshly generated set near the start of `<head>`.

The document must contain `<head>` and `</head>` tags, or HTML processing fails.

Managed tags include `base`, `charset`, `title`, `application-name`,
`viewport`, `theme-color`, `description`, `author`, `robots`, `googlebot`,
`referrer`, `color-scheme`, `format-detection`, Apple/mobile web app tags,
resource hints when enabled, `canonical`, `manifest`, Open Graph and Twitter
tags, `article:tag`, favicon and Apple touch icons, JSON-LD structured data,
and oEmbed discovery links.

Notes:

- `<base href>` uses the application root (`/` normally, or the project path
  with `-KeepProjectsBased`).
- The canonical URL is built from `SiteUrlOptimized` plus `VirtualDir`.
- Open Graph/Twitter URL and image tags require `SiteUrlOptimized`.
- A `<link rel="manifest">` is emitted when `AppManifestFileName` is non-empty.
- Content Security Policy is not injected as a `<meta>` tag. It is written as
  an HTTP header in generated `web.config` / `.htaccess`.
- The manifest link and image links are relative to each page's location.

## WebServer

In this repository the profile's repeater topology is applied by the project
`0.5` hook to derive `ReverseProxyEndpoints`; APRS routes must precede the
generic `api/` route. In `web.config` use `{R:1}` for the matched remainder;
`.htaccess` converts it to `$1`. See
[docs/README.md](./README.md#api-endpoints-and-reverse-proxy).

| Option | Type | Default | Purpose |
|---|---|---|---|
| `CustomErrors` | string | `"On"` | IIS `customErrors` mode: `Off`, `On`, or `RemoteOnly`. |
| `MimeTypes` | object[] | `.xml` mapping | MIME mappings `{ "FileExtension": ".wasm", "MimeType": "application/wasm" }`. `.xml` → `application/xml; charset=utf-8` is emitted by default; a configured `.xml` entry overrides it. |
| `ExtraHeaders` | object[] | `[]` | Response headers `{ "Name": "...", "Value": "..." }` to set. |
| `RemovedHeaders` | string[] | `[]` | Response header names to remove. |
| `EnableHttpsRedirect` | bool | `true` | Emits an HTTP-to-HTTPS redirect rule. Localhost hosts are excluded. |
| `HttpsRedirectExceptions` | string[] | `[]` | Regex URL patterns excluded from HTTPS redirect and from www redirect rules. |
| `ReverseProxyEndpoints` | object[] | `[]` | Reverse proxy rewrite entries. |
| `CacheableMaxAgeSeconds` | int | `31536000` | `Cache-Control` max-age for `_cachable_` file names with `immutable`. |
| `UncacheableMaxAgeSeconds` | int | `60` | `Cache-Control` max-age for other files with `must-revalidate`. |
| `MaxUrl` | int? | `null` | IIS `requestLimits` maximum URL length in bytes. If either limit is set, missing limit defaults are 32768 for URL and 16384 for query string. |
| `MaxQueryString` | int? | `null` | IIS `requestLimits` maximum query string length in bytes. |
| `WwwRedirect` | bool | `false` | Redirects `www.<host>` to the host of the active build flavour's site URL. No rule is emitted if that URL is missing or invalid. |

`ReverseProxyEndpoints` entries:

| Field | Purpose |
|---|---|
| `Path` | URL path prefix without leading or trailing slash, for example `api/` or `store/`. |
| `TargetUrl` | Rewrite target. In `web.config`, use `{R:1}` for the matched remainder, for example `https://example.com/api/{R:1}`. In `.htaccess`, `{R:1}` is converted to `$1`. |

Generated server files:

- `web.config` (IIS): custom errors, optional request limits, default documents
  `index.html`, `index.json`, `index.js`, MIME maps, custom and removed
  headers, `Cache-Control`, CSP header, outbound hashed-file immutable cache
  rule, reverse-proxy rewrite rules, www redirect, `index.html` to directory
  permanent redirect, and HTTPS redirect.
- `.htaccess` (Apache): directory index, `AddType` MIME mappings, headers with
  `Cache-Control` and optional CSP/extra/removed headers, hashed-file cache
  rule, reverse-proxy rules, www redirect, `index.html` redirect, and HTTPS
  redirect.

The generated `web.config` and `.htaccess` are written both in the source
project root and, during pre-deployment, in the output folder.


## See Also

- [GenXdev.PWA](./buildtools.md) — module overview and build configuration
- [PWAAssetsDeployment](./buildtools-plugins-pwa-assetsdeployment.md) — output deployment and replacement tokens
- [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md) — profiles and deployment settings
- [docs/README.md](./README.md) — runtime, reverse proxy, robots, and verification rules
