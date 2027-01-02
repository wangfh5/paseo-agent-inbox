import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import type { AgentStatus } from "./inbox";

type Colors = PluginSurfaceProps["theme"]["colors"];

function channels(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!match) return null;
  return [match[1], match[2], match[3]].map((part) => Number.parseInt(part ?? "0", 16)) as [
    number,
    number,
    number,
  ];
}

export function isDark(colors: Colors): boolean {
  const rgb = channels(colors.surface0);
  return rgb !== null && 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 128;
}

/** `from` moved `amount` (0 to 1) of the way toward `to`; `from` itself when either is not hex. */
export function mix(from: string, to: string, amount: number): string {
  const start = channels(from);
  const end = channels(to);
  if (!start || !end) return from;
  const blended = start.map((value, index) =>
    Math.round(value + ((end[index] ?? value) - value) * amount)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${blended.join("")}`;
}

/**
 * The background and the row fills on it. The theme has no token for Paseo's sidebar color: beside
 * the page it is `surface2` in light themes and about `surface0` in dark ones. In the compact
 * layout the sidebar covers the page and, since Paseo 0.23, has the page's `surface0`. The fills
 * step toward the foreground by about as much as Paseo's own sidebar rows do.
 */
export function surfacesOf(colors: Colors, sidebar: boolean, compact: boolean) {
  const dark = isDark(colors);
  const base = sidebar && !compact && !dark ? colors.surface2 : colors.surface0;
  return {
    base,
    hover: mix(base, colors.foreground, dark ? 0.04 : 0.07),
    active: mix(base, colors.foreground, dark ? 0.08 : 0.135),
    /** The search field: just enough to see where to click. */
    field: mix(base, colors.foreground, 0.04),
    /** For times, one step quieter than muted text. */
    faint: mix(colors.foregroundMuted, base, 0.3),
  };
}

/** Paseo's status dot colors; themes give plugins only the softer `status*` tones. */
const STATUS_COLORS: Record<"light" | "dark", Record<AgentStatus, string>> = {
  light: {
    permission: "#b37824",
    error: "#f12e2f",
    running: "#268ae0",
    waiting: "#268ae0",
    finished: "#299f51",
  },
  dark: {
    permission: "#db932e",
    error: "#f7796d",
    running: "#5caaf6",
    waiting: "#5caaf6",
    finished: "#35c264",
  },
};

export function statusColor(colors: Colors, status: AgentStatus): string {
  return STATUS_COLORS[isDark(colors) ? "dark" : "light"][status];
}

/** One hue per entry, as [on light, on dark], each readable as text on that theme's surfaces. */
const IDENTITY_COLORS = [
  ["#39649e", "#7ba1d5"],
  ["#6d49b5", "#a392d5"],
  ["#3d6985", "#6aa6ce"],
  ["#3e6e5d", "#6cae96"],
  ["#845838", "#cc8f64"],
  ["#974168", "#d87da3"],
] as const;

/** A stable color for a project, derived from its id. */
export function identityColor(id: string, dark: boolean): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  const pair = IDENTITY_COLORS[Math.abs(hash) % IDENTITY_COLORS.length] ?? IDENTITY_COLORS[0];
  return pair[dark ? 1 : 0];
}

/**
 * Teal, violet, blue and indigo, as [on light, on dark]. A host's name repeats on every row, so
 * these are muted, equally bright, and clear of the status colors: no orange, red, pink or green,
 * and a blue much grayer than the running one.
 */
const HOST_COLORS = [
  ["#017272", "#65b0b0"],
  ["#6f568a", "#ad96c7"],
  ["#426593", "#83a4d0"],
  ["#5b5d93", "#999cd0"],
] as const;

/**
 * A host's color, by its place in `hostIds`: every configured host, sorted, so one going offline
 * changes nothing. Hosts share a color only when there are more hosts than colors.
 */
export function hostColor(serverId: string, hostIds: readonly string[], dark: boolean): string {
  const index = Math.max(0, hostIds.indexOf(serverId));
  const pair = HOST_COLORS[index % HOST_COLORS.length] ?? HOST_COLORS[0];
  return pair[dark ? 1 : 0];
}
