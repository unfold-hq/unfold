package main

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/ploeg-hq/ploeg/pkg/consumers"
)

var recorded = consumers.Expectations{Interactions: []consumers.Interaction{
	{Contract: "operator-api", Method: "GET", Path: "/teams"},
	{Contract: "operator-api", Method: "POST", Path: "/work-items", Request: &consumers.Body{Definition: "admission", Example: json.RawMessage(`{"title":"Greet"}`)}},
	{Contract: "operator-api", Method: "POST", Path: "/work-items/{id}/choose"},
}}

var later = []feature{
	{ID: "choose", Since: "0.2.0-rc.302", Uses: []use{{Call: "POST /work-items/{id}/choose"}}},
	{ID: "roles", Since: "0.2.0-rc.275", Uses: []use{{Call: "POST /work-items", Sends: map[string]any{"roles": []any{"implementer"}}}}},
}

func lacking(calls ...string) verify {
	return func(interaction consumers.Interaction) []error {
		call := interaction.Method + " " + interaction.Path
		if interaction.Request != nil && strings.Contains(string(interaction.Request.Example), "roles") {
			call += " with roles"
		}
		if slices.Contains(calls, call) {
			return []error{errors.New(call + " is gone")}
		}
		return nil
	}
}

func TestAnOlderPloegMayLackWhatCameLater(t *testing.T) {
	problems, without := judge("0.2.0-rc.200", recorded, later, lacking("POST /work-items/{id}/choose", "POST /work-items with roles"))
	if len(problems) > 0 || !slices.Equal(without, []string{"choose", "roles"}) {
		t.Fatalf("problems %v, without %v", problems, without)
	}
}

func TestAPloegMustServeWhatEveryVersionServes(t *testing.T) {
	problems, _ := judge("0.2.0-rc.200", recorded, later, lacking("GET /teams", "POST /work-items/{id}/choose", "POST /work-items with roles"))
	if len(problems) != 1 || !strings.Contains(problems[0], "GET /teams is gone") {
		t.Fatalf("problems %v", problems)
	}
}

func TestAPloegMustServeAFeatureFromItsReleaseOn(t *testing.T) {
	for _, version := range []string{"0.2.0-rc.302", "0.2.0-rc.400", "0.2.0", "0.3.0-rc.1"} {
		problems, without := judge(version, recorded, later, lacking("POST /work-items/{id}/choose"))
		if len(problems) != 1 || !strings.Contains(problems[0], "choose (since 0.2.0-rc.302)") || len(without) > 0 {
			t.Errorf("%s: problems %v, without %v", version, problems, without)
		}
	}
}

func TestAFeatureThatWasAlreadyThereNamesTheWrongRelease(t *testing.T) {
	problems, _ := judge("0.2.0-rc.301", recorded, later, lacking())
	if len(problems) != 1 || !strings.Contains(problems[0], "choose: this Ploeg already serves it") {
		t.Fatalf("problems %v", problems)
	}
}

func TestAFeatureUsesOnlyWhatIsRecorded(t *testing.T) {
	for _, tc := range []struct {
		uses    use
		message string
	}{
		{use{Call: "POST /unknown"}, "not in the expectation set"},
		{use{Call: "GET /teams", Sends: map[string]any{"name": "shop"}}, "sends no recorded body"},
	} {
		problems, _ := judge("0.2.0-rc.400", recorded, []feature{{ID: "wrong", Since: "0.2.0-rc.1", Uses: []use{tc.uses}}}, lacking())
		if len(problems) != 1 || !strings.Contains(problems[0], tc.message) {
			t.Errorf("%v: problems %v", tc.uses, problems)
		}
	}
}

func TestAFeatureIsSentBesideTheRecordedBody(t *testing.T) {
	interaction, whole, err := usedBy(later[1].Uses[0], map[string]consumers.Interaction{"POST /work-items": recorded.Interactions[1]})
	if err != nil || whole || string(interaction.Request.Example) != `{"roles":["implementer"],"title":"Greet"}` {
		t.Fatalf("%s, whole %v, %v", interaction.Request.Example, whole, err)
	}
	if string(recorded.Interactions[1].Request.Example) != `{"title":"Greet"}` {
		t.Fatal("the recorded body changed")
	}
}
