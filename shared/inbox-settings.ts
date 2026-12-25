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
};

export const DEFAULT_SETTINGS: InboxSettings = {
  showSubagents: false,
  muteAutomatedCompletions: false,
  showPlacement: true,
  hiddenLabels: [],
  onlyLabels: [],
};

// Unknown keys from older versions (agentSort, defaultView) are stripped on read.
export const inboxSettingsSchema = z.object({
  showSubagents: z.boolean().default(DEFAULT_SETTINGS.showSubagents),
  muteAutomatedCompletions: z.boolean().default(DEFAULT_SETTINGS.muteAutomatedCompletions),
  showPlacement: z.boolean().default(DEFAULT_SETTINGS.showPlacement),
  labelMode: z.enum(LABEL_MODES).optional(),
  hiddenLabels: z.array(z.string()).default([]),
  onlyLabels: z.array(z.string()).default([]),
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
