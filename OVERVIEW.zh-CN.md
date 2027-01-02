Paseo 自带的侧栏是 **workspace** 的侧栏，不是 agent 的侧栏（agent 也叫 session 或 thread，一个 agent 就是一个聊天）。Agent 收件箱补上了这一块：**以 agent 为中心**，每一行就是一个 agent，不管它在哪个 workspace、哪台主机上运行。

它可以当独立**面板**用，也可以直接换掉 Paseo 的侧栏。两边的列表和操作完全一样，在一边 Settle 了，另一边也同步。

设计上刻意保持极简。它借鉴了 [T3 Code](https://github.com/pingdotgg/t3code) 的侧栏，做成收件箱的形式，每个 agent 都在四个区块之一：

- **Needs attention**：等你审批权限、出错，或已完成但你还没有 Settle。
- **Working**：正在运行，或在等待它启动的工作，例如子 agent 或后台命令。
- **Snoozed**：推迟到你选定的时间再处理。
- **Settled**：已经处理完，或空闲且没有待办。

目的是把事情做完（get things done）：处理需要你的 agent，然后 **Settle**；想晚点再处理，就 **Snooze**。

插件会添加一个 **Agent Inbox** 页面和一个侧栏入口，侧栏徽标显示需要关注的 agent 数量。点击某个 agent 会打开它在 Paseo 中原本的聊天界面，回复和审批权限都照常在那里完成。

打开聊天查看并不等于 Settle，所以不会因为点开过就从待办里消失。宽屏上分为两栏：左侧上方是 Needs attention、下方是 Working，右侧上方是 Snoozed、下方是 Settled；窄屏和手机上则排成一列。搜索可以匹配标题、主机、项目、路径和模型。

收件箱也可以代替 Paseo 的 workspace 列表，直接当侧栏用：在 Settings > Sidebar > Sidebar view 里选 **Agent Inbox**，或在 Command Center 里运行 **Toggle Agent Inbox sidebar**。区块、搜索、Settle、Snooze 和设置都与页面相同，并会标出当前打开的 agent。要切回去，在 Settings > Sidebar 里选其他视图，或再运行一次该命令；Paseo 只在安装插件的那台主机的页面上提供这个命令。默认不启用，需要你自己选。

默认隐藏子 agent，列表、计数和徽标都不包含它们。判断依据是 agent 自身 Paseo 元数据中记录的父 agent，因此父 agent 离线、已存档或在其他主机上时，子 agent 同样会被隐藏；被 detach 的 agent 会重新显示为顶层 agent。不会根据标题猜测。所属 workspace 已存档的 agent 不会显示，这与 Paseo 自身侧栏一致。打开 **Show subagents** 设置后，子 agent 会缩进显示在父 agent 下方。

如果 agent 这一轮已经结束，但它的子 agent 或后台命令还在运行，就还不算完成：它会留在 Working，用静止的虚线圆环标出，不计入徽标。等到没有需要等待的工作时，结果才会进入 Needs attention，除非你已经 Settle 或 Snooze 过它。如果有隐藏的子 agent 需要你审批，它的顶层 agent 即使还在运行，也会移到 Needs attention，并显示 **Subagent needs approval**。Paseo 0.16 到 0.20 的主机只报告后台命令，不报告子 agent；更早的版本两者都不报告。主机没有报告的等待，会算作已完成。

设置里的 **Show agents from** 可以按 workspace 标签筛选收件箱，有三种模式：**All**（全部）、**Only selected labels**（只看选中的标签）和 **All except selected labels**（排除选中的标签）。各主机上正在使用的标签会自动列出，直接点选；其他标签也可以自己添加。子 agent 跟随父 agent，所有主机上的列表、计数和徽标保持一致。例如排除 `bot`，bot 的 workspace 就不会出现；或者只看 `work`。默认显示全部。

**Hide agents whose title starts with** 可以按标题开头隐藏 agent，它们的子 agent 也一起隐藏。至少两个 agent 共用的中括号开头（例如 `[Slack]` 或 `【…】`）会自动列出，直接点选；其他开头文字也可以自己添加。它和标签筛选同时生效。

**Settle** 必须由你手动操作，表示你已经处理了这个 agent 当前这一轮任务：它会移到 Settled，直到出现新的情况，例如新的权限请求、新错误或你发出的新提问。如果 Settle 的是权限请求，agent 之后的结果仍会回到 Needs attention。**Snooze** 会把它隐藏到你选择的时间（1 小时或 3 小时后、今晚、明天、下周，或自定义日期时间与时长），出现新的权限请求、错误或新提问时会提前唤醒。刷新、重连、改名和阅读聊天都不会让已 Settle 或 Snooze 的 agent 重新出现；Snooze 到期后，你发起的那一轮任务即使期间已经看过，也会回到 Needs attention。不是你发起的轮次（心跳、定时任务或其他 agent 的消息）不会结束 Settle 或 Snooze。对靠心跳运行的 agent，请用 Snooze：日常心跳回复会一直留在 Snoozed，出错或请求权限时会立刻出现，Snooze 到期后每一次新的心跳回复都会重新进入 Needs attention。插件首次运行时已经空闲的 agent 一开始就算作已 Settle。两者都可以撤销。

插件通过你现有的主机连接读取 agent 和 workspace 列表，不会修改你的 agent：不改名、不存档、不停止、不发送消息，也不标记已读。Settle 和 Snooze 的状态保存在安装插件的那台主机的设置文档中，该主机的所有客户端共享。如果暂时保存不了（例如那台主机离线），操作会保留在界面上并显示错误，每 5 秒重试一次；在保存成功之前关闭或重新加载应用，这次操作就会丢失。建议只装在一台客户端都会连接的主机上；每多装一处，就会多一份互不相通的 Settle 和 Snooze 状态。离线或加载失败的主机会被提示并跳过，其 agent 的 Settle 和 Snooze 状态会保留；30 天内没有任何客户端看到过的记录会被清理。每台主机最多读取最新的 2000 个 agent，超出时徽标会显示为下限，例如 "5+"。

需要 Paseo 0.14 或更高版本；侧栏视图需要 0.21 或更高版本。基于 omercnet 的 Agent monitor 改写。
