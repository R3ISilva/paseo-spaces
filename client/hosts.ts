// What this plugin needs from a connected host's Paseo API. The app's client loader hands one
// out per host through getPaseoClient(serverId); tests pass small fakes of the same shape.
export interface HostProjectEntry {
  projectId: string;
  projectKey?: string | null;
  projectDisplayName: string;
  projectCustomName?: string | null;
  projectRootPath: string;
}
/** As much of an agent as says when and where it was used. */
export interface HostAgentEntry {
  agent: {
    workspaceId?: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    lastUserMessageAt: string | null;
  };
  project?: { projectKey: string };
}
/** A live listing: what the host sends after it, until released. */
export interface HostAgentUpdates {
  subscribe(observer: {
    snapshot(): void;
    update(message: { type: string; payload?: unknown }): void;
  }): () => void;
  release(): Promise<void>;
}
export interface HostApi {
  agents: {
    list(options: {
      filter: { includeArchived: boolean };
      sort: { key: "updated_at"; direction: "desc" }[];
      page: { limit: number; cursor?: string };
      subscribe?: {};
    }): Promise<{
      entries: readonly HostAgentEntry[];
      pageInfo: { hasMore: boolean; nextCursor?: string | null };
      subscription?: HostAgentUpdates;
    }>;
  };
  projects: { list(): Promise<{ projects: readonly HostProjectEntry[] }> };
  workspaces: {
    list(options: { page: { limit: number; cursor?: string } }): Promise<{
      entries: readonly { id: string; projectId: string; waitingOn?: number }[];
      pageInfo: { hasMore: boolean; nextCursor?: string | null };
    }>;
  };
}
export type HostLookup = (serverId: string) => HostApi;

export interface HostProject {
  viewKey: string;
  name: string;
  serverId: string;
  path: string;
}

/** Sidebar workspace rows are keyed `serverId:workspaceId`. */
export function parseWorkspaceKey(key: string): { serverId: string; workspaceId: string } | null {
  const colon = key.indexOf(":");
  if (colon <= 0 || colon === key.length - 1) return null;
  return { serverId: key.slice(0, colon), workspaceId: key.slice(colon + 1) };
}

/**
 * The sidebar's view key for each of a host's projects: the project key when no other project
 * on that host shares it, otherwise a [serverId, projectId] pair.
 */
export function viewKeys(serverId: string, projects: readonly HostProjectEntry[]) {
  const seen = new Map<string, number>();
  for (const { projectKey } of projects)
    if (projectKey) seen.set(projectKey, (seen.get(projectKey) ?? 0) + 1);
  return new Map(
    projects.map((p) => [
      p.projectId,
      p.projectKey && seen.get(p.projectKey) === 1
        ? p.projectKey
        : JSON.stringify([serverId, p.projectId]),
    ]),
  );
}

export async function listHostProjects(api: HostApi, serverId: string): Promise<HostProject[]> {
  const { projects } = await api.projects.list();
  const keys = viewKeys(serverId, projects);
  return projects.map((p) => ({
    viewKey: keys.get(p.projectId)!,
    name: p.projectCustomName || p.projectDisplayName,
    serverId,
    path: p.projectRootPath,
  }));
}

/**
 * Workspace id → its project's view key, for every workspace on the host, and project id → view
 * key for all its projects, those without a workspace included. Also how much the agents of each
 * workspace are waiting on, where that is anything.
 */
export async function listHostPlacements(api: HostApi, serverId: string) {
  const keys = viewKeys(serverId, (await api.projects.list()).projects);
  const placements = new Map<string, string>();
  const waiting = new Map<string, number>();
  const visited = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await api.workspaces.list({ page: { limit: 200, ...(cursor && { cursor }) } });
    for (const { id, projectId, waitingOn } of page.entries) {
      if (waitingOn) waiting.set(id, waitingOn);
      const key = keys.get(projectId);
      if (key) placements.set(id, key);
    }
    cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
    if (!cursor || visited.has(cursor)) return { placements, projects: keys, waiting };
    visited.add(cursor);
  }
}

/** When an agent was last started or written to. */
function usedAt({
  createdAt,
  lastUserMessageAt,
}: Pick<HostAgentEntry["agent"], "createdAt" | "lastUserMessageAt">) {
  return Math.max(Date.parse(createdAt), Date.parse(lastUserMessageAt ?? createdAt));
}

/**
 * Calls `onUse` with a workspace's sidebar row key and when its agent was last started or written
 * to, each time the host says one of its agents changed. Resolves to what ends it.
 */
export async function watchHostAgents(
  api: HostApi,
  serverId: string,
  onUse: (workspace: string, used: number) => void,
) {
  const { subscription } = await api.agents.list({
    filter: { includeArchived: true },
    sort: [{ key: "updated_at", direction: "desc" }],
    page: { limit: 1 },
    subscribe: {},
  });
  const unsubscribe = subscription?.subscribe({
    snapshot() {},
    update({ type, payload }) {
      if (type !== "agent_update") return;
      const { agent } = payload as Partial<HostAgentEntry>;
      if (agent?.workspaceId) onUse(`${serverId}:${agent.workspaceId}`, usedAt(agent));
    },
  });
  return () => {
    unsubscribe?.();
    void subscription?.release().catch(() => {});
  };
}

/** The agents running now, or started or written to since `since`, archived ones included. */
async function agentsSince(api: HostApi, since: number) {
  const found: HostAgentEntry[] = [];
  const visited = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const { entries, pageInfo } = await api.agents.list({
      filter: { includeArchived: true },
      sort: [{ key: "updated_at", direction: "desc" }],
      page: { limit: 200, ...(cursor && { cursor }) },
    });
    for (const entry of entries) {
      const { status, createdAt, lastUserMessageAt, updatedAt } = entry.agent;
      // Newest first, and no agent is used without being updated: the rest are all older.
      if (Date.parse(updatedAt) < since) return found;
      if (status === "running" || usedAt({ createdAt, lastUserMessageAt }) >= since)
        found.push(entry);
    }
    cursor = pageInfo.hasMore ? (pageInfo.nextCursor ?? undefined) : undefined;
    if (!cursor || visited.has(cursor)) return found;
    visited.add(cursor);
  }
}

/**
 * The projects (by sidebar view key) and workspaces (by sidebar row key) of a host that had an
 * agent since `since`, each with when one of its agents was last started or written to.
 */
export async function listHostRecent(api: HostApi, serverId: string, since: number) {
  const agents = await agentsSince(api, since);
  const { projects } = await api.projects.list();
  const keys = viewKeys(serverId, projects);
  const byProjectKey = new Map<string, string[]>();
  for (const { projectId, projectKey } of projects)
    if (projectKey)
      byProjectKey.set(projectKey, [...(byProjectKey.get(projectKey) ?? []), keys.get(projectId)!]);
  const found = { projects: new Map<string, number>(), workspaces: new Map<string, number>() };
  const latest = (map: Map<string, number>, key: string, used: number) =>
    map.set(key, Math.max(used, map.get(key) ?? 0));
  for (const { agent, project } of agents) {
    const used = usedAt(agent);
    if (agent.workspaceId) latest(found.workspaces, `${serverId}:${agent.workspaceId}`, used);
    // The daemon names an agent's project by its id here, despite the field being `projectKey`.
    const named = project?.projectKey ?? "";
    const view = keys.get(named);
    for (const one of view ? [view] : (byProjectKey.get(named) ?? []))
      latest(found.projects, one, used);
  }
  return found;
}
