import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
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

const LABEL_SECTIONS: readonly { rule: LabelRule; title: string; hint: string }[] = [
  {
    rule: "only",
    title: "Show only these workspace labels",
    hint: "With any label on, only agents in workspaces with one of these labels are listed and counted. All off: no limit.",
  },
  {
    rule: "hide",
    title: "Hide these workspace labels",
    hint: "Agents in workspaces with one of these labels are never listed or counted.",
  },
];

export function InboxSettingsScreen({ theme }: PluginSurfaceProps) {
  const prefs = useSettings(inboxSettings);
  const triage = useSettings(triageSettings);
  const { labelsInUse } = useAllHostsMonitor();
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
  const labels = labelChoices(labelsInUse, [
    ...prefs.values.hiddenLabels,
    ...prefs.values.onlyLabels,
  ]);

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
      {LABEL_SECTIONS.map(({ rule, title, hint }) => (
        <SettingsSection key={rule} title={title}>
          <Text style={muted}>{labels.length > 0 ? hint : "No workspace has a label yet."}</Text>
          {labels.length > 0 ? (
            <SettingsCard>
              {labels.map((name) => (
                <SettingsSwitch
                  key={labelKey(name)}
                  label={name}
                  value={labelRule(prefs.values, name) === rule}
                  disabled={prefs.saving}
                  onValueChange={(on) =>
                    save(setLabelRule(prefs.values, name, on ? rule : "default"))
                  }
                />
              ))}
            </SettingsCard>
          ) : null}
        </SettingsSection>
      ))}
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
