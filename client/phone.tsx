// The phone's sidebar. The native apps have no page to rearrange, as sidebar.ts does on desktop
// and web, so this draws the list itself, in the place Paseo gives plugins for one. It is drawn to
// look like the desktop's: what a phone cannot see for itself comes from mirror.ts.
import {
  type AgentRef,
  type PluginClientContext,
  type PluginSidebarViewProps,
  type ProjectRef,
  useAgent,
  useAgents,
  useHosts,
  useProject,
  useProjects,
  useSettings,
  useWorkspace,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ProjectIcon, ScrollView } from "@getpaseo/plugin/client/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { phoneSettings } from "../shared/phone";
import { ago } from "./ago";
import { blockTint } from "./color";
import { type Block, rowKey, splitProjects } from "./groups";
import { mostUrgent, type Status, statusColors, StatusMark, WaitingRing } from "./marks";
import { emptyMirror, readMirror } from "./mirror";
import type { Store } from "./store";

type Theme = PluginSidebarViewProps["theme"];
type PhoneBlock = Block<ProjectRef, WorkspaceRef>;

const DEFAULTS = phoneSettings.schema.parse({});
const NO_PROJECT = "none";
/** What tints a block whose icon's colour is not known. */
const NEUTRAL = "rgb(128, 128, 128)";
const MIRROR_MS = 15_000;
/** Comfortable to press with a thumb. */
const ROW = 44;
const LINE = 20;
/** Where icons and status marks sit, and the names after them. */
const SLOT = 20;
const GAP = 10;
/** From the edge of the list to a block, and from there to what is in it. */
const EDGE = 8;
const INSET = 8;

/** What every row draws from. */
interface Shown {
  view: PluginSidebarViewProps;
  waiting: Readonly<Record<string, number>>;
  /** A workspace's agents, oldest first. */
  agentsOf(workspace: WorkspaceRef): readonly AgentRef[];
  /** The ids of those listed under it on the desktop. */
  listed: Readonly<Record<string, readonly string[]>>;
}
const ShownContext = createContext<Shown | null>(null);
const useShown = () => useContext(ShownContext)!;

/** What the desktop's sidebar shows, read again now and then and whenever the app is reopened. */
function useMirror(rpc: PluginClientContext["rpc"]) {
  const [mirror, setMirror] = useState(emptyMirror);
  useEffect(() => {
    let stopped = false;
    const read = () =>
      void readMirror(rpc).then(
        ({ mirror: next }) => {
          if (stopped) return;
          setMirror((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
        },
        () => {}, // The host is away: what was read last stays.
      );
    read();
    const timer = setInterval(read, MIRROR_MS);
    const app = AppState.addEventListener("change", (state) => state === "active" && read());
    return () => {
      stopped = true;
      clearInterval(timer);
      app.remove();
    };
  }, []);
  return mirror;
}

export function createPhoneView(store: Store, rpc: PluginClientContext["rpc"]) {
  return function PhoneView(view: PluginSidebarViewProps) {
    const { theme } = view;
    const { recent, projectKeys, waiting, suspended } = useSyncExternalStore(
      store.subscribe,
      store.getSnapshot,
      store.getSnapshot,
    );
    const online = useHosts()
      .filter((host) => host.status === "online")
      .map((host) => host.serverId)
      .join("\n");
    // What was used lately is only looked up while this list is the one chosen.
    useEffect(() => {
      void store.setRecentView(true);
      return () => void store.setRecentView(false);
    }, []);
    useEffect(() => {
      void store.setHosts(online ? online.split("\n") : []);
    }, [online]);

    const settings = useSettings(phoneSettings);
    const saved = settings.status === "ready" ? settings.values : DEFAULTS;
    const change = (patch: Partial<typeof saved>) => {
      if (settings.status === "ready")
        void settings.save({ ...settings.values, ...patch }, settings.revision);
    };

    // The store shares these with the desktop. The device keeps its own for when the host is away.
    useEffect(() => void store.adoptSuspended(saved.suspended), [saved.suspended]);

    const mirror = useMirror(rpc);
    const projects = useProjects({ orderBy: "displayName" });
    const pinned = useWorkspaces({
      where: (one) => one.pinnedAt !== null && !one.archivingAt && !one.background,
      orderBy: ["pinnedAt", "desc"],
    });
    const byProject = useWorkspaces({
      where: (one) => one.pinnedAt === null && !one.archivingAt && !one.background,
      orderBy: ["createdAt", "desc"],
      groupBy: (one) => one.project?.key ?? NO_PROJECT,
    });
    const byStatus = useWorkspaces({ groupBy: (one) => one.indicator });
    const agents = useAgents({
      where: (one) => !one.background,
      orderBy: ["createdAt", "asc"],
      groupBy: (one) => one.workspace.key,
    });
    const statuses = useMemo(
      () =>
        new Map(byStatus.flatMap(({ key, items }) => items.map((one) => [one.key, key as Status]))),
      [byStatus],
    );
    const shown = useMemo<Shown>(() => {
      const byWorkspace = new Map(agents.map((group) => [group.key, group.items]));
      return {
        view,
        waiting,
        agentsOf: (workspace) => byWorkspace.get(workspace.key) ?? [],
        listed: mirror.agents,
      };
    }, [view, waiting, agents, mirror]);
    const split = useMemo(() => {
      const items = new Map(byProject.map((group) => [group.key, group.items]));
      return splitProjects({
        projects,
        workspacesOf: (project) => items.get(project?.key ?? NO_PROJECT) ?? [],
        projectKeys,
        recent: recent ?? { projects: {}, workspaces: {} },
        suspended,
        order: mirror,
      });
    }, [projects, byProject, projectKeys, recent, suspended, mirror]);
    // The desktop shows a project's buttons under the pointer; here, a long press does.
    const [held, setHeld] = useState<string | null>(null);

    const block = (one: PhoneBlock, lately: boolean) => {
      const unseen = !mirror.projects.includes(one.key);
      const open = saved.open[one.key] ?? (unseen ? lately : !mirror.folded.includes(one.key));
      return (
        <ProjectBlock
          key={one.key}
          block={one}
          open={open && one.workspaces.length > 0}
          tint={mirror.tints[one.key] ?? NEUTRAL}
          status={mostUrgent(one.workspaces.map((workspace) => statuses.get(workspace.key)))}
          held={held === one.key}
          onHold={() => setHeld(held === one.key ? null : one.key)}
          onToggle={() => change({ open: { ...saved.open, [one.key]: !open } })}
          onSuspend={
            lately
              ? () => {
                  setHeld(null);
                  void store.suspend(one.key, one.used);
                  change({ suspended: { ...saved.suspended, [one.key]: one.used } });
                }
              : undefined
          }
        />
      );
    };

    return (
      <ShownContext.Provider value={shown}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 16 }}
        >
          {pinned.length > 0 ? (
            <>
              <Heading theme={theme} title="Pinned" />
              {pinned.map((reference) => (
                <WorkspaceRow key={reference.key} reference={reference} />
              ))}
            </>
          ) : null}
          {/* Recent projects, under the desktop's name for them. */}
          <Heading
            theme={theme}
            title="Workspaces"
            open={!saved.recentFolded}
            onPress={() => change({ recentFolded: !saved.recentFolded })}
          />
          {saved.recentFolded ? null : split.recent.map((one) => block(one, true))}
          {/* Until the hosts have answered, nothing is known to be old: no heading, just the list. */}
          {recent && split.others.length > 0 ? (
            <OthersHeading
              theme={theme}
              open={!saved.othersFolded}
              onPress={() => change({ othersFolded: !saved.othersFolded })}
            />
          ) : null}
          {(recent ? saved.othersFolded : saved.recentFolded)
            ? null
            : split.others.map((one) => block(one, false))}
        </ScrollView>
      </ShownContext.Provider>
    );
  };
}

const sizes = ({ fontSize }: Theme) => {
  const base = fontSize?.base ?? 14;
  const line = Math.max(LINE, Math.round(base * 1.3));
  return { base, line, small: fontSize?.sm ?? 12, title: base * 1.035 };
};

function Heading(props: { theme: Theme; title: string; open?: boolean; onPress?: () => void }) {
  const { theme, title, open, onPress } = props;
  const color = theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "header"}
      accessibilityLabel={title}
      accessibilityState={onPress ? { expanded: open } : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: ROW,
        paddingHorizontal: INSET,
      }}
    >
      <Text style={{ color, fontSize: sizes(theme).small }}>{title}</Text>
      {onPress && !open ? <Icon name="ChevronRight" size={14} color={color} /> : null}
    </Pressable>
  );
}

/** As sidebar.ts draws a group's heading: capitals, the fold arrow, and a line to the edge. */
function OthersHeading(props: { theme: Theme; open: boolean; onPress: () => void }) {
  const { theme, open, onPress } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Others"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: ROW,
        marginTop: 8,
        paddingHorizontal: INSET + 1,
      }}
    >
      <Text
        style={{
          color: theme.colors.foreground,
          opacity: 0.85,
          fontSize: sizes(theme).small * 0.96,
          letterSpacing: 0.8,
        }}
      >
        OTHERS
      </Text>
      <Icon
        name={open ? "ChevronDown" : "ChevronRight"}
        size={12}
        color={theme.colors.foreground}
      />
      <View
        style={{ flex: 1, height: 1, marginLeft: 4, backgroundColor: "rgba(128, 128, 128, 0.3)" }}
      />
    </Pressable>
  );
}

interface RowProps {
  open: boolean;
  status: Status;
  /** Its buttons are on show. */
  held: boolean;
  onHold: () => void;
  onToggle: () => void;
  onSuspend?: () => void;
}

function ProjectBlock({ block, tint, ...row }: RowProps & { block: PhoneBlock; tint: string }) {
  const [first] = block.projects;
  const empty = block.workspaces.length === 0;
  return (
    <View
      style={
        row.open
          ? {
              marginTop: 2,
              marginBottom: 4,
              paddingBottom: 6,
              borderRadius: 8,
              backgroundColor: blockTint(first ? tint : NEUTRAL),
            }
          : undefined
      }
    >
      {first ? (
        <NamedProject reference={first} empty={empty} {...row} />
      ) : (
        <ProjectRow name="No project" icon={null} empty={empty} {...row} />
      )}
      {row.open
        ? block.workspaces.map((reference) => (
            <WorkspaceRow key={reference.key} reference={reference} />
          ))
        : null}
    </View>
  );
}

function NamedProject({ reference, ...row }: RowProps & { reference: ProjectRef; empty: boolean }) {
  const { view } = useShown();
  const project = useProject(reference);
  if (!project) return null;
  return (
    <ProjectRow
      {...row}
      name={project.displayName}
      // Paseo before 0.21 has no such component.
      icon={ProjectIcon ? <ProjectIcon project={reference} size={18} /> : null}
      onCreate={() => view.navigation.openProject(reference)}
    />
  );
}

function ProjectRow(
  props: RowProps & { name: string; icon: ReactNode; empty: boolean; onCreate?: () => void },
) {
  const { name, icon, empty, open, status, held, onHold, onToggle, onSuspend, onCreate } = props;
  const { theme } = useShown().view;
  const { colors } = theme;
  const actions = [
    ...(onSuspend
      ? [{ name: "suspend", label: "Suspend until there is new activity", run: onSuspend }]
      : []),
    ...(onCreate ? [{ name: "create", label: "New workspace", run: onCreate }] : []),
  ];
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={empty ? undefined : { expanded: open }}
        // A screen reader need not find the long press.
        accessibilityActions={actions.map((one) => ({ name: one.name, label: one.label }))}
        onAccessibilityAction={({ nativeEvent }) =>
          actions.find((one) => one.name === nativeEvent.actionName)?.run()
        }
        // With nothing to unfold, a press starts the first workspace.
        onPress={empty ? onCreate : onToggle}
        onLongPress={actions.length ? onHold : undefined}
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: GAP,
          minHeight: ROW,
          paddingLeft: INSET,
        }}
      >
        {icon ? (
          <View style={{ width: SLOT, alignItems: "center" }}>
            <View>
              {icon}
              {open || status === "done" ? null : <Badge status={status} theme={theme} />}
            </View>
          </View>
        ) : null}
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: colors.foreground, fontSize: sizes(theme).title }}
        >
          {name}
        </Text>
        {empty || held ? null : <Chevron open={open} color={colors.foregroundMuted} />}
      </Pressable>
      {held && onSuspend ? (
        <RowButton
          icon="Pause"
          label={`Suspend ${name} until there is new activity`}
          color={colors.foreground}
          onPress={onSuspend}
        />
      ) : null}
      {(held || empty) && onCreate ? (
        <RowButton
          icon="Plus"
          label={`New workspace in ${name}`}
          color={colors.foregroundMuted}
          onPress={onCreate}
        />
      ) : null}
      {held && !empty ? <Chevron open={open} color={colors.foregroundMuted} /> : null}
    </View>
  );
}

function Chevron({ open, color }: { open: boolean; color: string }) {
  return (
    <View style={{ width: 16, marginRight: 8, alignItems: "center" }}>
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={16} color={color} />
    </View>
  );
}

/** A folded project's status, on the corner of its icon. */
function Badge({ status, theme }: { status: Status; theme: Theme }) {
  return (
    <View
      style={{
        position: "absolute",
        right: -5,
        bottom: -5,
        width: 14,
        height: 14,
        borderRadius: 7,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: theme.colors.surface0,
      }}
    >
      <StatusMark status={status} theme={theme} />
    </View>
  );
}

function RowButton(props: { icon: string; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={{ width: 36, height: ROW, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name={props.icon} size={16} color={props.color} />
    </Pressable>
  );
}

function Slot({ height, children }: { height: number; children: ReactNode }) {
  return (
    <View style={{ width: SLOT, height, alignItems: "center", justifyContent: "center" }}>
      {children}
    </View>
  );
}

function WorkspaceRow({ reference }: { reference: WorkspaceRef }) {
  const { view, waiting, agentsOf, listed } = useShown();
  const workspace = useWorkspace(reference);
  if (!workspace) return null;
  const { theme, navigation } = view;
  const { colors } = theme;
  const { base, line, small } = sizes(theme);
  const active = view.active.workspace?.key === reference.key;
  const name = workspace.title ?? workspace.name;
  const key = rowKey(reference);
  const count = waiting[key] ?? 0;
  const busy = statusColors(theme).busy;
  const agents = agentsOf(reference);
  const ids = listed[key] ?? [];
  const lines = ids.flatMap((id) => agents.filter((agent) => agent.id === id));
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          workspace.indicatorLabel ? `${name}, ${workspace.indicatorLabel}` : name
        }
        accessibilityState={{ selected: active }}
        // With its other agents listed below, the row stands for the main one, the oldest.
        onPress={() =>
          lines.length && agents[0]
            ? navigation.openAgent(agents[0])
            : navigation.openWorkspace(reference)
        }
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: GAP,
          minHeight: lines.length ? 36 : 40,
          paddingLeft: INSET,
          paddingRight: 12,
        }}
      >
        <Slot height={line}>
          <StatusMark status={workspace.indicator} theme={theme} />
        </Slot>
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            color: colors.foreground,
            opacity: active ? 1 : 0.65,
            fontSize: base,
            lineHeight: line,
            fontWeight: active ? "600" : "400",
          }}
        >
          {name}
        </Text>
        {count > 0 ? (
          <View
            accessibilityLabel={`Waiting on ${count}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
          >
            <WaitingRing color={busy} />
            <Text style={{ color: busy, fontSize: small }}>{count}</Text>
          </View>
        ) : null}
        {workspace.statusEnteredAt ? (
          <Ago
            since={Date.parse(workspace.statusEnteredAt)}
            color={colors.foregroundMuted}
            size={small}
          />
        ) : null}
      </Pressable>
      {lines.map((agent) => (
        <AgentLine key={agent.key} reference={agent} siblings={ids} />
      ))}
    </View>
  );
}

/** Its own component, so that the clock only draws this text again. */
function Ago({ since, color, size }: { since: number; color: string; size: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // A status entered since the last tick is new, not from the future.
  return (
    <Text style={{ color, fontSize: size, opacity: 0.8 }}>{ago(since, Math.max(now, since))}</Text>
  );
}

function AgentLine({ reference, siblings }: { reference: AgentRef; siblings: readonly string[] }) {
  const { theme, navigation } = useShown().view;
  const agent = useAgent(reference);
  if (!agent) return null;
  const { base, line } = sizes(theme);
  const nested = agent.parentAgentId !== null && siblings.includes(agent.parentAgentId);
  let status: Status = "done";
  if (agent.requiresAttention && agent.attentionReason === "permission") status = "needs_input";
  else if (agent.status === "running" || agent.status === "initializing") status = "running";
  else if (agent.backgroundWork.count > 0) status = "waiting";
  else if (agent.status === "error") status = "failed";
  const title = agent.title?.trim() || "New agent";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open agent ${title}`}
      onPress={() => navigation.openAgent(reference)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        minHeight: 34,
        paddingLeft: INSET + SLOT + GAP + (nested ? 14 : 0),
        paddingRight: 12,
      }}
    >
      <View style={{ width: 14, alignItems: "center" }}>
        <StatusMark status={status} theme={theme} />
      </View>
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          color: theme.colors.foregroundMuted,
          fontSize: base,
          lineHeight: line,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
