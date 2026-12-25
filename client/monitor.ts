import type { getPaseoClient } from "@getpaseo/plugin/client";

export type PaseoApi = ReturnType<typeof getPaseoClient>;
export type AgentEntry = Awaited<ReturnType<PaseoApi["agents"]["list"]>>["entries"][number];
export type AgentSnapshot = AgentEntry["agent"];

export type HostScope = {
  serverId: string;
  label: string;
};

/**
 * Entries tagged by the host they were listed from, and with the labels of their workspace when
 * the host's workspace list had it.
 */
export type ScopedAgentEntry = AgentEntry & {
  hostScope?: HostScope;
  workspaceLabels?: readonly string[];
  workspaceName?: string;
  /** Set by `surfaceSubagentRequests`: epoch ms of a hidden subagent's request for approval. */
  subagentRequestAt?: number;
};

export type WorkspaceInfo = { name: string; labels: readonly string[] };

export function withHostScope(
  entry: AgentEntry,
  host: HostScope,
  workspace?: WorkspaceInfo,
): ScopedAgentEntry {
  return workspace
    ? {
        ...entry,
        hostScope: host,
        workspaceLabels: workspace.labels,
        workspaceName: workspace.name,
      }
    : { ...entry, hostScope: host };
}

/** The labels of the agent's workspace; null when its host's workspace list did not have it. */
export function workspaceLabelsOf(entry: AgentEntry): readonly string[] | null {
  const labels = (entry as ScopedAgentEntry).workspaceLabels;
  return labels ?? (entry.agent.workspaceId ? null : []);
}

export function hostOf(entry: AgentEntry): HostScope | null {
  const scope = (entry as ScopedAgentEntry).hostScope;
  return scope && typeof scope.serverId === "string" ? scope : null;
}

/** The inbox identity of an agent: agent ids are only unique per daemon. */
export function agentKey(serverId: string, agentId: string): string {
  return `${serverId}/${agentId}`;
}

export const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";
export const PARENT_SERVER_ID_LABEL = "paseo.parent-server-id";

function trimmed(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * The agent's parent as a (host, agent) pair, or null for a root. Read from the agent's own
 * metadata: the first-class `parentAgentId` field (Paseo 0.15+) or the `paseo.parent-agent-id`
 * label (0.13/0.14). An absent server label means the parent lives on `hostId`. Detaching an agent
 * removes these labels, so a detached agent is a root again.
 */
export function parentAddress(
  agent: AgentSnapshot,
  hostId: string,
): { serverId: string; agentId: string } | null {
  const agentId =
    trimmed(
      "parentAgentId" in agent ? (agent as { parentAgentId?: unknown }).parentAgentId : null,
    ) ?? trimmed(agent.labels?.[PARENT_AGENT_ID_LABEL]);
  if (!agentId) return null;
  return { serverId: trimmed(agent.labels?.[PARENT_SERVER_ID_LABEL]) ?? hostId, agentId };
}

/** The other host that delegated this agent, or null when it has no parent or a local one. */
export function delegatedFromServerId(agent: AgentSnapshot, hostId: string): string | null {
  const parent = parentAddress(agent, hostId);
  return parent && parent.serverId !== hostId ? parent.serverId : null;
}

export function age(since: number, now: number): string {
  if (Number.isNaN(since)) return "";
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/** What Paseo's sidebar calls an agent without a project (0.22+). Searchable, but not shown. */
export const NO_PROJECT = "No project";

const DEFAULT_BRANCHES = new Set(["main", "master"]);

/** Case, spaces and ASCII punctuation aside, so "paper-manager" equals "Paper manager". */
function nameKey(name: string): string {
  return name.toLowerCase().replace(/[\s!-/:-@[-`{-~]+/g, "");
}

/**
 * Where an agent runs: "project / workspace", and its branch. The workspace and the branch are
 * left out when they are a default branch or repeat a name already shown. Without a project, the
 * icon says so and only the workspace is named.
 */
export function placeOf(entry: AgentEntry): { place: string | null; branch: string | null } {
  const { project } = entry;
  if (!project) {
    const name = (entry as ScopedAgentEntry).workspaceName?.trim();
    return { place: name && nameKey(name) !== nameKey(title(entry)) ? name : null, branch: null };
  }
  const shown = [project.projectName];
  const adds = (name: string | null | undefined): name is string =>
    Boolean(name) &&
    !DEFAULT_BRANCHES.has((name ?? "").toLowerCase()) &&
    !shown.some((other) => nameKey(other) === nameKey(name ?? ""));
  const workspace = project.workspaceName?.trim();
  if (adds(workspace)) shown.push(workspace);
  const branch = project.checkout.isGit ? project.checkout.currentBranch : null;
  return { place: shown.join(" / "), branch: adds(branch) ? branch : null };
}

export function title(entry: AgentEntry): string {
  const explicit = entry.agent.title?.trim();
  return explicit && explicit.length > 0 ? explicit : entry.agent.id.slice(0, 7);
}

export function matches(entry: AgentEntry, needle: string): boolean {
  if (needle.length === 0) return true;
  return [
    hostOf(entry)?.label ?? "",
    entry.agent.title ?? "",
    entry.agent.id,
    entry.agent.provider,
    entry.agent.model ?? "",
    entry.agent.cwd,
    entry.project?.projectName ?? NO_PROJECT,
    entry.project?.workspaceName ?? (entry as ScopedAgentEntry).workspaceName ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}
