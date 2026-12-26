import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { searchPluginStyles } from "./RepeaterMapPluginStyles.js";
import { translateRepeater } from "../RepeaterTranslations.js";
import { getReceiverDisplayLocation, getTransmitterDisplayLocation } from "./PluginHelpers.js";

interface SearchEntry {
  label: string;
  lat: number;
  lon: number;
}

export class RepeaterSearchPlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [searchPluginStyles];
  }

  private entries: SearchEntry[] = [];
  private resultsElement: HTMLElement | null = null;
  private inputElement: HTMLInputElement | null = null;

  protected render(): void {
    if (this.inputElement !== null) return;

    const input: HTMLInputElement = h("input", {
      type: "search",
      placeholder: translateRepeater("searchPlaceholder", "Search receiver, location..."),
      onInput: (): void => this.updateResults()
    }) as HTMLInputElement;

    const results: HTMLElement = h("div", { className: "results" });
    const title: HTMLElement = h("div", { className: "panel-title" }, translateRepeater("search.title", "Search"));
    this.inputElement = input;
    this.resultsElement = results;
    this.titleElement = title;

    this.Shadow.replaceChildren(h(
      "div",
      { className: "panel" },
      title,
      input,
      results
    ));
  }

  private titleElement: HTMLElement | null = null;
  private profileContext: RepeaterMapPluginContext | null = null;

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.profileContext = context;
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    this.buildEntries(context);
    this.updateResults();
  }

  protected onPluginDetached(): void {
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);
    this.entries = [];
    this.profileContext = null;
    this.resultsElement?.replaceChildren();
  }

  private onLanguageChanged = (): void => {
    if (this.titleElement) this.titleElement.textContent = translateRepeater("search.title", "Search");
    if (this.inputElement) this.inputElement.placeholder = translateRepeater("searchPlaceholder", "Search receiver, location...");
    if (this.profileContext) this.buildEntries(this.profileContext);
    this.updateResults();
  };

  private buildEntries(context: RepeaterMapPluginContext): void {
    this.entries = [];
    const locationLabel: string = translateRepeater("search.location", "Location");
    const receiverLabel: string = translateRepeater("search.receiver", "Receiver");
    const transmitterLabel: string = translateRepeater("search.transmitter", "Transmitter");

    for (const [name, location] of Object.entries(context.profile.raw.location ?? {})) {
      this.entries.push({ label: locationLabel + ": " + (location.name || name), lat: location.lat, lon: location.lon });
    }

    for (const receiverId of Object.keys(context.profile.raw.rx ?? {})) {
      const location = getReceiverDisplayLocation(context.profile, context.info, receiverId);
      const name = context.profile.raw.rx[receiverId]?.name ?? receiverId;
      if (location) {
        this.entries.push({ label: receiverLabel + ": " + name, lat: location.lat, lon: location.lon });
      }
    }

    for (const transmitterId of Object.keys(context.profile.raw.tx ?? {})) {
      const location = getTransmitterDisplayLocation(context.profile, context.info, transmitterId);
      const name = context.profile.raw.tx[transmitterId]?.name ?? transmitterId;
      if (location) {
        this.entries.push({ label: transmitterLabel + ": " + name, lat: location.lat, lon: location.lon });
      }
    }
  }

  private updateResults(): void {
    if (!this.resultsElement || !this.inputElement) return;

    const query: string = this.inputElement.value.trim().toLowerCase();
    const matches: SearchEntry[] = query.length === 0
      ? []
      : this.entries
          .filter((entry: SearchEntry): boolean => entry.label.toLowerCase().includes(query))
          .slice(0, 30);

    const buttons: HTMLElement[] = matches.map((entry: SearchEntry): HTMLElement => h("button", {
      type: "button",
      className: "result",
      onClick: (): void => {
        this.mapContext.panTo(entry.lat, entry.lon);
        this.mapContext.setZoom(12);
      }
    }, entry.label));

    this.resultsElement.replaceChildren(...buttons);
  }
}

customElements.define("repeater-search-plugin", RepeaterSearchPlugin);
