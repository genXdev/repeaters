import { RegisterServiceWorker } from "../../../../shared/typescript/AppHelpers/ServiceWorkerHelper.js";
import { ApplicationConfiguration } from "./ApplicationConfiguration.js";
import { RepeaterApp } from "./app/RepeaterApp.js";
import { RepeaterMenu } from "./app/RepeaterMenu.js";
import { RepeaterMapView } from "./app/RepeaterMapView.js";
import { installRepeaterPinchZoomGuard } from "./shared/RepeaterPlatform.js";

installRepeaterPinchZoomGuard();
RegisterServiceWorker(ApplicationConfiguration);

export const UsedComponents = [RepeaterApp, RepeaterMenu, RepeaterMapView];
