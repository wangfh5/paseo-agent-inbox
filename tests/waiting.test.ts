import { describe, expect, test } from "vitest";
import {
  activityAt,
  attentionSummary,
  buildSections,
  deriveInbox,
  SUBAGENT_REQUEST_LABEL,
  sectionOf,
  stateLabel,
  statusOf,
  subagentRequestAt,
  surfaceSubagentRequests,
} from "../client/inbox";
import type { AgentEntry, AgentSnapshot } from "../client/monitor";
import { baseStateOf, obsoleteKeys, settleRecord, snoozeRecord } from "../client/triage";
import { buildObservation } from "../client/use-inbox";
import type { TriageRecords } from "../shared/triage-settings";
import { BETA, childOf, entry, finished, permission } from "./fixtures";

const PROMPT = "2026-11-03T09:00:00.000Z";
const ENDED = "2026-11-03T09:10:00.000Z";
const NOW = Date.parse("2026-11-03T10:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const PARENT = "srv-alpha/P";

/** The agent of the report: its turn ended unread while it still waits on a subagent. */
const waiting = finished(ENDED, {
  id: "P",
  title: "Lead",
  lastUserMessageAt: PROMPT,
  waitingOn: 1,
});
const parent = (overrides: Partial<AgentSnapshot> = {}) => entry({ ...waiting, ...overrides });
const asks = (...ids: string[]) => ({ pendingPermissions: ids.map(permission) as never });
const child = (id: string, overrides: Partial<AgentSnapshot> = {}, of = "P") =>
  entry({ id, title: `Sub ${id}`, ...childOf(of), ...overrides });

/** The list as `useInbox` builds it. */
function inbox(
  raw: AgentEntry[],
  records: TriageRecords = {},
  options: Partial<Parameters<typeof deriveInbox>[2]> = {},
) {
  const all = { showSubagents: false, now: NOW, baselineAt: 0, ...options };
  const entries = all.showSubagents ? raw : surfaceSubagentRequests(raw, all);
  const items = deriveInbox(entries, records, all);
  const item = (key = PARENT) => {
    const found = items.find((candidate) => candidate.key === key);
    if (!found) throw new Error(`${key} is not listed`);
    return found;
  };
  return {
    items,
    item,
    section: (key?: string) => sectionOf(item(key)),
    pruned: (observedAt = NOW + HOUR) =>
      obsoleteKeys(records, buildObservation(entries, ["srv-alpha", "srv-beta"], observedAt), NOW),
  };
}

describe("waiting agents", () => {
  test("the agent's own request and error still come first, then a running turn", () => {
    expect(baseStateOf(parent(asks("p1")).agent)).toBe("attention");
    expect(baseStateOf(parent({ attentionReason: "error" }).agent)).toBe("attention");
    expect(baseStateOf(parent({ status: "running" }).agent)).toBe("running");
  });

  test("an ended turn that still waits is Working, not a result", () => {
    const { items, item, section } = inbox([parent()]);
    expect(section()).toBe("working");
    expect(statusOf(item())).toBe("waiting");
    expect(activityAt(item())).toBe(Date.parse(ENDED));
    expect(attentionSummary({ items, truncated: false, failed: false })?.count).toBe(0);
  });

  test("they come after the running agents, however recent", () => {
    const running = entry({ id: "R", status: "running", updatedAt: PROMPT });
    const { items } = inbox([parent({ updatedAt: "2026-11-03T09:59:00.000Z" }), running]);
    expect(buildSections(items, {}, "").working.map((row) => row.item.entry.agent.id)).toEqual([
      "R",
      "P",
    ]);
  });

  test("without `waitingOn`, counted background work decides; without either, nothing changes", () => {
    const old = (backgroundWork?: AgentSnapshot["backgroundWork"]) =>
      baseStateOf(parent({ waitingOn: undefined, backgroundWork }).agent);
    expect(old({ count: 2 })).toBe("waiting");
    expect(old({ count: 2, runningCount: 1 })).toBe("waiting");
    expect(old({ count: 1, runningCount: 0 })).toBe("attention");
    expect(old()).toBe("attention");
    expect(baseStateOf(parent({ waitingOn: 0, backgroundWork: { count: 1 } }).agent)).toBe(
      "attention",
    );
  });

  test("full cycle: prompt, wait, woken by the subagent, finish", () => {
    const at = (overrides: Partial<AgentSnapshot>) => inbox([parent(overrides)]).section();
    expect(at({ status: "running", waitingOn: 0 })).toBe("working");
    expect(at({})).toBe("working");
    // The report that wakes it is no user prompt, so `lastUserMessageAt` stays.
    expect(at({ status: "running" })).toBe("working");
    const report = "2026-11-03T09:40:00.000Z";
    expect(at({ waitingOn: 0, attentionTimestamp: report })).toBe("attention");
    // Reading the result does not settle it.
    expect(at({ waitingOn: 0, requiresAttention: false, attentionReason: null })).toBe("attention");
  });

  test("a Settle or Snooze survives the wait and applies again after it", () => {
    const done = parent({ waitingOn: 0 }).agent;
    for (const [record, section] of [
      [settleRecord(done, NOW), "settled"],
      [snoozeRecord(done, NOW, NOW + HOUR), "snoozed"],
    ] as const) {
      const records = { [PARENT]: record };
      const during = inbox([parent()], records);
      expect(during.section()).toBe("working");
      expect(during.pruned()).toEqual([]);
      const report = { waitingOn: 0, attentionTimestamp: "2026-11-03T09:40:00.000Z" };
      expect(inbox([parent(report)], records).section()).toBe(section);
    }
  });
});

describe("a request from a hidden subagent", () => {
  const blocked = child("S", { status: "running", ...asks("r1") });

  test("keeps the waiting parent in Needs attention and says why", () => {
    const { items, item, section } = inbox([parent(), blocked]);
    expect(section()).toBe("attention");
    expect(statusOf(item())).toBe("permission");
    expect(stateLabel(item())).toBe(SUBAGENT_REQUEST_LABEL);
    expect(attentionSummary({ items, truncated: false, failed: false })?.count).toBe(1);
  });

  test("reaches the top agent from a nested subagent and from another host", () => {
    const middle = child("M", { waitingOn: 1 });
    expect(inbox([parent(), middle, child("S", asks("r1"), "M")]).section()).toBe("attention");
    const remote = entry({ id: "S", ...childOf("P", "srv-alpha"), ...asks("r1") }, BETA);
    expect(inbox([parent(), remote]).section()).toBe("attention");
    const elsewhere = entry({ id: "S", ...childOf("P"), ...asks("r1") }, BETA);
    expect(inbox([parent(), elsewhere]).section()).toBe("working");
  });

  test("a shown subagent asks for itself, and the parent keeps waiting", () => {
    const { section, item } = inbox([parent(), blocked], {}, { showSubagents: true });
    expect(section()).toBe("working");
    expect(subagentRequestAt(item())).toBeNull();
    expect(section("srv-alpha/S")).toBe("attention");
  });

  test("filtered or archived subagents are left alone", () => {
    expect(inbox([parent(), blocked], {}, { hiddenTitles: ["Sub"] }).section()).toBe("working");
    const labelled = { ...blocked, workspaceLabels: ["bot"] } as AgentEntry;
    const labelFilter = { mode: "hide" as const, labels: ["bot"] };
    expect(inbox([parent(), labelled], {}, { labelFilter }).section()).toBe("working");
    const archived = child("S", { ...asks("r1"), archivedAt: ENDED });
    expect(inbox([parent(), archived]).section()).toBe("working");
  });

  test("reaches you while the parent itself runs, until it is answered", () => {
    const running = parent({ status: "running" });
    const { items, item, section } = inbox([running, blocked]);
    expect(section()).toBe("attention");
    expect(stateLabel(item())).toBe(SUBAGENT_REQUEST_LABEL);
    expect(attentionSummary({ items, truncated: false, failed: false })?.count).toBe(1);

    const granted = child("S", { status: "running" });
    expect(inbox([running, granted]).section()).toBe("working");
    expect(statusOf(inbox([running, granted]).item())).toBe("running");

    // Settled instead: quiet for this request, but not for the result after it.
    const records = { [PARENT]: settleRecord(item().entry.agent, NOW) };
    expect(inbox([running, blocked], records).section()).toBe("settled");
    expect(inbox([running, granted], records).section()).toBe("working");
    expect(inbox([parent({ waitingOn: 0 })], records).section()).toBe("attention");
  });

  test("reaches you when the parent stopped without waiting for the subagent", () => {
    const stopped = parent({ waitingOn: 0 });
    const records = { [PARENT]: settleRecord(stopped.agent, NOW) };
    expect(inbox([stopped], records).section()).toBe("settled");
    const asked = inbox([stopped, blocked], records);
    expect(asked.section()).toBe("attention");
    expect(stateLabel(asked.item())).toBe(SUBAGENT_REQUEST_LABEL);
  });

  test("Settle and Snooze cover this request but not a later one", () => {
    const agent = inbox([parent(), blocked]).item().entry.agent;
    for (const [record, section] of [
      [settleRecord(agent, NOW), "settled"],
      [snoozeRecord(agent, NOW, NOW + HOUR), "snoozed"],
    ] as const) {
      const records = { [PARENT]: record };
      const same = inbox([parent(), blocked], records);
      expect(same.section()).toBe(section);
      expect(same.pruned()).toEqual([]);
      // Granted: the parent waits again, and the record still holds.
      const granted = inbox([parent(), child("S", { status: "running" })], records);
      expect(granted.section()).toBe("working");
      expect(granted.pruned()).toEqual([]);
      // Another request, even one another subagent gave the same id, ends the record for good.
      for (const later of [child("S", asks("r2")), child("T", asks("r1"))]) {
        const next = inbox([parent(), blocked, later], records);
        expect(next.section()).toBe("attention");
        expect(next.pruned()).toEqual([PARENT]);
      }
    }
  });

  test("joins an error or request of the parent's own", () => {
    const failed = parent({ status: "error", lastError: "overloaded" });
    const both = inbox([failed, blocked]);
    expect(both.section()).toBe("attention");
    expect(stateLabel(both.item())).toBe(SUBAGENT_REQUEST_LABEL);

    // Settled on its own request; the subagent asks afterwards.
    const own = parent(asks("p1"));
    const records = { [PARENT]: settleRecord(own.agent, NOW) };
    expect(inbox([own], records).section()).toBe("settled");
    const later = inbox([own, blocked], records);
    expect(later.section()).toBe("attention");
    expect(later.item().entry.agent.pendingPermissions.map(({ id }) => id)).toEqual([
      "p1",
      "srv-alpha/S:r1",
    ]);
    expect(later.pruned()).toEqual([PARENT]);
  });

  test("a settled error stays settled once the request beside it is answered", () => {
    const failed = parent({ status: "error", lastError: "overloaded" });
    const settled = settleRecord(inbox([failed, blocked]).item().entry.agent, NOW);
    const records = { [PARENT]: settled };
    const answered = inbox([failed, child("S", { status: "running" })], records);
    expect(answered.section()).toBe("settled");
    expect(answered.pruned()).toEqual([]);
  });

  test("a Settle on a request does not cover the result after it", () => {
    const own = parent({ waitingOn: 0, ...asks("p1") });
    const surfaced = inbox([parent(), blocked]).item().entry;
    for (const { agent } of [own, surfaced]) {
      const records = { [PARENT]: settleRecord(agent, NOW) };
      const running = inbox([parent({ status: "running" })], records);
      expect(running.section()).toBe("working");
      expect(running.pruned()).toEqual([]);
      const done = inbox([parent({ waitingOn: 0 })], records);
      expect(done.section()).toBe("attention");
      expect(done.pruned()).toEqual([PARENT]);
    }
  });

  test("is as old as the request, not as the subagent's last unread result", () => {
    const updatedAt = "2026-11-03T09:50:00.000Z";
    const stale = child("S", { ...finished(PROMPT), ...asks("r1"), updatedAt });
    expect(activityAt(inbox([parent(), stale]).item())).toBe(Date.parse(updatedAt));
  });

  test("a parent cycle or an unlisted parent changes nothing", () => {
    const loop = [child("A", asks("r1"), "B"), child("B", {}, "A")];
    expect(surfaceSubagentRequests(loop, {})).toBe(loop);
    const orphan = [child("S", asks("r1"), "gone")];
    expect(surfaceSubagentRequests(orphan, {})).toBe(orphan);
  });
});
