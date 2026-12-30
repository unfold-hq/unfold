---
title: 'cosign meldt “resource temporarily unavailable” als je meerdere images tegelijk ondertekent'
description: Tot en met versie 2.5.0 zitten cosign-processen op één machine elkaar in de weg. Upgrade, of geef elk proces een eigen map.
published: 2026-12-24
updated: 2026-12-30
counted:
  hit: 8
  of: 12
  caption: '8 van de 12 cosign-processen faalden met versie 2.4.3'
---

Onderteken of controleer je meerdere images tegelijk op één machine? Dan kan cosign 2.5.0 of ouder stoppen met deze fout:

```text
Error: getting Rekor public keys: creating cached local store: resource temporarily unavailable
```

Met versie 2.5.1 of nieuwer ben je ervan af. Kun je nog niet upgraden, geef dan elk cosign-proces een eigen map met `TUF_ROOT`.

## Twee processen willen dezelfde map

cosign bewaart de publieke sleutels van Sigstore in `~/.sigstore/root`. Een oudere cosign zet de opslag in die map op slot zolang hij hem gebruikt. Een tweede cosign die intussen start, wacht niet op het slot en stopt met de fout hierboven.

De map vooraf vullen door cosign één keer te draaien helpt niet. Met 2.4.3 faalden daarna nog steeds 7 van de 12 processen.

## Welke versies dit hebben

We draaiden `cosign verify` op vier images tegelijk, met één gedeelde map, en herhaalden dat minstens drie keer per versie:

| cosign | Processen | Mislukt |
| ------ | --------- | ------- |
| 2.4.3  | 12        | 8       |
| 2.5.0  | 12        | 5       |
| 2.5.1  | 16        | 0       |
| 2.5.2  | 16        | 0       |
| 2.5.3  | 36        | 0       |
| 2.6.0  | 12        | 0       |
| 2.6.6  | 12        | 0       |
| 3.1.7  | 12        | 0       |

Je kunt het zelf proberen met onze openbare images:

```sh
export TUF_ROOT=$(mktemp -d)
for image in ploegd claude-runner ploeg-worker agent-runner; do
  cosign verify \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp '^https://github.com/ploeg-hq/ploeg/' \
    "ghcr.io/ploeg-hq/$image:0.2.0-rc.290" > /dev/null &
done
wait
```

## Als je nog niet kunt upgraden

Geef elk proces een eigen map. Doe hetzelfde bij `cosign sign` en `cosign attest`:

```sh
store=$(mktemp -d)
pids=()
for image in ploegd claude-runner ploeg-worker agent-runner; do
  TUF_ROOT="$store/$image" cosign verify \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp '^https://github.com/ploeg-hq/ploeg/' \
    "ghcr.io/ploeg-hq/$image:0.2.0-rc.290" > /dev/null &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid" || exit 1; done
```

Met 2.4.3 slaagden zo alle 12 processen. Dat deden ze ook met `SIGSTORE_NO_CACHE=true`, waarbij cosign de sleutels helemaal niet opslaat.

Ook de laatste regel is belangrijk. Een kale `wait` eindigt zonder fout, zelfs als een cosign op de achtergrond is mislukt. Met het eerste script blijft je pipeline dus groen terwijl er een controle is mislukt. Het tweede script wacht op elk proces en stopt als er één faalt.

## Wat het ons kostte en opleverde

We gingen in onze release van één image na het andere naar vier tegelijk. Bouwen, scannen en ondertekenen duurde in de twee releases ervoor 485 en 503 seconden, en daarna 279.

De eerste drie releases na die wijziging mislukten. De images waren gebouwd en de versie had een tag, maar er werd niets gepubliceerd. Onze eigen test liet dat niet zien, want die gebruikte een nagemaakte cosign die nooit iets op slot zette. [We hebben allebei hersteld](https://github.com/ploeg-hq/ploeg/pull/576): elk image heeft een eigen map, en de nagemaakte cosign weigert nu een map die in gebruik is.
