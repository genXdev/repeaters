import { dispatchRepeaterEvent, RepeaterThemeEventName } from "../shared/RepeaterEvents.js";
import {
  readStoredString,
  removeStoredValue,
  writeStoredString
} from "../shared/RepeaterStorage.js";

export type RepeaterThemeName =
  | "dark"
  | "positron"
  | "bright"
  | "liberty"
  | "openfreemap-dark"
  | "fiord"
  | "pc7x-blue";

export interface RepeaterThemeDefinition {
  id: RepeaterThemeName;
  labelKey: string;
  icon: string;
  isDark: boolean;
}

export const RepeaterThemes: ReadonlyArray<RepeaterThemeDefinition> = [
  { id: "dark", labelKey: "theme.dark", icon: "theme", isDark: true },
  { id: "positron", labelKey: "theme.positron", icon: "theme", isDark: false },
  { id: "bright", labelKey: "theme.bright", icon: "theme", isDark: false },
  { id: "liberty", labelKey: "theme.liberty", icon: "theme", isDark: false },
  { id: "openfreemap-dark", labelKey: "theme.openfreemapDark", icon: "theme", isDark: true },
  { id: "fiord", labelKey: "theme.fiord", icon: "theme", isDark: true },
  { id: "pc7x-blue", labelKey: "theme.pc7xBlue", icon: "theme", isDark: false }
];

const RepeaterThemeStorageKey: string = "repeaters.theme";
let themeSyncInitialized: boolean = false;

function isRepeaterThemeName(value: string | null): value is RepeaterThemeName {
  return value !== null && RepeaterThemes.some((theme: RepeaterThemeDefinition): boolean => theme.id === value);
}

function prefersDarkColorScheme(): boolean {
  try {
    return typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch (error) {
    return false;
  }
}

export function getDefaultRepeaterTheme(): RepeaterThemeName {
  return prefersDarkColorScheme() ? "dark" : "positron";
}

export function hasStoredRepeaterTheme(): boolean {
  return isRepeaterThemeName(readStoredString("local", RepeaterThemeStorageKey));
}

export function getRepeaterTheme(): RepeaterThemeName {
  const stored: string | null = readStoredString("local", RepeaterThemeStorageKey);
  return isRepeaterThemeName(stored) ? stored : getDefaultRepeaterTheme();
}

export function isRepeaterThemeDark(theme: RepeaterThemeName = getRepeaterTheme()): boolean {
  return RepeaterThemes.find((definition: RepeaterThemeDefinition): boolean => definition.id === theme)?.isDark ?? true;
}

export function applyRepeaterTheme(theme: RepeaterThemeName = getRepeaterTheme(), notify: boolean = true): void {
  document.documentElement.setAttribute("data-repeater-theme", theme);
  if (notify) {
    dispatchRepeaterEvent(RepeaterThemeEventName, { theme: theme });
  }
}

export function initializeRepeaterThemeSync(): void {
  if (themeSyncInitialized) return;
  themeSyncInitialized = true;
  try {
    if (typeof window.matchMedia !== "function") return;
    const query: MediaQueryList = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => {
      if (!hasStoredRepeaterTheme()) {
        applyRepeaterTheme(getDefaultRepeaterTheme());
      }
    };
    const legacyQuery: MediaQueryList & { addListener?: (listener: () => void) => void } = query;
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onChange);
    } else if (typeof legacyQuery.addListener === "function") {
      legacyQuery.addListener(onChange);
    }
  } catch (error) {
    // theme preference listener is optional
  }
}

export function setRepeaterTheme(theme: RepeaterThemeName): void {
  if (theme === getDefaultRepeaterTheme()) {
    removeStoredValue("local", RepeaterThemeStorageKey);
  } else {
    writeStoredString("local", RepeaterThemeStorageKey, theme);
  }

  applyRepeaterTheme(theme);
}

export function getRepeaterThemeColor(variableName: string, fallback: string): string {
  try {
    const value: string = getComputedStyle(document.documentElement).getPropertyValue(variableName).trim();
    return value.length > 0 ? value : fallback;
  } catch (error) {
    return fallback;
  }
}
