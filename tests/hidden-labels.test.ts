import { describe, expect, test } from "vitest";
import { attentionSummary, deriveInbox, type InboxItem } from "../client/inbox";
import type { AgentEntry } from "../client/monitor";
import { mergeHostAgents } from "../client/monitor-data";
import {
  DEFAULT_SETTINGS,
  inboxSettingsSchema,
  labelChoices,
  labelFilterOf,
  labelModeOf,
  titleTags,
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
        workspaces: new Map(
          Object.entries(workspaces).map(([id, labels]) => [id, { name: id, labels }]),
        ),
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
  return deriveInbox(
    entries,
    {},
    {
      showSubagents,
      now: NOW,
      baselineAt: NOW,
      labelFilter: { mode: "hide", labels: hiddenLabels },
    },
  );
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

describe("only selected workspace labels", () => {
  const only = (labels: string[], from = entries) =>
    ids(
      deriveInbox(
        from,
        {},
        {
          showSubagents: true,
          now: NOW,
          baselineAt: NOW,
          labelFilter: { mode: "only", labels },
        },
      ),
    );

  test("keeps labelled workspaces and their agents' descendants, on every host", () => {
    // `far` runs in the `work` workspace but belongs to a bot agent.
    expect(only([" BOT "])).toEqual(["beta-bot", "far", "main", "side", "worker"]);
    expect(only(["work"])).toEqual(["dev", "far"]);
    expect(only(["bot", "work"])).toHaveLength(6);
    expect(only(["unused"])).toEqual([]);
  });

  test("agents without a workspace are left out; agents whose labels are unknown stay", () => {
    const data = {
      entries: [entry({ id: "loose", workspaceId: undefined }), entry({ id: "unknown" })],
      truncated: false,
    };
    const { entries: unlabelled } = mergeHostAgents([{ host: ALPHA, data }]);
    expect(only(["bot"], unlabelled)).toEqual(["unknown"]);
  });
});

describe("hidden title starts", () => {
  const agents = [
    entry({ id: "slack", title: "[Slack] DM - hi", ...ATTENTION }),
    entry({ id: "child", title: "Look it up", ...childOf("slack"), ...ATTENTION }),
    entry({ id: "main", title: "Arthur", ...ATTENTION }),
    entry({ id: "about", title: "Fix [Slack] titles", ...ATTENTION }),
    entry({ id: "untitled", title: null, ...ATTENTION }),
  ];
  const shown = (hiddenTitles: string[]) =>
    ids(deriveInbox(agents, {}, { showSubagents: true, now: NOW, baselineAt: NOW, hiddenTitles }));

  test("hides matching agents and their subagents, only at the start of the title", () => {
    expect(DEFAULT_SETTINGS.hiddenTitles).toEqual([]);
    expect(shown([])).toHaveLength(5);
    expect(shown(["[Slack]"])).toEqual(["about", "main", "untitled"]);
    expect(shown([" [slack]  dm"])).toEqual(["about", "main", "untitled"]);
    expect(shown(["[Slack] #"])).toHaveLength(5);
    expect(shown(["  "])).toHaveLength(5);
  });

  test("works together with the label filter", () => {
    const items = deriveInbox(
      entries.map((item) =>
        item.agent.id === "side" ? { ...item, agent: { ...item.agent, title: "[Slack] x" } } : item,
      ),
      {},
      {
        showSubagents: true,
        now: NOW,
        baselineAt: NOW,
        labelFilter: { mode: "only", labels: ["bot"] },
        hiddenTitles: ["[Slack]"],
      },
    );
    expect(ids(items)).toEqual(["beta-bot", "far", "main", "worker"]);
  });

  test("offers bracketed tags that at least two titles start with", () => {
    expect(titleTags(["[Slack] a", " [slack] b", "[Handoff] c", "Fix [Handoff]"])).toEqual([
      "[Slack]",
    ]);
    expect(titleTags(["【周报】一", "【周报】二"])).toEqual(["【周报】"]);
    expect(titleTags(["［飞书］一", "［飞书］二"])).toEqual(["［飞书］"]);
    expect(titleTags(["[]", "[]", "[ open", "[ open", "", ""])).toEqual([]);
  });
});

describe("label settings helpers", () => {
  test("labels hidden before modes existed stay hidden; a new install lists everything", () => {
    expect(labelModeOf(DEFAULT_SETTINGS)).toBe("all");
    expect(labelFilterOf(DEFAULT_SETTINGS)).toBeNull();
    const old = inboxSettingsSchema.parse({ hiddenLabels: ["bot"] });
    expect(labelModeOf(old)).toBe("hide");
    expect(labelFilterOf(old)).toEqual({ mode: "hide", labels: ["bot"] });
  });

  test("each mode uses its own picks, and nothing is filtered until one is made", () => {
    const picks = { hiddenLabels: ["bot"], onlyLabels: ["work"] };
    expect(labelFilterOf({ ...picks, labelMode: "only" })).toEqual({
      mode: "only",
      labels: ["work"],
    });
    expect(labelFilterOf({ ...picks, labelMode: "all" })).toBeNull();
    expect(labelFilterOf({ labelMode: "only", hiddenLabels: ["bot"], onlyLabels: [] })).toBeNull();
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
