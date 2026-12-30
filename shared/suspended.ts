import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Suspended projects: view key → how lately each had been used when it was suspended. */
const Suspended = z.record(z.string(), z.number());
export type Suspended = Readonly<z.infer<typeof Suspended>>;

/** Shared by every client, so a project suspended on one is suspended on all. */
export const suspendedSettings = defineSettings({
  id: "suspended",
  scope: "host",
  version: 1,
  schema: z.object({ projects: Suspended.default(() => ({})) }),
});

/** Both together. A mark only ever moves later, so the later one is always the newer. */
export function mergeSuspended(a: Suspended, b: Suspended): Suspended {
  const all = { ...a };
  for (const [key, used] of Object.entries(b)) all[key] = Math.max(used, all[key] ?? 0);
  return all;
}

/** Whether `a` says all that `b` does. */
export const covers = (a: Suspended, b: Suspended) =>
  Object.entries(b).every(([key, used]) => (a[key] ?? -1) >= used);
