import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  type InboxSettings,
  inboxSettings,
  type LabelMode,
  labelChoices,
  labelKey,
  labelModeOf,
  titleTags,
  toggleLabel,
} from "../shared/inbox-settings";
import { triageSettings } from "../shared/triage-settings";
import { useAllHostsMonitor } from "./monitor-data";

const LABEL_MODE_OPTIONS: readonly { label: string; value: LabelMode }[] = [
  { label: "All", value: "all" },
  { label: "Only selected labels", value: "only" },
  { label: "All except selected labels", value: "hide" },
];

const styles = {
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 16 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 13 },
  chipInput: { fontSize: 13, minWidth: 110, borderStyle: "dashed" },
} as const;

/** Names to switch on and off; with `addLabel`, a last chip takes a typed one. */
function Chips(props: {
  theme: PluginSurfaceProps["theme"];
  names: readonly string[];
  picked: readonly string[];
  disabled: boolean;
  addLabel?: string;
  onChange: (picked: string[]) => void;
}) {
  const { colors } = props.theme;
  const [draft, setDraft] = useState("");
  const pickedKeys = new Set(props.picked.map(labelKey));
  const add = () => {
    if (labelKey(draft)) props.onChange(toggleLabel(props.picked, draft, true));
    setDraft("");
  };
  return (
    <View style={styles.chips}>
      {props.names.map((name) => {
        const on = pickedKeys.has(labelKey(name));
        return (
          <Pressable
            key={labelKey(name)}
            accessibilityRole="checkbox"
            accessibilityLabel={name}
            accessibilityState={{ checked: on, disabled: props.disabled }}
            aria-checked={on}
            disabled={props.disabled}
            onPress={() => props.onChange(toggleLabel(props.picked, name, !on))}
            style={[
              styles.chip,
              {
                borderColor: on ? colors.accent : colors.border,
                backgroundColor: on ? colors.accent : "transparent",
              },
            ]}
          >
            <Text
              style={[styles.chipText, { color: on ? colors.accentForeground : colors.foreground }]}
            >
              {name}
            </Text>
          </Pressable>
        );
      })}
      {props.addLabel ? (
        <TextInput
          style={[
            styles.chip,
            styles.chipInput,
            { borderColor: colors.border, color: colors.foreground },
          ]}
          value={draft}
          onChangeText={setDraft}
          onBlur={add}
          editable={!props.disabled}
          placeholder={props.addLabel}
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel={props.addLabel}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
        />
      ) : null}
    </View>
  );
}

export function InboxSettingsScreen({ theme }: PluginSurfaceProps) {
  const prefs = useSettings(inboxSettings);
  const triage = useSettings(triageSettings);
  const { labelsInUse, entries } = useAllHostsMonitor();
  const titles = useMemo(() => entries.map((entry) => entry.agent.title ?? ""), [entries]);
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
  const mode = labelModeOf(prefs.values);
  const pickedKey = mode === "only" ? "onlyLabels" : "hiddenLabels";
  const picked = prefs.values[pickedKey];
  const { hiddenTitles } = prefs.values;
  const labels = mode === "all" ? [] : labelChoices(labelsInUse, picked);
  const modeHint =
    mode === "all"
      ? "Agents from every workspace are listed"
      : labels.length === 0
        ? "No workspace has a label yet, so all agents are listed"
        : picked.length === 0
          ? "Select labels below. Until then, all agents are listed"
          : mode === "only"
            ? "Agents in other workspaces are not listed or counted"
            : "Agents in workspaces with a selected label are not listed or counted";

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
      <SettingsSection title="Workspaces">
        <SettingsCard>
          <SettingsSelect
            label="Show agents from"
            hint={modeHint}
            value={mode}
            options={LABEL_MODE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(labelMode) => save({ labelMode })}
          />
          {labels.length > 0 ? (
            <Chips
              theme={theme}
              names={labels}
              picked={picked}
              disabled={prefs.saving}
              onChange={(next) => save({ labelMode: mode, [pickedKey]: next })}
            />
          ) : null}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Titles">
        <SettingsCard>
          <SettingsRow
            label="Hide agents whose title starts with"
            hint={
              hiddenTitles.length > 0
                ? "These agents and their subagents are not listed or counted"
                : "Select or add text. Until then, nothing is hidden by title"
            }
          />
          <Chips
            theme={theme}
            names={labelChoices(titleTags(titles), hiddenTitles)}
            picked={hiddenTitles}
            disabled={prefs.saving}
            addLabel="Other text…"
            onChange={(next) => save({ hiddenTitles: next })}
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
