import { RegisterServiceWorker } from "../../../../shared/typescript/AppHelpers/ServiceWorkerHelper.js";
import { ApplicationConfiguration } from "./ApplicationConfiguration.js";
import { RepeaterApp } from "./RepeaterApp.js";
import { RepeaterMenu } from "./RepeaterMenu.js";
import { RepeaterMapView } from "./RepeaterMapView.js";
import { installRepeaterPinchZoomGuard } from "./RepeaterPlatform.js";

installRepeaterPinchZoomGuard();
RegisterServiceWorker(ApplicationConfiguration);

export const UsedComponents = [RepeaterApp, RepeaterMenu, RepeaterMapView];
