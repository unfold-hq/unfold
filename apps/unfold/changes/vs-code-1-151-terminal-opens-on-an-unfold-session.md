---
type: fixed
---
Unfold accepts the terminal that VS Code 1.151 opens when it shows a session.

VS Code 1.151 names the terminal it opens for a session in the Agent Host Protocol's own scheme (`ahp-terminal:/<id>`), where earlier releases used `agenthost-terminal:`. Unfold refused every address in that scheme, because a Team's commands live there, and VS Code reports a refused terminal as one that failed to launch. It now tells the two apart by shape: a Team's command is `ahp-terminal:/<session>/<command>` and stays closed to a client, and a single name is the client's own terminal, which still starts no shell and only says where the Team's commands appear.
