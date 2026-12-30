// The phone's sidebar. The native apps have no page to rearrange, as sidebar.ts does on desktop
// and web, so this draws the list itself, in the place Paseo gives plugins for one.
import {
  type PluginSidebarViewProps,
  type ProjectRef,
  useHosts,
  useProject,
  useProjects,
  useSettings,
  useWorkspace,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ProjectIcon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useMemo, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { phoneSettings } from "../shared/phone";
import { type Block, splitProjects } from "./groups";
import type { Store } from "./store";

type Theme = PluginSidebarViewProps["theme"];
type PhoneBlock = Block<ProjectRef, WorkspaceRef>;

const DEFAULTS = phoneSettings.schema.parse({});
const NO_PROJECT = "none";
/** Comfortable to press with a thumb. */
const ROW = 44;

export function createPhoneView(store: Store) {
  return function PhoneView(view: PluginSidebarViewProps) {
    const { theme } = view;
    const { recent, projectKeys } = useSyncExternalStore(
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
    const split = useMemo(() => {
      const items = new Map(byProject.map((group) => [group.key, group.items]));
      return splitProjects({
        projects,
        workspacesOf: (project) => items.get(project?.key ?? NO_PROJECT) ?? [],
        projectKeys,
        recent: recent ?? { projects: {}, workspaces: {} },
        suspended: saved.suspended,
      });
    }, [projects, byProject, projectKeys, recent, saved.suspended]);

    const block = (one: PhoneBlock, lately: boolean) => {
      const open = saved.open[one.key] ?? lately;
      return (
        <ProjectBlock
          key={one.key}
          block={one}
          view={view}
          open={open}
          onToggle={() => change({ open: { ...saved.open, [one.key]: !open } })}
          onSuspend={
            lately
              ? () => change({ suspended: { ...saved.suspended, [one.key]: one.used } })
              : undefined
          }
        />
      );
    };

    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }}>
        {pinned.length > 0 ? (
          <>
            <Heading theme={theme} title="Pinned" />
            {pinned.map((reference) => (
              <WorkspaceRow key={reference.key} reference={reference} view={view} />
            ))}
          </>
        ) : null}
        {recent && split.recent.length > 0 ? (
          <Heading
            theme={theme}
            title="Recent"
            open={!saved.recentFolded}
            onPress={() => change({ recentFolded: !saved.recentFolded })}
          />
        ) : null}
        {recent && saved.recentFolded ? null : split.recent.map((one) => block(one, true))}
        {/* Until the hosts have answered, nothing is known to be old: no heading, just the list. */}
        {recent && split.others.length > 0 ? (
          <Heading
            theme={theme}
            title="Others"
            open={!saved.othersFolded}
            onPress={() => change({ othersFolded: !saved.othersFolded })}
          />
        ) : null}
        {recent && saved.othersFolded ? null : split.others.map((one) => block(one, false))}
      </ScrollView>
    );
  };
}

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
        minHeight: onPress ? ROW : 32,
        paddingHorizontal: 16,
      }}
    >
      <Text style={{ color, fontSize: theme.fontSize?.sm ?? 13 }}>{title}</Text>
      {onPress ? (
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={color} />
      ) : null}
    </Pressable>
  );
}

function ProjectBlock(props: {
  block: PhoneBlock;
  view: PluginSidebarViewProps;
  open: boolean;
  onToggle: () => void;
  onSuspend?: () => void;
}) {
  const { block, view, open, onToggle, onSuspend } = props;
  const [first] = block.projects;
  const rows = open
    ? block.workspaces.map((reference) => (
        <WorkspaceRow key={reference.key} reference={reference} view={view} inset />
      ))
    : null;
  const row = { view, open, onToggle, onSuspend, foldable: block.workspaces.length > 0 };
  return (
    <View>
      {first ? (
        <NamedProject reference={first} {...row} />
      ) : (
        <ProjectRow name="No project" icon={null} {...row} />
      )}
      {rows}
    </View>
  );
}

interface RowProps {
  view: PluginSidebarViewProps;
  open: boolean;
  foldable: boolean;
  onToggle: () => void;
  onSuspend?: () => void;
}

function NamedProject({ reference, ...row }: RowProps & { reference: ProjectRef }) {
  const project = useProject(reference);
  if (!project) return null;
  return (
    <ProjectRow
      {...row}
      name={project.displayName}
      // Paseo before 0.21 has no such component.
      icon={ProjectIcon ? <ProjectIcon project={reference} size={20} /> : null}
      onCreate={() => row.view.navigation.openProject(reference)}
    />
  );
}

function ProjectRow(props: RowProps & { name: string; icon: ReactNode; onCreate?: () => void }) {
  const { name, icon, view, open, foldable, onToggle, onSuspend, onCreate } = props;
  const { colors, fontSize } = view.theme;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={foldable ? { expanded: open } : undefined}
        // With nothing to unfold, a press starts the first workspace.
        onPress={foldable ? onToggle : onCreate}
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: ROW,
          paddingLeft: 16,
        }}
      >
        {icon}
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, color: colors.foreground, fontSize: fontSize?.base ?? 15 }}
        >
          {name}
        </Text>
        {foldable ? (
          <Icon
            name={open ? "ChevronDown" : "ChevronRight"}
            size={14}
            color={colors.foregroundMuted}
          />
        ) : null}
      </Pressable>
      {onSuspend ? (
        <RowButton
          icon="Pause"
          label={`Suspend ${name} until there is new activity`}
          color={colors.foregroundMuted}
          onPress={onSuspend}
        />
      ) : null}
      {onCreate ? (
        <RowButton
          icon="Plus"
          label={`New workspace in ${name}`}
          color={colors.foregroundMuted}
          onPress={onCreate}
        />
      ) : null}
    </View>
  );
}

function RowButton(props: { icon: string; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={{ width: 40, height: ROW, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name={props.icon} size={16} color={props.color} />
    </Pressable>
  );
}

function WorkspaceRow(props: {
  reference: WorkspaceRef;
  view: PluginSidebarViewProps;
  inset?: boolean;
}) {
  const { reference, view, inset = false } = props;
  const workspace = useWorkspace(reference);
  if (!workspace) return null;
  const { colors, fontSize } = view.theme;
  const active = view.active.workspace?.key === reference.key;
  const name = workspace.title ?? workspace.name;
  const dot = {
    needs_input: colors.statusWarning,
    failed: colors.statusDanger,
    running: colors.accent,
    waiting: colors.accent,
    attention: colors.statusSuccess,
    done: "transparent",
  }[workspace.indicator];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={workspace.indicatorLabel ? `${name}, ${workspace.indicatorLabel}` : name}
      accessibilityState={{ selected: active }}
      onPress={() => view.navigation.openWorkspace(reference)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: ROW,
        marginHorizontal: 8,
        paddingLeft: inset ? 14 : 8,
        paddingRight: 8,
        borderRadius: 8,
        backgroundColor: active ? colors.surface2 : undefined,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          color: active ? colors.foreground : colors.foregroundMuted,
          fontSize: fontSize?.base ?? 15,
          fontWeight: active ? "600" : "400",
        }}
      >
        {name}
      </Text>
    </Pressable>
  );
}
