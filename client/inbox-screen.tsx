import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Platform,
  type PointerEvent,
  Pressable,
  ScrollView,
  type StyleProp,
  Text,
  TextInput,
  type TextStyle,
  View,
} from "react-native";
import type { InboxSettings } from "../shared/inbox-settings";
import { AgentIcon } from "./agent-icon";
import { CloseOnEscape } from "./close-on-escape";
import { hostColor, isDark, statusColor, surfacesOf } from "./colors";
import { peekAgentOpen, takeAgentOpen } from "./focus-request";
import {
  activityAt,
  buildSections,
  type InboxItem,
  type InboxRow,
  relativeAge,
  SECTION_TITLES,
  SECTIONS,
  type Section,
  STATUS_LABELS,
  SUBAGENT_REQUEST_LABEL,
  statusOf,
  subagentRequestAt,
} from "./inbox";
import { delegatedFromServerId, placeOf, title } from "./monitor";
import { CustomSnoozeModal, InlineMenu, SnoozeMenu } from "./snooze-menu";
import { settleRecord, snoozeRecord } from "./triage";
import { useInbox } from "./use-inbox";

const CLOCK_INTERVAL_MS = 15_000;
/** The sidebar view is always mounted; its ages read in minutes, so a minute is enough. */
const SIDEBAR_CLOCK_MS = 60_000;
/** Single-column width, so rows never stretch across a wide window. */
const COLUMN_MAX_WIDTH = 560;
const SEARCH_MAX_WIDTH = 360;
/** At this screen width and above, sections sit side by side in two columns. */
const BOARD_MIN_WIDTH = 720;
const BOARD_MAX_WIDTH = 1320;

type InboxViewProps = Pick<PluginSurfaceProps, "theme" | "layout"> & {
  openAgent?(agent: { agentId: string; serverId?: string }): void;
  onOpenSettings(): void;
  /** Present when the inbox renders as Paseo's sidebar, which marks the open agent. */
  sidebar?: { activeAgentKey: string | null; showWorkspaces(): void };
};

type InboxScreenProps = PluginSurfaceProps & {
  onOpenSettings(): void;
  /** Kept for saved links from older versions; sections need no view. */
  viewParam?: string;
  /** A nonce the sidebar popover sends when it opens this screen to hand off to an agent. */
  openAgentToken?: string;
};

export function InboxScreen(props: InboxScreenProps) {
  // Hand off to the agent's native chat when the sidebar popover asked for it. Deferred past this
  // commit: a navigate dispatched while the pushed route is still committing is dropped.
  useLayoutEffect(() => {
    const pending = peekAgentOpen();
    if (!pending || pending.token !== props.openAgentToken) return;
    const handoff = setTimeout(() => {
      const request = peekAgentOpen();
      if (!request || request.token !== props.openAgentToken) return;
      takeAgentOpen();
      props.navigation?.openAgent({ agentId: request.agentId, serverId: request.serverId });
    }, 0);
    return () => clearTimeout(handoff);
  }, [props.navigation, props.openAgentToken]);

  return (
    <InboxView
      theme={props.theme}
      layout={props.layout}
      openAgent={props.navigation?.openAgent}
      onOpenSettings={props.onOpenSettings}
    />
  );
}

/** The whole inbox UI, shared by the dashboard screen and the sidebar view. */
export function InboxView(props: InboxViewProps) {
  const inbox = useInbox(props.sidebar ? SIDEBAR_CLOCK_MS : CLOCK_INTERVAL_MS);
  if (!inbox.settings) {
    const { base } = surfacesOf(props.theme.colors, props.sidebar !== undefined);
    return (
      <View style={{ flex: 1, padding: 24, backgroundColor: base }}>
        <Text style={{ color: props.theme.colors.foregroundMuted }}>Loading inbox…</Text>
      </View>
    );
  }
  return <InboxSections {...props} inbox={inbox} settings={inbox.settings} />;
}

type Theme = PluginSurfaceProps["theme"];

/**
 * Sizes, spacing and type follow Paseo's own sidebar, for the sidebar view and the dashboard
 * alike. The two differ in their background (see `surfacesOf`) and toolbar.
 */
function useStyles(theme: Theme, sidebar: boolean, touch: boolean) {
  return useMemo(() => {
    const { foreground, foregroundMuted: muted } = theme.colors;
    const surfaces = surfacesOf(theme.colors, sidebar);
    const small = theme.fontSize?.sm ?? 12;
    const row = { flexDirection: "row" as const, alignItems: "center" as const };
    const centered = { alignItems: "center" as const, justifyContent: "center" as const };
    // Paseo's focus ring sits outside its target, where the scroll views here would clip it.
    const pressable = { borderRadius: 8, outlineOffset: -2 };
    const button = touch ? 36 : 24;
    return {
      surfaces,
      screen: { flex: 1, backgroundColor: surfaces.base },
      container: { flex: 1, width: "100%" as const, alignSelf: "center" as const },
      board: { flex: 1, flexDirection: "row" as const, gap: 8 },
      boardColumn: { flex: 1, minWidth: 0, maxWidth: 640 },
      // Keeps Working at the bottom of its column when Needs attention is collapsed.
      columnSpacer: { flex: 1 },
      paneHeader: { paddingHorizontal: 8 },
      paneFill: { flex: 1, marginBottom: 8 },
      paneShort: { flexGrow: 0, maxHeight: 280 },
      paneBottom: { flexGrow: 0, maxHeight: 360 },
      content: {
        flexGrow: 1,
        paddingHorizontal: 8,
        // On phones, Paseo's floating buttons cover the bottom of the sidebar.
        paddingBottom: sidebar && touch ? 88 : 14,
      },
      spacer: { flexGrow: 1 },

      toolbar: { ...row, gap: 8, paddingHorizontal: 8, paddingTop: 14, paddingBottom: 10 },
      sidebarToolbar: {
        ...row,
        gap: 2,
        minHeight: touch ? 44 : 32,
        marginBottom: 6,
        paddingLeft: 16,
        paddingRight: touch ? 8 : 11,
      },
      toolbarTitle: { flex: 1, color: muted, fontSize: small, lineHeight: 16 },
      searchBox: {
        ...row,
        flex: 1,
        gap: 8,
        paddingHorizontal: 10,
        minHeight: 34,
        borderRadius: 8,
        backgroundColor: surfaces.field,
      },
      // Across both columns, a full-width field would be the heaviest thing on the screen.
      searchBoxWide: { maxWidth: SEARCH_MAX_WIDTH, marginRight: "auto" as const },
      // Lines its icon up with the rows' icons.
      sidebarSearchBox: { minHeight: 28, marginLeft: -8, paddingHorizontal: 8 },
      // A web input keeps its default width unless it may shrink, and would push the icon out.
      searchInput: {
        flex: 1,
        minWidth: 0,
        color: foreground,
        fontSize: theme.fontSize?.base ?? 14,
        paddingVertical: sidebar ? 4 : 6,
        outlineWidth: 0,
      },
      iconButton: { ...pressable, ...centered, borderRadius: 6, width: button, height: button },

      // Opaque, because section headers stick to the top of their scroll view.
      sectionHeader: { backgroundColor: surfaces.base, paddingBottom: 2 },
      sectionPress: {
        ...pressable,
        ...row,
        gap: 8,
        minHeight: touch ? 44 : 30,
        paddingLeft: 8,
        paddingRight: 7,
      },
      sectionIcon: { ...centered, width: 16 },
      sectionTitle: {
        flexShrink: 1,
        color: muted,
        fontSize: 13,
        lineHeight: 16,
        fontWeight: "500" as const,
      },
      sectionCount: {
        flex: 1,
        color: surfaces.faint,
        fontSize: small,
        lineHeight: 16,
        fontVariant: ["tabular-nums" as const],
      },
      sectionEnd: { height: 14 },

      rowFrame: { borderRadius: 8, marginBottom: 2 },
      rowLine: row,
      rowPress: {
        ...pressable,
        flex: 1,
        minWidth: 0,
        flexDirection: "row" as const,
        gap: 8,
        paddingVertical: 8,
        paddingRight: 10,
      },
      rowIcon: { ...centered, height: 20 },
      rowBody: { flex: 1, minWidth: 0 },
      rowTop: { flexDirection: "row" as const, gap: 8 },
      rowTitle: {
        flex: 1,
        minWidth: 0,
        color: foreground,
        fontSize: theme.fontSize?.base ?? 14,
        lineHeight: 20,
        opacity: 0.76,
      },
      rowTitleLit: { opacity: 1 },
      time: {
        color: surfaces.faint,
        fontSize: small,
        lineHeight: 20,
        fontVariant: ["tabular-nums" as const],
      },
      timeLit: { color: muted },
      wake: { ...row, gap: 3 },
      meta: { ...row, gap: 8, minWidth: 0 },
      metaItem: { ...row, gap: 3, minWidth: 0, flexShrink: 1 },
      metaIcon: { flexShrink: 0 },
      // The host's name gives way before anything else on the line loses a pixel; its icon stays.
      metaHost: { minWidth: 12, flexShrink: 10_000 },
      metaText: { color: muted, fontSize: small, lineHeight: 16, flexShrink: 1 },
      // With a pointer, a row's actions cover its time and the end of its title, so revealing
      // them moves nothing.
      actionOverlay: {
        ...row,
        position: "absolute" as const,
        top: 6,
        right: 6,
        paddingLeft: 6,
        borderTopLeftRadius: 6,
        borderBottomLeftRadius: 6,
      },
      // Touch has no hover, so the actions sit after the text.
      actionSlot: {
        ...row,
        justifyContent: "flex-end" as const,
        minWidth: 40,
        paddingRight: 4,
      },
      concealed: { opacity: 0 },
      pressed: { opacity: 0.6 },

      empty: { color: muted, fontSize: 13, paddingHorizontal: 8, paddingVertical: 8 },
      error: {
        color: theme.colors.statusDanger,
        fontSize: small,
        paddingHorizontal: 16,
        paddingBottom: 6,
      },
    };
  }, [theme, sidebar, touch]);
}

/**
 * A click leaves the focus on what was clicked, and the browser draws the focus ring there at the
 * next key press. Dropping it keeps the ring for people who move by keyboard.
 */
const dropPointerFocus = {
  onPointerUp: (event: PointerEvent) =>
    (event.currentTarget as unknown as { blur?(): void }).blur?.(),
};

/** The time an agent has been working, ticking every second inside this row only. */
function Elapsed({ since, style }: { since: number; style: StyleProp<TextStyle> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <Text style={style}>{relativeAge(since, now, false)}</Text>;
}

function workingSince(item: InboxItem): number {
  const turn = (item.entry.agent as { activeTurn?: { startedAt: string | null } | null })
    .activeTurn;
  return Date.parse(turn?.startedAt ?? item.entry.agent.updatedAt);
}

function InboxSections({
  theme,
  layout,
  openAgent: navigateToAgent,
  onOpenSettings,
  sidebar,
  inbox,
  settings,
}: InboxViewProps & { inbox: ReturnType<typeof useInbox>; settings: InboxSettings }) {
  const { monitor, triage, now } = inbox;
  // Touch screens have no hover: keep row actions visible there.
  const touch = layout.compact || Platform.OS !== "web";
  const styles = useStyles(theme, sidebar !== undefined, touch);
  const { surfaces } = styles;
  const { foregroundMuted: muted } = theme.colors;
  const dark = isDark(theme.colors);
  const [needle, setNeedle] = useState("");
  const [searching, setSearching] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  /** The row whose actions have the keyboard focus. */
  const [focused, setFocused] = useState<string | null>(null);
  const [snoozeMenu, setSnoozeMenu] = useState<string | null>(null);
  // Explicit toggles only; untouched sections use the layout's default (see isOpen).
  const [open, setOpen] = useState<Partial<Record<Section, boolean>>>({});
  const [width, setWidth] = useState(0);
  const columns = !layout.compact && width >= BOARD_MIN_WIDTH;
  // Stacked: Snoozed and Settled start collapsed. Columns: each has its own column, so open.
  const isOpen = (section: Section) =>
    open[section] ?? (columns || section === "working" || section === "attention");
  const toggle = (section: Section) =>
    setOpen((current) => ({ ...current, [section]: !isOpen(section) }));
  // A sidebar column is short: scroll a row up when its snooze menu would open below the fold.
  const scroller = useRef<ScrollView>(null);
  const viewport = useRef({ top: 0, height: 0 });
  const revealRow = ({ y, height }: { y: number; height: number }) => {
    const top = y + height - viewport.current.height;
    if (top > viewport.current.top) scroller.current?.scrollTo({ y: top, animated: true });
  };
  const records = triage.records ?? {};
  const sections = useMemo(
    () => buildSections(inbox.items ?? [], records, needle),
    [inbox.items, records, needle],
  );
  const multiHost = monitor.hosts.length > 1;
  const settle = useCallback(
    (item: InboxItem) => {
      // The focused button goes away with this, and does not blur first.
      setFocused(null);
      triage.apply({
        type: "set",
        key: item.key,
        record: settleRecord(item.entry.agent, Date.now()),
      });
    },
    [triage],
  );
  const [customFor, setCustomFor] = useState<InboxItem | null>(null);
  const snooze = useCallback(
    (item: InboxItem, until: number) => {
      setSnoozeMenu(null);
      setCustomFor(null);
      triage.apply({
        type: "set",
        key: item.key,
        record: snoozeRecord(item.entry.agent, Date.now(), until),
      });
    },
    [triage],
  );
  // Only agents in Needs attention can be snoozed. Close an open menu or dialog when its agent
  // leaves, or it would stay open where nothing can close it.
  const canSnooze = (key: string) =>
    !inbox.items || inbox.items.some((item) => item.key === key && item.needsAttention);
  if (snoozeMenu !== null && !canSnooze(snoozeMenu)) setSnoozeMenu(null);
  if (customFor !== null && !canSnooze(customFor.key)) setCustomFor(null);
  const restore = useCallback(
    (item: InboxItem) => {
      setFocused(null);
      triage.apply({ type: "delete", key: item.key });
    },
    [triage],
  );
  const openAgent = useCallback(
    (item: InboxItem) =>
      navigateToAgent?.({
        agentId: item.entry.agent.id,
        ...(item.host ? { serverId: item.host.serverId } : null),
      }),
    [navigateToAgent],
  );

  const iconButton = (
    label: string,
    icon: string,
    onPress: () => void,
    { color = muted, row }: { color?: string; row?: string } = {},
  ) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={touch ? 4 : 0}
      onPress={onPress}
      {...dropPointerFocus}
      onFocus={row ? () => setFocused(row) : undefined}
      onBlur={row ? () => setFocused(null) : undefined}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Icon name={icon} size={touch ? 16 : 14} color={color} />
    </Pressable>
  );
  const hoverProps = (key: string) => ({
    onPointerEnter: () => setHovered(key),
    onPointerLeave: () => setHovered((current) => (current === key ? null : current)),
  });

  const metaItem = (key: string, icon: string | null, text: string, color?: string) => (
    <View key={key} style={[styles.metaItem, key === "host" && styles.metaHost]}>
      {icon ? (
        <View style={styles.metaIcon}>
          <Icon name={icon} size={12} color={color ?? muted} />
        </View>
      ) : null}
      <Text style={[styles.metaText, color ? { color } : null]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );

  /** The second line: where the agent runs, and what else sets it apart. */
  const metaOf = ({ item, depth }: InboxRow) => {
    const { host, entry } = item;
    const { place, branch } = placeOf(entry);
    const delegatedFrom = host ? delegatedFromServerId(entry.agent, host.serverId) : null;
    const delegatedLabel =
      monitor.hosts.find((other) => other.serverId === delegatedFrom)?.label ?? delegatedFrom;
    return [
      subagentRequestAt(item) !== null ? (
        <Text
          key="request"
          style={[styles.metaText, { color: statusColor(theme.colors, "permission") }]}
          numberOfLines={1}
        >
          {SUBAGENT_REQUEST_LABEL}
        </Text>
      ) : null,
      multiHost && host
        ? metaItem("host", "Server", host.label, hostColor(host.serverId, monitor.hostIds, dark))
        : null,
      settings.showPlacement && place ? metaItem("place", null, place) : null,
      settings.showPlacement && branch ? metaItem("branch", "GitBranch", branch) : null,
      depth === 0 && item.parentKey ? metaItem("subagent", "CornerDownRight", "subagent") : null,
      delegatedLabel ? metaItem("delegated", "ArrowLeftRight", `from ${delegatedLabel}`) : null,
    ].filter(Boolean);
  };

  /** One agent, the same in every section but for its time and actions. */
  const renderRow = (row: InboxRow, section: Section) => {
    const { item, depth } = row;
    const name = title(item.entry);
    const status = statusOf(item);
    const statusText =
      subagentRequestAt(item) !== null ? SUBAGENT_REQUEST_LABEL : status && STATUS_LABELS[status];
    const menu = snoozeMenu === item.key;
    const isActive = sidebar?.activeAgentKey === item.key;
    const revealed = hovered === item.key || focused === item.key || menu;
    const fill = isActive ? surfaces.active : revealed ? surfaces.hover : surfaces.base;
    const lit = isActive || revealed;
    const until = section === "snoozed" ? Date.parse(records[item.key]?.until ?? "") : Number.NaN;
    const timeStyle = [styles.time, ...(lit ? [styles.timeLit] : [])];
    const actions =
      section === "attention"
        ? [
            iconButton(`Settle ${name}`, "Check", () => settle(item), { row: item.key }),
            iconButton(
              `Snooze ${name}`,
              "AlarmClock",
              () => setSnoozeMenu((current) => (current === item.key ? null : item.key)),
              { row: item.key },
            ),
          ]
        : item.triage === null
          ? []
          : section === "snoozed"
            ? [iconButton(`Unsnooze ${name}`, "BellRing", () => restore(item), { row: item.key })]
            : section === "settled"
              ? [iconButton(`Undo settle ${name}`, "Undo2", () => restore(item), { row: item.key })]
              : [];
    const meta = metaOf(row);
    return (
      // Hover is tracked on the whole row with pointerenter/leave, which do not fire when the
      // pointer moves onto a child. The actions are siblings of the pressable area, not nested in
      // it, and stay clickable even while visually concealed.
      <View
        key={item.key}
        onLayout={
          sidebar &&
          ((event) => {
            if (menu) revealRow(event.nativeEvent.layout);
          })
        }
        {...hoverProps(item.key)}
        style={[styles.rowFrame, { backgroundColor: fill }]}
      >
        <View style={styles.rowLine}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open agent ${name}${statusText ? `, ${statusText}` : ""}`}
            aria-selected={sidebar && isActive}
            onPress={() => openAgent(item)}
            {...dropPointerFocus}
            style={({ pressed }) => [
              styles.rowPress,
              { paddingLeft: 8 + depth * 14 },
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.rowIcon}>
              <AgentIcon
                item={item}
                status={status}
                colors={theme.colors}
                dark={dark}
                fill={fill}
              />
            </View>
            <View style={styles.rowBody}>
              <View style={styles.rowTop}>
                <Text style={[styles.rowTitle, lit && styles.rowTitleLit]} numberOfLines={1}>
                  {name}
                </Text>
                {item.base === "running" ? (
                  <Elapsed since={workingSince(item)} style={timeStyle} />
                ) : Number.isNaN(until) ? (
                  <Text style={timeStyle}>{relativeAge(activityAt(item), now, true)}</Text>
                ) : (
                  <View style={styles.wake}>
                    <Icon name="AlarmClock" size={12} color={lit ? muted : surfaces.faint} />
                    <Text style={timeStyle}>{relativeAge(now, until, false)}</Text>
                  </View>
                )}
              </View>
              {meta.length > 0 ? <View style={styles.meta}>{meta}</View> : null}
            </View>
          </Pressable>
          {touch && section !== "working" ? (
            // Rows without an action keep its width, so the times line up.
            <View style={styles.actionSlot}>{actions}</View>
          ) : actions.length > 0 ? (
            <View
              style={[
                styles.actionOverlay,
                { backgroundColor: fill, boxShadow: `-6px 0 6px ${fill}` },
                !revealed && styles.concealed,
              ]}
            >
              {actions}
            </View>
          ) : null}
        </View>
        {menu ? (
          <SnoozeMenu
            theme={theme}
            now={now}
            onPick={(until) => snooze(item, until)}
            onCustom={() => {
              setSnoozeMenu(null);
              setCustomFor(item);
            }}
          />
        ) : null}
      </View>
    );
  };

  const sectionIcons: Record<Section, [icon: string, color: string]> = {
    attention: ["CircleAlert", statusColor(theme.colors, "permission")],
    working: ["Contrast", statusColor(theme.colors, "running")],
    snoozed: ["AlarmClock", muted],
    settled: ["CircleCheck", muted],
  };

  /** A collapsible header; sticks to the top of its scroll view, so collapsing is always one tap away. */
  const header = (key: Section) => {
    const [icon, color] = sectionIcons[key];
    const hoverKey = `header-${key}`;
    return (
      // On native, a sticky header is cloned with its style replaced, so the outer View only
      // takes that replacement; the background and layout live inside.
      <View key={hoverKey}>
        <View style={styles.sectionHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${isOpen(key) ? "Collapse" : "Expand"} ${SECTION_TITLES[key]}`}
            aria-expanded={isOpen(key)}
            onPress={() => toggle(key)}
            {...hoverProps(hoverKey)}
            {...dropPointerFocus}
            style={[
              styles.sectionPress,
              hovered === hoverKey && { backgroundColor: surfaces.hover },
            ]}
          >
            <View style={styles.sectionIcon}>
              <Icon name={icon} size={14} color={color} />
            </View>
            <Text style={styles.sectionTitle} numberOfLines={1}>
              {SECTION_TITLES[key]}
            </Text>
            <Text style={styles.sectionCount}>{sections[key].length}</Text>
            <Icon name={isOpen(key) ? "ChevronDown" : "ChevronRight"} size={14} color={muted} />
          </Pressable>
        </View>
      </View>
    );
  };

  const loading = inbox.items === null;
  const emptyTexts: Partial<Record<Section, string>> = {
    attention: "Nothing needs attention",
    ...(columns ? { settled: "Nothing settled yet" } : null),
  };
  /** A section's rows or, for one that is always listed, what it says when it has none. */
  const rowsOf = (key: Section): ReactNode[] => {
    const text = emptyTexts[key];
    if (sections[key].length > 0) return sections[key].map((row) => renderRow(row, key));
    return text && !loading
      ? [
          <Text key={`empty-${key}`} style={styles.empty}>
            {text}
          </Text>,
        ]
      : [];
  };
  const isListed = (key: Section) => key in emptyTexts || sections[key].length > 0;

  /** One section as a column pane: its header always visible, its body scrolling on its own. */
  const pane = (key: Section, bodyStyle: object = styles.paneFill) =>
    isListed(key) ? (
      <>
        <View style={styles.paneHeader}>{header(key)}</View>
        {isOpen(key) ? (
          <ScrollView style={bodyStyle} contentContainerStyle={styles.content}>
            {rowsOf(key)}
          </ScrollView>
        ) : null}
      </>
    ) : null;

  // Flat children for one ScrollView, plus the indices of the headers, which React Native needs as
  // direct children to make them sticky.
  const stacked: { children: ReactNode[]; sticky: number[] } = { children: [], sticky: [] };
  for (const key of SECTIONS) {
    if (!isListed(key)) continue;
    stacked.sticky.push(stacked.children.length);
    stacked.children.push(header(key));
    if (isOpen(key)) stacked.children.push(...rowsOf(key));
    // The dashboard parks everything after Needs attention at the bottom of the screen.
    const parks = key === "attention" && !sidebar;
    stacked.children.push(
      <View key={`end-${key}`} style={[styles.sectionEnd, parks && styles.spacer]} />,
    );
  }

  const searchBox = (
    <View
      style={[
        styles.searchBox,
        sidebar ? styles.sidebarSearchBox : columns && styles.searchBoxWide,
      ]}
    >
      <Icon name="Search" size={14} color={muted} />
      <TextInput
        style={styles.searchInput}
        value={needle}
        onChangeText={setNeedle}
        placeholder="Search"
        placeholderTextColor={muted}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Search agents by title, host, project or path"
        {...(sidebar
          ? {
              autoFocus: true,
              onBlur: () => setSearching(false),
              onKeyPress: (event: { nativeEvent: { key: string } }) => {
                if (event.nativeEvent.key !== "Escape") return;
                setNeedle("");
                setSearching(false);
              },
            }
          : null)}
      />
    </View>
  );

  const toolbar = sidebar ? (
    <>
      <View style={styles.sidebarToolbar}>
        {searching || needle ? (
          searchBox
        ) : (
          <>
            <Text style={styles.toolbarTitle} numberOfLines={1}>
              Inbox
            </Text>
            {iconButton("Search agents", "Search", () => setSearching(true))}
          </>
        )}
        {iconButton("Show workspaces", "Folders", sidebar.showWorkspaces)}
        {iconButton("More actions", "Ellipsis", () => setMenuOpen((current) => !current))}
      </View>
      {menuOpen ? (
        <InlineMenu
          theme={theme}
          groups={[
            [
              { id: "refresh", label: "Refresh agents", onPress: monitor.refetchAll },
              { id: "settings", label: "Inbox settings", onPress: onOpenSettings },
            ].map((item) => ({
              ...item,
              onPress: () => {
                setMenuOpen(false);
                item.onPress();
              },
            })),
          ]}
        />
      ) : null}
    </>
  ) : (
    <View style={styles.toolbar}>
      {searchBox}
      {iconButton("Refresh agents", "RefreshCw", monitor.refetchAll, {
        color: monitor.isFetching ? theme.colors.accent : muted,
      })}
      {iconButton("Open inbox settings", "Settings", onOpenSettings)}
    </View>
  );

  return (
    <View style={styles.screen} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View style={[styles.container, { maxWidth: columns ? BOARD_MAX_WIDTH : COLUMN_MAX_WIDTH }]}>
        {toolbar}
        {sidebar && (menuOpen || snoozeMenu) ? (
          <CloseOnEscape
            onClose={() => {
              setMenuOpen(false);
              setSnoozeMenu(null);
            }}
          />
        ) : null}
        {monitor.failedHosts.length > 0 ? (
          <Text style={styles.error}>{monitor.failedHosts.join(", ")} unreachable</Text>
        ) : null}
        {triage.problem ? <Text style={styles.error}>{triage.problem}</Text> : null}
        {loading ? <Text style={styles.empty}>Loading agents…</Text> : null}
        {columns ? (
          <View style={styles.board}>
            {/* Left: what needs you on top, Working parked at the bottom. A finished turn
                moves an agent up from Working into Needs attention. */}
            <View style={styles.boardColumn}>
              {pane("attention")}
              {isOpen("attention") ? null : <View style={styles.columnSpacer} />}
              {pane("working", styles.paneBottom)}
            </View>
            {/* Right: Snoozed sized to its few rows, Settled filling the rest. */}
            <View style={styles.boardColumn}>
              {pane("snoozed", styles.paneShort)}
              {pane("settled")}
            </View>
          </View>
        ) : (
          <ScrollView
            ref={scroller}
            contentContainerStyle={styles.content}
            stickyHeaderIndices={stacked.sticky}
            scrollEventThrottle={32}
            onScroll={(event) => {
              viewport.current.top = event.nativeEvent.contentOffset.y;
            }}
            onLayout={(event) => {
              viewport.current.height = event.nativeEvent.layout.height;
            }}
          >
            {stacked.children}
          </ScrollView>
        )}
      </View>
      {customFor ? (
        <CustomSnoozeModal
          key={customFor.key}
          theme={theme}
          open
          title={title(customFor.entry)}
          onClose={() => setCustomFor(null)}
          onSnooze={(until) => snooze(customFor, until)}
        />
      ) : null}
    </View>
  );
}
