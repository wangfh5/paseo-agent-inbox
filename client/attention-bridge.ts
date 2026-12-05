import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Inbox } from "./use-inbox";
import { setDockBadge } from "./web";

const BADGE_REFRESH_MS = 5_000;

// The sidebar row and the inbox screen both render this bridge. Only the mounted owner writes the
// badge; a second mount is a no-op. Ownership is claimed inside an effect, never during render: a
// render that never commits must not be able to take the slot.
let owner: symbol | null = null;
const ownershipListeners = new Set<() => void>();

function claimOwnership(id: symbol): void {
  if (owner !== null && owner !== id) return;
  owner = id;
  for (const listener of ownershipListeners) listener();
}

function releaseOwnership(id: symbol): void {
  if (owner !== id) return;
  owner = null;
  for (const listener of ownershipListeners) listener();
}

/**
 * Mirrors the inbox's attention queue onto the macOS dock badge. Read-only: it never writes triage
 * state and never raises notifications, so the inbox behaves exactly as it does without it.
 */
export function useAttentionBridge(inbox: Inbox): void {
  const self = useRef<symbol>(Symbol("inbox-attention-bridge"));
  const isOwner = useSyncExternalStore(
    (onChange) => {
      ownershipListeners.add(onChange);
      return () => ownershipListeners.delete(onChange);
    },
    () => owner === self.current,
    () => false,
  );

  useEffect(() => {
    claimOwnership(self.current);
    return () => releaseOwnership(self.current);
  }, []);

  const { items } = inbox;

  // Badge: Paseo derives its own count from workspace statuses, which hides a finished subagent
  // behind a running parent, and rewrites it whenever any workspace changes. Re-assert ours on
  // change and every few seconds instead of trying to interleave with its writer.
  const attentionCount = items?.filter((item) => item.needsAttention).length ?? 0;
  const countRef = useRef(attentionCount);
  countRef.current = attentionCount;
  useEffect(() => {
    if (!isOwner) return;
    void setDockBadge(attentionCount > 0 ? attentionCount : undefined);
  }, [attentionCount, isOwner]);
  useEffect(() => {
    if (!isOwner) return;
    const timer = setInterval(() => {
      void setDockBadge(countRef.current > 0 ? countRef.current : undefined);
    }, BADGE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isOwner]);
}
