import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const LABEL_MODES = ["all", "only", "hide"] as const;
export type LabelMode = (typeof LABEL_MODES)[number];

export type InboxSettings = {
  showSubagents: boolean;
  muteAutomatedCompletions: boolean;
  showPlacement: boolean;
  /** Which workspaces to list; unset until the user picks one, see `labelModeOf`. */
  labelMode?: LabelMode | undefined;
  /** The labels picked for the "hide" mode. */
  hiddenLabels: string[];
  /** The labels picked for the "only" mode; each mode keeps its own picks. */
  onlyLabels: string[];
  /** Agents whose title starts with one of these are left out. */
  hiddenTitles: string[];
};

export const DEFAULT_SETTINGS: InboxSettings = {
  showSubagents: false,
  muteAutomatedCompletions: false,
  showPlacement: true,
  hiddenLabels: [],
  onlyLabels: [],
  hiddenTitles: [],
};

// Unknown keys from older versions (agentSort, defaultView) are stripped on read.
export const inboxSettingsSchema = z.object({
  showSubagents: z.boolean().default(DEFAULT_SETTINGS.showSubagents),
  muteAutomatedCompletions: z.boolean().default(DEFAULT_SETTINGS.muteAutomatedCompletions),
  showPlacement: z.boolean().default(DEFAULT_SETTINGS.showPlacement),
  labelMode: z.enum(LABEL_MODES).optional(),
  hiddenLabels: z.array(z.string()).default([]),
  onlyLabels: z.array(z.string()).default([]),
  hiddenTitles: z.array(z.string()).default([]),
});

/** Display preferences. Host-scoped: every client of the plugin's host shares them. */
export const inboxSettings = defineSettings({
  id: "inbox",
  scope: "host",
  version: 1,
  schema: inboxSettingsSchema,
});

/** Paseo's workspace label identity: whitespace collapsed, trimmed, case-insensitive. */
export function labelKey(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Labels to offer: those in use on the hosts, then saved ones no workspace carries right now. */
export function labelChoices(inUse: readonly string[], saved: readonly string[]): string[] {
  const choices = new Map<string, string>();
  for (const name of [...inUse, ...saved]) {
    const key = labelKey(name);
    if (key && !choices.has(key)) choices.set(key, name.trim());
  }
  return [...choices.values()];
}

/** `labels` with `name` added or removed, matched like Paseo: trimmed, case-insensitive. */
export function toggleLabel(labels: readonly string[], name: string, on: boolean): string[] {
  const key = labelKey(name);
  const rest = labels.filter((existing) => labelKey(existing) !== key);
  return on && key ? [...rest, name.trim()] : rest;
}

type LabelSettings = Pick<InboxSettings, "labelMode" | "hiddenLabels" | "onlyLabels">;

/** Settings saved before modes existed have only hidden labels, which keep hiding. */
export function labelModeOf(settings: LabelSettings): LabelMode {
  return settings.labelMode ?? (settings.hiddenLabels.length > 0 ? "hide" : "all");
}

export type LabelFilter = { mode: "only" | "hide"; labels: readonly string[] };

/** The filter in force, or null when every workspace is listed: also while no label is picked. */
export function labelFilterOf(settings: LabelSettings): LabelFilter | null {
  const mode = labelModeOf(settings);
  if (mode === "all") return null;
  const labels = mode === "only" ? settings.onlyLabels : settings.hiddenLabels;
  return labels.length > 0 ? { mode, labels } : null;
}

/** Matched like labels: case and extra spaces are ignored. */
export function titleStartsWith(title: string, start: string): boolean {
  const key = labelKey(start);
  return key !== "" && labelKey(title).startsWith(key);
}

/**
 * The bracketed tags at least two titles start with, such as "[Slack]" or "【Slack】", once each
 * and sorted. A tag used once is rarely a kind of agent, so it is not offered.
 */
export function titleTags(titles: readonly string[]): string[] {
  const tags = titles.flatMap(
    (title) => title.match(/^\s*(\[[^[\]]+\]|【[^【】]+】|［[^［］]+］)/)?.[1] ?? [],
  );
  const counts = new Map<string, number>();
  for (const tag of tags) counts.set(labelKey(tag), (counts.get(labelKey(tag)) ?? 0) + 1);
  const repeated = tags.filter((tag) => (counts.get(labelKey(tag)) ?? 0) > 1);
  return labelChoices(repeated, []).sort((left, right) => left.localeCompare(right));
}
