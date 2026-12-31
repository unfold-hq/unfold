---
title: Make Helm refuse a misspelt setting
description: A typo in a Helm value gives no error and changes nothing. A small schema stops the upgrade and names the typo.
published: 2026-12-24
updated: 2026-12-30
counted:
  hit: 21
  of: 21
  caption: '21 of 21 misspelt names are refused in our own chart'
---

If you misspell a Helm value, the upgrade succeeds and your setting does nothing. With a `values.schema.json` that knows every name, Helm stops before it changes anything and names the typo. We added one to our own charts and ran everything below with Helm 3.19.0 and 4.3.1.

## Without a schema you hear nothing

The chart in this example runs nginx 1.29. We ask for 1.30, but type `tga` instead of `tag`:

```sh
helm template shop ./shop --set image.tga=1.30 | grep image:
```

```text
          image: "nginx:1.29"
```

Helm passes `image.tga` to the templates, no template reads it, and the command ends without an error. Our own chart did the same with `executor.sandbx`. Whoever typed that believed in a setting that wasn't there.

## The schema

Put this in `values.schema.json`, next to `values.yaml`:

```json
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "global": { "type": "object" },
    "replicaCount": { "type": "integer", "minimum": 1 },
    "image": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "repository": { "type": "string" },
        "tag": { "type": "string" }
      }
    },
    "resources": { "type": "object" }
  }
}
```

The line `"additionalProperties": false` refuses names that aren't in the list. It covers one object, so repeat it in every object inside it. Without the second one, `image.tga` still gets through.

The same typo now stops the upgrade:

```sh
helm upgrade shop ./shop --set image.tga=1.30
```

```text
Error: UPGRADE FAILED: values don't meet the specifications of the schema(s) in the following chart(s):
shop:
- at '/image': additional properties 'tga' not allowed
```

On our test cluster the release was still at revision 1 afterwards, with the same Deployment. `helm template` and `helm lint` stop at the same error and need no cluster, so your CI can catch the typo before anyone upgrades.

If you have to get past the schema once, `--skip-schema-validation` turns it off.

## Leave these places open

- **Maps where people choose the names**, such as `resources`, `env`, `nodeSelector` and annotations. Give them `{ "type": "object" }` and nothing more.
- **`global`**. Helm passes it to every chart inside another chart, even when nobody sets it. If your schema doesn't know it, your chart can't be used as a dependency.
- **`enabled`**, if a parent chart switches yours on with `condition: shop.enabled`. That value ends up in your chart too, and your schema refuses it until you add it.
- **YAML anchors**. People who keep them at the top of their values file need a name for them. Our charts accept everything that starts with `x-`, through `"patternProperties": { "^x-": {} }`.

## Test that the schema refuses

It is easy to add an object later and forget the line. This script misspells one name per object and fails when Helm accepts it:

```sh
for key in replicacount image.tga; do
  helm template shop ./shop --set "$key=x" 2>&1 |
    grep -q "additional properties '${key##*.}' not allowed" ||
    { echo "$key was accepted"; exit 1; }
done
```

It looks for the exact message, because Helm can also fail for another reason. [The version for our own chart](https://github.com/ploeg-hq/ploeg/blob/development/scripts/test-chart-refuses-unknown-values.sh) tries 21 names, and also checks that the open places still accept theirs.

## Tell people before you release it

Someone with a typo in their values can't upgrade until they fix it. That is what you want, but it happens on a day they didn't plan for. So run `helm template` with the values files you know of first, and list the change as a breaking one in your release notes. [Our own change](https://github.com/ploeg-hq/ploeg/pull/576) did both.
