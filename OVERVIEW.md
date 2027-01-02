Paseo's own sidebar is a sidebar for **workspaces**, not for agents (also called sessions or threads: one agent is one chat). Agent Inbox adds what is missing: an **agent-first inbox**, where each row is an agent, whichever workspace or host it runs in.

Use it as a **dashboard** on its own page, or let it take the place of Paseo's sidebar. Both have the same list and the same actions, and what you settle in one is settled in the other.

The design is deliberately minimal. Borrowing from the sidebar of [T3 Code](https://github.com/pingdotgg/t3code), it works like an inbox, with every agent in one of four sections:

- **Needs attention**: waiting for your approval, stopped on an error, or finished and not yet settled by you.
- **Working**: running now, or waiting for work it started, such as subagents or background commands.
- **Snoozed**: put off until a time you pick.
- **Settled**: handled, or idle with nothing pending.

The goal is to get things done: handle what needs you, then **Settle** it, or **Snooze** it for later.

The plugin adds an **Agent Inbox** screen and a sidebar row whose badge counts the agents that need attention. Clicking an agent opens its normal Paseo chat, where you reply and approve permissions as usual.

Reading a chat does not settle it, so nothing slips out of the queue just because you opened it. On wide screens the sections form two columns, attention above Working on the left and Snoozed above Settled on the right; on narrow screens and phones they stack in one column. Search matches title, host, project, path and model.

The inbox can also take the place of Paseo's workspace list. Pick **Agent Inbox** in Settings > Sidebar > Sidebar view, or run **Toggle Agent Inbox sidebar** from the Command Center. It has the same sections, search, Settle, Snooze and settings as the screen, and marks the agent you have open. To switch back, pick another view in Settings > Sidebar, or run the same command, which Paseo offers only on pages of the host the plugin is installed on. It is off until you pick it.

Subagents are hidden by default, from the list, the counts and the badge alike. An agent counts as a subagent when its own Paseo metadata names a parent, so children of an offline, archived or remote parent stay hidden too, and a detached agent shows up again as top level. Titles are never used to guess. Agents whose workspace was archived are left out, as in Paseo's own sidebar. A **Show subagents** setting lists them nested under their parents.

An agent whose turn ended while its subagents or background commands still run is not finished yet, so it stays in Working, marked with a still, dashed ring and not counted in the badge. When nothing is left to wait on, its result goes to Needs attention, unless you had settled or snoozed it. If a hidden subagent needs your approval, its top-level agent moves to Needs attention with the text **Subagent needs approval**, even while that agent is still running. Paseo 0.16 to 0.20 report background commands but not subagents, and older versions neither; an agent waiting on what its host does not report counts as finished.

**Show agents from** in the settings filters the inbox by workspace label: **All**, **Only selected labels** or **All except selected labels**. The labels in use on your hosts are listed for you to pick from, and you can add any other. Subagents follow their parent, and the list, the counts and the badge always agree, on every host. For example, leave out `bot` to keep bot workspaces out of the inbox, or show only `work`. Everything is shown by default.

**Hide agents whose title starts with** leaves out agents by the start of their title, and their subagents with them. Bracketed starts that at least two agents share, such as `[Slack]` or `【…】`, are listed for you to pick from, and you can add any other text. It applies on top of the label filter.

**Settle** is always a deliberate action meaning you have handled an agent's current turn: it moves to Settled until something new happens, such as a new permission request, an error, or a new prompt from you. If you settle a permission request, the agent's result still comes back to Needs attention. **Snooze** hides it until a time you pick (in 1 or 3 hours, this evening, tomorrow, next week, or a custom date, time or duration) and brings it back early on a new permission request, error or prompt. Refreshes, reconnects, renames and reading the chat do not bring a settled or snoozed agent back, and an expired snooze returns a turn you started to Needs attention even if you read the chat meanwhile. Turns you did not start, from heartbeats, schedules or other agents, never end a settle or snooze. For an agent that runs on heartbeats, snooze it: routine replies stay in Snoozed, errors and permission requests still surface at once, and after the snooze ends each new heartbeat reply needs attention again. Agents that were already idle when the inbox first ran start out settled. Both can be undone.

The plugin reads agent and workspace lists through your existing host connections and never changes your agents: it does not rename, archive, stop, prompt or mark anything read. Settle and Snooze are kept in a settings document on the host where the plugin is installed, shared by every client of that host. If one cannot be saved, for example while that host is offline, it stays visible with the error and is tried again every 5 seconds; closing or reloading the app before then loses it. Install it on one host that your clients connect to; each additional installation keeps its own separate Settle and Snooze state. A host that is offline or fails to load is reported and skipped, and its agents' Settle and Snooze state is kept; a record that no client has seen for 30 days is removed. Each host's list is read up to 2,000 agents, newest first; beyond that the badge shows a lower bound such as "5+".

Requires Paseo 0.14 or later; the sidebar view requires 0.21 or later. Forked from Agent monitor by omercnet.
