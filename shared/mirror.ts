import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const Keys = z.record(z.string(), z.array(z.string())).default(() => ({}));

/**
 * What a desktop or web sidebar last showed, for phones to look the same. A phone cannot see
 * another client's order and folds, nor read the colours of an icon's image.
 */
export const mirrorSettings = defineSettings({
  id: "sidebar-mirror",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Project view keys, in Paseo's order. */
    projects: z.array(z.string()).default(() => []),
    /** The projects folded shut. */
    folded: z.array(z.string()).default(() => []),
    /** Project view key → its icon's main colour, as `rgb(r, g, b)`. */
    tints: z.record(z.string(), z.string()).default(() => ({})),
    /** Project view key → its workspaces' row keys, in order. */
    workspaces: Keys,
    /** Workspace row key → the agents listed under it by the Agent Tree plugin, in order. */
    agents: Keys,
  }),
});
export type Mirror = z.infer<typeof mirrorSettings.schema>;
