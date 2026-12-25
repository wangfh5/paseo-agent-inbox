import { getPaseoClient, useHosts } from "@getpaseo/plugin/client";
import { focusManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { labelKey } from "../shared/inbox-settings";
import { assignHostHues, type HostHues } from "./colors";
import {
  createDebouncedInvalidator,
  observeDirectoryInvalidation,
  retainShared,
} from "./directory-observation";
import {
  type AgentEntry,
  type HostScope,
  type PaseoApi,
  type WorkspaceInfo,
  withHostScope,
} from "./monitor";

const PAGE_LIMIT = 200;
const MAX_PAGES = 10;
const REFRESH_DEBOUNCE_MS = 750;
const BACKSTOP_REFETCH_MS = 30_000;

export type MonitorData = {
  entries: AgentEntry[];
  /** True when the agent list hit the page cap, so the roster is a prefix of the host's agents. */
  truncated: boolean;
  /**
   * Ids of the host's active (unarchived) workspaces, or null when they could not be listed in
   * full. Archived workspaces are absent from the workspace list.
   */
  activeWorkspaceIds?: ReadonlySet<string> | null;
  /** The listed workspaces by id; partial when the workspace list was truncated. */
  workspaces?: ReadonlyMap<string, WorkspaceInfo>;
};

export async function loadAgents(
  paseo: PaseoApi,
): Promise<{ entries: AgentEntry[]; truncated: boolean }> {
  const entries: AgentEntry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await paseo.agents.list({
      includeBackground: true,
      sort: [{ key: "created_at", direction: "desc" }],
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    entries.push(...result.entries);
    cursor = result.pageInfo.hasMore ? (result.pageInfo.nextCursor ?? undefined) : undefined;
    if (!cursor) return { entries, truncated: false };
  }
  return { entries, truncated: true };
}

/**
 * The active workspaces' names and labels by id. `activeWorkspaceIds` is null when the list hit the page
 * cap, since a missing id would then not mean archived.
 */
export async function loadActiveWorkspaces(paseo: PaseoApi): Promise<{
  activeWorkspaceIds: Set<string> | null;
  workspaces: Map<string, WorkspaceInfo>;
}> {
  const workspaces = new Map<string, WorkspaceInfo>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await paseo.workspaces.list({
      includeBackground: true,
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    for (const { id, name, labels } of result.entries)
      workspaces.set(id, { name, labels: labels ?? [] });
    cursor = result.pageInfo.hasMore ? (result.pageInfo.nextCursor ?? undefined) : undefined;
    if (!cursor) return { activeWorkspaceIds: new Set(workspaces.keys()), workspaces };
  }
  return { activeWorkspaceIds: null, workspaces };
}

/**
 * True when the agent belongs to a workspace that is no longer active. Archiving a workspace
 * normally archives its agents too, but agents can survive it; Paseo's own sidebar hides them and
 * opening one reports the workspace as archived. Without a trustworthy workspace list, or without
 * a workspace id on the agent, nothing is hidden.
 */
export function inArchivedWorkspace(
  entry: AgentEntry,
  activeWorkspaceIds: ReadonlySet<string> | null | undefined,
): boolean {
  const workspaceId = entry.agent.workspaceId;
  return Boolean(activeWorkspaceIds && workspaceId && !activeWorkspaceIds.has(workspaceId));
}

export type MultiHostMonitor = {
  /** Online hosts in a stable order. */
  hosts: HostScope[];
  /** The color of every configured host, online or not. */
  hostHues: HostHues;
  /** Entries from every host, tagged with the host they were listed from. */
  entries: AgentEntry[];
  /** True when any host's agent list hit the page cap. */
  truncated: boolean;
  /** Labels of hosts whose agent list failed to load; their agents are missing. */
  failedHosts: string[];
  /** Server ids whose full agent list loaded (not failed, not truncated). */
  completeHosts: string[];
  /** Epoch ms when the current roster started loading; 0 before the first load. */
  observedAt: number;
  /** Workspace label names in use on the listed hosts, one spelling per label, sorted. */
  labelsInUse: string[];
  isPending: boolean;
  isFetching: boolean;
  /** True while the previous host set's roster stands in for a new one that is still loading. */
  isPlaceholderData: boolean;
  refetchAll: () => void;
};

function clientFor(serverId: string): PaseoApi | null {
  try {
    return getPaseoClient(serverId);
  } catch {
    return null;
  }
}

async function loadHostAgents(host: HostScope): Promise<MonitorData> {
  const client = clientFor(host.serverId);
  if (!client) throw new Error(`host ${host.label} is not available`);
  const [agents, workspaces] = await Promise.all([
    loadAgents(client),
    // A failed workspace list must not hide the host's agents: fall back to no filtering.
    loadActiveWorkspaces(client).catch(() => null),
  ]);
  return {
    ...agents,
    activeWorkspaceIds: workspaces?.activeWorkspaceIds ?? null,
    workspaces: workspaces?.workspaces,
  };
}

/**
 * Merge per-host agent lists, tagging each entry with the host it came from and its workspace's
 * labels. Agents of archived workspaces are dropped like archived agents, so their triage records
 * are pruned too.
 */
export function mergeHostAgents(loaded: ReadonlyArray<{ host: HostScope; data: MonitorData }>): {
  entries: AgentEntry[];
  truncated: boolean;
  completeHosts: string[];
  labelsInUse: string[];
} {
  const entries: AgentEntry[] = [];
  const completeHosts: string[] = [];
  const labels = new Map<string, string>();
  let truncated = false;
  for (const { host, data } of loaded) {
    for (const entry of data.entries) {
      if (inArchivedWorkspace(entry, data.activeWorkspaceIds)) continue;
      const workspaceId = entry.agent.workspaceId;
      entries.push(
        withHostScope(entry, host, workspaceId ? data.workspaces?.get(workspaceId) : undefined),
      );
    }
    for (const workspace of data.workspaces?.values() ?? []) {
      for (const name of workspace.labels)
        if (!labels.has(labelKey(name))) labels.set(labelKey(name), name.trim());
    }
    truncated = truncated || data.truncated;
    if (!data.truncated) completeHosts.push(host.serverId);
  }
  const labelsInUse = [...labels.values()].sort((left, right) => left.localeCompare(right));
  return { entries, truncated, completeHosts, labelsInUse };
}

/**
 * The inbox's multi-host agent query: one agent list per online host, merged into a single entry
 * list. Offline hosts are skipped; a host that fails is left out of the merged data and reported
 * by label, so it never takes the other hosts down with it.
 */
export function useAllHostsMonitor(): MultiHostMonitor {
  const hosts = useHosts();
  const online = useMemo(
    () =>
      hosts
        .filter((host) => host.status === "online")
        .map((host) => ({ serverId: host.serverId, label: host.label }))
        .sort((left, right) => left.serverId.localeCompare(right.serverId)),
    [hosts],
  );
  const hostHues = useMemo(() => assignHostHues(hosts.map((host) => host.serverId)), [hosts]);
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => ["agent-inbox", "agents", "all", online.map((host) => host.serverId).join(",")],
    [online],
  );
  // One observation and backstop per host client, however many components read
  // the data (the screen, the sidebar row, the popover). Keyed by connection so
  // a reconnect restarts it. Hidden windows skip refreshes; React Query refetches
  // the stale roster on refocus, which keeps the always-mounted sidebar row from
  // polling a backgrounded app.
  useEffect(() => {
    const releases = online.map((host) => {
      const client = clientFor(host.serverId);
      if (!client) return () => {};
      return retainShared(client, [...queryKey, host.serverId].join("/"), () => {
        const invalidate = () => {
          // cancelRefetch: false lets a slow in-flight load finish instead of restarting it.
          if (focusManager.isFocused()) {
            void queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
          }
        };
        const invalidator = createDebouncedInvalidator(invalidate, REFRESH_DEBOUNCE_MS);
        const stopObserving = observeDirectoryInvalidation(client, invalidator.invalidate);
        const backstop = setInterval(invalidate, BACKSTOP_REFETCH_MS);
        return () => {
          clearInterval(backstop);
          invalidator.cancel();
          stopObserving();
        };
      });
    });
    return () => {
      for (const release of releases) release();
    };
  }, [online, queryClient, queryKey]);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      // Taken before any request goes out: the roster shows host state from no earlier than this.
      const observedAt = Date.now();
      const settled = await Promise.all(
        online.map(async (host) => {
          try {
            return { host, data: await loadHostAgents(host), failed: false as const };
          } catch {
            return { host, data: null, failed: true as const };
          }
        }),
      );
      const failedHosts: string[] = [];
      const loaded: Array<{ host: HostScope; data: MonitorData }> = [];
      for (const part of settled) {
        if (part.failed) failedHosts.push(part.host.label);
        else loaded.push({ host: part.host, data: part.data as MonitorData });
      }
      return { ...mergeHostAgents(loaded), failedHosts, observedAt };
    },
    staleTime: 20_000,
    // A host going online or offline changes the key; keep the last roster on
    // screen (and the badge up) until the new host set loads.
    placeholderData: (previous) => previous,
  });
  const data = query.data;
  return {
    hosts: online,
    hostHues,
    entries: data?.entries ?? [],
    truncated: data?.truncated ?? false,
    failedHosts: data?.failedHosts ?? [],
    completeHosts: data?.completeHosts ?? [],
    observedAt: data?.observedAt ?? 0,
    labelsInUse: data?.labelsInUse ?? [],
    isPending: query.isPending,
    isFetching: query.isFetching,
    isPlaceholderData: query.isPlaceholderData,
    refetchAll: () => void query.refetch(),
  };
}
