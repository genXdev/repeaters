import { getRepeaterThemeColor } from "../RepeaterTheme.js";

export interface RxShapeColors {
  color: string;
  colorOpacity: number;
  backgroundColor: string;
  backgroundColorOpacity: number;
}

export interface RxStatusColors {
  labelColor: string;
  inner: RxShapeColors;
  outer: RxShapeColors;
}

export interface RxLabelElements {
  container: HTMLElement;
  span: HTMLElement;
}

export const RepeaterReceiverHoverEventName: string = "repeater-receiver-hover";
export const RepeaterReceiverClickEventName: string = "repeater-receiver-click";

export interface RepeaterReceiverEventDetail {
  repeaterId: string;
  receiverId: string | null;
}

export function clampSignalLevel(value: number): number {
  const level: number = Number(value);
  if (!Number.isFinite(level)) return 0;
  return Math.min(100, Math.max(0, level));
}

export function getRxCircleThemeColor(): string {
  return getRepeaterThemeColor("--repeater-color-rx-circle", "#FFFFFF");
}

export function normalizeRxSqlStatus(status: string, level: number): string {
  if (status === "off") return level > 7 ? "open" : "closed";
  return status;
}

export function getRxStatusColors(
  sql: string,
  haveActiveReceiver: boolean,
  disallowLevelWithoutActive: boolean,
  isTerrain: boolean,
  isRadio: boolean,
  variant: "bars" | "circles"
): RxStatusColors {
  if (haveActiveReceiver || !disallowLevelWithoutActive) {
    switch (sql.toLowerCase()) {
      case "closed": {
        const shape: RxShapeColors = {
          color: "#FFFFFF",
          colorOpacity: variant === "circles" ? 0.5 : 1,
          backgroundColor: "#808080",
          backgroundColorOpacity: (isTerrain ? 0.4 : 0.2) * (variant === "circles" ? 0.5 : 1)
        };
        return { labelColor: "#000000", inner: { ...shape }, outer: { ...shape } };
      }
      case "open": {
        const shape: RxShapeColors = {
          color: "#FFFF00",
          colorOpacity: 1,
          backgroundColor: isTerrain ? "#CCCC00" : "#FFFF00",
          backgroundColorOpacity: 0.3
        };
        return { labelColor: "#000000", inner: { ...shape }, outer: { ...shape } };
      }
      case "active": {
        const shape: RxShapeColors = {
          color: "#FF0000",
          colorOpacity: 1,
          backgroundColor: "#FF0000",
          backgroundColorOpacity: 0.3
        };
        return { labelColor: "#FFFFFF", inner: { ...shape }, outer: { ...shape } };
      }
      default: {
        const shape: RxShapeColors = {
          color: "darkgrey",
          colorOpacity: 1,
          backgroundColor: "lightgrey",
          backgroundColorOpacity: 0.3
        };
        return { labelColor: "#FFFFFF", inner: { ...shape }, outer: { ...shape } };
      }
    }
  }

  if (variant === "bars") {
    return {
      labelColor: "#000000",
      inner: {
        color: "rgba(255,255,255,0.75)",
        colorOpacity: 1,
        backgroundColor: "#FFFFFF",
        backgroundColorOpacity: isTerrain ? 0.4 : 0.2
      },
      outer: {
        color: "#FFFFFF",
        colorOpacity: 1,
        backgroundColor: isRadio ? "#FF0000" : "#FFFFFF",
        backgroundColorOpacity: isTerrain ? 0.4 : 0.2
      }
    };
  }

  return {
    labelColor: "#FFFFFF",
    inner: {
      color: "#000000",
      colorOpacity: 1,
      backgroundColor: "#FFFFFF",
      backgroundColorOpacity: isTerrain ? 0.4 : 0.2
    },
    outer: {
      color: "#FFFFFF",
      colorOpacity: 1,
      backgroundColor: isRadio ? "#FF0000" : "#FFFFFF",
      backgroundColorOpacity: isTerrain ? 0.4 : 0.2
    }
  };
}

export function createRxLabelElements(rounded: boolean): RxLabelElements {
  const container: HTMLElement = document.createElement("div");
  container.style.boxSizing = "border-box";
  container.style.position = "absolute";
  container.style.textAlign = "center";
  container.style.zIndex = "100";
  container.style.display = "none";
  container.style.fontFamily = '"Segoe UI", Frutiger, "Frutiger Linotype", "Helvetica", sans-serif';
  container.style.lineHeight = "1.2";
  if (rounded) {
    container.style.borderRadius = "0.2em";
  }

  const span: HTMLElement = document.createElement("span");
  span.style.paddingLeft = "0.2em";
  span.style.paddingRight = "0.2em";
  span.style.fontWeight = "bold";
  if (rounded) {
    span.style.borderRadius = "0.2em";
  }
  container.appendChild(span);

  return { container: container, span: span };
}
