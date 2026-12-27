import { h } from "../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { applyDocumentStyles } from "../../../../shared/typescript/AppTheming/DocumentStyles.js";
import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import { RepeaterHashRouter } from "./RepeaterHashRouter.js";
import type { RepeaterRoute } from "./RepeaterHashRouter.js";
import type { RepeaterConfigEntry } from "./shared/RepeaterModels.js";
import { RepeaterMenu } from "./RepeaterMenu.js";
import { RepeaterMapView } from "./RepeaterMapView.js";
import { initializeRepeaterScaling } from "./RepeaterScaling.js";
import { repeaterAppStyles, repeaterDocumentStyles } from "./RepeaterStyles.js";
import { applyRepeaterTheme, getRepeaterTheme, initializeRepeaterThemeSync } from "./RepeaterTheme.js";
import {
  getEffectiveDocumentTitle,
  Pj2NosBrandingChangedEventName,
  startPj2NosDetection
} from "./shared/pj2nosHelper.js";

let documentStylesApplied: boolean = false;

export class RepeaterApp extends RepeaterSignalComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [repeaterAppStyles];
  }

  private router: RepeaterHashRouter | null = null;
  private menuElement: RepeaterMenu | null = null;
  private mapViewElement: RepeaterMapView | null = null;
  private errorElement: HTMLElement | null = null;
  private repeaters: RepeaterConfigEntry[] = [];
  private currentRepeaterId: string | null = null;
  private errorMessage: string = "";
  private baseDocumentTitle: string = "";

  protected onConnected(): void {
    super.onConnected();

    if (!documentStylesApplied) {
      applyDocumentStyles(repeaterDocumentStyles);
      documentStylesApplied = true;
    }

    applyRepeaterTheme(getRepeaterTheme(), false);
    initializeRepeaterThemeSync();
    initializeRepeaterScaling();
    this.baseDocumentTitle = document.title;
    window.addEventListener(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    this.updateDocumentTitle();
    startPj2NosDetection();
    void this.initialize();
  }

  protected onDisconnected(): void {
    super.onDisconnected();
    window.removeEventListener(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);

    if (this.router !== null) {
      this.router.stop();
      this.router = null;
    }
  }

  private onPj2NosBrandingChanged = (): void => {
    this.updateDocumentTitle();
  };

  private updateDocumentTitle(): void {
    document.title = getEffectiveDocumentTitle(this.baseDocumentTitle);
  }

  protected onMenuRepeaterSelected = (event: Event): void => {
    const detail: any = (event as CustomEvent).detail;
    const repeaterId: string | undefined = detail?.repeaterId;

    if (!repeaterId || this.router === null) return;
    this.router.navigate("/map/google/" + repeaterId);
  };

  protected render(): void {
    const menuElement: RepeaterMenu = new RepeaterMenu();
    const mapViewElement: RepeaterMapView = new RepeaterMapView();
    const errorElement: HTMLElement = h("div", { className: "error" });
    const viewElement: HTMLElement = h("div", { className: "view" }, mapViewElement);

    this.menuElement = menuElement;
    this.mapViewElement = mapViewElement;
    this.errorElement = errorElement;

    menuElement.repeaters = this.repeaters;
    menuElement.addEventListener("repeater-selected", this.onMenuRepeaterSelected);

    this.Shadow.replaceChildren(
      h("div", { className: "shell" }, menuElement, errorElement, viewElement)
    );

    this.applyCurrentRoute();
    this.applyError();
  }

  private async initialize(): Promise<void> {
    try {
      const repeaters: RepeaterConfigEntry[] = await this.getSupportedRepeaters();
      const defaultRepeaterId: string = await this.apiClient.getDefaultRepeaterId();

      if (!this.isConnected) return;

      this.repeaters = repeaters;

      if (this.menuElement) {
        this.menuElement.repeaters = repeaters;
      }

      const router: RepeaterHashRouter = new RepeaterHashRouter(
        repeaters.map((entry: RepeaterConfigEntry): string => entry.id),
        defaultRepeaterId
      );

      this.router = router;
      router.start((route: RepeaterRoute): void => this.applyRoute(route));
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : String(error);
      this.applyError();
    }
  }

  private applyRoute(route: RepeaterRoute): void {
    this.currentRepeaterId = route.repeaterId;
    this.applyCurrentRoute();
  }

  private applyCurrentRoute(): void {
    if (this.menuElement) {
      this.menuElement.activeRepeaterId = this.currentRepeaterId;
    }

    if (this.mapViewElement && this.currentRepeaterId) {
      if (this.mapViewElement.getAttribute("repeater-id") !== this.currentRepeaterId) {
        this.mapViewElement.setAttribute("repeater-id", this.currentRepeaterId);
      }
    }
  }

  private applyError(): void {
    if (!this.errorElement) return;
    this.errorElement.textContent = this.errorMessage;
    this.errorElement.style.display = this.errorMessage.length > 0 ? "block" : "none";
  }
}

customElements.define("repeater-app", RepeaterApp);
