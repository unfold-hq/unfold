---
title: Our model had a question about every ticket, because of the order of our JSON schema
description: Go sorted the fields of our schema by name. So the model wrote its question first and its verdict last, and let 0 of 7 clear tickets through.
published: 2026-12-30
counted:
  hit: 0
  of: 7
  caption: '0 of 7 clear tickets got through'
---

Before an agent starts on a ticket, a small language model can check whether the ticket is clear. If it is, the agent goes to work. If it isn't, a person gets a question. In our test every ticket came back with a question, including the seven that were perfectly clear.

The cause was the order of the fields in our JSON schema. The model had to write down its question before it could say whether one was needed.

## Go sorted our fields by name

The model answers with three fields. `verdict` is `proceed`, `ask` or `too_big`. The other two are `reason` and `question`. A server such as llama-server can force an answer into a JSON schema, and the model then writes the fields in the order of that schema.

We built the schema from a Go map, and Go sorts the keys of a map when it turns it into JSON:

```go
fields := map[string]any{
	"verdict":  map[string]any{"enum": []string{"proceed", "ask", "too_big"}},
	"reason":   map[string]any{"type": "string"},
	"question": map[string]any{"type": "string"},
}
out, _ := json.Marshal(fields)
fmt.Println(string(out))
```

Laid out over a few lines, this prints:

```json
{
  "question": { "type": "string" },
  "reason": { "type": "string" },
  "verdict": { "enum": ["proceed", "ask", "too_big"] }
}
```

The code has `verdict` at the top, but the model got it last. A model that has just written a question goes on to pick `ask`.

## Putting the verdict first wasn't enough

We moved `verdict` to the front and left the instruction alone. Two of eight clear tickets got through. The model still asked for things an agent finds out by itself, such as where a calculation is or which library is already there.

So we added a rule to the instruction: ask only if two developers would deliver different results. The agent picks names, layout, formats and tests. With that rule and five examples, seven of the eight got through.

This is how often the verdict was right, per kind of ticket:

| What the model got | Clear  | Vague        | Too large    |
| ------------------ | ------ | ------------ | ------------ |
| `question` first   | 0 of 7 | not measured | not measured |
| `verdict` first    | 2 of 8 | 4 of 5       | 3 of 3       |
| With the rule      | 7 of 8 | 4 of 5       | 3 of 3       |
| On new tickets     | 4 of 5 | 3 of 3       | 1 of 1       |

The bottom row counts nine tickets that the instruction was not written against. It had a sixth example by then.

## Letting it think first didn't help here

The advice you often hear is to let a model reason first and choose afterwards. We tried that too, with `reason` at the front, and stopped after the first clear ticket. The model wrote down what could be missing, and then asked for it.

For a sum that order may well help, so try both on your own question.

## It missed one contradiction

One ticket said that delivery is free from 25 euros and costs 3.95 below 30 euros. For an order of 27 euros both are true. The model said nothing about it, even after we gave it an example of a contradiction. It did catch "open on Sunday, say that we are closed".

We tested one model, Qwen3.5 9B, on 25 short tickets by the same author. We don't know how often it would be right about yours. In Ploeg, which runs our agents, this check is off by default.

## See which field comes first in yours

If you force answers into a schema, print the JSON that really goes to your server. The model fills in the top field first.

Our schema is now written out as fixed text. `json.RawMessage` leaves the order alone:

```go
var fields = json.RawMessage(`{
  "verdict":  {"enum": ["proceed", "ask", "too_big"]},
  "reason":   {"type": "string"},
  "question": {"type": "string"}
}`)
```

A test fails as soon as `verdict` is no longer in front. [The record of our test](https://github.com/ploeg-hq/ploeg/blob/development/docs/research/2026-12-25-premise-check-on-a-small-model.md) and [the whole instruction for the model](https://github.com/ploeg-hq/ploeg/blob/development/pkg/premise/premise.go) are public.
