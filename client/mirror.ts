import { settingsRpc } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { type Mirror, mirrorSettings } from "../shared/mirror";

type Rpc = PluginClientContext["rpc"];
const contract = settingsRpc(mirrorSettings.id);
const SETTLE_MS = 2_000;
const RETRY_MS = 30_000;

/** What one sidebar shows. `tints` are from images only. */
export interface Seen extends Mirror {
  /** Project view key → the colour behind its letter, where it shows no image. */
  letters: Record<string, string>;
}

export const emptyMirror = (): Mirror => mirrorSettings.schema.parse({});

const pick = <T>(record: Record<string, T>, keep: (key: string) => boolean) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => keep(key)));

/**
 * `seen` over what was saved. A folded project shows neither its workspaces nor their agents, and
 * an icon may not have loaded: those stay as they were last seen. A letter stands in for an image
 * that this window does not have yet, or cannot get, so its colour never replaces a saved one.
 */
export function mergeMirror(saved: Mirror, seen: Seen): Mirror {
  const projects = new Set(seen.projects);
  const workspaces = pick({ ...saved.workspaces, ...seen.workspaces }, (key) => projects.has(key));
  const rows = new Set([...Object.values(workspaces).flat(), ...Object.keys(seen.agents)]);
  return {
    projects: seen.projects,
    folded: seen.folded,
    tints: pick({ ...seen.letters, ...saved.tints, ...seen.tints }, (key) => projects.has(key)),
    workspaces,
    agents: pick(
      { ...saved.agents, ...seen.agents },
      (key) => rows.has(key) && (seen.agents[key] ?? saved.agents[key]).length > 0,
    ),
  };
}

export async function readMirror(rpc: Rpc) {
  const saved = await rpc(contract.read, {});
  if (saved.status !== "ready") throw new Error(saved.error);
  return { revision: saved.revision, mirror: mirrorSettings.schema.parse(saved.values) };
}

/**
 * Saves what this client's sidebar shows, once it has settled. Only a change here is written, never
 * a difference with another client, so two open sidebars do not keep undoing each other.
 */
export function createPublisher(rpc: Rpc, settleMs = SETTLE_MS, retryMs = RETRY_MS) {
  let latest = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  function schedule(delay: number) {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void publish(), delay);
  }
  async function publish() {
    const sent = latest;
    try {
      const { revision, mirror } = await readMirror(rpc);
      const values = mergeMirror(mirror, JSON.parse(sent) as Seen);
      if (JSON.stringify(values) === JSON.stringify(mirror)) return;
      const result = await rpc(contract.write, { revision, values });
      if (result.status !== "saved") throw new Error("Not saved");
    } catch {
      // One already waiting has something newer to say.
      if (sent === latest) schedule(retryMs);
    }
  }
  return {
    show(seen: Seen) {
      const next = JSON.stringify(seen);
      if (seen.projects.length === 0 || next === latest) return;
      latest = next;
      schedule(settleMs);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
