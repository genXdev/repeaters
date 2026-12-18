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
  distanceMeters,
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
  private estimateTooltip: HTMLElement | null = null;
  private estimateTooltipArrow: HTMLElement | null = null;
  private estimateLocation: LatLon | null = null;
  private estimateTooltipVisible: boolean = false;
  private estimateTooltipPinned: boolean = false;
  private mapClickUnsubscribe: (() => void) | null = null;

  protected render(): void {
    this.Shadow.replaceChildren();
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    window.addEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    window.addEventListener(RepeaterThemeEventName, this.onThemeChanged);
    this.mapClickUnsubscribe = context.map.onMapEvent("click", (payload?: { lat?: number; lon?: number }): void => {
      if (!this.estimateTooltipVisible) return;
      if (this.estimateLocation && payload &&
        typeof payload.lat === "number" && typeof payload.lon === "number" &&
        distanceMeters({ lat: payload.lat, lon: payload.lon }, this.estimateLocation) <= EstimateCircleRadiusMeters) {
        return;
      }
      this.hideEstimateTooltip();
    });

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
    this.mapClickUnsubscribe?.();
    this.mapClickUnsubscribe = null;
    if (this.drawTimer !== 0) {
      window.clearTimeout(this.drawTimer);
      this.drawTimer = 0;
    }

    this.hideEstimateTooltip();
    this.estimateCircle?.remove();
    this.estimateCircle = null;
    this.estimateOverlay?.remove();
    this.estimateOverlay = null;
    this.estimateTooltip = null;
    this.estimateTooltipArrow = null;
    this.estimateLabel = null;
    this.estimateLocation = null;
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
      this.estimateCircle.addListener("mouseover", (): void => this.showEstimateTooltip(false));
      this.estimateCircle.addListener("mouseout", (): void => {
        if (!this.estimateTooltipPinned) this.hideEstimateTooltip();
      });
      this.estimateCircle.addListener("click", (): void => {
        if (this.estimateTooltipPinned) {
          this.hideEstimateTooltip();
        } else {
          this.showEstimateTooltip(true);
        }
      });
    }
    return this.estimateCircle;
  }

  private ensureEstimateOverlay(): IMapDomOverlay {
    if (this.estimateOverlay === null) {
      const computedStyle: CSSStyleDeclaration = getComputedStyle(this);
      const anchor: HTMLElement = document.createElement("div");
      anchor.style.width = "0";
      anchor.style.height = "0";
      anchor.style.pointerEvents = "none";

      const tooltip: HTMLElement = document.createElement("div");
      tooltip.style.position = "absolute";
      tooltip.style.top = "0";
      tooltip.style.transform = "translateY(-50%)";
      tooltip.style.display = "none";
      tooltip.style.boxSizing = "border-box";
      tooltip.style.padding = "0.25em 0.5em";
      tooltip.style.maxWidth = "20em";
      tooltip.style.textAlign = "left";
      tooltip.style.whiteSpace = "normal";
      tooltip.style.fontFamily = computedStyle.fontFamily || '"Segoe UI", Frutiger, "Frutiger Linotype", "Helvetica", sans-serif';
      tooltip.style.fontSize = "0.85em";
      tooltip.style.lineHeight = "1.25";
      tooltip.style.borderRadius = "0.25em";
      tooltip.style.boxShadow = "0 1px 4px var(--repeater-color-panel-shadow)";
      tooltip.style.pointerEvents = "none";
      tooltip.style.zIndex = "10";

      const label: HTMLElement = document.createElement("span");
      this.estimateLabel = label;
      tooltip.appendChild(label);

      const arrow: HTMLElement = document.createElement("div");
      arrow.style.position = "absolute";
      arrow.style.top = "50%";
      arrow.style.width = "0";
      arrow.style.height = "0";
      arrow.style.borderStyle = "solid";
      arrow.style.borderTopColor = "transparent";
      arrow.style.borderBottomColor = "transparent";
      arrow.style.borderLeftColor = "transparent";
      arrow.style.borderRightColor = "transparent";
      this.estimateTooltipArrow = arrow;
      tooltip.appendChild(arrow);

      this.estimateTooltip = tooltip;
      anchor.appendChild(tooltip);
      this.estimateOverlay = this.mapContext.createDomOverlay(anchor, {
        lat: 0,
        lon: 0,
        clickable: false
      });
    }
    return this.estimateOverlay;
  }

  private showEstimateTooltip(pinned: boolean): void {
    if (!this.estimateLocation) return;
    this.estimateTooltipVisible = true;
    if (pinned) this.estimateTooltipPinned = true;
    this.updateEstimateTooltip();
  }

  private hideEstimateTooltip(): void {
    this.estimateTooltipVisible = false;
    this.estimateTooltipPinned = false;
    this.estimateOverlay?.setVisible(false);
    if (this.estimateTooltip) this.estimateTooltip.style.display = "none";
  }

  private updateEstimateTooltip(): void {
    const tooltip: HTMLElement | null = this.estimateTooltip;
    const arrow: HTMLElement | null = this.estimateTooltipArrow;
    const overlay: IMapDomOverlay | null = this.estimateOverlay;
    const location: LatLon | null = this.estimateLocation;
    if (!tooltip || !arrow || !overlay || !location) return;

    const visible: boolean = this.estimateTooltipVisible;
    overlay.setPosition(location.lat, location.lon);
    overlay.setVisible(visible);
    tooltip.style.display = visible ? "block" : "none";
    if (!visible) return;

    const background: string = getRepeaterThemeColor("--repeater-color-panel-bg", "rgba(33, 33, 33, 0.94)");
    const textColor: string = getRepeaterThemeColor("--repeater-color-panel-text", "#e0e0e0");
    const borderColor: string = getRepeaterThemeColor("--repeater-color-panel-border", "#424242");
    tooltip.style.backgroundColor = background;
    tooltip.style.color = textColor;
    tooltip.style.border = "1px solid " + borderColor;

    const pixel = this.mapContext.project(location.lat, location.lon);
    const mapElement: HTMLElement = this.mapContext.getMapElement();
    const placeLeft: boolean = pixel !== null && mapElement.clientWidth > 0 &&
      pixel.x + tooltip.offsetWidth + 16 > mapElement.clientWidth;
    tooltip.style.left = placeLeft ? "auto" : "0.4em";
    tooltip.style.right = placeLeft ? "0.4em" : "auto";

    arrow.style.marginTop = "-5px";
    arrow.style.left = placeLeft ? "auto" : "-6px";
    arrow.style.right = placeLeft ? "-6px" : "auto";
    arrow.style.borderWidth = placeLeft ? "5px 0 5px 6px" : "5px 6px 5px 0";
    arrow.style.borderLeftColor = placeLeft ? background : "transparent";
    arrow.style.borderRightColor = placeLeft ? "transparent" : background;
  }

  private hideAll(): void {
    this.estimateCircle?.setVisible(false);
    this.estimateLocation = null;
    this.hideEstimateTooltip();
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
    this.estimateLocation = location;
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

    this.ensureEstimateOverlay();
    if (this.estimateLabel) {
      this.estimateLabel.textContent = translateRepeater(
        "multilateration.estimateLabel",
        "Estimated transmitter (uncalibrated signal-level heuristic)");
    }
    this.updateEstimateTooltip();
  }
}

customElements.define("repeater-multilateration-plugin", RepeaterMultilaterationPlugin);
