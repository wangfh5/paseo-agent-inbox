import { useActionHandler, useActionScope } from "@getpaseo/plugin/client";

/** The action, its key and its scope; `index.client.tsx` registers them. */
export const CLOSE_MENU_ACTION = "menu.close";
export const MENU_SCOPE = "menu";

/**
 * Takes Escape while it is mounted. Render it only with the Snooze menu open: Paseo otherwise reads Escape
 * in the sidebar as interrupting the open agent. Needs Paseo 0.21, like the sidebar view.
 */
export function CloseOnEscape({ onClose }: { onClose(): void }) {
  const scope = useActionScope(MENU_SCOPE);
  useActionHandler(CLOSE_MENU_ACTION, onClose, { scope });
  return null;
}
