---
type: changed
---
On VS Code 1.150 or later, the extension goes quiet only in the Agents window itself; an editor window always keeps its notifications and Work Item links.

The extension now asks VS Code which window it runs in, and goes by the name of the workspace file only where VS Code gives an extension no answer: 1.149 and older. Nothing changes there, so an editor window in the experimental Agents mode of VS Code 1.149, which Stable does not have, is still taken for the Agents window. VS Code 1.150 is not released yet: this is read in its source, not seen in a running VS Code.
