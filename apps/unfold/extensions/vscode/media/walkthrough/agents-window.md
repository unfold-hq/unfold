# Use Unfold from the Agents window

VS Code's Agents window lists the Work Items of your Teams next to your other agents. Signing in to Unfold adds the workbench there on its own; no settings to edit.

- **Open the Agents window** with the command on the left, the Unfold button at the top of the **Now** view, or the **Agents window** item in the status bar. It connects within seconds.
- **Follow your work**: a Work Item started in Unfold, handed off from Claude Code or labelled in a tracker appears within seconds as **#n <title>**, grouped by repository. While it is queued the line under it reads **Queued for <team>**; while it runs, each Round is a turn you can open.
- **Answer there**: when an agent asks you something, the row says **Needs attention**. Answer in its chat. When its pull request is ready, the chat links it.
- **Jump to one Work Item**: right-click it in the **Now** or **Work** view and choose **Open in Agents Window**, or use the same button on its page in the browser. This needs VS Code 1.142 or later.

New work does not start there: use **Start Work**, or hand over a task in the **Tasks** view.

If the status bar says **not connected**, click it: it offers **Reconnect** and a troubleshooting guide. The Agents window's **Agent Host** output channel says why a connection failed.

The extension runs in the Agents window from VS Code 1.143. A desktop VS Code 1.145 or later opens the Agents window without a GitHub sign-in when only agents such as Unfold's are connected; VS Code for the Web still asks for one first.

Your laptop can sleep: the agents run in Ploeg, and the Agents window catches up when it wakes.
