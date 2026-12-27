import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import type {
  IMapContext
} from "./shared/RepeaterMapContext.js";
import type {
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterMapProviderId
} from "./shared/RepeaterModels.js";
import type { ResolvedRepeaterProfile } from "./shared/RepeaterProfileService.js";

export const RepeaterPluginSettingChangedEventName: string = "repeater-plugin-setting-changed";
export const RepeaterMapViewPersistenceChangedEventName: string = "repeater-map-view-persistence-changed";

export interface RepeaterMapViewPersistenceDetail {
  paused: boolean;
  source?: string;
}

export interface RepeaterMapPluginContext {
  map: IMapContext;
  entry: RepeaterConfigEntry;
  profile: ResolvedRepeaterProfile;
  info: RepeaterInfoResponse;
  providerId: RepeaterMapProviderId;
}

export abstract class RepeaterMapPluginComponentBase extends RepeaterSignalComponentBase {

  private pluginContextValue: RepeaterMapPluginContext | null = null;
  private pluginCleanups: Array<() => void> = [];

  public attachPlugin(context: RepeaterMapPluginContext): void {
    this.disposePluginCleanups();
    this.pluginContextValue = context;
    this.onPluginAttached(context);
  }

  public detachPlugin(): void {
    this.onPluginDetached();
    this.disposePluginCleanups();
    this.pluginContextValue = null;
  }

  protected onWindow<K extends keyof WindowEventMap>(
    eventName: K,
    handler: (event: WindowEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): void;
  protected onWindow(
    eventName: string,
    handler: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void;
  protected onWindow(
    eventName: string,
    handler: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void {
    window.addEventListener(eventName, handler, options);
    this.pluginCleanups.push((): void => window.removeEventListener(eventName, handler, options));
  }

  protected addPluginCleanup(cleanup: () => void): void {
    this.pluginCleanups.push(cleanup);
  }

  private disposePluginCleanups(): void {
    const cleanups: Array<() => void> = this.pluginCleanups.splice(0, this.pluginCleanups.length);
    for (const cleanup of cleanups.reverse()) {
      cleanup();
    }
  }

  protected get isPluginAttached(): boolean {
    return this.pluginContextValue !== null;
  }

  protected get pluginContext(): RepeaterMapPluginContext {
    if (this.pluginContextValue === null) {
      throw new Error("Map plugin is not attached");
    }

    return this.pluginContextValue;
  }

  protected get mapContext(): IMapContext {
    return this.pluginContext.map;
  }

  protected get resolvedProfile(): ResolvedRepeaterProfile {
    return this.pluginContext.profile;
  }

  protected get repeaterInfo(): RepeaterInfoResponse {
    return this.pluginContext.info;
  }

  protected get repeaterEntry(): RepeaterConfigEntry {
    return this.pluginContext.entry;
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
  }

  protected onPluginDetached(): void {
  }
}
