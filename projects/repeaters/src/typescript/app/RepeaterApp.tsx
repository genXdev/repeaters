import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { applyDocumentStyles } from "../../../../../shared/typescript/AppTheming/DocumentStyles.js";
import { RepeaterSignalComponentBase } from "../core/RepeaterSignalComponentBase.js";
import { RepeaterHashRouter } from "../core/RepeaterHashRouter.js";
import type { RepeaterRoute } from "../core/RepeaterHashRouter.js";
import type { RepeaterConfigEntry } from "../shared/RepeaterModels.js";
import { RepeaterMenu } from "./RepeaterMenu.js";
import { RepeaterMapView } from "./RepeaterMapView.js";
import { initializeRepeaterScaling } from "../shared/RepeaterScaling.js";
import { repeaterAppStyles, repeaterDocumentStyles } from "../theming/RepeaterStyles.js";
import { applyRepeaterTheme, getRepeaterTheme, initializeRepeaterThemeSync } from "../theming/RepeaterTheme.js";
import {
  getEffectiveDocumentTitle,
  startPj2NosDetection
} from "../shared/pj2nosHelper.js";
import {
  onRepeaterEvent,
  Pj2NosBrandingChangedEventName,
  RepeaterSelectedEventName
} from "../shared/RepeaterEvents.js";
import type { RepeaterSelectedDetail } from "../shared/RepeaterEvents.js";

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
    this.listenRepeaterEvent(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    this.updateDocumentTitle();
    startPj2NosDetection();
    void this.initialize();
  }

  protected onDisconnected(): void {
    super.onDisconnected();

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

  protected onMenuRepeaterSelected = (detail: RepeaterSelectedDetail): void => {
    const repeaterId: string | undefined = detail?.repeaterId;

    if (!repeaterId || this.router === null) return;
    this.router.navigate("/map/" + repeaterId);
  };

  protected render(): void {
    const menuElement: RepeaterMenu = new RepeaterMenu();
    const mapViewElement: RepeaterMapView = new RepeaterMapView();
    const errorElement: HTMLElement = <div className="error" />;
    const viewElement: HTMLElement = <div className="view">{mapViewElement}</div>;

    this.menuElement = menuElement;
    this.mapViewElement = mapViewElement;
    this.errorElement = errorElement;

    menuElement.repeaters = this.repeaters;
    onRepeaterEvent(menuElement, RepeaterSelectedEventName, this.onMenuRepeaterSelected);

    this.Shadow.replaceChildren(
      <div className="shell">
        {menuElement}
        {errorElement}
        {viewElement}
      </div>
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
