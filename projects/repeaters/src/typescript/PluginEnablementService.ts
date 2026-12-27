import type { RepeaterLayoutOrientation } from "./RepeaterPlatform.js";

interface PersistedPluginState {
  enabled?: boolean;
  settings?: Record<string, unknown>;
}

const StorageKey: string = "repeaters.plugins.v1";

export class PluginEnablementService {

  private static readState(): Record<string, PersistedPluginState> {
    try {
      const raw: string | null = window.localStorage.getItem(StorageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return typeof parsed === "object" && parsed !== null ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  private static writeState(state: Record<string, PersistedPluginState>): void {
    try {
      window.localStorage.setItem(StorageKey, JSON.stringify(state));
    } catch (error) {
      // storage may be unavailable
    }
  }

  public static isEnabled(pluginId: string, defaultEnabled: boolean): boolean {
    const state = this.readState();
    const persisted = state[pluginId]?.enabled;
    return typeof persisted === "boolean" ? persisted : defaultEnabled;
  }

  public static setEnabled(pluginId: string, enabled: boolean): void {
    const state = this.readState();
    state[pluginId] = { ...(state[pluginId] ?? {}), enabled: enabled };
    this.writeState(state);
  }

  public static isEnabledForOrientation(
    pluginId: string,
    orientation: RepeaterLayoutOrientation,
    defaultEnabled: boolean
  ): boolean {
    const persisted = this.getSettingForOrientation<unknown>(pluginId, "enabled", orientation, undefined);
    return typeof persisted === "boolean" ? persisted : defaultEnabled;
  }

  public static setEnabledForOrientation(
    pluginId: string,
    orientation: RepeaterLayoutOrientation,
    enabled: boolean
  ): void {
    this.setSettingForOrientation(pluginId, "enabled", orientation, enabled);
  }

  public static getSetting<TValue>(pluginId: string, key: string, defaultValue: TValue): TValue {
    const value = this.readState()[pluginId]?.settings?.[key];
    return value === undefined ? defaultValue : value as TValue;
  }

  public static setSetting(pluginId: string, key: string, value: unknown): void {
    const state = this.readState();
    const current = state[pluginId] ?? {};
    current.settings = { ...(current.settings ?? {}), [key]: value };
    state[pluginId] = current;
    this.writeState(state);
  }

  public static getSettingForOrientation<TValue>(
    pluginId: string,
    key: string,
    orientation: RepeaterLayoutOrientation,
    defaultValue: TValue
  ): TValue {
    return this.getSetting<TValue>(pluginId, key + "." + orientation, defaultValue);
  }

  public static setSettingForOrientation(
    pluginId: string,
    key: string,
    orientation: RepeaterLayoutOrientation,
    value: unknown
  ): void {
    this.setSetting(pluginId, key + "." + orientation, value);
  }
}
