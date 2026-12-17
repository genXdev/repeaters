export type RepeaterThemeName = "dark" | "pc7x-blue";

export const DefaultRepeaterTheme: RepeaterThemeName = "dark";
export const RepeaterThemeEventName: string = "repeater-theme-changed";

const RepeaterThemeStorageKey: string = "repeaters.theme";

export function getRepeaterTheme(): RepeaterThemeName {
  try {
    return window.localStorage.getItem(RepeaterThemeStorageKey) === "pc7x-blue"
      ? "pc7x-blue"
      : DefaultRepeaterTheme;
  } catch (error) {
    return DefaultRepeaterTheme;
  }
}

export function applyRepeaterTheme(theme: RepeaterThemeName = getRepeaterTheme(), notify: boolean = true): void {
  document.documentElement.setAttribute("data-repeater-theme", theme);
  if (notify) {
    window.dispatchEvent(new CustomEvent(RepeaterThemeEventName, { detail: { theme: theme } }));
  }
}

export function setRepeaterTheme(theme: RepeaterThemeName): void {
  try {
    if (theme === DefaultRepeaterTheme) {
      window.localStorage.removeItem(RepeaterThemeStorageKey);
    } else {
      window.localStorage.setItem(RepeaterThemeStorageKey, theme);
    }
  } catch (error) {
    // storage may be unavailable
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
