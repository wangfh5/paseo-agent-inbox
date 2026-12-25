import { describe, expect, test } from "vitest";
import { attentionSummary, deriveInbox, type InboxItem } from "../client/inbox";
import type { AgentEntry } from "../client/monitor";
import { mergeHostAgents } from "../client/monitor-data";
import {
  DEFAULT_SETTINGS,
  labelChoices,
  labelRule,
  setLabelRule,
  toggleLabel,
} from "../shared/inbox-settings";
import { ALPHA, BETA, childOf, entry, finished } from "./fixtures";

const NOW = Date.parse("2026-11-03T10:00:00.000Z");
const ATTENTION = finished("2026-11-03T09:00:00Z");

/** Entries as the monitor merges them: tagged with host and workspace labels. */
function merged(
  hosts: ReadonlyArray<{
    host: typeof ALPHA;
    agents: AgentEntry[];
    workspaces: Record<string, string[]>;
  }>,
) {
  return mergeHostAgents(
    hosts.map(({ host, agents, workspaces }) => ({
      host,
      data: {
        entries: agents,
        truncated: false,
        activeWorkspaceIds: new Set(Object.keys(workspaces)),
        workspaceLabels: new Map(Object.entries(workspaces)),
      },
    })),
  );
}

// `bot` workspace: a main chat with a subagent, and a side chat. `dev`: a plain agent.
const { entries, labelsInUse } = merged([
  {
    host: ALPHA,
    agents: [
      entry({ id: "main", workspaceId: "bot-ws", ...ATTENTION }),
      entry({ id: "worker", workspaceId: "bot-ws", ...childOf("main"), ...ATTENTION }),
      entry({ id: "side", workspaceId: "bot-ws", ...ATTENTION }),
      entry({ id: "dev", workspaceId: "dev-ws", ...ATTENTION }),
      // A child of a bot agent that runs in another workspace.
      entry({ id: "far", workspaceId: "dev-ws", ...childOf("main"), ...ATTENTION }),
    ],
    workspaces: { "bot-ws": ["Bot"], "dev-ws": ["work"] },
  },
  {
    host: BETA,
    agents: [entry({ id: "beta-bot", workspaceId: "b1", ...ATTENTION })],
    workspaces: { b1: [" bot "] },
  },
]);

function derive(hiddenLabels: string[], showSubagents = true): InboxItem[] {
  return deriveInbox(entries, {}, { showSubagents, now: NOW, baselineAt: NOW, hiddenLabels });
}

const ids = (items: readonly InboxItem[]) => items.map((item) => item.entry.agent.id).sort();

describe("hidden workspace labels", () => {
  test("default is an empty list, which changes nothing", () => {
    expect(DEFAULT_SETTINGS.hiddenLabels).toEqual([]);
    expect(ids(derive([]))).toEqual(["beta-bot", "dev", "far", "main", "side", "worker"]);
    expect(
      deriveInbox(entries, {}, { showSubagents: true, now: NOW, baselineAt: NOW }).length,
    ).toBe(6);
  });

  test("a labelled workspace's agents and every descendant leave the inbox on every host", () => {
    expect(ids(derive(["bot"]))).toEqual(["dev"]);
    expect(ids(derive(["bot"], false))).toEqual(["dev"]);
  });

  test("matching trims and ignores case, like Paseo", () => {
    expect(ids(derive(["  BOT "]))).toEqual(["dev"]);
    expect(ids(derive(["WORK"]))).toEqual(["beta-bot", "main", "side", "worker"]);
  });

  test("counts and subagent tallies exclude hidden agents", () => {
    const visible = derive(["bot"]);
    expect(attentionSummary({ items: visible, truncated: false, failed: false })).toEqual({
      count: 1,
      lowerBound: false,
    });
    // `far` is hidden with its parent, and a hidden child is not tallied under a shown parent.
    const workHidden = derive(["work"]);
    expect(workHidden.find((item) => item.entry.agent.id === "main")?.subagents).toBe(1);
    expect(attentionSummary({ items: workHidden, truncated: false, failed: false })?.count).toBe(4);
  });

  test("labels in use are listed once per label across hosts", () => {
    expect(labelsInUse).toEqual(["Bot", "work"]);
  });
});

describe("only workspace labels", () => {
  const only = (onlyLabels: string[], hiddenLabels: string[] = [], from = entries) =>
    ids(
      deriveInbox(
        from,
        {},
        { showSubagents: true, now: NOW, baselineAt: NOW, hiddenLabels, onlyLabels },
      ),
    );

  test("default is an empty list, which changes nothing", () => {
    expect(DEFAULT_SETTINGS.onlyLabels).toEqual([]);
    expect(only([])).toHaveLength(6);
  });

  test("keeps labelled workspaces and their agents' descendants, on every host", () => {
    // `far` runs in the `work` workspace but belongs to a bot agent.
    expect(only([" BOT "])).toEqual(["beta-bot", "far", "main", "side", "worker"]);
    expect(only(["work"])).toEqual(["dev", "far"]);
    expect(only(["bot", "work"])).toHaveLength(6);
    expect(only(["unused"])).toEqual([]);
  });

  test("hidden labels win", () => {
    expect(only(["work"], ["bot"])).toEqual(["dev"]);
    expect(only(["bot"], ["bot"])).toEqual([]);
  });

  test("agents without a workspace are left out; agents whose labels are unknown stay", () => {
    const data = {
      entries: [entry({ id: "loose", workspaceId: undefined }), entry({ id: "unknown" })],
      truncated: false,
    };
    const { entries: unlabelled } = mergeHostAgents([{ host: ALPHA, data }]);
    expect(only(["bot"], [], unlabelled)).toEqual(["unknown"]);
  });
});

describe("label settings helpers", () => {
  test("a label has one rule at a time, matched case-insensitively", () => {
    const start = { hiddenLabels: ["bot"], onlyLabels: ["work"] };
    expect(["Bot", "WORK", "x"].map((name) => labelRule(start, name))).toEqual([
      "hide",
      "only",
      "default",
    ]);
    expect(setLabelRule(start, "Bot", "only")).toEqual({
      hiddenLabels: [],
      onlyLabels: ["work", "Bot"],
    });
    expect(setLabelRule(start, "Work", "default")).toEqual({
      hiddenLabels: ["bot"],
      onlyLabels: [],
    });
  });

  test("choices merge labels in use with saved ones, case-insensitively", () => {
    expect(labelChoices(["Bot", "work"], ["bot", "old"])).toEqual(["Bot", "work", "old"]);
  });

  test("toggling adds once and removes any spelling", () => {
    expect(toggleLabel(["BOT"], " bot ", true)).toEqual(["bot"]);
    expect(toggleLabel(["BOT", "x"], "bot", false)).toEqual(["x"]);
    expect(toggleLabel([], "  ", true)).toEqual([]);
  });
});
