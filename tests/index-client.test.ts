import type { PluginClientContext } from "@getpaseo/plugin/client";
import { describe, expect, test, vi } from "vitest";
import contribute from "../index.client";

vi.mock("../client/inbox-screen", () => ({ InboxScreen: () => null }));
vi.mock("../client/settings-screen", () => ({ InboxSettingsScreen: () => null }));
vi.mock("../client/sidebar", () => ({ INBOX_SCREEN_ID: "inbox", InboxSidebarItem: () => null }));
vi.mock("../client/sidebar-view", () => ({
  INBOX_SIDEBAR_VIEW_ID: "inbox",
  InboxSidebarView: () => null,
}));

function host({ sidebarView = true } = {}) {
  const removed: string[] = [];
  const registered: string[] = [];
  const commands: Array<{ id: string; onSelect(capabilities: unknown): void }> = [];
  const register = (method: string) => (contribution: { id: string }) => {
    registered.push(`${method}:${contribution.id}`);
    return () => removed.push(`${method}:${contribution.id}`);
  };
  const toggle = vi.fn(async (_viewId: string) => {});
  const client = {
    addSettingsScreen: register("addSettingsScreen"),
    addScreen: register("addScreen"),
    addSidebarHeaderItem: register("addSidebarHeaderItem"),
    addCommandCenterItem: (command: { id: string; onSelect(capabilities: unknown): void }) => {
      commands.push(command);
      return register("addCommandCenterItem")(command);
    },
    ...(sidebarView
      ? {
          addSidebarView: register("addSidebarView"),
          addAction: register("addAction"),
          addKeybinding: ({ action }: { action: string }) =>
            register("addKeybinding")({ id: action }),
          sidebarView: { toggle },
        }
      : null),
  } as unknown as PluginClientContext;
  return { client, registered, removed, commands, toggle };
}

describe("client entry", () => {
  test("registers the inbox screen, sidebar row, sidebar view and commands, then removes all", () => {
    const { client, registered, removed } = host();
    const cleanup = contribute(client);
    expect(registered).toEqual([
      "addSettingsScreen:inbox",
      "addScreen:inbox",
      "addSidebarHeaderItem:inbox",
      "addCommandCenterItem:open-inbox",
      "addCommandCenterItem:configure-inbox",
      "addSidebarView:inbox",
      "addCommandCenterItem:toggle-inbox-sidebar",
      "addAction:menu.close",
      "addKeybinding:menu.close",
    ]);
    cleanup();
    expect(removed.sort()).toEqual([...registered].sort());
  });

  test("the sidebar view is only toggled by its command, never on load", () => {
    const { client, commands, toggle } = host();
    contribute(client);
    expect(toggle).not.toHaveBeenCalled();
    commands.find(({ id }) => id === "toggle-inbox-sidebar")?.onSelect({});
    expect(toggle).toHaveBeenCalledWith("inbox");
  });

  test("apps without the sidebar view controller keep the dashboard", () => {
    const { client, registered, removed } = host({ sidebarView: false });
    const cleanup = contribute(client);
    expect(registered).toContain("addScreen:inbox");
    expect(registered.join()).not.toMatch(
      /addSidebarView|toggle-inbox-sidebar|addAction|addKeybinding/,
    );
    cleanup();
    expect(removed.sort()).toEqual([...registered].sort());
  });

  test("Open Agent Inbox navigates to the screen", () => {
    const { client, commands } = host();
    contribute(client);
    const openScreen = vi.fn();
    commands.find(({ id }) => id === "open-inbox")?.onSelect({ openScreen });
    expect(openScreen).toHaveBeenCalledWith({ screenId: "inbox" });
  });
});
