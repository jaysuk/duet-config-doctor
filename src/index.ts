/**
 * Config Doctor - entry point. Registers the page (Plugins, Config Doctor) and a small summary widget,
 * wires in the shared runtime (self-update hub + error capture) and tears it all down on unload.
 * Loading the plugin makes no machine request.
 */
import { registerEmbeddableComponent, registerPluginMessages, registerRoute, unregisterEmbeddableComponent, unregisterRoute } from "@/plugins";
import Events from "@/utils/events";
import { clearAnnouncedUpdate, installErrorCapture } from "dwc-plugin-runtime";

import ConfigDoctorPage from "./components/ConfigDoctorPage.vue";
import ConfigDoctorWidget from "./components/ConfigDoctorWidget.vue";
import { EMBEDDABLE_ID, PLUGIN_ID, PLUGIN_MANIFEST_ID, ROUTE_PATH } from "./model/constants";
import { runUpdateCheck } from "./model/updateCheck";
import en from "./i18n/en.json";

registerPluginMessages(PLUGIN_ID, { en });

registerRoute(ConfigDoctorPage, {
	Plugins: {
		ConfigDoctor: {
			icon: "mdi-stethoscope",
			caption: "plugins.configDoctor.menuCaption",
			path: ROUTE_PATH,
		},
	},
});

registerEmbeddableComponent({
	id: EMBEDDABLE_ID,
	pluginId: PLUGIN_MANIFEST_ID,
	caption: "plugins.configDoctor.widget.title",
	icon: "mdi-stethoscope",
	component: ConfigDoctorWidget,
	defaultSize: { w: 4, h: 5 },
	machineMode: "any",
});

const uninstallErrorCapture = installErrorCapture();

setTimeout(() => { void runUpdateCheck({ notify: true }); }, 4000);

function onPluginUnloaded(id: string): void {
	if (id === PLUGIN_MANIFEST_ID) {
		unregisterRoute(ROUTE_PATH);
		unregisterEmbeddableComponent(EMBEDDABLE_ID);
		clearAnnouncedUpdate(PLUGIN_MANIFEST_ID);
		uninstallErrorCapture();
		Events.off("dwcPluginUnloaded", onPluginUnloaded);
	}
}
Events.on("dwcPluginUnloaded", onPluginUnloaded);
