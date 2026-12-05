import type { AttentionSignature, TriageRecord, TriageRecords } from "../shared/triage-settings";

/** The snapshot fields triage reads. Everything else (title, updatedAt, labels) is ignored. */
export type AttentionSource = {
  status: string;
  requiresAttention?: boolean;
  attentionReason?: "finished" | "error" | "permission" | null;
  attentionTimestamp?: string | null;
  pendingPermissions: readonly { id: string }[];
  lastUserMessageAt: string | null;
  createdAt?: string;
  lastError?: string;
  archivedAt?: string | null;
};

export type BaseState = "attention" | "running" | "idle";

/**
 * Paseo's own classification, in the order of the native `deriveAgentStateBucket`: a pending
 * permission or an error wins, then running, then the native attention flag. `closed` means the
 * runtime is unloaded but the agent is resumable, so it is idle, not archived, and still needs
 * attention when it finished unread.
 */
export function baseStateOf(agent: AttentionSource): BaseState {
  if (agent.pendingPermissions.length > 0 || agent.attentionReason === "permission") {
    return "attention";
  }
  if (agent.status === "error" || agent.attentionReason === "error") return "attention";
  if (agent.status === "running" || agent.status === "initializing") return "running";
  if (agent.requiresAttention) return "attention";
  return "idle";
}

export function signatureOf(agent: AttentionSource): AttentionSignature {
  return {
    attention: agent.requiresAttention
      ? `${agent.attentionReason ?? "attention"}@${agent.attentionTimestamp ?? "?"}`
      : null,
    permissions: agent.pendingPermissions.map((permission) => permission.id).sort(),
    user: agent.lastUserMessageAt ?? null,
    error: agent.status === "error" ? agent.lastError?.trim() || "error" : null,
  };
}

export type NewEvent = "permission" | "error" | "task";

/**
 * The most important event in `current` that `stored` did not contain, or null when nothing new
 * needs the user: a repeated sync, reconnect, title change or other metadata update, and also a
 * turn the user did not start. Heartbeats, schedules and messages from other agents run turns
 * without a user prompt (Paseo records them as system notifications, so `lastUserMessageAt` does
 * not move); finishing one only re-stamps native attention, which is not an event here. A turn
 * the user started is a `task`; a permission request or an error is always an event.
 */
export function newEventSince(
  stored: AttentionSignature,
  current: AttentionSignature,
): NewEvent | null {
  if (current.permissions.some((id) => !stored.permissions.includes(id))) return "permission";
  const newAttention = current.attention !== null && current.attention !== stored.attention;
  if (newAttention && current.attention?.startsWith("permission@")) return "permission";
  if (newAttention && current.attention?.startsWith("error@")) return "error";
  if (current.error !== null && current.error !== stored.error) return "error";
  if (current.user !== null && current.user !== stored.user) return "task";
  return null;
}

/** Events that end a snooze early. Every new event qualifies; plain status refreshes never do. */
export function wakesSnooze(event: NewEvent | null): boolean {
  return event !== null;
}

export type TriageState = "settled" | "snoozed" | null;

function isRunning(agent: AttentionSource): boolean {
  return baseStateOf(agent) === "running";
}

/**
 * True when the agent finished a turn the user has not settled yet. A turn starts with a user
 * prompt (`lastUserMessageAt`, else `createdAt`) and stays unsettled after it finishes until the
 * user settles it, however it was read: opening the chat clears Paseo's unread flag but not this.
 * Turns from before `baselineAt`, when the inbox started tracking, count as settled so existing
 * idle agents do not flood the queue.
 */
export function hasUnsettledTurn(agent: AttentionSource, baselineAt: number): boolean {
  if (isRunning(agent)) return false;
  const startedAt = Date.parse(agent.lastUserMessageAt ?? agent.createdAt ?? "");
  return startedAt > baselineAt;
}

/**
 * Whether the inbox would show this agent in Needs attention without any triage record: Paseo's
 * own attention (a pending permission, an error, an unread finished turn) or a turn the user has
 * not settled. Running agents are working, not waiting.
 */
export function wantsAttention(agent: AttentionSource, baselineAt: number): boolean {
  return baseStateOf(agent) === "attention" || hasUnsettledTurn(agent, baselineAt);
}

/**
 * Whether a record still holds, ignoring whether the agent is running right now. A record holds
 * until the agent shows a new event (a user prompt, a permission request or an error); reading the
 * chat is not an event, nor is a heartbeat or other automated turn finishing. A snooze also ends at
 * its wake time, after which those automated turns surface again through Paseo's unread flag.
 */
export function recordHolds(record: TriageRecord, agent: AttentionSource, now: number): boolean {
  if (record.kind === "snoozed") {
    const until = record.until ? Date.parse(record.until) : Number.NaN;
    if (!(until > now)) return false;
  }
  return !wakesSnooze(newEventSince(record.sig, signatureOf(agent)));
}

/** The user's triage of this agent as shown now. A running agent shows as working instead. */
export function effectiveTriage(
  record: TriageRecord | undefined,
  agent: AttentionSource,
  now: number,
): TriageState {
  if (!record || isRunning(agent)) return null;
  return recordHolds(record, agent, now) ? record.kind : null;
}

export function settleRecord(agent: AttentionSource, now: number): TriageRecord {
  return { kind: "settled", at: new Date(now).toISOString(), until: null, sig: signatureOf(agent) };
}

export function snoozeRecord(agent: AttentionSource, now: number, until: number): TriageRecord {
  return {
    kind: "snoozed",
    at: new Date(now).toISOString(),
    until: new Date(until).toISOString(),
    sig: signatureOf(agent),
  };
}

export type SnoozePreset = "1h" | "3h" | "evening" | "tomorrow" | "nextWeek";

const HOUR_MS = 60 * 60 * 1000;
const EVENING_HOUR = 18;
const MORNING_HOUR = 9;

function atLocal(now: number, addDays: number, hour: number): number {
  const date = new Date(now);
  date.setDate(date.getDate() + addDays);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

/**
 * Absolute wake time for a preset, in the client's local time: "evening" is 18:00 today,
 * "tomorrow" 09:00 on the next day, "nextWeek" 09:00 on the coming Monday (a week out on Mondays).
 */
export function snoozeUntil(preset: SnoozePreset, now: number): number {
  switch (preset) {
    case "1h":
      return now + HOUR_MS;
    case "3h":
      return now + 3 * HOUR_MS;
    case "evening":
      return atLocal(now, 0, EVENING_HOUR);
    case "tomorrow":
      return atLocal(now, 1, MORNING_HOUR);
    case "nextWeek": {
      const daysToMonday = (8 - new Date(now).getDay()) % 7 || 7;
      return atLocal(now, daysToMonday, MORNING_HOUR);
    }
  }
}

const PRESET_LABELS: Record<SnoozePreset, string> = {
  "1h": "In 1 hour",
  "3h": "In 3 hours",
  evening: "This evening",
  tomorrow: "Tomorrow",
  nextWeek: "Next week",
};

/** The menu's presets with their wake times. "This evening" is offered only before 18:00. */
export function snoozeOptions(now: number): { id: SnoozePreset; label: string; until: number }[] {
  const presets: SnoozePreset[] = ["1h", "3h", "evening", "tomorrow", "nextWeek"];
  return presets
    .map((id) => ({ id, label: PRESET_LABELS[id], until: snoozeUntil(id, now) }))
    .filter((option) => option.until > now);
}

export type DurationUnit = "minutes" | "hours" | "days";

const UNIT_MS: Record<DurationUnit, number> = {
  minutes: 60 * 1000,
  hours: HOUR_MS,
  days: 24 * HOUR_MS,
};

export type CustomSnooze =
  | { mode: "datetime"; date: string; time: string }
  | { mode: "duration"; amount: string; unit: DurationUnit };

/**
 * The wake time a custom snooze form describes, or the reason it cannot be used. Dates are
 * `YYYY-MM-DD` and times `HH:MM` (24h) in local time; the result must be in the future.
 */
export function parseCustomSnooze(
  input: CustomSnooze,
  now: number,
): { until: number } | { error: string } {
  let until: number;
  if (input.mode === "duration") {
    const amount = Number(input.amount.trim());
    if (!input.amount.trim() || !Number.isFinite(amount) || amount <= 0) {
      return { error: "Enter a positive number" };
    }
    until = now + Math.round(amount * UNIT_MS[input.unit]);
  } else {
    const date = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input.date.trim());
    if (!date) return { error: "Date must look like 2026-11-04" };
    const time = /^(\d{1,2}):(\d{2})$/.exec(input.time.trim());
    if (!time) return { error: "Time must look like 14:30" };
    const [year, month, day] = [Number(date[1]), Number(date[2]), Number(date[3])];
    const [hours, minutes] = [Number(time[1]), Number(time[2])];
    if (hours > 23 || minutes > 59) return { error: "Time must look like 14:30" };
    const local = new Date(year, month - 1, day, hours, minutes, 0, 0);
    if (local.getMonth() !== month - 1 || local.getDate() !== day) {
      return { error: "That date does not exist" };
    }
    until = local.getTime();
  }
  if (until <= now) return { error: "Pick a time in the future" };
  return { until };
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Form defaults: one hour from now, as local `YYYY-MM-DD` and `HH:MM`. */
export function customSnoozeDefaults(now: number): { date: string; time: string } {
  const date = new Date(now + HOUR_MS);
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

/** The earliest future snooze wake time, so a view can re-render exactly when one expires. */
export function nextWakeAt(records: TriageRecords, now: number): number | null {
  let next: number | null = null;
  for (const record of Object.values(records)) {
    if (record.kind !== "snoozed" || !record.until) continue;
    const until = Date.parse(record.until);
    if (until > now && (next === null || until < next)) next = until;
  }
  return next;
}

export type TriageOp =
  | { type: "set"; key: string; record: TriageRecord }
  | { type: "delete"; key: string };

export function applyOps(records: TriageRecords, ops: readonly TriageOp[]): TriageRecords {
  if (ops.length === 0) return records;
  const next: Record<string, TriageRecord> = { ...records };
  for (const op of ops) {
    if (op.type === "set") next[op.key] = op.record;
    else delete next[op.key];
  }
  return next;
}

/** What the client currently sees: agents by inbox key, and hosts whose full list loaded. */
export type Observation = {
  agents: ReadonlyMap<string, AttentionSource>;
  completeHosts: ReadonlySet<string>;
};

/** Records for agents nobody can observe (host offline for a long time) expire after this. */
export const UNOBSERVED_RECORD_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * How long a record survives after its agent stops appearing in a host's list. A list that loads
 * but momentarily carries no agents (relay reconnect, a workspace page still loading, a filtered
 * page) must not delete a record the user just wrote, so absence is only trusted after this grace.
 */
export const MISSING_AGENT_GRACE_MS = 10 * 60 * 1000;

/**
 * Keys whose record can never apply again. Dropping them is what makes "a new event ends the
 * settle" permanent: without it, a permission that appeared and resolved would let an old settle
 * hide the next turn. An agent that is missing from a fully listed host was archived or deleted.
 * Agents on offline, failed or truncated hosts keep their records until the TTL.
 *
 * `protectedKeys` are the records the caller is writing right now. They survive a missing agent
 * in the same write: a transient or empty snapshot must not eat the settle or snooze the user just
 * made. A record whose agent is present is still evaluated normally, so settling from a stale card
 * cannot hide a turn that started after it.
 */
export function obsoleteKeys(
  records: TriageRecords,
  observation: Observation,
  now: number,
  protectedKeys: ReadonlySet<string> = new Set(),
): string[] {
  const obsolete: string[] = [];
  // A "complete" host that reports zero agents is a snapshot to distrust, not evidence of
  // deletion: the same host may report its roster a moment later.
  const seenHosts = new Set<string>();
  for (const key of observation.agents.keys()) {
    const slash = key.indexOf("/");
    if (slash > 0) seenHosts.add(key.slice(0, slash));
  }
  for (const [key, record] of Object.entries(records)) {
    const agent = observation.agents.get(key);
    if (agent) {
      if (agent.archivedAt || !recordHolds(record, agent, now)) obsolete.push(key);
      continue;
    }
    if (protectedKeys.has(key)) continue;
    const serverId = key.slice(0, key.indexOf("/"));
    if (!observation.completeHosts.has(serverId)) {
      if (now - Date.parse(record.at) > UNOBSERVED_RECORD_TTL_MS) obsolete.push(key);
      continue;
    }
    if (!seenHosts.has(serverId)) {
      // The whole host reported no agents: treat that as a snapshot to distrust, not as deletion.
      // Fall back to the long TTL so records still do not live forever.
      if (now - Date.parse(record.at) > UNOBSERVED_RECORD_TTL_MS) obsolete.push(key);
      continue;
    }
    if (now - Date.parse(record.at) > MISSING_AGENT_GRACE_MS) obsolete.push(key);
  }
  return obsolete;
}

function sameRecords(left: TriageRecords, right: TriageRecords): boolean {
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((key) => left[key] === right[key]);
}

/**
 * The document to save: the user's pending ops applied in order, then records that can never
 * apply again removed. Null when the saved document is already correct, so idle clients write
 * nothing. Ops are re-applied to the freshest saved document on every attempt, which makes a
 * revision conflict with another client safe to retry.
 */
export function planTriageWrite(
  saved: TriageRecords,
  ops: readonly TriageOp[],
  observation: Observation | null,
  now: number,
): TriageRecords | null {
  // A client on a relay can hold a snapshot that is a few seconds behind the daemon. Re-sign a
  // fresh action against the live agent when the only difference is a turn that started *before*
  // the user acted: they settled the row they saw, and a prompt already running then is not news.
  // A turn that starts after the click still survives (newEventSince keeps it).
  const stamped = ops.map((op) => (op.type === "set" ? resignPredating(op, observation) : op));
  let next = applyOps(saved, stamped);
  if (observation) {
    const stale = obsoleteKeys(next, observation, now, new Set(stamped.map((op) => op.key)));
    if (stale.length > 0)
      next = applyOps(
        next,
        stale.map((key) => ({ type: "delete", key })),
      );
  }
  return sameRecords(next, saved) ? null : next;
}

/** A prompt this close before the click is relay lag, not a turn the user chose to skip. */
const MAX_SNAPSHOT_LAG_MS = 15 * 60 * 1000;

function resignPredating(
  op: Extract<TriageOp, { type: "set" }>,
  observation: Observation | null,
): Extract<TriageOp, { type: "set" }> {
  if (!observation) return op;
  const agent = observation.agents.get(op.key);
  if (!agent) return op;
  const live = signatureOf(agent);
  if (newEventSince(op.record.sig, live) !== "task") return op;
  const clickedAt = Date.parse(op.record.at);
  const promptedAt = Date.parse(live.user ?? "");
  // Only a prompt that existed just before the click is folded in. A prompt after it stays
  // visible, and so does one old enough that the user could reasonably have seen it already.
  if (!(promptedAt < clickedAt && clickedAt - promptedAt <= MAX_SNAPSHOT_LAG_MS)) return op;
  return { ...op, record: { ...op.record, sig: live } };
}
