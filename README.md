# Agent Inbox

Paseo's own sidebar is a sidebar for **workspaces**, not for agents (also called sessions or threads: one agent is one chat). Agent Inbox adds what is missing: an **agent-first inbox** for [Paseo](https://github.com/getpaseo/paseo), where each row is an agent, whichever workspace or host it runs in.

![Paseo's sidebar shows one row for the Checkout workspace; Agent Inbox shows one row for each of the three agents working in it: one finished, one waiting for approval, one running](docs/images/hero.png)

Use it as a **dashboard** on its own page, or let it [take the place of Paseo's sidebar](#use-it-as-the-sidebar). Both have the same list and the same actions, and what you settle in one is settled in the other.

The design is deliberately minimal. Borrowing from the sidebar of [T3 Code](https://github.com/pingdotgg/t3code), it works like an inbox, with every agent in one of four sections:

- **Needs attention**: waiting for your approval, stopped on an error, or finished and not yet settled by you.
- **Working**: running now, or waiting for work it started, such as subagents or background commands.
- **Snoozed**: put off until a time you pick.
- **Settled**: handled, or idle with nothing pending.

The goal is to get things done: handle what needs you, then **Settle** it, or **Snooze** it for later. Clicking a row opens the agent's normal Paseo chat, where you reply and approve permissions as usual.

Forked from [omercnet's Agent Monitor](https://github.com/omercnet/paseo-plugins/tree/main/agent-monitor) (4.4.1, commit `eaa702b`). MIT, original copyright retained in `LICENSE`.

## What it does

![The sections with their status marks: green for finished, orange for an approval, red for an error, a blue ring for running, a dashed ring for waiting, an alarm clock for snoozed, none for settled](docs/images/marks.png)

- **All hosts, one list.** Every online host is listed and merged. Each agent is identified by `serverId/agentId`, so the same title or id on two hosts never collides. A host that fails or goes offline is reported and skipped; the other hosts keep working.
- **Subagents hidden by default.** An agent is a subagent when its own metadata names a parent (`parentAgentId` on 0.15, the `paseo.parent-agent-id` / `paseo.parent-server-id` labels on 0.14). That holds for nested, cross-workspace and cross-host children, and for children whose parent is offline or archived. Detaching removes those labels, so a detached agent shows up as top level. Agents without parent metadata are always shown; titles are never used. The list, chips, search, sidebar badge and popover all derive from the same item set.
- **Filter workspaces by label.** **Show agents from** in the inbox settings has three modes: **All**, **Only selected labels** and **All except selected labels**. The last two list every workspace label in use on the connected hosts to pick from; any other label can be added. The filter covers the list, chips, search, sidebar badge and popover on every host. Subagents follow their parent wherever they run, and agents left out don't count toward a parent's subagent tally. For example, leave out `bot` to drop every homebot workspace (main chat, side chats, scheduled runs and workers), or show only `work`. Each mode keeps its own selection, and nothing is filtered until a label is selected. Matching is case-insensitive and ignores surrounding spaces, as in Paseo. Filtering only changes the view: Settle and Snooze records are kept. If a host's workspace list fails, its agents cannot be matched and stay visible. Agent key/value labels are not matched.
- **Hide agents by title.** **Hide agents whose title starts with** in the inbox settings leaves out agents by the start of their title, with their subagents. Bracketed starts that at least two agents share, such as `[Slack]` on the chats Homebot opens for Slack messages or `【…】`, are offered to pick from; any other text can be added. Matching ignores case and extra spaces. It applies on top of the label filter and covers the same places.
- **Sections, not filters.** Every agent sits in exactly one of four peer sections and moves as its state changes: **Needs attention**, **Working** (live timer), **Snoozed** and **Settled**. A finished turn lifts an agent from Working into Needs attention; Settle drops it into Settled, Snooze into Snoozed. Settled also holds idle agents with nothing pending. On wide screens (≥ 720px) they sit in two equal columns, up to 1320px together: on the left Needs attention on top with Working parked at the bottom, so a finished turn moves up; on the right Snoozed (only when non-empty, sized to its rows) above Settled. Every section has a header that collapses it and scrolls on its own. Narrower screens and phones stack the four sections in one 560px column, Needs attention on top and Working / Snoozed / Settled at the bottom (the last two collapsed); their headers stick to the top while scrolling, so any list can be collapsed from wherever you are. Rows look like those of Paseo's own sidebar. On the left is the project's icon with a status badge: a turning blue ring while running, a still, dashed blue ring while waiting, green for a finished turn, orange for a permission request, red for an error, nothing for settled agents. The first line has the agent's title and its time (since the last activity, spent running, or left until a snooze ends; for a waiting agent, since its turn ended). The second has the host in its own color (only with several hosts), then project / workspace and branch; a workspace or branch that repeats the project's name, or is just `main` or `master`, is left out. An agent without a project shows only its workspace. Search (title, host, project, path, model) narrows every section. Row actions appear on hover on desktop and always on touch screens.
- **Waiting is not finished.** Since Paseo 0.21, an agent whose turn ended while its subagents or background commands still run is waiting, and Paseo wakes it when they report. It stays in Working, after the running agents, and is not counted in the badge. Once nothing is left to wait on, the usual rules decide: an unsettled result goes to Needs attention, and a Settle or Snooze that still holds applies again. Its own permission request or error still needs attention at once. Hosts from Paseo 0.16 to 0.20 report background commands but not subagents, and older ones neither; an agent waiting on what its host does not report counts as finished.
- **A hidden subagent's request reaches you.** A hidden subagent that needs approval would otherwise be stuck with nobody to ask. While **Show subagents** is off, its top-level agent moves to Needs attention, even if that agent is still running, with **Subagent needs approval** on its row, also for nested subagents and ones on another host. With **Show subagents** on, the subagent's own row does this. Subagents you left out by label or title stay out.
- **Attention is yours to settle.** Paseo's own signals still count (`deriveAgentStateBucket` order: a pending permission or an error, then running, then waiting, then the native unread flag), and every turn you started needs attention once it finishes, until you settle it, even after you have read it. Heartbeat and other automated turns surface through the native unread flag only, and never end a settle or snooze (see below). `closed` means the runtime was released but the agent is resumable, so it counts as idle (or attention when it finished unread), never as archived. Archived agents are not listed, nor are agents whose workspace was archived (they can outlive the workspace archive; Paseo's own sidebar hides them too). That check is skipped for a host whose workspace list fails or is truncated, and for agents without a workspace id.

## Use it as the sidebar

![The same agents in the dashboard on the left and in the sidebar on the right](docs/images/two-ways.png)

The inbox can also replace Paseo's workspace list: pick **Agent Inbox** in Settings > Sidebar > Sidebar view, or run **Toggle Agent Inbox sidebar** from the Command Center. It is the same inbox (sections, search, Settle, Snooze, settings and records), in the stacked layout on the sidebar's background, with the open agent's row marked. It is never switched on for you.

- The search field opens from the magnifier and stays open while it has text. Refresh and settings sit next to it.
- To switch back, pick another view in Settings > Sidebar, or run the same command. Paseo offers the command only on pages of the host the plugin is installed on, so use Settings from another host's agent.
- It needs Paseo 0.21, the first version with the API to switch views. On older versions the dashboard works as before and the view is not offered.

On phones both views stack the sections, and Settle and Snooze are always visible:

<img src="docs/images/phone.png" width="640" alt="The dashboard and the sidebar view on a phone">

## Settle and Snooze

![An agent's Settle and Snooze buttons, with the Snooze menu open](docs/images/triage.png)

Both are the inbox's own records. They never change the agent, its unread state or its native attention flag.

| Paseo state           | Inbox action | Inbox shows                              |
| --------------------- | ------------ | ---------------------------------------- |
| Needs attention       | —            | In the queue                             |
| Needs attention       | Settle       | Settled (in All / Settled), not counted  |
| Needs attention       | Snooze       | Snoozed until the wake time, not counted |
| Running               | —            | Working (triage does not apply)          |
| Waiting               | —            | Working; the record is kept              |
| Idle, nothing pending | —            | Settled                                  |

Each record stores the **attention signature** the user saw:

- `reason@attentionTimestamp`. The daemon stamps this when it raises attention, persists it, and does not rewrite it while attention stays set.
- The ids of pending permission requests, including those of its hidden subagents. So settling one keeps that request quiet, and a later request, from the same or another subagent, brings the agent back.
- `lastUserMessageAt`.
- The error text while the agent is in error.

`updatedAt`, titles, labels and re-syncs are ignored, so a refresh, reconnect or rename never revives a settled agent.

A record stops applying when the agent shows something new:

- A new permission id.
- A new error.
- The agent's result, if you settled it on a permission request: that Settle covers the request, not what comes after it.
- A new user prompt: native attention is _not_ reset by a follow-up prompt, so this is how a turn you started is recognized.

A turn you did not start is not an event. Heartbeats, schedules and messages from other agents reach the agent as system notifications, which do not move `lastUserMessageAt`; when such a turn finishes, Paseo only re-stamps its unread flag, and a settle or snooze keeps holding. An agent that runs on heartbeats is never really done, so snooze it rather than settle it: routine heartbeat replies stay in Snoozed, a permission request or an error still brings it back at once, and once the snooze ends every heartbeat reply lands in Needs attention again (through Paseo's unread flag, so reading that reply in the chat clears it).

Reading the chat is not an event: opening an agent clears Paseo's unread flag, but a finished turn stays in Needs attention until you settle it. Turns are tracked from `lastUserMessageAt`, which survives reading; turns that started before the inbox first ran (its `baselineAt`, written once) count as settled, so existing idle agents do not flood the queue. A settle lasts until a new event (heartbeat turns included, it outlasts them); any open client then deletes the superseded record, so the supersession is permanent. A client only judges records written before its agent list started loading, so a hidden window or idle device with an old list cannot mistake that list for a new event and undo a fresh settle. Snoozes also end at their absolute wake time; the view re-renders at that moment. Snooze offers In 1 hour, In 3 hours, This evening (18:00, only before then), Tomorrow (09:00) and Next week (Monday 09:00), each with its wake time, plus **Custom…**: a dialog to pick an exact date and time or a duration from now. All times are the client's local time zone. **Undo settle** and **Unsnooze** delete the record.

### Storage

The records live in a host-scoped Paseo settings document (`triage`) of the host the plugin is installed on. It is atomic and revisioned, survives plugin reloads, daemon restarts and reconnects, and is shared live by every client of that host. Writes happen only on user actions and when a record has become obsolete, never on polling. Revision conflicts between clients are retried against the fresh document. An action that cannot be saved stays queued in the open app and visible, with the error shown, and is tried again every 5 seconds until the host is reachable; closing or reloading the app before then loses it. Records of agents on offline hosts are kept; they expire after 30 days unobserved.

**Install the plugin on one host.** Records from every host are stored on that one. If you install it on several hosts, each keeps its own separate Settle/Snooze state, and the sidebar uses whichever host you last picked for the plugin.

## Install

Requires Paseo 0.14 (0.21 for the [sidebar view](#use-it-as-the-sidebar)). Plugins are trusted, unsandboxed code. Plugins must be enabled on the target daemon (`"pluginsEnabled": true` in its `config.json`, then `paseo daemon reload`).

From the [Paseo plugin registry](https://paseo.sh/plugins/wangfh5/agent-inbox), which installs the reviewed version:

```sh
paseo plugin add wangfh5/agent-inbox                       # local daemon
paseo plugin add wangfh5/agent-inbox --host <host:port>    # or another host
paseo plugin ls
```

Or straight from GitHub, which follows `main`: `paseo plugin install git:wangfh5/paseo-agent-inbox`.

Or from a local checkout, which is handy while editing:

```sh
git clone https://github.com/wangfh5/paseo-agent-inbox.git
cd paseo-agent-inbox
npm install && npm run typecheck && npm test   # dev dependencies, for checks only
paseo plugin install "$PWD"
```

Install it on one host (see [Storage](#storage)). No runtime dependencies are needed: Paseo provides the SDK, React, React Native and zod.

It installs as `agent-inbox`, separate from `agent-monitor`, so both can run side by side.

- **Update:** registry and Git installs update with `paseo plugin update agent-inbox`; a local checkout picks up changes with `paseo plugin reload agent-inbox`. A failed reload stays failed; fix and reload again.
- **Disable / roll back:** `paseo plugin disable agent-inbox`, or `paseo plugin remove agent-inbox`. Removing deletes its settings and triage documents; the source directory is never deleted. Agent Monitor is unaffected either way.

## Development

```sh
npm run typecheck   # tsc against @getpaseo/plugin 0.22.3
npm test            # vitest
npm run check       # biome
```

Pure logic lives in `client/triage.ts` (signatures, new-event detection, snooze and pruning) and `client/inbox.ts` (top-level and label filters, views, counts, ordering). `client/use-inbox.ts` combines the multi-host query (`client/monitor-data.ts`, inherited), the triage store (`client/triage-store.ts`) and the preferences into the one derivation every surface reads.

To verify an install the way users get it, install a packed copy into an isolated daemon, never `~/.paseo`. Dictation is off in its config because a fresh home would otherwise download a 482 MB speech model:

```sh
W=$(mktemp -d); mkdir -p $W/home $W/x
echo '{"version":1,"daemon":{"listen":"127.0.0.1:6799"},"pluginsEnabled":true,"features":{"dictation":{"enabled":false}}}' > $W/home/config.json
npm pack --ignore-scripts --pack-destination $W && tar -xzf $W/*.tgz -C $W/x
paseo daemon start --home $W/home
paseo plugin install $W/x/package --host 127.0.0.1:6799 --json   # expect "status": "running"
paseo daemon stop --home $W/home
```

## Differences from Agent Monitor

- Subagents are excluded from the list, counts and badge unless **Show subagents** is on. When on, children nest under their parents.
- **Mute completions for chats without human messages** (off by default) keeps ordinary completions out of Needs attention until a human sends a message. Agent-to-agent messages and heartbeats don't count. Permission requests and errors are unaffected.
- Settle and Snooze are added, with their own `triage` settings document.
- Attention follows Paseo's native order: an unread finished `closed` agent is attention, where Agent Monitor files it under Closed.
- Removed: Graph view, Overview / mission control, project / workspace / host / provider grouping, diff stats, pin markers, density, keyboard shortcuts, next/previous cycling, and archive actions (single and bulk). The inbox performs no lifecycle action at all.
- Only active workspace ids and their label names are loaded (to drop agents of archived workspaces and apply the label filter); the project registry and other workspace details are not. Rows read placement from each agent entry.
- Row identity is `serverId/agentId` (Agent Monitor keyed rows by agent id alone).
- Workspaces can be filtered by label (**Show agents from**).
- Plugin id `agent-inbox`; preferences document `inbox` (`showSubagents`, `muteAutomatedCompletions`, `showPlacement`, `labelMode`, `hiddenLabels`, `onlyLabels`, `hiddenTitles`).
