import { settingsRpc } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  addSpace,
  assign,
  defaultLayout,
  hasSpace,
  type Layout,
  LayoutError,
  LayoutSchema,
  layoutSettings,
  moveSpace,
  removeSpace,
  renameSpace,
  spaceFor,
  stepFrom,
} from "../shared/layout";
import { covers, mergeSuspended, type Suspended, suspendedSettings } from "../shared/suspended";
import {
  type HostLookup,
  listHostPlacements,
  listHostRecent,
  viewKeys,
  watchHostAgents,
} from "./hosts";

/** The ungrouped top (recent) and collapsible Others section of the Recent view. Space ids are `s1`, `s2`…, so these never clash. */
export const RECENT = "recent";
export const OTHERS = "others";
export const RECENT_DAYS = 2;
const RECENT_MS = RECENT_DAYS * 24 * 60 * 60 * 1000;

export interface Recent {
  /** Project view key → when one of its agents was last started or written to. */
  projects: Readonly<Record<string, number>>;
  /** The same by `serverId:workspaceId`, for the workspaces with no project. */
  workspaces: Readonly<Record<string, number>>;
}

export interface Snapshot {
  status: "loading" | "ready" | "error";
  /** The last load or save problem, for the switcher to show; null when all is well. */
  error: string | null;
  saving: boolean;
  layout: Layout;
  /** This client's current Space: the one last used, which new projects join. */
  current: string;
  /** The Spaces, or Recent view groups, folded shut in this client's sidebar. */
  collapsed: readonly string[];
  /** `serverId:workspaceId` → project view key, for workspaces on tracked hosts. */
  placements: Readonly<Record<string, string>>;
  /** `serverId:projectId` → project view key, for projects on tracked hosts. */
  projectKeys: Readonly<Record<string, string>>;
  /** `serverId:workspaceId` → how much its agents are waiting on, where that is anything. */
  waiting: Readonly<Record<string, number>>;
  /** View keys of the projects with no workspace on any tracked host. */
  empty: readonly string[];
  /** This client shows Recent and Others in place of the Spaces. */
  recentView: boolean;
  /** What had an agent lately; null until the Recent view has been loaded. */
  recent: Recent | null;
  /**
   * Suspended projects: view key → how lately each had been used when it was suspended. Anything
   * later than that brings it back to Recent.
   */
  suspended: Readonly<Record<string, number>>;
}

/** Where the current Space is remembered between sessions, if anywhere. */
export interface Memory {
  read(): string | null;
  write(id: string): void;
}

export interface StoreOptions {
  rpc: PluginClientContext["rpc"];
  lookup?: HostLookup;
  memory?: Memory;
  /** Where the folded Spaces are remembered, as a JSON list of ids. */
  folds?: Memory;
  /** Where it is remembered that this client shows the Recent view. */
  view?: Memory;
  /** Where the suspended projects are remembered, as a JSON object. */
  suspends?: Memory;
  now?: () => number;
  /**
   * Whether this client may put new projects in its current Space right now. Leave it out on
   * clients that never should; the client the person is using should answer true.
   */
  placeNew?: () => boolean;
  /**
   * Waits between attempts at loading Spaces before a failure shows. A host reached through
   * another host can take a while to reconnect, so this is about 45 seconds in all.
   */
  retryDelays?: readonly number[];
}

const RETRY_DELAYS = [1_000, 2_000, 4_000, 8_000, 15_000, 15_000];

export type Store = ReturnType<typeof createStore>;

/** A project that turned up on a host after this client first listed it. */
interface Arrival {
  serverId: string;
  projectId: string;
  viewKey: string;
}

function readSuspends(memory: Memory | undefined): Record<string, number> {
  try {
    const marks: unknown = JSON.parse(memory?.read() ?? "{}");
    if (!marks || typeof marks !== "object") return {};
    return Object.fromEntries(Object.entries(marks).filter(([, at]) => typeof at === "number"));
  } catch {
    return {};
  }
}

export function createStore({
  rpc,
  lookup,
  memory,
  folds,
  placeNew,
  view,
  suspends,
  now = Date.now,
  retryDelays = RETRY_DELAYS,
}: StoreOptions) {
  const contract = settingsRpc(layoutSettings.id);
  const listeners = new Set<() => void>();
  const hosts = new Set<string>();
  // For new projects: the hosts online now, the projects each host had when this client first
  // listed it (by project id, which never changes), every view key listed so far, and the
  // sidebar keys that already prompted a listing.
  let online: string[] = [];
  const known = new Map<string, Set<string>>();
  const listed = new Set<string>();
  const asked = new Set<string>();
  let placing: Promise<void> | null = null;
  let placeAgain = false;
  let writes: Promise<unknown> = Promise.resolve();
  let revision: string | null = null;
  let loading: Promise<string | null> | null = null;
  let connecting = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let snapshot: Snapshot = {
    status: "loading",
    error: null,
    saving: false,
    layout: defaultLayout(),
    current: memory?.read() ?? "s1",
    placements: {},
    projectKeys: {},
    waiting: {},
    empty: [],
    collapsed: readFolds(folds),
    // On until switched off, where the choice can be remembered.
    recentView: view !== undefined && view.read() !== "off",
    recent: null,
    suspended: readSuspends(suspends),
  };

  function set(patch: Partial<Snapshot>) {
    if (stopped) return;
    const next = { ...snapshot, ...patch };
    // Only a loaded layout can say a remembered Space is gone.
    if (next.status === "ready" && !hasSpace(next.layout, next.current))
      next.current = next.layout.spaces[0].id;
    snapshot = next;
    for (const listener of listeners) listener();
  }

  /** Read the layout once. A read already under way is shared. Resolves to why it failed. */
  function read() {
    loading ??= (async () => {
      try {
        const result = await rpc(contract.read, {});
        if (result.status !== "ready") throw new Error(result.error);
        revision = result.revision;
        set({ status: "ready", error: null, layout: LayoutSchema.parse(result.values) });
        return null;
      } catch (error) {
        return message(error, "Spaces could not be loaded.");
      }
    })().finally(() => {
      loading = null;
    });
    return loading;
  }

  /** Reload, and say why if it fails. */
  async function reload() {
    const problem = await read();
    if (problem) set({ status: snapshot.status === "ready" ? "ready" : "error", error: problem });
  }

  /** Reload in the background. A failure changes nothing: the last layout stays, unremarked. */
  async function refresh() {
    if (!connecting) await read();
  }

  /**
   * Load Spaces, trying again quickly while the host connection comes up, and say it failed
   * only once every attempt has.
   */
  function connect() {
    if (stopped || connecting) return;
    connecting = true;
    if (snapshot.status !== "ready") set({ status: "loading", error: null });
    let attempt = 0;
    const tryOnce = async () => {
      retryTimer = null;
      const problem = await read();
      if (stopped) return;
      if (problem && attempt < retryDelays.length) {
        retryTimer = setTimeout(() => void tryOnce(), retryDelays[attempt++]);
        return;
      }
      connecting = false;
      if (problem && snapshot.status !== "ready") set({ status: "error", error: problem });
    };
    void tryOnce();
  }

  /** Writes go one at a time, so a write made in the background never races the person's. */
  function serial(task: () => Promise<boolean>) {
    const run = writes.then(task, task);
    writes = run.catch(() => {});
    return run;
  }

  /** A change the person asked for: it shows while saving, and says why if it fails. */
  function save(change: (layout: Layout) => Layout): Promise<boolean> {
    if (snapshot.status !== "ready" || snapshot.saving) return Promise.resolve(false);
    set({ saving: true, error: null });
    return serial(async () => {
      let values: Layout;
      try {
        values = change(snapshot.layout);
      } catch (error) {
        set({ saving: false, error: message(error, "That change could not be made.") });
        return false;
      }
      try {
        const result = await rpc(contract.write, { revision: revision ?? "", values });
        if (result.status === "saved") {
          revision = result.revision;
          set({ saving: false, layout: LayoutSchema.parse(result.values) });
          return true;
        }
        // Reload first: a successful reload clears errors, and this one should stay visible.
        if (result.status === "conflict") await read();
        set({ saving: false, error: conflictMessage(result) });
        return false;
      } catch (error) {
        set({ saving: false, error: message(error, "Spaces could not be saved.") });
        return false;
      }
    });
  }

  /**
   * A change made on the person's behalf: nothing shows while it saves or if it fails. A lost
   * race reloads and works the change out again on the newer layout, once.
   */
  function saveQuietly(change: (layout: Layout) => Layout): Promise<boolean> {
    return serial(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (snapshot.status !== "ready" || revision === null) return false;
        try {
          const values = change(snapshot.layout);
          if (values === snapshot.layout) return true;
          const result = await rpc(contract.write, { revision, values });
          if (result.status === "saved") {
            revision = result.revision;
            set({ layout: LayoutSchema.parse(result.values) });
            return true;
          }
          if (result.status !== "conflict") return false;
        } catch {
          return false;
        }
        await read();
      }
      return false;
    });
  }

  // Each tracked host's placements load on their own. A host that cannot be reached keeps
  // what it had and reports nothing: its pinned rows simply stay visible.
  const projectsOn = new Map<string, ReadonlyMap<string, string>>();
  async function loadPlacements(serverIds: Iterable<string>) {
    if (!lookup) return;
    await Promise.all(
      [...serverIds].map(async (serverId) => {
        let found: Awaited<ReturnType<typeof listHostPlacements>>;
        try {
          found = await listHostPlacements(lookup(serverId), serverId);
        } catch {
          return;
        }
        const next: Record<string, string> = {};
        for (const [key, view] of Object.entries(snapshot.placements))
          if (!key.startsWith(`${serverId}:`)) next[key] = view;
        for (const [workspaceId, view] of found.placements)
          next[`${serverId}:${workspaceId}`] = view;
        const waiting: Record<string, number> = {};
        for (const [key, count] of Object.entries(snapshot.waiting))
          if (!key.startsWith(`${serverId}:`)) waiting[key] = count;
        for (const [workspaceId, count] of found.waiting)
          waiting[`${serverId}:${workspaceId}`] = count;
        projectsOn.set(serverId, found.projects);
        const used = new Set(Object.values(next));
        const projectKeys: Record<string, string> = {};
        for (const [host, keys] of projectsOn)
          for (const [projectId, view] of keys) projectKeys[`${host}:${projectId}`] = view;
        const all = new Set(Object.values(projectKeys));
        set({
          placements: next,
          projectKeys,
          waiting,
          empty: [...all].filter((key) => !used.has(key)),
        });
      }),
    );
  }

  // What each host had lately. A host that cannot be reached keeps what it had.
  const lately = new Map<string, Awaited<ReturnType<typeof listHostRecent>>>();
  /** The latest use of each key across the hosts, in a stable order for comparing. */
  function newest(maps: ReadonlyMap<string, number>[]) {
    const all = new Map<string, number>();
    for (const map of maps)
      for (const [key, used] of map) all.set(key, Math.max(used, all.get(key) ?? 0));
    return Object.fromEntries([...all].sort(([a], [b]) => a.localeCompare(b)));
  }
  // Listings of one host can overlap: an older one that ends last must not undo a newer one.
  let listings = 0;
  const listedAt = new Map<string, number>();
  async function loadHostRecent(serverId: string) {
    if (!lookup) return;
    const listing = ++listings;
    try {
      const found = await listHostRecent(lookup(serverId), serverId, now() - RECENT_MS);
      if (!online.includes(serverId) || listing < (listedAt.get(serverId) ?? 0)) return;
      listedAt.set(serverId, listing);
      lately.set(serverId, found);
    } catch {
      /* Tried again at the next refresh. */
    }
  }
  async function loadRecent() {
    if (!lookup || !snapshot.recentView || online.length === 0) return;
    watchAgents();
    await Promise.all(
      online.map(async (serverId) => {
        await loadHostRecent(serverId);
        // The first time, wait for every host, so projects do not jump about as they answer.
        if (snapshot.recent) showRecent();
      }),
    );
    showRecent();
  }
  function showRecent() {
    if (lately.size === 0) return;
    const all = [...lately.values()];
    const recent: Recent = {
      projects: newest(all.map((host) => host.projects)),
      workspaces: newest(all.map((host) => host.workspaces)),
    };
    if (JSON.stringify(recent) !== JSON.stringify(snapshot.recent)) set({ recent });
  }

  // Hosts say when an agent changes, so a project moves to Recent as soon as it is used. The
  // regular refresh covers a host that cannot be watched, and is when watching is tried again.
  const watches = new Map<string, { end(): void }>();
  function watchAgents() {
    if (!lookup || stopped) return;
    for (const serverId of online) {
      if (watches.has(serverId)) continue;
      let ended = false;
      let busy = false;
      let missed: (() => Promise<void>) | null = null;
      let release = () => {};
      const watch = {
        end() {
          ended = true;
          if (watches.get(serverId) === watch) watches.delete(serverId);
          release();
        },
      };
      watches.set(serverId, watch);
      const onUse = async (workspace: string, used: number): Promise<void> => {
        // A working agent changes all the time: only a use not known yet is worth a listing.
        const isNew = () => used > (lately.get(serverId)?.workspaces.get(workspace) ?? 0);
        if (ended || used < now() - RECENT_MS || !isNew()) return;
        if (busy) {
          missed = () => onUse(workspace, used);
          return;
        }
        busy = true;
        await loadHostRecent(serverId);
        busy = false;
        if (!ended && snapshot.recent) showRecent();
        // One reported during that listing may have come too late for it.
        const again = missed;
        missed = null;
        void again?.();
      };
      void (async () => {
        try {
          release = await watchHostAgents(lookup(serverId), serverId, (workspace, used) => {
            void onUse(workspace, used);
          });
          if (ended) release();
        } catch {
          watch.end();
        }
      })();
    }
  }
  function endWatches(keep: readonly string[] = []) {
    for (const [serverId, watch] of [...watches]) if (!keep.includes(serverId)) watch.end();
  }

  // The first time a host is listed, its projects are taken as they are. A project that turns
  // up on it later is new.
  async function arrivals(serverId: string): Promise<Arrival[]> {
    if (!lookup) return [];
    let projects;
    try {
      ({ projects } = await lookup(serverId).projects.list());
    } catch {
      return [];
    }
    const keys = viewKeys(serverId, projects);
    for (const key of keys.values()) listed.add(key);
    const before = known.get(serverId);
    if (!before) {
      known.set(serverId, new Set(projects.map((p) => p.projectId)));
      return [];
    }
    return projects
      .filter((p) => !before.has(p.projectId))
      .map((p) => ({ serverId, projectId: p.projectId, viewKey: keys.get(p.projectId)! }));
  }

  // New projects join the current Space, unless they already have one.
  async function placeArrivals() {
    const found = (await Promise.all(online.map(arrivals))).flat();
    // Until this is the client the person is using, new projects wait for one that is.
    if (found.length === 0 || !placeNew?.()) return;
    const ok = await saveQuietly((layout) => {
      let next = layout;
      for (const { viewKey } of found)
        if (next.assignments[viewKey] === undefined) next = assign(next, viewKey, snapshot.current);
      return next;
    });
    if (ok) for (const { serverId, projectId } of found) known.get(serverId)?.add(projectId);
  }

  /** List the hosts for new projects. Asking during a listing runs one more after it. */
  function place() {
    if (!placeNew || stopped) return Promise.resolve();
    if (placing) {
      placeAgain = true;
      return placing;
    }
    placing = (async () => {
      do {
        placeAgain = false;
        await placeArrivals();
      } while (placeAgain && !stopped);
    })().finally(() => {
      placing = null;
    });
    return placing;
  }

  function setFolds(collapsed: readonly string[]) {
    folds?.write(JSON.stringify(collapsed));
    set({ collapsed });
  }

  /** Add these to the suspended projects of this client. */
  function addSuspended(marks: Suspended) {
    if (covers(snapshot.suspended, marks)) return;
    const suspended = mergeSuspended(snapshot.suspended, marks);
    suspends?.write(JSON.stringify(suspended));
    set({ suspended });
  }

  /**
   * Take in what other clients suspended, and tell them what this one did. A failure says nothing:
   * this client keeps its own, and the next refresh tries again.
   */
  async function shareSuspended() {
    const shared = settingsRpc(suspendedSettings.id);
    try {
      // Another client may save in between: then read what it saved and add to that.
      for (let attempt = 0; attempt < 3 && !stopped; attempt++) {
        const found = await rpc(shared.read, {});
        if (found.status !== "ready") return;
        const { projects } = suspendedSettings.schema.parse(found.values);
        addSuspended(projects);
        if (covers(projects, snapshot.suspended)) return;
        const values = { projects: snapshot.suspended };
        const result = await rpc(shared.write, { revision: found.revision, values });
        if (result.status !== "conflict") return;
      }
    } catch {
      /* The host is away. */
    }
  }

  const unfold = (id: string) => {
    if (snapshot.collapsed.includes(id)) setFolds(snapshot.collapsed.filter((one) => one !== id));
  };

  /** Make this the current Space, unfolding it. */
  function select(id: string) {
    if (!hasSpace(snapshot.layout, id)) return;
    unfold(id);
    if (id === snapshot.current) return;
    memory?.write(id);
    set({ current: id });
  }

  /** Look these hosts' workspaces up from now on; new hosts load straight away. */
  function track(serverIds: Iterable<string>) {
    const added = [...serverIds].filter((id) => !hosts.has(id));
    for (const id of added) hosts.add(id);
    return added.length ? loadPlacements(added) : Promise.resolve();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reload,
    /** Try loading Spaces again, quickly at first, as when they first load. */
    retry: connect,
    /** The app is in use again: catch up now, or start loading again if Spaces never loaded. */
    resume() {
      if (snapshot.status === "ready") void refresh();
      else connect();
      void loadRecent();
      void shareSuspended();
    },
    select,
    /** Fold this Space shut, or open it and make it current. */
    toggle(id: string) {
      if (snapshot.collapsed.includes(id)) select(id);
      else if (hasSpace(snapshot.layout, id)) setFolds([...snapshot.collapsed, id]);
    },
    unfold,
    /**
     * Put a project in Others until it is used again. `used` is how lately it had been used, as
     * the sidebar shows it.
     */
    async suspend(key: string, used: number) {
      addSuspended({ [key]: used });
      // A message sent since the last refresh is not a reason to come back.
      await loadRecent();
      const latest = snapshot.recent?.projects[key] ?? 0;
      if (latest > used) addSuspended({ [key]: latest });
      await shareSuspended();
    },
    /** Suspend these too, as this device remembers them, and share them. */
    adoptSuspended(marks: Suspended) {
      if (covers(snapshot.suspended, marks)) return Promise.resolve();
      addSuspended(marks);
      return shareSuspended();
    },
    shareSuspended,
    /** Fold the Others group of the Recent view shut, or open it. */
    toggleGroup(id: typeof OTHERS) {
      if (snapshot.collapsed.includes(id)) unfold(id);
      else setFolds([...snapshot.collapsed, id]);
    },
    /** Show Recent and Others in this client's sidebar, or go back to the Spaces. */
    setRecentView(on: boolean) {
      view?.write(on ? "on" : "off");
      set({ recentView: on });
      if (!on) endWatches();
      return loadRecent();
    },
    step(delta: number) {
      select(stepFrom(snapshot.layout, snapshot.current, delta));
    },
    async create() {
      let created = "";
      const ok = await save((layout) => {
        const result = addSpace(layout);
        created = result.id;
        return result.layout;
      });
      if (ok) select(created);
      return ok;
    },
    rename: (id: string, name: string) => save((layout) => renameSpace(layout, id, name)),
    async remove(id: string) {
      let target = "";
      const ok = await save((layout) => {
        const result = removeSpace(layout, id);
        target = result.target;
        return result.layout;
      });
      if (ok && snapshot.current === id) select(target);
      return ok;
    },
    /** Move a Space `delta` places along the list. Its projects stay in it. */
    move: (id: string, delta: number) => save((layout) => moveSpace(layout, id, delta)),
    assign: (viewKey: string, spaceId: string) =>
      save((layout) => assign(layout, viewKey, spaceId)),
    track,
    /**
     * Show the Space this workspace's project is in, and say which project that is. An unknown
     * workspace changes nothing. A project no listing has seen was only just created, so it is
     * left to be placed, which puts it in the current Space.
     */
    async reveal(serverId: string, workspaceId: string): Promise<string | null> {
      const key = `${serverId}:${workspaceId}`;
      if (snapshot.placements[key] === undefined) {
        hosts.add(serverId);
        await loadPlacements([serverId]);
      }
      const project = snapshot.placements[key];
      if (project === undefined || snapshot.status !== "ready") return null;
      if (snapshot.layout.assignments[project] !== undefined || listed.has(project))
        select(spaceFor(snapshot.layout, project));
      if (snapshot.recentView) {
        const used = snapshot.recent?.projects[project];
        const lately = used !== undefined && used > (snapshot.suspended[project] ?? 0);
        if (!lately) unfold(OTHERS);
      }
      return project;
    },
    /** The hosts online now. One not listed before is listed straight away. */
    setHosts(serverIds: Iterable<string>) {
      const next = [...new Set(serverIds)];
      const added = next.some((id) => !online.includes(id));
      for (const id of lately.keys()) if (!next.includes(id)) lately.delete(id);
      online = next;
      endWatches(next);
      const recent = added ? loadRecent() : Promise.resolve();
      const placed = online.some((id) => !known.has(id)) ? place() : Promise.resolve();
      return Promise.all([recent, placed, track(next)]).then(() => {});
    },
    /** List the hosts for new projects now, say when this window gets focus back. */
    placeNow: place,
    /**
     * The sidebar shows these project view keys. One with no Space that no listing has
     * returned yet may be a project just created, so the hosts are listed again now.
     */
    notice(keys: Iterable<string>) {
      if (!placeNew || snapshot.status !== "ready") return Promise.resolve();
      let fresh = false;
      for (const key of keys) {
        if (snapshot.layout.assignments[key] !== undefined || listed.has(key) || asked.has(key))
          continue;
        asked.add(key);
        fresh = true;
      }
      return fresh ? place() : Promise.resolve();
    },
    /** Load now and refresh every `intervalMs`, so changes from other clients arrive. */
    start(intervalMs = 15_000) {
      if (snapshot.status === "ready") void refresh();
      else connect();
      void shareSuspended();
      const timer = setInterval(() => {
        void refresh();
        void shareSuspended();
        void loadPlacements(hosts);
        void place();
        void loadRecent();
      }, intervalMs);
      return () => {
        clearInterval(timer);
        if (retryTimer) clearTimeout(retryTimer);
        stopped = true;
        endWatches();
        listeners.clear();
      };
    },
  };
}

function readFolds(folds: Memory | undefined): string[] {
  try {
    const value: unknown = JSON.parse(folds?.read() ?? "[]");
    return Array.isArray(value)
      ? value.filter((id) => typeof id === "string" && id !== RECENT)
      : [];
  } catch {
    return [];
  }
}

function message(error: unknown, fallback: string) {
  if (error instanceof LayoutError) return error.message;
  return error instanceof Error && error.message ? error.message : fallback;
}

function conflictMessage(result: { status: string; error?: string }) {
  return result.status === "conflict"
    ? "Spaces changed somewhere else. They have been reloaded; try again."
    : (result.error ?? "Spaces could not be saved.");
}
