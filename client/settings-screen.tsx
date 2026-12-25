import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  type SettingsInputHandle,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useRef } from "react";
import { Text } from "react-native";
import {
  type InboxSettings,
  inboxSettings,
  type LabelRule,
  labelChoices,
  labelKey,
  labelRule,
  setLabelRule,
} from "../shared/inbox-settings";
import { triageSettings } from "../shared/triage-settings";
import { useAllHostsMonitor } from "./monitor-data";

const LABEL_RULES: readonly { label: string; value: LabelRule }[] = [
  { label: "Default", value: "default" },
  { label: "Show only", value: "only" },
  { label: "Hide", value: "hide" },
];

export function InboxSettingsScreen({ theme }: PluginSurfaceProps) {
  const prefs = useSettings(inboxSettings);
  const triage = useSettings(triageSettings);
  const { labelsInUse } = useAllHostsMonitor();
  const newLabel = useRef<SettingsInputHandle>(null);
  const muted = { color: theme.colors.foregroundMuted };
  const danger = { color: theme.colors.statusDanger };

  if (prefs.status === "loading") return <Text style={muted}>Loading settings…</Text>;
  if (prefs.status !== "ready") {
    return (
      <SettingsSection title="Inbox">
        <Text style={danger}>{prefs.error}</Text>
        <SettingsCard>
          <SettingsAction
            label="Reset preferences"
            actionLabel="Reset"
            disabled={prefs.saving}
            onPress={() => void prefs.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const save = (patch: Partial<InboxSettings>) =>
    void prefs.save({ ...prefs.values, ...patch }, prefs.revision);
  const recordCount = triage.status === "ready" ? Object.keys(triage.values.records).length : 0;
  const hidden = prefs.values.hiddenLabels;
  const addLabel = () => {
    const names = (newLabel.current?.getText() ?? "").split(",");
    let next: Pick<InboxSettings, "hiddenLabels" | "onlyLabels"> = prefs.values;
    for (const name of names) if (labelKey(name)) next = setLabelRule(next, name, "hide");
    newLabel.current?.replaceText("");
    if (next !== prefs.values) save(next);
  };

  return (
    <>
      <SettingsSection title="Inbox">
        <SettingsCard>
          <SettingsSwitch
            label="Show subagents"
            hint="Off: only top-level agents appear in the list, counts and sidebar badge"
            value={prefs.values.showSubagents}
            disabled={prefs.saving}
            onValueChange={(showSubagents) => save({ showSubagents })}
          />
          <SettingsSwitch
            label="Mute completions for chats without human messages"
            hint="Agent-to-agent messages and heartbeats don't count as human messages. Permission requests and errors are unaffected."
            value={prefs.values.muteAutomatedCompletions}
            disabled={prefs.saving}
            onValueChange={(muteAutomatedCompletions) => save({ muteAutomatedCompletions })}
          />
          <SettingsSwitch
            label="Show project / workspace"
            hint="Placement and branch under each title"
            value={prefs.values.showPlacement}
            disabled={prefs.saving}
            onValueChange={(showPlacement) => save({ showPlacement })}
          />
        </SettingsCard>
        {prefs.saveError ? <Text style={danger}>{prefs.saveError}</Text> : null}
      </SettingsSection>
      <SettingsSection title="Workspace labels">
        <Text style={muted}>
          Once any label is set to Show only, agents in other workspaces leave the list, counts and
          badge. Hide always wins. Subagents follow their parent.
        </Text>
        <SettingsCard>
          {labelChoices(labelsInUse, [...hidden, ...prefs.values.onlyLabels]).map((name) => (
            <SettingsSelect
              key={labelKey(name)}
              label={name}
              value={labelRule(prefs.values, name)}
              options={LABEL_RULES}
              disabled={prefs.saving}
              onValueChange={(rule) => save(setLabelRule(prefs.values, name, rule))}
            />
          ))}
          <SettingsInput
            ref={newLabel}
            label="Hide another label"
            hint="Label names, comma-separated; case-insensitive"
            placeholder="bot"
            disabled={prefs.saving}
            onChangeText={() => {}}
          />
          <SettingsAction
            label="Add to hidden labels"
            actionLabel="Hide"
            disabled={prefs.saving}
            onPress={addLabel}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Settle and snooze">
        <SettingsCard>
          <SettingsAction
            label="Clear all settles and snoozes"
            hint={
              triage.status === "ready"
                ? `${recordCount} saved. Only inbox state; agents are not touched.`
                : triage.status === "loading"
                  ? "Loading…"
                  : `Unreadable: ${triage.error}`
            }
            actionLabel={triage.status === "ready" ? "Clear" : "Reset"}
            disabled={triage.saving || triage.status === "loading"}
            onPress={() => void triage.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
