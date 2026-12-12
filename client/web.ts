import { Platform } from "react-native";

// This plugin typechecks without the DOM library. Declare only what this module uses.
type DesktopWindow = {
  setBadgeCount?: (count?: number) => Promise<void>;
};

type DesktopHost = {
  platform?: string;
  window?: { getCurrentWindow?: () => DesktopWindow };
};

declare const window: { paseoDesktop?: DesktopHost } | undefined;

function desktopHost(): DesktopHost | null {
  if (Platform.OS !== "web") return null;
  if (typeof window === "undefined" || !window) return null;
  const host = window.paseoDesktop;
  return host && typeof host === "object" ? host : null;
}

/** The Paseo desktop wrapper exposes the same bridge the app's own badge uses. */
export async function setDockBadge(count: number | undefined): Promise<void> {
  const host = desktopHost();
  if (!host) return;
  const platform = (host.platform ?? "").toLowerCase();
  if (platform !== "darwin" && platform !== "linux") return;
  const setCount = host.window?.getCurrentWindow?.()?.setBadgeCount;
  if (typeof setCount !== "function") return;
  try {
    await setCount(count);
  } catch {
    // A missing badge is not worth surfacing to the user.
  }
}
