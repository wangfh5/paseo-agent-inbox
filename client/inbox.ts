import { type LabelFilter, labelKey, titleStartsWith } from "../shared/inbox-settings";
import type { TriageRecords } from "../shared/triage-settings";
import {
  type AgentEntry,
  age,
  agentKey,
  type HostScope,
  hostOf,
  matches,
  parentAddress,
  type ScopedAgentEntry,
  workspaceLabelsOf,
} from "./monitor";
import {
  type BaseState,
  baseStateOf,
  effectiveTriage,
  isBusy,
  isWaiting,
  type TriageState,
  wantsAttention,
} from "./triage";

export type InboxItem = {
  /** `<serverId>/<agentId>`: the identity used for React keys and triage records. */
  key: string;
  entry: AgentEntry;
  host: HostScope | null;
  /** Paseo's own state, untouched by triage. */
  base: BaseState;
  triage: TriageState;
  /** True when the agent is in the attention queue: native attention not settled or snoozed. */
  needsAttention: boolean;
  /** The parent's inbox key, or null for a top-level agent. */
  parentKey: string | null;
  /** Direct subagents of this agent across all listed hosts, shown or not. */
  subagents: number;
};

/**
 * Where an agent sits in the inbox. Sections are positions, not filters: every agent is in
 * exactly one, and moves between them as its state changes. A finished turn lifts an agent from
 * Working to Needs attention; Settle drops it to Settled, Snooze to Snoozed.
 */
export type Section = "attention" | "working" | "snoozed" | "settled";

export const SECTIONS: readonly Section[] = ["attention", "working", "snoozed", "settled"];

export const SECTION_TITLES: Record<Section, string> = {
  attention: "Needs attention",
  working: "Working",
  snoozed: "Snoozed",
  settled: "Settled",
};

export function isSubagent(entry: AgentEntry): boolean {
  return parentAddress(entry.agent, hostOf(entry)?.serverId ?? "") !== null;
}

type Filters = { labelFilter?: LabelFilter | null; hiddenTitles?: readonly string[] };

const keyOf = (entry: AgentEntry) => agentKey(hostOf(entry)?.serverId ?? "", entry.agent.id);

/** Each subagent's parent key, the entries by key, and which entries the user's filters hide. */
function relate(entries: readonly AgentEntry[], { labelFilter, hiddenTitles = [] }: Filters) {
  const only = labelFilter?.mode === "only";
  const picked = new Set(labelFilter?.labels.map(labelKey));
  const parents = new Map<AgentEntry, string>();
  const byKey = new Map<string, AgentEntry>();
  for (const entry of entries) {
    byKey.set(keyOf(entry), entry);
    const parent = parentAddress(entry.agent, hostOf(entry)?.serverId ?? "");
    if (parent) parents.set(entry, agentKey(parent.serverId, parent.agentId));
  }
  /** Whether `test` holds for an agent or any listed ancestor. */
  const inherited = (test: (entry: AgentEntry) => boolean) => {
    const results = new Map<AgentEntry, boolean>();
    const visit = (entry: AgentEntry): boolean => {
      const known = results.get(entry);
      if (known !== undefined) return known;
      results.set(entry, false); // A parent cycle ends here.
      const parent = byKey.get(parents.get(entry) ?? "");
      const result = test(entry) || (parent !== undefined && visit(parent));
      results.set(entry, result);
      return result;
    };
    return visit;
  };
  // Agents whose labels are unknown stay listed in either mode, so a failed workspace list never
  // hides a host's agents.
  const matchesLabels = inherited(
    (entry) => workspaceLabelsOf(entry)?.some((name) => picked.has(labelKey(name))) ?? only,
  );
  const hasHiddenTitle = inherited((entry) =>
    hiddenTitles.some((start) => titleStartsWith(entry.agent.title ?? "", start)),
  );
  const isLeftOut = (entry: AgentEntry) =>
    (labelFilter ? matchesLabels(entry) !== only : false) || hasHiddenTitle(entry);
  return { parents, byKey, isLeftOut };
}

/**
 * Marks each waiting agent whose hidden subagent, at any depth and on any host, asks for approval.
 * Nothing else in the inbox would show that request, so it joins the agent's own pending
 * permissions, also when an error or a request of its own already needs attention. Every rule for those then applies: the agent needs attention, a Settle or Snooze
 * covers the requests it was made on, and a later request ends it. Subagents the user filtered out
 * stay out. Used only while subagents are hidden; otherwise they show up themselves.
 */
export function surfaceSubagentRequests(
  entries: readonly AgentEntry[],
  filters: Filters,
): readonly AgentEntry[] {
  const { parents, byKey, isLeftOut } = relate(entries, filters);
  const requests = new Map<string, { ids: { id: string }[]; at: number }>();
  for (const entry of entries) {
    const { agent } = entry;
    if (agent.pendingPermissions.length === 0 || !parents.has(entry)) continue;
    if (agent.archivedAt || isLeftOut(entry)) continue;
    let top: AgentEntry | undefined = entry;
    const seen = new Set<AgentEntry>();
    while (top && parents.has(top) && !seen.has(top)) {
      seen.add(top);
      top = byKey.get(parents.get(top) ?? "");
    }
    if (!top || parents.has(top) || !isWaiting(top.agent)) continue;
    if (baseStateOf(top.agent) === "running") continue;
    const key = keyOf(top);
    const known = requests.get(key) ?? { ids: [], at: 0 };
    known.ids.push(...agent.pendingPermissions.map(({ id }) => ({ id: `${keyOf(entry)}:${id}` })));
    known.at = Math.max(known.at, Date.parse(agent.updatedAt) || 0);
    requests.set(key, known);
  }
  if (requests.size === 0) return entries;
  return entries.map((entry) => {
    const found = requests.get(keyOf(entry));
    if (!found) return entry;
    const pendingPermissions = [
      ...entry.agent.pendingPermissions,
      ...found.ids,
    ] as AgentEntry["agent"]["pendingPermissions"];
    const marked: ScopedAgentEntry = {
      ...entry,
      agent: { ...entry.agent, pendingPermissions },
      subagentRequestAt: found.at,
    };
    return marked;
  });
}

/** When a hidden subagent asked for the approval that put this agent in Needs attention. */
export function subagentRequestAt(item: InboxItem): number | null {
  return (item.entry as ScopedAgentEntry).subagentRequestAt ?? null;
}

/**
 * Builds the inbox from raw entries in one pass, so the list, the chips, the sidebar badge and
 * the popover all read the same set. Subagents are identified from their own parent metadata,
 * never from whether the parent happens to be listed, so a child of an unlisted, offline or
 * remote parent stays hidden. Agents with no parent metadata are treated as top level.
 *
 * `labelFilter` hides agents whose workspace carries one of its labels, or lists only those. An
 * agent matches through its own workspace or a listed ancestor's, so subagents follow their
 * parent wherever they run. `hiddenTitles` hides agents by what their title starts with, and
 * their subagents too. Agents left out are not counted as subagents of anything.
 */
export function deriveInbox(
  entries: readonly AgentEntry[],
  records: TriageRecords,
  options: Filters & {
    showSubagents: boolean;
    muteAutomatedCompletions?: boolean;
    now: number;
    baselineAt: number;
  },
): InboxItem[] {
  const { parents, isLeftOut } = relate(entries, options);
  const subagentCounts = new Map<string, number>();
  for (const [entry, parentKey] of parents) {
    if (isLeftOut(entry)) continue;
    subagentCounts.set(parentKey, (subagentCounts.get(parentKey) ?? 0) + 1);
  }
  const items: InboxItem[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.agent.archivedAt) continue;
    if (isLeftOut(entry)) continue;
    const parentKey = parents.get(entry) ?? null;
    if (parentKey !== null && !options.showSubagents) continue;
    const host = hostOf(entry);
    const key = keyOf(entry);
    // A reconnect can briefly list a host twice; one row per agent identity.
    if (seen.has(key)) continue;
    seen.add(key);
    const base = baseStateOf(entry.agent);
    const triage = effectiveTriage(records[key], entry.agent, options.now);
    items.push({
      key,
      entry,
      host,
      base,
      triage,
      needsAttention:
        !isBusy(base) &&
        triage === null &&
        wantsAttention(entry.agent, options.baselineAt, options.muteAutomatedCompletions),
      parentKey,
      subagents: subagentCounts.get(key) ?? 0,
    });
  }
  return items;
}

/**
 * Settled holds both agents the user settled and agents that simply have nothing pending (idle
 * or closed and read): either way there is nothing to do.
 */
export function sectionOf(item: InboxItem): Section {
  if (item.needsAttention) return "attention";
  if (isBusy(item.base)) return "working";
  if (item.triage === "snoozed") return "snoozed";
  return "settled";
}

/**
 * When the agent began waiting, for attention or for something it started (its turn ended then), or
 * last changed (otherwise). Paseo keeps the turn's end only until the chat is read.
 */
export function activityAt(item: InboxItem): number {
  const { agent } = item.entry;
  const requestAt = subagentRequestAt(item);
  if (requestAt) return requestAt;
  const attentionAt =
    (item.base === "attention" || item.base === "waiting") && agent.attentionTimestamp
      ? Date.parse(agent.attentionTimestamp)
      : NaN;
  return Number.isNaN(attentionAt) ? Date.parse(agent.updatedAt) : attentionAt;
}

export type InboxRow = { item: InboxItem; depth: number };

/**
 * Sorted rows. With subagents shown, each child follows its parent indented one level per
 * generation; a child whose parent is not in `items` (filtered out, on an offline host, or
 * unlisted) is a root row of its own so it never disappears.
 */
export function orderRows(
  items: readonly InboxItem[],
  byOrder: (left: InboxItem, right: InboxItem) => number,
): InboxRow[] {
  const keys = new Set(items.map((item) => item.key));
  const children = new Map<string, InboxItem[]>();
  const roots: InboxItem[] = [];
  for (const item of items) {
    if (item.parentKey !== null && keys.has(item.parentKey) && item.parentKey !== item.key) {
      const siblings = children.get(item.parentKey);
      if (siblings) siblings.push(item);
      else children.set(item.parentKey, [item]);
    } else {
      roots.push(item);
    }
  }
  const rows: InboxRow[] = [];
  const placed = new Set<string>();
  const visit = (item: InboxItem, depth: number) => {
    if (placed.has(item.key)) return;
    placed.add(item.key);
    rows.push({ item, depth });
    for (const child of (children.get(item.key) ?? []).sort(byOrder)) visit(child, depth + 1);
  };
  for (const root of roots.sort(byOrder)) visit(root, 0);
  // A parent cycle has no root; list what is left flat rather than dropping it.
  for (const item of [...items].sort(byOrder)) visit(item, 0);
  return rows;
}

export type InboxSections = Record<Section, InboxRow[]>;

const newestFirst = (left: InboxItem, right: InboxItem) => activityAt(right) - activityAt(left);
const runningFirst = (left: InboxItem, right: InboxItem) =>
  Number(left.base === "waiting") - Number(right.base === "waiting") || newestFirst(left, right);

/**
 * The search-filtered items split into sections. Attention, Working and Settled list the most
 * recent activity first, Working with the running agents before the waiting ones; Snoozed lists the
 * earliest wake first.
 */
export function buildSections(
  items: readonly InboxItem[],
  records: TriageRecords,
  needle: string,
): InboxSections {
  const search = needle.trim().toLowerCase();
  const grouped: Record<Section, InboxItem[]> = {
    attention: [],
    working: [],
    snoozed: [],
    settled: [],
  };
  for (const item of items) {
    if (matches(item.entry, search)) grouped[sectionOf(item)].push(item);
  }
  const wake = (item: InboxItem) => Date.parse(records[item.key]?.until ?? "") || 0;
  return {
    attention: orderRows(grouped.attention, newestFirst),
    working: orderRows(grouped.working, runningFirst),
    snoozed: orderRows(grouped.snoozed, (left, right) => wake(left) - wake(right)),
    settled: orderRows(grouped.settled, newestFirst),
  };
}

export const SUBAGENT_REQUEST_LABEL = "Subagent needs approval";

export function stateLabel(item: InboxItem): string {
  const { agent } = item.entry;
  if (subagentRequestAt(item) !== null) return SUBAGENT_REQUEST_LABEL;
  const permissionCount = agent.pendingPermissions.length;
  if (permissionCount > 0) {
    return permissionCount === 1 ? "permission" : `${permissionCount} permissions`;
  }
  if (agent.status === "error") return "error";
  if (agent.status === "running") return "running";
  if (agent.status === "initializing") return "starting";
  if (agent.requiresAttention) return agent.attentionReason ?? "attention";
  return agent.status;
}

export type AgentStatus = "permission" | "error" | "running" | "waiting" | "finished";

export const STATUS_LABELS: Record<AgentStatus, string> = {
  permission: "Needs permission",
  error: "Error",
  running: "Working",
  waiting: "Waiting",
  finished: "Finished",
};

/** What the badge on an agent's icon shows; null when nothing is pending, as for settled agents. */
export function statusOf(item: InboxItem): AgentStatus | null {
  const { agent } = item.entry;
  if (sectionOf(item) === "settled") return null;
  if (agent.pendingPermissions.length > 0 || agent.attentionReason === "permission") {
    return "permission";
  }
  if (agent.status === "error" || agent.attentionReason === "error") return "error";
  return item.base === "running" || item.base === "waiting" ? item.base : "finished";
}

/** The badge count, or null when it cannot be trusted yet. A failed or truncated host makes it a lower bound. */
export function attentionSummary(state: {
  items: readonly InboxItem[] | null;
  truncated: boolean;
  failed: boolean;
}): { count: number; lowerBound: boolean } | null {
  if (!state.items) return null;
  const count = state.items.filter((item) => item.needsAttention).length;
  if (count === 0 && state.failed && state.items.length === 0) return null;
  return { count, lowerBound: state.truncated || state.failed };
}

function twoDigits(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * A wake time in the client's local time zone: "14:05" today, "tomorrow 09:00", "Mon 09:00"
 * within a week, else "11/12 09:00". With `bare`, today and tomorrow show the time alone, for a
 * menu whose label already says which day.
 */
export function formatWake(until: number, now: number, bare = false): string {
  const date = new Date(until);
  const time = `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const days = Math.floor((until - startOfToday.getTime()) / (24 * 60 * 60 * 1000));
  if (days === 0) return time;
  if (days === 1) return bare ? time : `tomorrow ${time}`;
  if (days > 1 && days < 7) return `${WEEKDAYS[date.getDay()]} ${time}`;
  return `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}

/**
 * The time from `from` to `to` as "12s", "5m", "3h" or "2d". With `nowBelowMinute`, anything
 * under a minute reads "now".
 */
export function relativeAge(from: number, to: number, nowBelowMinute: boolean): string {
  if (Number.isNaN(from) || Number.isNaN(to)) return "";
  if (nowBelowMinute && to - from < 60_000) return "now";
  return age(from, to);
}
