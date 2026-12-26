import { RepeaterSignalComponentBase } from "./RepeaterSignalComponentBase.js";
import type {
  IMapContext
} from "./shared/RepeaterMapContext.js";
import type {
  RepeaterConfigEntry,
  RepeaterInfoResponse
} from "./shared/RepeaterModels.js";
import type { ResolvedRepeaterProfile } from "./shared/RepeaterProfileService.js";

export const RepeaterPluginSettingChangedEventName: string = "repeater-plugin-setting-changed";

export interface RepeaterMapPluginContext {
  map: IMapContext;
  entry: RepeaterConfigEntry;
  profile: ResolvedRepeaterProfile;
  info: RepeaterInfoResponse;
}

export abstract class RepeaterMapPluginComponentBase extends RepeaterSignalComponentBase {

  private pluginContextValue: RepeaterMapPluginContext | null = null;

  public attachPlugin(context: RepeaterMapPluginContext): void {
    this.pluginContextValue = context;
    this.onPluginAttached(context);
  }

  public detachPlugin(): void {
    this.onPluginDetached();
    this.pluginContextValue = null;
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
