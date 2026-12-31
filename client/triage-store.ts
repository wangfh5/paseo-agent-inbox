import { settingsRpc } from "@getpaseo/plugin";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { type TriageRecords, triageSettings } from "../shared/triage-settings";
import { applyOps, type Observation, planTriageWrite, type TriageOp } from "./triage";

/** Pause after a failed request. While the host is offline an attempt fails locally. */
const RETRY_DELAY_MS = 5_000;

// `useSettings().save` only says whether a write worked; the RPC under it says why it did not.
const writeRpc = settingsRpc(triageSettings.id).write;

type Shared = {
  /** User actions not saved yet, oldest first. */
  pending: readonly TriageOp[];
  /** Why the last user action was not saved; cleared by the next one that is. */
  problem: string | null;
  /** One request at a time, held through the pause after a failure. */
  busy: boolean;
};

/**
 * One queue and one lock per client bundle. The sidebar row and the screen both mount the store:
 * sharing the queue lets either save what the other queued, also after the other unmounted.
 */
let shared: Shared = { pending: [], problem: null, busy: false };
const listeners = new Set<() => void>();

function update(change: Partial<Shared>): void {
  shared = { ...shared, ...change };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function apply(op: TriageOp): void {
  update({ pending: [...shared.pending, op] });
}

/**
 * Runs one request under the lock. Releasing it re-renders every store, which picks what is next.
 * Only a failed user action is reported: failed housekeeping costs the user nothing.
 */
async function runExclusive(op: TriageOp | undefined, request: () => Promise<void>): Promise<void> {
  update({ busy: true });
  try {
    await request();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (op) update({ problem: `Could not save inbox state: ${reason}` });
    await pause();
  }
  update({ busy: false });
}

function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
}

export type TriageStore = {
  /** Saved records with this client's pending changes applied; null while loading. */
  records: TriageRecords | null;
  /** Epoch ms before which finished turns count as settled; null while loading. */
  baselineAt: number | null;
  /** Set when the triage document cannot be read or written. */
  problem: string | null;
  apply(op: TriageOp): void;
};

/**
 * The inbox's own triage document. User actions are applied optimistically and saved one by one,
 * in order; an action leaves the queue only when it is saved or the host rejects it as invalid.
 * When `observation` is present, records that can never apply again are dropped in the same
 * write (see `obsoleteKeys`). Nothing here reads or writes agent or workspace data.
 */
export function useTriageStore(observation: Observation | null): TriageStore {
  const state = useSettings(triageSettings);
  const write = useRpc(writeRpc);
  const queue = useSyncExternalStore(subscribe, () => shared);
  // Stands in for the baseline until the first client has written it.
  const [mountedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    void queue;
    // Read live: the other mounted store may have taken the lock since this render.
    if (shared.busy) return;
    const op = shared.pending[0];
    if (state.status === "error" && op) {
      void runExclusive(op, async () => {
        await pause();
        await state.reload();
      });
      return;
    }
    if (state.status !== "ready") return;
    const { revision } = state;
    const planned = planTriageWrite(state.values.records, op ? [op] : [], observation, Date.now());
    const dequeued = () => (op ? shared.pending.slice(1) : shared.pending);
    if (planned === null && state.values.baselineAt !== null) {
      if (op) update({ pending: dequeued(), problem: null });
      return;
    }
    const values = {
      records: planned ?? state.values.records,
      baselineAt: state.values.baselineAt ?? mountedAt,
    };
    void runExclusive(op, async () => {
      const result = await write({ revision, values });
      if (result.status === "invalid") {
        // Retrying cannot help. Drop the action so the ones behind it still get saved.
        if (op) update({ pending: dequeued() });
        throw new Error(result.error);
      }
      // Saved, or changed by another client: either way the next write needs the fresh document.
      await state.reload();
      if (result.status === "saved") update({ pending: dequeued(), problem: null });
    });
  }, [mountedAt, observation, queue, state, write]);

  const saved = state.status === "ready" ? state.values.records : null;
  const records = useMemo(() => {
    // An unreadable document must not take the inbox down: show agents without saved triage.
    return state.status === "loading" ? null : applyOps(saved ?? {}, queue.pending);
  }, [queue.pending, saved, state.status]);
  const readProblem =
    state.status === "invalid" || state.status === "error"
      ? `Inbox state unavailable: ${state.error}`
      : null;
  const baselineIso =
    state.status === "ready"
      ? (state.values.baselineAt ?? mountedAt)
      : state.status === "loading"
        ? null
        : mountedAt;
  const baselineAt = baselineIso === null ? null : Date.parse(baselineIso);
  return { records, baselineAt, problem: readProblem ?? queue.problem, apply };
}
