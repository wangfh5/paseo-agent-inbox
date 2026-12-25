import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export type InboxSettings = {
  showSubagents: boolean;
  muteAutomatedCompletions: boolean;
  showPlacement: boolean;
  /** Workspace label names whose agents the inbox leaves out entirely. */
  hiddenLabels: string[];
  /** When not empty, the inbox lists only agents of workspaces with one of these labels. */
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

export type LabelRule = "default" | "only" | "hide";

export function labelRule(
  settings: Pick<InboxSettings, "hiddenLabels" | "onlyLabels">,
  name: string,
): LabelRule {
  const has = (labels: readonly string[]) =>
    labels.some((label) => labelKey(label) === labelKey(name));
  if (has(settings.hiddenLabels)) return "hide";
  return has(settings.onlyLabels) ? "only" : "default";
}

/** The label lists with `name` moved to `rule`; a label is never in both. */
export function setLabelRule(
  settings: Pick<InboxSettings, "hiddenLabels" | "onlyLabels">,
  name: string,
  rule: LabelRule,
): Pick<InboxSettings, "hiddenLabels" | "onlyLabels"> {
  return {
    hiddenLabels: toggleLabel(settings.hiddenLabels, name, rule === "hide"),
    onlyLabels: toggleLabel(settings.onlyLabels, name, rule === "only"),
  };
}
