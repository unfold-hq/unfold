---
title: Ons model had bij elk ticket een vraag, door de volgorde van ons JSON-schema
description: Go zette de velden van ons schema op alfabet. Het model schreef daardoor eerst zijn vraag en gaf pas daarna zijn oordeel. Geen van de 7 duidelijke tickets mocht door.
published: 2026-12-30
counted:
  hit: 0
  of: 7
  caption: '0 van de 7 duidelijke tickets mochten door'
---

Voordat een agent aan een ticket begint, kan een klein taalmodel kijken of het duidelijk is. Zo ja, dan gaat de agent aan de slag. Zo nee, dan krijgt een mens een vraag. In onze test kwam er bij elk ticket een vraag, ook bij de zeven die gewoon duidelijk waren.

Dat lag aan de volgorde van de velden in ons JSON-schema. Het model moest zijn vraag opschrijven voordat het kon zeggen of er een vraag nodig was.

## Go zette onze velden op alfabet

Het model antwoordt met drie velden. In `verdict` staat het oordeel: `proceed`, `ask` of `too_big`. Daarnaast zijn er `reason` en `question`. Een server als llama-server kan zo'n antwoord afdwingen met een JSON-schema, en dan schrijft het model de velden in de volgorde van dat schema.

Wij bouwden het schema met een map in Go. Go sorteert de sleutels van een map als je er JSON van maakt:

```go
fields := map[string]any{
	"verdict":  map[string]any{"enum": []string{"proceed", "ask", "too_big"}},
	"reason":   map[string]any{"type": "string"},
	"question": map[string]any{"type": "string"},
}
out, _ := json.Marshal(fields)
fmt.Println(string(out))
```

Onder elkaar gezet komt dit eruit:

```json
{
  "question": { "type": "string" },
  "reason": { "type": "string" },
  "verdict": { "enum": ["proceed", "ask", "too_big"] }
}
```

In de code staat `verdict` bovenaan, maar het model kreeg het als laatste. Een model dat net een vraag heeft opgeschreven, kiest daarna `ask`.

## Met het oordeel voorop was het nog niet goed

We zetten `verdict` vooraan en lieten de instructie zoals die was. Van acht duidelijke tickets mochten er twee door. Het model vroeg nog steeds dingen die een agent zelf uitzoekt, zoals waar een berekening staat of welke library er al is.

Daarom kreeg de instructie er een regel bij: vraag alleen iets als twee ontwikkelaars iets verschillends zouden opleveren. Namen, indeling, formaten en tests kiest de agent zelf. Met die regel en vijf voorbeelden mochten er zeven van de acht door.

Zo vaak was het oordeel goed, per soort ticket:

| Wat het model kreeg | Duidelijk | Vaag        | Te groot    |
| ------------------- | --------- | ----------- | ----------- |
| `question` voorop   | 0 van 7   | niet getest | niet getest |
| `verdict` voorop    | 2 van 8   | 4 van 5     | 3 van 3     |
| Met de regel erbij  | 7 van 8   | 4 van 5     | 3 van 3     |
| Op nieuwe tickets   | 4 van 5   | 3 van 3     | 1 van 1     |

De onderste rij telt negen tickets waarop we de instructie niet hadden aangepast. Er stond toen een zesde voorbeeld in.

## Eerst laten nadenken hielp hier niet

Je hoort vaak dat je een model eerst moet laten redeneren en dan pas moet laten kiezen. Dat probeerden we ook, met `reason` voorop. Na het eerste duidelijke ticket zijn we gestopt: het model schreef op wat er kon ontbreken, en vroeg daar dan naar.

Bij een som kan die volgorde juist helpen. Probeer dus allebei met je eigen vraag.

## Eén tegenspraak bleef staan

In een ticket was bezorging gratis vanaf 25 euro, en onder de 30 euro kostte bezorging 3,95. Voor een bestelling van 27 euro gelden dan allebei. Het model zei er niets over, ook niet toen we het een voorbeeld van een tegenspraak gaven. "Zondag open, meld dat we dicht zijn" haalde het er wel uit.

We testten één model, Qwen3.5 9B, op 25 korte tickets van dezelfde schrijver. Hoe vaak het bij jouw tickets goed gaat, weten we niet. In Ploeg, dat onze agents uitvoert, staat deze controle standaard uit.

## Kijk welk veld bij jou vooraan staat

Dwing je zelf antwoorden af met een schema, print dan de JSON die echt naar je server gaat. Het bovenste veld vult het model als eerste in.

Wij hebben het schema nu uitgeschreven als vaste tekst. `json.RawMessage` laat de volgorde staan:

```go
var fields = json.RawMessage(`{
  "verdict":  {"enum": ["proceed", "ask", "too_big"]},
  "reason":   {"type": "string"},
  "question": {"type": "string"}
}`)
```

Een test faalt zodra `verdict` niet meer vooraan staat. [Het verslag van onze test](https://github.com/ploeg-hq/ploeg/blob/development/docs/research/2026-12-25-premise-check-on-a-small-model.md) en [de hele instructie voor het model](https://github.com/ploeg-hq/ploeg/blob/development/pkg/premise/premise.go) zijn openbaar.
