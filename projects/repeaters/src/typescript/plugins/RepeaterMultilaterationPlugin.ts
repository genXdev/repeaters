import type { IMapCircle, IMapDomOverlay, LatLon } from "../shared/RepeaterMapContext.js";
import type {
  ReceiverInfo,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import {
  getReceiverLocation,
  getReceiverMapLocation
} from "./PluginHelpers.js";
import {
  computeDistanceEstimate,
  estimateMultilateration
} from "./RepeaterMultilaterationMath.js";
import type {
  MultilaterationEstimate,
  MultilaterationReceiver
} from "./RepeaterMultilaterationMath.js";
import { getRepeaterThemeColor, RepeaterThemeEventName } from "../RepeaterTheme.js";
import { translateRepeater } from "../RepeaterTranslations.js";

const DrawThrottleMilliseconds: number = 250;
const EstimateCircleRadiusMeters: number = 10000;

const multilaterationStyles: string = `
:host {
    pointer-events: none;
}
`;

export class RepeaterMultilaterationPlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [multilaterationStyles];
  }

  private liveState: VoterSqlStateEvent | null = null;
  private historicalState: VoterSqlStateEvent | null = null;
  private historical: boolean = false;
  private drawTimer: number = 0;
  private lastDrawAt: number = 0;
  private estimateCircle: IMapCircle | null = null;
  private estimateLabel: HTMLElement | null = null;
  private estimateOverlay: IMapDomOverlay | null = null;

  protected render(): void {
    this.Shadow.replaceChildren();
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    window.addEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.addEventListener(RepeaterThemeEventName, this.onThemeChanged);

    if (this.liveState === null) {
      const cached = this.getCachedState(this.repeaterId ?? "");
      const event = cached?.live?.events?.["Voter:sql_state"]
        ?? cached?.live?.events?.["Voter_sql_state"];
      if (event) this.liveState = event as VoterSqlStateEvent;
    }

    if (this.liveState !== null) this.scheduleDraw();
  }

  protected onPluginDetached(): void {
    window.removeEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.removeEventListener(RepeaterThemeEventName, this.onThemeChanged);
    if (this.drawTimer !== 0) {
      window.clearTimeout(this.drawTimer);
      this.drawTimer = 0;
    }

    this.estimateCircle?.remove();
    this.estimateCircle = null;
    this.estimateOverlay?.remove();
    this.estimateOverlay = null;
    this.estimateLabel = null;
  }

  protected onRepeaterSnapshot(repeaterId: string, state: any): void {
    const event: VoterSqlStateEvent | undefined = state?.live?.events?.["Voter:sql_state"]
      ?? state?.live?.events?.["Voter_sql_state"];
    if (!event) return;
    this.liveState = event;
    if (this.isPluginAttached && !this.historical) this.scheduleDraw();
  }

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
    this.liveState = payload;
    if (this.isPluginAttached && !this.historical) this.scheduleDraw();
  }

  private onHistoryState = (event: Event): void => {
    const detail: RepeaterHistoryStateDetail = (event as CustomEvent<RepeaterHistoryStateDetail>).detail;
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    if (detail.active) {
      this.historical = true;
      const events = detail.state?.available ? detail.state.events : null;
      this.historicalState = ((events?.["Voter:sql_state"] ?? events?.["Voter_sql_state"]) as VoterSqlStateEvent | undefined) ?? null;
      if (this.isPluginAttached) this.scheduleDraw();
      return;
    }

    if (this.historical) {
      this.historical = false;
      this.historicalState = null;
      if (this.isPluginAttached) this.scheduleDraw();
    }
  };

  private onThemeChanged = (): void => {
    if (this.isPluginAttached) this.drawNow();
  };

  private scheduleDraw(): void {
    const elapsed: number = Date.now() - this.lastDrawAt;
    if (elapsed >= DrawThrottleMilliseconds) {
      this.drawNow();
      return;
    }
    if (this.drawTimer !== 0) return;
    this.drawTimer = window.setTimeout((): void => {
      this.drawTimer = 0;
      this.drawNow();
    }, DrawThrottleMilliseconds - elapsed);
  }

  private drawNow(): void {
    this.lastDrawAt = Date.now();
    this.performDraw();
  }

  private collectReceiverIds(context: RepeaterMapPluginContext): string[] {
    const profile = context.profile.raw;
    const declaredOrder: string[] = profile.rxlist ?? context.info.rxlist ?? [];
    const allIds: Set<string> = new Set<string>([
      ...declaredOrder,
      ...Object.keys(profile.rx ?? {}),
      ...Object.keys(context.info.rx ?? {})
    ]);
    const ordered: string[] = declaredOrder.filter((id: string): boolean => allIds.has(id));
    const remaining: string[] = Array.from(allIds).filter((id: string): boolean => !ordered.includes(id)).sort();
    return ordered.concat(remaining);
  }

  private getEstimateColor(): string {
    return getRepeaterThemeColor("--repeater-color-multilateration-circle", "#ff0000");
  }

  private ensureEstimateCircle(): IMapCircle {
    if (this.estimateCircle === null) {
      const color: string = this.getEstimateColor();
      this.estimateCircle = this.mapContext.createCircle({
        lat: 0,
        lon: 0,
        radiusMeters: EstimateCircleRadiusMeters,
        strokeColor: color,
        strokeOpacity: 1,
        strokeWeight: 1,
        fillColor: color,
        fillOpacity: 0.2,
        zIndex: 99,
        visible: false
      });
    }
    return this.estimateCircle;
  }

  private ensureEstimateOverlay(): IMapDomOverlay {
    if (this.estimateOverlay === null) {
      const computedStyle: CSSStyleDeclaration = getComputedStyle(this);
      const element: HTMLElement = document.createElement("div");
      element.style.display = "none";
      element.style.boxSizing = "border-box";
      element.style.padding = "0.2em 0.45em";
      element.style.maxWidth = "15em";
      element.style.textAlign = "center";
      element.style.whiteSpace = "normal";
      element.style.fontFamily = computedStyle.fontFamily || '"Segoe UI", Frutiger, "Frutiger Linotype", "Helvetica", sans-serif';
      element.style.fontSize = "0.85em";
      element.style.lineHeight = "1.25";
      element.style.color = "var(--repeater-color-panel-text)";
      element.style.backgroundColor = "var(--repeater-color-panel-bg)";
      element.style.border = "1px solid var(--repeater-color-multilateration-circle)";
      element.style.borderRadius = "0.25em";
      element.style.boxShadow = "0 1px 4px var(--repeater-color-panel-shadow)";
      element.style.pointerEvents = "none";
      this.estimateLabel = element;
      this.estimateOverlay = this.mapContext.createDomOverlay(element, {
        lat: 0,
        lon: 0,
        anchorX: "-50%",
        anchorY: "-50%",
        clickable: false
      });
    }
    return this.estimateOverlay;
  }

  private hideAll(): void {
    this.estimateCircle?.setVisible(false);
    this.estimateOverlay?.setVisible(false);
  }

  private performDraw(): void {
    if (!this.isPluginAttached) return;

    const context: RepeaterMapPluginContext = this.pluginContext;
    const state: VoterSqlStateEvent | null = this.historical ? this.historicalState : this.liveState;
    if (state === null || !state.rx) {
      this.hideAll();
      return;
    }

    const profile = context.profile.raw;
    const receivers: MultilaterationReceiver[] = [];

    for (const receiverId of this.collectReceiverIds(context)) {
      const receiver: ReceiverInfo | undefined = profile.rx?.[receiverId] ?? context.info.rx?.[receiverId];
      if (!receiver) continue;

      const location: LatLon | null = getReceiverLocation(context.profile, context.info, receiverId);
      const mapLocation: LatLon | null = getReceiverMapLocation(context.profile, context.info, receiverId);
      if (!location || !mapLocation) continue;

      const status = state.rx?.[receiverId];
      const agl: number | undefined = profile.antenna?.[receiver.antenna]?.agl
        ?? context.info.antenna?.[receiver.antenna]?.agl;
      const level: number | undefined = status ? Number(status.lvl) : undefined;
      receivers.push({
        id: receiverId,
        location: location,
        mapLocation: mapLocation,
        sql: status?.sql ?? "unknown",
        distanceEstimate: computeDistanceEstimate(agl, level)
      });
    }

    const estimate: MultilaterationEstimate = estimateMultilateration(receivers, {
      minimumReceivers: 2,
      includeClosed: false
    });

    if (!estimate.location) {
      this.hideAll();
      return;
    }

    const location: LatLon = estimate.location;
    const color: string = this.getEstimateColor();
    const circle: IMapCircle = this.ensureEstimateCircle();
    circle.setCenter(location.lat, location.lon);
    circle.setRadius(EstimateCircleRadiusMeters);
    circle.setOptions({
      strokeColor: color,
      strokeOpacity: 1,
      strokeWeight: 1,
      fillColor: color,
      fillOpacity: 0.2,
      zIndex: 99,
      visible: true
    });
    circle.setVisible(true);

    const overlay: IMapDomOverlay = this.ensureEstimateOverlay();
    if (this.estimateLabel) {
      this.estimateLabel.textContent = translateRepeater(
        "multilateration.estimateLabel",
        "Estimated transmitter (uncalibrated signal-level heuristic)");
    }
    overlay.setPosition(location.lat, location.lon);
    overlay.setVisible(true);
  }
}

customElements.define("repeater-multilateration-plugin", RepeaterMultilaterationPlugin);
