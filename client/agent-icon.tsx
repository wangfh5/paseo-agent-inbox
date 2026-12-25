import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { Animated, Platform, Text, View } from "react-native";
import { identityColor, statusColor } from "./colors";
import { type AgentStatus, type InboxItem, STATUS_LABELS } from "./inbox";

type Colors = PluginSurfaceProps["theme"]["colors"];

const ICON_SIZE = 16;

const centered = { alignItems: "center" as const, justifyContent: "center" as const };

function circle(size: number, backgroundColor?: string) {
  return { ...centered, width: size, height: size, borderRadius: size / 2, backgroundColor };
}

const TURN_MS = 900;
const TURN_STEPS = 27;

/** What a view's ref is on web, as far as this file needs it. */
type WebElement = {
  animate?(frames: object[], options: object): { startTime: unknown; cancel(): void };
};

/** Paseo's running mark: a dot with a quarter arc turning around it. */
function StatusRing({ color }: { color: string }) {
  const turn = useRef(new Animated.Value(0)).current;
  const arc = useRef<View>(null);
  useEffect(() => {
    // 27 positions a turn, as Paseo does. On web the browser runs the turn: `Animated` would run it
    // in JavaScript, commit every frame, and count as an interaction that never ends, which stops
    // Paseo's virtualized lists from rendering more rows.
    const element = arc.current as unknown as WebElement | null;
    if (Platform.OS === "web" && element?.animate) {
      const spin = element.animate(
        [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
        { duration: TURN_MS, iterations: Number.POSITIVE_INFINITY, easing: `steps(${TURN_STEPS})` },
      );
      // Counted from the page's start, so all rings turn as one.
      spin.startTime = 0;
      return () => spin.cancel();
    }
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: TURN_MS,
        easing: (time) => Math.floor(time * TURN_STEPS) / TURN_STEPS,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const ring = { ...circle(12), position: "absolute" as const, borderWidth: 1.5 };
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <>
      <View style={{ ...ring, borderColor: color, opacity: 0.3 }} />
      <Animated.View
        ref={arc}
        style={{
          ...ring,
          borderColor: "transparent",
          borderTopColor: color,
          opacity: 0.9,
          transform: [{ rotate }],
        }}
      />
      <View style={circle(6, color)} />
    </>
  );
}

/** Paseo's waiting mark: the running ring as 8 still dashes, one across the top, and no dot. */
function waitingRing(color: string): string {
  const radius = 4.25;
  const dash = (Math.PI * radius) / 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="${radius}" fill="none" stroke="${color}" stroke-width="1.5" stroke-dasharray="${dash} ${dash}" transform="rotate(-101.25 5 5)"/></svg>`;
}

/** The status on the icon's bottom-right corner, drawn like the badge on Paseo's project icons. */
function StatusBadge({
  status,
  colors,
  fill,
}: {
  status: AgentStatus;
  colors: Colors;
  /** The row's background: a ring of it separates the badge from the icon. */
  fill: string;
}) {
  const color = statusColor(colors, status);
  const size = status === "running" || status === "waiting" ? 14 : 12;
  const offset = (ICON_SIZE / 2 - size) / 2 - 2;
  return (
    <View
      accessible
      accessibilityLabel={STATUS_LABELS[status]}
      style={{
        ...circle(size, status === "permission" ? color : fill),
        position: "absolute",
        right: offset,
        bottom: offset,
      }}
    >
      {status === "running" ? (
        <StatusRing color={color} />
      ) : status === "waiting" ? (
        <Icon icon={{ svg: waitingRing(color) }} size={10} />
      ) : status === "permission" ? (
        <Text style={{ color: colors.surface0, fontSize: 9, lineHeight: 12, fontWeight: "700" }}>
          !
        </Text>
      ) : (
        <View style={circle(6, color)} />
      )}
    </View>
  );
}

/** The agent's project icon with its status. Apps before Paseo 0.21 have no `ProjectIcon`. */
export function AgentIcon({
  item,
  status,
  colors,
  dark,
  fill,
}: {
  item: InboxItem;
  status: AgentStatus | null;
  colors: Colors;
  dark: boolean;
  fill: string;
}) {
  const { project } = item.entry;
  const hostId = item.host?.serverId ?? "";
  return (
    <View style={{ width: ICON_SIZE, height: ICON_SIZE }}>
      {!project ? (
        <Icon name="Folder" size={ICON_SIZE} color={colors.foregroundMuted} />
      ) : ProjectIcon ? (
        <ProjectIcon
          project={{
            kind: "project",
            key: `${hostId}/${project.projectKey}`,
            hostId,
            id: project.projectKey,
          }}
          size={ICON_SIZE}
          displayName={project.projectName}
        />
      ) : (
        <View
          style={{
            ...circle(ICON_SIZE, identityColor(project.projectKey, dark)),
            borderRadius: ICON_SIZE / 4,
          }}
        >
          <Text style={{ color: colors.surface0, fontSize: 9, lineHeight: 12, fontWeight: "600" }}>
            {(Array.from(project.projectName.trim())[0] ?? "?").toUpperCase()}
          </Text>
        </View>
      )}
      {status ? <StatusBadge status={status} colors={colors} fill={fill} /> : null}
    </View>
  );
}
