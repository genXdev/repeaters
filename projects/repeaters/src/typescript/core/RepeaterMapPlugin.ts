import { ListenerScope } from "../../../../../shared/typescript/AppComponents/ListenerScope.js";
import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import type {
  IMapContext
} from "../maps/RepeaterMapContext.js";
import type {
  RepeaterConfigEntry,
  RepeaterInfoResponse,
  RepeaterMapProviderId
} from "../shared/RepeaterModels.js";
import type { ResolvedRepeaterProfile } from "../shared/RepeaterProfileService.js";
import {
  dispatchRepeaterEvent,
  createRepeaterEventListener,
  RepeaterMapViewPersistenceChangedEventName
} from "../shared/RepeaterEvents.js";
import type { RepeaterEventMap, RepeaterEventName } from "../shared/RepeaterEvents.js";

export interface RepeaterMapPluginContext {
  map: IMapContext;
  entry: RepeaterConfigEntry;
  profile: ResolvedRepeaterProfile;
  info: RepeaterInfoResponse;
  providerId: RepeaterMapProviderId;
}

export abstract class RepeaterMapPluginComponentBase extends RepeaterSignalComponentBase {

  private pluginContextValue: RepeaterMapPluginContext | null = null;
  private readonly pluginCleanups: ListenerScope = new ListenerScope();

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
    this.pluginCleanups.listen(window, eventName, handler, options);
  }

  protected addPluginCleanup(cleanup: () => void): void {
    this.pluginCleanups.addCleanup(cleanup);
  }

  private disposePluginCleanups(): void {
    this.pluginCleanups.clear();
  }

  protected onRepeaterWindowEvent<K extends RepeaterEventName>(
    eventName: K,
    handler: (detail: RepeaterEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): void {
    this.pluginCleanups.listen(window, eventName, createRepeaterEventListener(eventName, handler), options);
  }

  protected setMapViewPersistencePaused(paused: boolean, source: string): void {
    dispatchRepeaterEvent(RepeaterMapViewPersistenceChangedEventName, {
      paused: paused,
      source: source
    });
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
