import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarViewProps,
} from "@getpaseo/plugin/client";
import { CLOSE_MENU_ACTION, MENU_SCOPE } from "./client/close-on-escape";
import { InboxScreen } from "./client/inbox-screen";
import { InboxSettingsScreen } from "./client/settings-screen";
import { INBOX_SCREEN_ID, InboxSidebarItem } from "./client/sidebar";
import { INBOX_SIDEBAR_VIEW_ID, InboxSidebarView } from "./client/sidebar-view";

/**
 * The inbox as an optional replacement for Paseo's workspace list. Paseo before 0.21 has no
 * `sidebarView` controller, so there would be no command to switch back: it keeps the dashboard only.
 */
function contributeSidebarView(client: PluginClientContext): () => void {
  if (!client.sidebarView) return () => {};
  const openSettings = () => client.openSettings("inbox");
  const showWorkspaces = () => void client.sidebarView.selectDefault();
  const removeView = client.addSidebarView({
    id: INBOX_SIDEBAR_VIEW_ID,
    title: "Agent inbox",
    description: "Agents that need you, working, snoozed and settled, across all hosts",
    // biome-ignore lint/correctness/noComponentHookFactories: created once per installation, not per render; it closes over `client`.
    Component: (props: PluginSidebarViewProps) => (
      <InboxSidebarView {...props} openSettings={openSettings} showWorkspaces={showWorkspaces} />
    ),
  });
  const removeToggle = client.addCommandCenterItem({
    id: "toggle-inbox-sidebar",
    title: "Toggle agent inbox sidebar",
    icon: "PanelLeft",
    keywords: ["sidebar", "inbox", "agents", "workspaces", "default", "view"],
    context: "global",
    async onSelect() {
      await client.sidebarView.toggle(INBOX_SIDEBAR_VIEW_ID);
    },
  });
  // Runs only through the open menu's own handler (see `CloseOnEscape`).
  const removeCloseMenu = client.addAction({
    id: CLOSE_MENU_ACTION,
    title: "Close inbox menu",
    context: "global",
  });
  const removeEscape = client.addKeybinding({
    action: CLOSE_MENU_ACTION,
    combo: "Escape",
    when: { scope: MENU_SCOPE },
  });
  return () => {
    removeEscape();
    removeCloseMenu();
    removeToggle();
    removeView();
  };
}

export default function contribute(client: PluginClientContext) {
  const removeSettings = client.addSettingsScreen({
    id: "inbox",
    title: "Inbox settings",
    icon: "Settings",
    Component: InboxSettingsScreen,
  });
  const removeScreen = client.addScreen({
    id: INBOX_SCREEN_ID,
    title: "Agent inbox",
    // biome-ignore lint/correctness/noComponentHookFactories: created once per installation, not per render; it closes over `client.openSettings`.
    Component: (props: PluginScreenProps) => (
      <InboxScreen
        {...props}
        viewParam={props.params.view}
        openAgentToken={props.params.openAgent}
        onOpenSettings={() => client.openSettings("inbox")}
      />
    ),
  });
  const removeSidebarItem = client.addSidebarHeaderItem({
    id: "inbox",
    title: "Agent inbox",
    Component: InboxSidebarItem,
  });
  const removeOpenInbox = client.addCommandCenterItem({
    id: "open-inbox",
    title: "Open agent inbox",
    icon: "Inbox",
    keywords: ["agents", "sessions", "inbox", "attention", "triage"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: INBOX_SCREEN_ID });
    },
  });
  const removeConfigure = client.addCommandCenterItem({
    id: "configure-inbox",
    title: "Configure agent inbox",
    icon: "Settings",
    keywords: ["settings", "preferences", "inbox", "subagents", "labels", "hide"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings("inbox");
    },
  });
  const removeSidebarView = contributeSidebarView(client);

  return () => {
    removeSidebarView();
    removeConfigure();
    removeOpenInbox();
    removeSidebarItem();
    removeScreen();
    removeSettings();
  };
}
