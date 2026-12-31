---
type: changed
---
The Helm chart refuses a value it does not have, so a misspelt setting stops the installation or upgrade instead of being ignored.

Helm names the key, for example `at '/image': additional properties 'tga' not allowed`, and changes nothing in the cluster. Correct or remove that value. Such a value never did anything. Names under `x-…` at the top level stay free for YAML anchors.
