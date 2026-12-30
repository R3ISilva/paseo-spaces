// Paseo's status marks, which it does not share with plugins: same shapes, sizes and colours.
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { Animated, Easing, View } from "react-native";

type Theme = PluginSidebarViewProps["theme"];
export type Status = PluginWorkspaceSnapshot["indicator"];

const LIGHT = { input: "#b37824", failed: "#f12e2f", busy: "#268ae0", attention: "#299f51" };
const DARK = { input: "#db932e", failed: "#f7796d", busy: "#5caaf6", attention: "#35c264" };

/** Told apart by the background, as a plugin is not told whether the theme is light. */
function isLight(color: string) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(color)?.[1];
  const channels = hex
    ? (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((c) =>
        Number.parseInt(c, 16),
      )
    : (color.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  if (channels.length < 3) return false;
  return 0.299 * channels[0] + 0.587 * channels[1] + 0.114 * channels[2] > 128;
}
export const statusColors = (theme: Theme) => (isLight(theme.colors.surface0) ? LIGHT : DARK);

/** Most urgent first: what a folded project shows for all its workspaces. */
const URGENCY: Status[] = ["needs_input", "failed", "running", "waiting", "attention"];
export const mostUrgent = (all: readonly (Status | undefined)[]): Status =>
  URGENCY.find((status) => all.includes(status)) ?? "done";

const RING = 12;
const FRAME = 14;
const DOT = 6;

// One turn for every ring, so they all move together, and only while there is one.
const turn = new Animated.Value(0);
const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
let rings = 0;
let turning: Animated.CompositeAnimation | null = null;
function useTurning() {
  useEffect(() => {
    if (rings++ === 0) {
      turn.setValue(0);
      turning = Animated.loop(
        Animated.timing(turn, {
          toValue: 1,
          duration: 900,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      turning.start();
    }
    return () => {
      if (--rings === 0) turning?.stop();
    };
  }, []);
}

function RunningRing({ color }: { color: string }) {
  useTurning();
  const ring = {
    position: "absolute",
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 1.5,
  } as const;
  return (
    <View style={{ width: FRAME, height: FRAME, alignItems: "center", justifyContent: "center" }}>
      <View style={[ring, { borderColor: color, opacity: 0.3 }]} />
      <Animated.View
        style={[
          ring,
          {
            borderColor: "transparent",
            borderTopColor: color,
            opacity: 0.9,
            transform: [{ rotate }],
          },
        ]}
      />
      <Dot color={color} />
    </View>
  );
}

function Dot({ color, opacity }: { color: string; opacity?: number }) {
  return (
    <View
      style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: color, opacity }}
    />
  );
}

const DASH = (2 * Math.PI * 10) / 16;
const WAITING = {
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><circle cx="12" cy="12" r="10" stroke-dasharray="${DASH} ${DASH}" transform="rotate(-101.25 12 12)"/></svg>`,
};
const ALERT = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M12 7v6M12 16.6v.4" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/></svg>',
};

export function WaitingRing({ color, size = RING }: { color: string; size?: number }) {
  return <Icon icon={WAITING} size={size} color={color} />;
}

/** The mark before a workspace or an agent. */
export function StatusMark({ status, theme }: { status: Status; theme: Theme }) {
  const colors = statusColors(theme);
  if (status === "running") return <RunningRing color={colors.busy} />;
  if (status === "waiting") return <WaitingRing color={colors.busy} />;
  if (status === "needs_input") return <Icon icon={ALERT} size={RING} color={colors.input} />;
  if (status === "failed") return <Dot color={colors.failed} />;
  if (status === "attention") return <Dot color={colors.attention} />;
  return <Dot color={theme.colors.foregroundMuted} opacity={0.3} />;
}
