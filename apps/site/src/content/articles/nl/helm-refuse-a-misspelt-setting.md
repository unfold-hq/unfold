---
title: Laat Helm een verkeerd gespelde instelling weigeren
description: Een tikfout in een Helm-waarde geeft geen foutmelding en doet niets. Met een klein schema stopt de upgrade en noemt Helm de tikfout.
published: 2026-12-24
updated: 2026-12-30
counted:
  hit: 21
  of: 21
  caption: '21 van de 21 verkeerd gespelde namen worden in onze eigen chart geweigerd'
---

Spel je een Helm-waarde verkeerd, dan slaagt de upgrade en doet je instelling niets. Met een `values.schema.json` waarin elke naam staat, stopt Helm voordat er iets verandert en noemt het de tikfout. We hebben dit in onze eigen charts gezet en alles hieronder uitgevoerd met Helm 3.19.0 en 4.3.1.

## Zonder schema merk je er niets van

De chart in dit voorbeeld draait nginx 1.29. We vragen om 1.30, maar typen `tga` in plaats van `tag`:

```sh
helm template shop ./shop --set image.tga=1.30 | grep image:
```

```text
          image: "nginx:1.29"
```

Helm geeft `image.tga` door aan de templates, geen enkele template leest het en het commando eindigt zonder fout. Onze eigen chart deed hetzelfde met `executor.sandbx`. Wie dat typte, rekende op een instelling die er niet was.

## Het schema

Zet dit in `values.schema.json`, naast `values.yaml`:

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

De regel `"additionalProperties": false` weigert namen die niet in de lijst staan. Hij geldt voor één object, dus herhaal hem in elk object daarbinnen. Zonder de tweede komt `image.tga` er nog steeds door.

Dezelfde tikfout houdt de upgrade nu tegen:

```sh
helm upgrade shop ./shop --set image.tga=1.30
```

```text
Error: UPGRADE FAILED: values don't meet the specifications of the schema(s) in the following chart(s):
shop:
- at '/image': additional properties 'tga' not allowed
```

Op ons testcluster stond de release daarna nog op revisie 1, met dezelfde Deployment. `helm template` en `helm lint` stoppen met dezelfde fout en hebben geen cluster nodig. Je CI kan de tikfout dus vinden voordat iemand een upgrade doet.

Moet je een keer langs het schema, dan zet `--skip-schema-validation` het uit.

## Laat deze plekken open

- **Lijsten waarin mensen zelf de namen kiezen**, zoals `resources`, `env`, `nodeSelector` en annotaties. Geef die alleen `{ "type": "object" }`.
- **`global`**. Helm geeft dit door aan elke chart die in een andere chart zit, ook als niemand het invult. Kent je schema het niet, dan kan niemand je chart als dependency gebruiken.
- **`enabled`**, als een andere chart die van jou aanzet met `condition: shop.enabled`. Ook die waarde komt in jouw chart terecht, en je schema weigert hem tot je hem toevoegt.
- **YAML-ankers**. Wie die bovenaan zijn bestand met waarden zet, heeft er een naam voor nodig. Onze charts accepteren alles wat met `x-` begint, met `"patternProperties": { "^x-": {} }`.

## Test of het schema echt weigert

Voeg je later een object toe, dan vergeet je die regel makkelijk. Dit script spelt per object één naam verkeerd en faalt als Helm die accepteert:

```sh
for key in replicacount image.tga; do
  helm template shop ./shop --set "$key=x" 2>&1 |
    grep -q "additional properties '${key##*.}' not allowed" ||
    { echo "$key was accepted"; exit 1; }
done
```

Het zoekt naar de precieze melding, want Helm kan ook om een andere reden falen. [De versie voor onze eigen chart](https://github.com/ploeg-hq/ploeg/blob/development/scripts/test-chart-refuses-unknown-values.sh) probeert 21 namen en controleert ook of de open plekken die van hen nog accepteren.

## Zeg het voordat je het uitbrengt

Wie een tikfout in zijn waarden heeft, kan pas weer upgraden als die eruit is. Dat wil je ook, maar het gebeurt op een dag dat niemand erop rekent. Draai dus eerst `helm template` met de bestanden met waarden die je kent, en noem het in je release notes als wijziging die iets kan breken. [In onze eigen wijziging](https://github.com/ploeg-hq/ploeg/pull/576) deden we allebei.
