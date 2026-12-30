import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** What the phone's sidebar remembers. Kept on the device, as the desktop keeps its own. */
export const phoneSettings = defineSettings({
  id: "phone-sidebar",
  scope: "device",
  version: 1,
  schema: z.object({
    othersFolded: z.boolean().default(false),
    /** Project view key → opened or folded by hand. Others follow the group they are in. */
    open: z.record(z.string(), z.boolean()).default(() => ({})),
    /** Project view key → how lately it had been used when it was suspended. */
    suspended: z.record(z.string(), z.number()).default(() => ({})),
  }),
});
