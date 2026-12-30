import type { Mirror } from "../shared/mirror";
import type { Recent } from "./store";

/** As much of a Paseo entity ref as grouping needs. */
interface Ref {
  hostId: string;
  id: string;
}

export interface Block<P extends Ref, W extends Ref> {
  /** The project's sidebar view key; empty for the workspaces with no project. */
  key: string;
  /** The project on each host that has it. Empty for the workspaces with no project. */
  projects: P[];
  workspaces: W[];
  /** When one of its agents was last used lately; 0 when none was. */
  used: number;
}

export const rowKey = ({ hostId, id }: Ref) => `${hostId}:${id}`;

/** `items` as `keys` has them; those it lacks go last, or with -1 first, in the order given. */
function inOrder<T>(
  items: T[],
  keys: readonly string[] = [],
  keyOf: (item: T) => string,
  unlisted = keys.length,
) {
  const place = new Map(keys.map((key, index) => [key, index]));
  const at = (item: T) => place.get(keyOf(item)) ?? unlisted;
  return [...items].sort((a, b) => at(a) - at(b));
}

/**
 * The projects split as the desktop sidebar splits them: used lately, and the rest. One checked
 * out on several hosts is one block. Both are in the desktop's order, then in the order given.
 */
export function splitProjects<P extends Ref, W extends Ref>(input: {
  projects: readonly P[];
  /** The workspaces of a project, or with null those of none. */
  workspacesOf: (project: P | null) => readonly W[];
  /** `serverId:projectId` → view key. */
  projectKeys: Readonly<Record<string, string>>;
  recent: Recent;
  suspended: Readonly<Record<string, number>>;
  /** The desktop's order, by view key and by row key. What it does not list keeps its place after. */
  order?: Pick<Mirror, "projects" | "workspaces">;
}) {
  const { projects, workspacesOf, projectKeys, recent, suspended, order } = input;
  const blocks = new Map<string, Block<P, W>>();
  for (const project of projects) {
    // One the hosts have not listed yet stands alone until they have.
    const key = projectKeys[rowKey(project)] ?? JSON.stringify([project.hostId, project.id]);
    const block = blocks.get(key) ?? { key, projects: [], workspaces: [], used: 0 };
    block.projects.push(project);
    block.workspaces.push(...workspacesOf(project));
    blocks.set(key, block);
  }
  const loose = workspacesOf(null);
  const all = inOrder([...blocks.values()], order?.projects, (block) => block.key);
  // A workspace started since goes first, as the newest does.
  for (const block of all)
    block.workspaces = inOrder(block.workspaces, order?.workspaces[block.key], rowKey, -1);
  if (loose.length) all.unshift({ key: "", projects: [], workspaces: [...loose], used: 0 });
  for (const block of all)
    block.used = Math.max(
      recent.projects[block.key] ?? 0,
      ...block.workspaces.map((workspace) => recent.workspaces[rowKey(workspace)] ?? 0),
    );
  const isRecent = ({ key, used }: Block<P, W>) => used > (suspended[key] ?? 0);
  return {
    recent: all.filter(isRecent),
    others: all.filter((block) => !isRecent(block)),
  };
}
