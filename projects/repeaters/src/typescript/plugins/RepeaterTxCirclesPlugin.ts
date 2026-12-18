import type { IMapCircle, IMapPolyline, LatLon } from "../shared/RepeaterMapContext.js";
import type {
  EchoLinkReceivingEvent,
  LiveEventMap,
  LogicTransmitEvent,
  RepeaterProfile,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { RepeaterHistoryStateEventName } from "../shared/HistoryReplay.js";
import type { RepeaterHistoryStateDetail } from "../shared/HistoryReplay.js";
import { getTransmitterMapLocation } from "./PluginHelpers.js";

const TxCircleZIndex: number = 1000;

interface RingGroup {
  handles: Array<IMapCircle | IMapPolyline>;
}

export class RepeaterTxCirclesPlugin extends RepeaterMapPluginComponentBase {

  private ringGroups: RingGroup[] = [];
  private transmitting: boolean = false;
  private ringUpdatePosition: number = 0;
  private ringUpdateInterval: number = 0;
  private initializedRings: boolean = false;
  private historical: boolean = false;
  private logicTransmit: LogicTransmitEvent | null = null;
  private voterState: VoterSqlStateEvent | null = null;
  private echoLinkState: EchoLinkReceivingEvent | null = null;

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    window.addEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    const state = this.getCachedState(this.repeaterId ?? "");
    this.applyStateEvents(state?.live?.events ?? null);
  }

  protected onPluginDetached(): void {
    window.removeEventListener(RepeaterHistoryStateEventName, this.onHistoryState);
    this.setTransmittingStop();
    this.removeRings();
  }

  protected onLogicTransmit(repeaterId: string, payload: LogicTransmitEvent): void {
    this.logicTransmit = payload;
    if (this.isPluginAttached && !this.historical) this.evaluateTransmitting();
  }

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
    this.voterState = payload;
    if (this.isPluginAttached && !this.historical) this.evaluateTransmitting();
  }

  protected onEchoLinkReceiving(repeaterId: string, payload: EchoLinkReceivingEvent): void {
    this.echoLinkState = payload;
    if (this.isPluginAttached && !this.historical) this.evaluateTransmitting();
  }

  private onHistoryState = (event: Event): void => {
    const detail: RepeaterHistoryStateDetail = (event as CustomEvent<RepeaterHistoryStateDetail>).detail;
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    if (detail.active) {
      this.historical = true;
      this.setTransmittingStop();
      return;
    }

    if (this.historical) {
      this.historical = false;
      if (this.isPluginAttached) this.evaluateTransmitting();
    }
  };

  private applyStateEvents(events: LiveEventMap | null): void {
    this.logicTransmit = (events?.["Logic:transmit"] as LogicTransmitEvent | undefined) ?? null;
    this.voterState = (events?.["Voter:sql_state"] as VoterSqlStateEvent | undefined) ?? null;
    this.echoLinkState = (events?.["EchoLink:is_receiving"] as EchoLinkReceivingEvent | undefined) ?? null;
    this.evaluateTransmitting();
  }

  private hasOpenReceivers(): boolean {
    if (this.echoLinkState?.rx === "1") return true;
    if (!this.voterState?.rx) return false;

    return Object.values(this.voterState.rx).some((receiver): boolean =>
      receiver.sql === "open" || receiver.sql === "active");
  }

  private evaluateTransmitting(): void {
    const transmitting: boolean = this.logicTransmit?.tx === "1" && this.hasOpenReceivers();
    if (transmitting) {
      this.setTransmittingStart();
    } else {
      this.setTransmittingStop();
    }
  }

  private setTransmittingStart(): void {
    if (!this.isPluginAttached) return;

    if (this.ringGroups.length === 0 && !this.initializedRings) {
      this.setupTransmissionRings(this.pluginContext.profile.raw);
      this.transmitting = false;
    }

    if (!this.transmitting) {
      this.transmitting = true;

      if (this.ringUpdateInterval !== 0) {
        clearInterval(this.ringUpdateInterval);
        this.ringUpdateInterval = 0;
      }

      this.ringUpdateInterval = window.setInterval((): void => {
        this.updateRings(false);
      }, 1000);

      this.updateRings(false);
    }
  }

  private setTransmittingStop(): void {
    if (this.transmitting) {
      this.transmitting = false;
      this.updateRings(false);

      if (this.ringUpdateInterval !== 0) {
        clearInterval(this.ringUpdateInterval);
        this.ringUpdateInterval = 0;
      }
    }
  }

  private removeRings(): void {
    if (this.ringUpdateInterval !== 0) {
      clearInterval(this.ringUpdateInterval);
      this.ringUpdateInterval = 0;
    }

    for (const group of this.ringGroups) {
      for (const handle of group.handles) handle.remove();
    }

    this.ringGroups = [];
    this.initializedRings = false;
  }

  private setupTransmissionRings(profile: RepeaterProfile): void {
    this.removeRings();

    const txList: string[] = profile.txlist ?? [];

    for (const txName of txList) {
      const tx = profile.tx?.[txName];
      if (!tx || tx.type !== "radio") continue;

      const txCircles = tx.map?.txCircles ?? [];
      if (txCircles.length === 0) continue;

      for (const circleSettings of txCircles) {
        if (!(circleSettings.distanceKm > 0)) continue;

        const location: LatLon | null = getTransmitterMapLocation(this.resolvedProfile, this.repeaterInfo, txName);
        if (!location) continue;

        const handles: Array<IMapCircle | IMapPolyline> = [];

        for (let ringIndex = 0; ringIndex < 5; ringIndex++) {
          const radius: number = (ringIndex + 1) * ((circleSettings.distanceKm * 1000) / 5);
          const opacity: number = this.transmitting
            ? (((5 - ringIndex) + this.ringUpdatePosition + this.ringGroups.length) % 3 === 0 ? 0.8 : 0.2)
            : 0;

          if (circleSettings.type === "Polyline") {
            const path: LatLon[] = createCirclePath(
              location,
              radius,
              circleSettings.startHeading ?? 0,
              circleSettings.degrees ?? 360);

            handles.push(this.mapContext.createPolyline({
              path: path,
              strokeColor: "#ffffff",
              strokeOpacity: opacity,
              strokeWeight: 2,
              zIndex: TxCircleZIndex
            }));
          } else {
            handles.push(this.mapContext.createCircle({
              lat: location.lat,
              lon: location.lon,
              radiusMeters: radius,
              strokeColor: "#ffffff",
              strokeOpacity: opacity,
              strokeWeight: 2,
              fillColor: "#ffffff",
              fillOpacity: 0,
              zIndex: TxCircleZIndex
            }));
          }
        }

        this.ringGroups.push({ handles: handles });
      }
    }

    this.initializedRings = true;
  }

  private updateRings(noIncrease: boolean): void {
    if (!noIncrease) this.ringUpdatePosition++;

    for (let groupIndex = 0; groupIndex < this.ringGroups.length; groupIndex++) {
      const handles = this.ringGroups[groupIndex].handles;

      for (let ringIndex = 0; ringIndex < handles.length; ringIndex++) {
        const opacity: number = this.transmitting
          ? (((5 - ringIndex) + this.ringUpdatePosition + groupIndex) % 3 === 0 ? 0.8 : 0.2)
          : 0;
        handles[ringIndex].setStrokeOpacity(opacity);
      }
    }
  }
}

function createCirclePath(center: LatLon, radius: number, bearing: number, degrees: number): LatLon[] {
  const heading: number = (360 - bearing) + 180;
  const circlePoints: LatLon[] = [];
  const d: number = radius / 3963189;
  const lat1: number = (Math.PI / 180) * center.lat;
  const lng1: number = (Math.PI / 180) * center.lon;
  let bearingFrom: number = heading;
  if (bearingFrom < 0) bearingFrom += 360;
  const bearingUntil: number = bearingFrom + degrees;

  for (let aa = bearingFrom; aa < bearingUntil; aa++) {
    const a: number = (aa % 360) - 180;
    const tc: number = (Math.PI / 180) * a;
    const y: number = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(tc));
    const dlng: number = Math.atan2(
      Math.sin(tc) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(y));
    const x: number = ((lng1 - dlng + Math.PI) % (2 * Math.PI)) - Math.PI;
    circlePoints.push({ lat: y * (180 / Math.PI), lon: x * (180 / Math.PI) });
  }

  return circlePoints;
}

customElements.define("repeater-txcircles-plugin", RepeaterTxCirclesPlugin);
