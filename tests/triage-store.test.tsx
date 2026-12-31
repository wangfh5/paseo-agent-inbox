import { QueryClient, QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TriageOp } from "../client/triage";
import type { TriageStore } from "../client/triage-store";
import type { TriageRecord } from "../shared/triage-settings";

type Doc = { records: Record<string, TriageRecord>; baselineAt: string | null };
type WriteResult =
  | { status: "saved"; values: Doc; revision: string }
  | { status: "conflict" | "invalid"; error: string };

const OFFLINE = "Paseo host is disconnected: host";

/** The host side of a settings document: revisioned reads and writes, as in Paseo's daemon. */
const host = {
  doc: { records: {}, baselineAt: "2026-01-01T00:00:00.000Z" } as Doc,
  revision: 1,
  online: true,
  dropWrites: 0,
  rejects: (_doc: Doc) => false,
  /** What each write attempt came to, in order. */
  writes: [] as string[],
  async read() {
    await wait(50);
    if (!host.online) throw new Error(OFFLINE);
    return { status: "ready" as const, values: host.doc, revision: String(host.revision) };
  },
  async write(input: { revision: string; values: Doc }): Promise<WriteResult> {
    await wait(5);
    if (!host.online || host.dropWrites > 0) {
      host.dropWrites = Math.max(0, host.dropWrites - 1);
      host.writes.push("failed");
      throw new Error(OFFLINE);
    }
    if (input.revision !== String(host.revision)) {
      host.writes.push("conflict");
      return { status: "conflict", error: "Settings changed on another client." };
    }
    if (host.rejects(input.values)) {
      host.writes.push("invalid");
      return { status: "invalid", error: "Record rejected" };
    }
    host.change(input.values);
    host.writes.push("saved");
    return { status: "saved", values: host.doc, revision: String(host.revision) };
  },
  change(doc: Doc) {
    host.doc = structuredClone(doc);
    host.revision += 1;
  },
};

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let client: QueryClient;

/** Same save and reload behavior as Paseo's `useSettings` (0.22.3 and 0.23.2). */
function useSettings() {
  const key = ["plugin-settings", "triage"];
  const query = useQuery({ queryKey: key, queryFn: host.read, retry: false, staleTime: Infinity });
  const mutation = useMutation({
    mutationFn: async (input: { revision: string; values: Doc }) => {
      const result = await host.write(input);
      if (result.status !== "saved") throw new Error(result.error);
      client.setQueryData(key, { ...result, status: "ready" });
    },
  });
  const actions = {
    saving: mutation.isPending,
    saveError: mutation.error?.message ?? null,
    save: (values: Doc, revision: string) =>
      mutation.mutateAsync({ values, revision }).then(
        () => true,
        () => false,
      ),
    reload: async () => {
      mutation.reset();
      await query.refetch();
    },
  };
  if (query.isPending) return { ...actions, status: "loading" };
  if (query.isError) return { ...actions, status: "error", error: query.error.message };
  return { ...actions, ...query.data };
}

vi.mock("@getpaseo/plugin/client", () => ({ useSettings, useRpc: () => host.write }));

function settle(key: string): TriageOp {
  const sig = { attention: null, permissions: [], user: null, error: null };
  return {
    type: "set",
    key,
    record: { kind: "settled", at: "2026-01-02T00:00:00.000Z", until: null, sig },
  };
}

type Mounted = { store: TriageStore; unmount(): void };
const mounted: Mounted[] = [];

type SurfaceProps = {
  useStore: (observation: null) => TriageStore;
  onRender: (store: TriageStore) => void;
};

function Surface({ useStore, onRender }: SurfaceProps) {
  onRender(useStore(null));
  return null;
}

/** Mounts one surface. Surfaces share the query client and the module, as in the app. */
async function mount(): Promise<Mounted> {
  const { useTriageStore } = await import("../client/triage-store");
  const surface = { unmount: () => tree.unmount() } as Mounted;
  const tree: ReactTestRenderer = create(
    <QueryClientProvider client={client}>
      <Surface
        onRender={(store) => {
          surface.store = store;
        }}
        useStore={useTriageStore}
      />
    </QueryClientProvider>,
  );
  mounted.push(surface);
  await elapse(100);
  expect(surface.store.records).not.toBeNull();
  return surface;
}

/**
 * Lets time pass in small steps with React rendering in between. Not wrapped in `act()`, which
 * would hold renders back until the end and hide the retries they cause.
 */
async function elapse(ms: number) {
  for (let passed = 0; passed < ms; passed += 5) {
    await vi.advanceTimersByTimeAsync(5);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.resetModules();
  client = new QueryClient();
  host.doc = { records: {}, baselineAt: "2026-01-01T00:00:00.000Z" };
  host.revision = 1;
  host.online = true;
  host.dropWrites = 0;
  host.rejects = () => false;
  host.writes = [];
});

afterEach(() => {
  for (const surface of mounted.splice(0)) surface.unmount();
  vi.useRealTimers();
});

test("a conflict re-reads the document, then saves the same action on top of it", async () => {
  const { store } = await mount();
  const other = settle("host/other") as Extract<TriageOp, { type: "set" }>;
  host.change({ ...host.doc, records: { "host/other": other.record } });
  store.apply(settle("host/a"));
  await elapse(1_000);
  expect(host.writes).toEqual(["conflict", "saved"]);
  expect(Object.keys(host.doc.records).sort()).toEqual(["host/a", "host/other"]);
  expect(mounted[0]?.store.problem).toBeNull();
});

test("one dropped request keeps the action, shows the real error, then saves and clears it", async () => {
  const surface = await mount();
  host.dropWrites = 1;
  surface.store.apply(settle("host/a"));
  await elapse(1_000);
  expect(surface.store.problem).toBe(`Could not save inbox state: ${OFFLINE}`);
  expect(surface.store.records).toHaveProperty("host/a");
  await elapse(5_000);
  expect(host.writes).toEqual(["failed", "saved"]);
  expect(host.doc.records).toHaveProperty("host/a");
  expect(surface.store.problem).toBeNull();
});

test("actions survive a long disconnection and are saved in order afterwards", async () => {
  const surface = await mount();
  host.online = false;
  surface.store.apply(settle("host/a"));
  surface.store.apply(settle("host/b"));
  surface.store.apply({ type: "delete", key: "host/a" });
  await elapse(60_000);
  // Paced, not a tight loop: one attempt per pause.
  expect(host.writes.length).toBeGreaterThan(5);
  expect(host.writes.length).toBeLessThan(14);
  expect(Object.keys(surface.store.records ?? {})).toEqual(["host/b"]);
  host.online = true;
  await elapse(6_000);
  expect(Object.keys(host.doc.records)).toEqual(["host/b"]);
  expect(surface.store.problem).toBeNull();
});

test("a failed re-read keeps the action visible and recovers", async () => {
  const surface = await mount();
  host.change(host.doc);
  surface.store.apply(settle("host/a"));
  // The write reaches the host and conflicts; the connection drops during the re-read.
  await elapse(20);
  host.online = false;
  await elapse(20_000);
  expect(surface.store.problem).toBe(`Inbox state unavailable: ${OFFLINE}`);
  expect(surface.store.records).toHaveProperty("host/a");
  host.online = true;
  await elapse(6_000);
  expect(host.doc.records).toHaveProperty("host/a");
  expect(surface.store.problem).toBeNull();
});

test("an action the host rejects is dropped once and does not block the next", async () => {
  const surface = await mount();
  host.rejects = (doc) => "host/bad" in doc.records;
  surface.store.apply(settle("host/bad"));
  surface.store.apply(settle("host/good"));
  await elapse(1_000);
  expect(surface.store.problem).toBe("Could not save inbox state: Record rejected");
  expect(Object.keys(surface.store.records ?? {})).toEqual(["host/good"]);
  await elapse(30_000);
  expect(host.writes).toEqual(["invalid", "saved"]);
  expect(Object.keys(host.doc.records)).toEqual(["host/good"]);
  expect(surface.store.problem).toBeNull();
});

test("two mounted surfaces save each action once and show the same state", async () => {
  const sidebar = await mount();
  const screen = await mount();
  host.change(host.doc);
  screen.store.apply(settle("host/a"));
  sidebar.store.apply(settle("host/b"));
  await elapse(1_000);
  expect(host.writes).toEqual(["conflict", "saved", "saved"]);
  expect(Object.keys(host.doc.records).sort()).toEqual(["host/a", "host/b"]);
  expect(sidebar.store.records).toEqual(screen.store.records);
});

test("the remaining surface saves what an unmounted one queued", async () => {
  const sidebar = await mount();
  const screen = await mount();
  host.online = false;
  screen.store.apply(settle("host/a"));
  await elapse(10);
  screen.unmount();
  screen.store.apply(settle("host/b"));
  host.online = true;
  await elapse(6_000);
  expect(host.writes).toEqual(["failed", "saved", "saved"]);
  expect(Object.keys(host.doc.records).sort()).toEqual(["host/a", "host/b"]);
  expect(sidebar.store.problem).toBeNull();
});

test("a queue left with no surface mounted is saved by the next one", async () => {
  const screen = await mount();
  host.online = false;
  screen.store.apply(settle("host/a"));
  await elapse(10);
  screen.unmount();
  await elapse(10_000);
  host.online = true;
  await mount();
  await elapse(1_000);
  expect(host.writes).toEqual(["failed", "saved"]);
  expect(host.doc.records).toHaveProperty("host/a");
});

test("a failed housekeeping write is retried without a banner", async () => {
  host.doc = { ...host.doc, baselineAt: null };
  host.dropWrites = 1;
  const surface = await mount();
  expect(host.writes).toEqual(["failed"]);
  expect(surface.store.problem).toBeNull();
  // Another client does the same work before the retry, so nothing is left to save.
  host.change({ ...host.doc, baselineAt: "2026-01-01T00:00:00.000Z" });
  await elapse(10_000);
  expect(host.writes).toEqual(["failed", "conflict"]);
  expect(surface.store.problem).toBeNull();
});
