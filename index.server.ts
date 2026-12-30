import type { PluginServerContext } from "@getpaseo/plugin/server";
import { layoutSettings } from "./shared/layout";
import { mirrorSettings } from "./shared/mirror";
import { phoneChoice } from "./shared/phone";
import { suspendedSettings } from "./shared/suspended";

// The host only stores the layout; everything else runs in the client.
export default function contribute(server: PluginServerContext) {
  server.registerSettings(layoutSettings);
  server.registerSettings(phoneChoice);
  server.registerSettings(mirrorSettings);
  server.registerSettings(suspendedSettings);
  return () => {};
}
