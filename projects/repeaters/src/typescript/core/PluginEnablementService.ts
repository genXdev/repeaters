import type { RepeaterLayoutOrientation } from "../shared/RepeaterPlatform.js";
import { readStoredJson, writeStoredJson } from "../shared/RepeaterStorage.js";

type PluginSettingValue = boolean | string | number;

interface PersistedPluginState {
  enabled?: boolean;
  settings?: Record<string, PluginSettingValue>;
}

const StorageKey: string = "repeaters.plugins.v1";

export class PluginEnablementService {

  private static readState(): Record<string, PersistedPluginState> {
    return readStoredJson("local", StorageKey, (value: unknown): Record<string, PersistedPluginState> | undefined =>
      typeof value === "object" && value !== null
        ? value as Record<string, PersistedPluginState>
        : undefined) ?? {};
  }

  private static writeState(state: Record<string, PersistedPluginState>): void {
    writeStoredJson("local", StorageKey, state);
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
    const persisted = this.getSettingForOrientation<boolean | undefined>(
      pluginId, "enabled", orientation, undefined);
    return typeof persisted === "boolean" ? persisted : defaultEnabled;
  }

  public static setEnabledForOrientation(
    pluginId: string,
    orientation: RepeaterLayoutOrientation,
    enabled: boolean
  ): void {
    this.setSettingForOrientation(pluginId, "enabled", orientation, enabled);
  }

  public static getSetting<TValue extends PluginSettingValue | undefined>(
    pluginId: string,
    key: string,
    defaultValue: TValue
  ): TValue {
    const value = this.readState()[pluginId]?.settings?.[key];
    return value === undefined ? defaultValue : value as unknown as TValue;
  }

  public static setSetting(pluginId: string, key: string, value: PluginSettingValue): void {
    const state = this.readState();
    const current = state[pluginId] ?? {};
    current.settings = { ...(current.settings ?? {}), [key]: value };
    state[pluginId] = current;
    this.writeState(state);
  }

  public static getSettingForOrientation<TValue extends PluginSettingValue | undefined>(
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
    value: PluginSettingValue
  ): void {
    this.setSetting(pluginId, key + "." + orientation, value);
  }
}
