import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import type { IMapPolyline, LatLon } from "../shared/RepeaterMapContext.js";
import { RepeaterMapPluginComponentBase } from "../RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../RepeaterMapPlugin.js";
import { translateRepeater } from "../RepeaterTranslations.js";
import { haversineDistanceMeters } from "./PluginHelpers.js";

const measureStyles: string = `
:host {
    display: none;
    font-family: var(--repeater-font-family);
}

:host(.active) {
    display: block;
}

.measure-close {
    position: fixed;
    font-size: 200%;
    width: 1em;
    height: 1em;
    cursor: pointer;
    bottom: calc(var(--repeater-timeline-height, 0em) + 0.75em);
    right: 0.5em;
    z-index: 4500;
    background-size: contain;
    background-repeat: no-repeat;
}

.measure-results {
    position: fixed;
    font-size: 200%;
    bottom: calc(var(--repeater-timeline-height, 0em) + 0.6em);
    right: 0.35em;
    width: 8em;
    height: 1em;
    background-color: var(--repeater-color-measure-bg);
    border-radius: .2em;
    overflow: hidden;
    border: 1px solid var(--repeater-color-measure-border);
    padding: 0.1em;
    z-index: 4499;
}

.measure-results > div {
    color: var(--repeater-color-measure-text);
    font-size: 80%;
    vertical-align: middle;
    margin: 0.1em;
    white-space: nowrap;
}
`;

export class RepeaterMeasurePlugin extends RepeaterMapPluginComponentBase {

  protected static get ownStyles(): ReadonlyArray<string> {
    return [measureStyles];
  }

  private measureState: number = 0;
  private line: IMapPolyline | null = null;
  private path: LatLon[] = [];
  private resultsElement: HTMLElement | null = null;
  private closeElement: HTMLElement | null = null;
  private unsubscribeClick: (() => void) | null = null;
  private unsubscribeMouseMove: (() => void) | null = null;

  protected render(): void {
    const results: HTMLElement = h("div", { className: "measure-results" }, h("div", null));
    const close: HTMLElement = h("div", {
      className: "measure-close",
      onClick: (): void => {
        this.closeResults();
      }
    });

    this.resultsElement = results.firstElementChild as HTMLElement;
    this.closeElement = close;
    this.Shadow.replaceChildren(results, close);
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    const closeImage: string = context.profile.images.resolveRootImage("closelightblue.png", false);
    if (this.closeElement) {
      this.closeElement.style.backgroundImage = "url('" + closeImage + "')";
    }

    window.addEventListener("repeater-measure-toggle", this.onMeasureToggle);
    window.addEventListener("repeater-language-changed", this.onLanguageChanged);
    this.unsubscribeClick = context.map.onMapEvent("click", (point: LatLon): void => {
      this.handleMapClick(point);
    });
    this.unsubscribeMouseMove = context.map.onMapEvent("mousemove", (point: LatLon): void => {
      this.handleMouseMove(point);
    });
  }

  protected onPluginDetached(): void {
    window.removeEventListener("repeater-measure-toggle", this.onMeasureToggle);
    window.removeEventListener("repeater-language-changed", this.onLanguageChanged);

    if (this.unsubscribeClick) {
      this.unsubscribeClick();
      this.unsubscribeClick = null;
    }
    if (this.unsubscribeMouseMove) {
      this.unsubscribeMouseMove();
      this.unsubscribeMouseMove = null;
    }

    this.removeMapObjects();
    this.mapContext.setDraggableCursor("");
    this.measureState = 0;
    this.classList.remove("active");
  }

  private onMeasureToggle = (): void => {
    if (this.measureState > 0) {
      this.closeResults();
      return;
    }

    this.startMeasure();
  };

  private onLanguageChanged = (): void => {
    if (this.measureState > 0) this.setCaptions();
  };

  private startMeasure(): void {
    this.measureState = 1;
    this.mapContext.setDraggableCursor("crosshair");
    this.classList.add("active");
    this.setCaptions();
  }

  private closeResults(): void {
    this.classList.remove("active");
    this.removeMapObjects();
    this.mapContext.setDraggableCursor("");
    this.measureState = 0;
  }

  private handleMapClick(point: LatLon): void {
    switch (this.measureState) {
      case 1: {
        this.path = [point, point];
        this.line = this.mapContext.createPolyline({
          path: this.path,
          strokeColor: "#FF0000",
          strokeOpacity: 1.0,
          strokeWeight: 2
        });
        this.measureState = 2;
        break;
      }
      case 2: {
        this.path[1] = point;
        this.line?.setPath(this.path);
        this.measureState = 3;
        this.setCaptions();
        break;
      }
      case 3: {
        this.removeMapObjects();
        this.measureState = 1;
        this.handleMapClick(point);
        break;
      }
      default:
        break;
    }
  }

  private handleMouseMove(point: LatLon): void {
    if (this.measureState !== 2 || !this.line) return;
    this.path[1] = point;
    this.line.setPath(this.path);
    this.setCaptions();
  }

  private removeMapObjects(): void {
    this.line?.remove();
    this.line = null;
    this.path = [];
  }

  private setCaptions(): void {
    if (!this.resultsElement) return;

    if (this.measureState > 1 && this.path.length === 2) {
      const length: number = haversineDistanceMeters(this.path[0], this.path[1]);
      this.resultsElement.textContent = String(Math.round(length / 10) / 100) + translateRepeater("measure.km", "Km");
    } else {
      this.resultsElement.textContent = translateRepeater("measure.info", "draw a line");
    }
  }
}

customElements.define("repeater-measure-plugin", RepeaterMeasurePlugin);
