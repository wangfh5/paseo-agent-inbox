import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useCallback, useMemo } from "react";
import { InboxView } from "./inbox-screen";
import { agentKey } from "./monitor";

export const INBOX_SIDEBAR_VIEW_ID = "inbox";

/** The dashboard in place of Paseo's workspace list, picked by the user in Settings > Sidebar. */
export function InboxSidebarView({
  theme,
  layout,
  active,
  navigation,
  dismiss,
  openSettings,
  showWorkspaces,
}: PluginSidebarViewProps & {
  openSettings(): void;
  /** Back to Paseo's own list. Its commands are only offered on pages of the plugin's host. */
  showWorkspaces(): void;
}) {
  // A sidebar view navigates by ref, and spans hosts, so there is no default host to fall back to.
  const openAgent = useCallback(
    ({ agentId, serverId }: { agentId: string; serverId?: string }) => {
      if (!serverId) return;
      navigation.openAgent({
        kind: "agent",
        key: agentKey(serverId, agentId),
        hostId: serverId,
        id: agentId,
      });
    },
    [navigation],
  );
  const activeAgentKey = active.agent ? agentKey(active.agent.hostId, active.agent.id) : null;
  const sidebar = useMemo(
    () => ({ activeAgentKey, showWorkspaces }),
    [activeAgentKey, showWorkspaces],
  );
  return (
    <InboxView
      theme={theme}
      layout={layout}
      openAgent={openAgent}
      onOpenSettings={() => {
        openSettings();
        dismiss();
      }}
      sidebar={sidebar}
    />
  );
}
