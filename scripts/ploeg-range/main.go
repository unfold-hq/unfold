package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"maps"
	"os"
	"regexp"
	"runtime/debug"
	"strconv"
	"strings"

	"github.com/ploeg-hq/ploeg/pkg/consumers"
	"github.com/ploeg-hq/ploeg/pkg/contracts"
	"github.com/ploeg-hq/ploeg/pkg/httpapi"
)

const ploegModule = "github.com/ploeg-hq/ploeg"

var (
	release = regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$`)
)

type features struct {
	SchemaVersion int       `json:"schemaVersion"`
	Features      []feature `json:"features"`
}

type feature struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Since string `json:"since"`
	Uses  []use  `json:"uses"`
}

type use struct {
	Call  string         `json:"call"`
	Sends map[string]any `json:"sends"`
}

type verify func(consumers.Interaction) []error

func main() {
	expectationsFile := flag.String("expectations", "", "what Unfold asks of Ploeg")
	featuresFile := flag.String("features", "", "what Unfold does without on an older Ploeg")
	contractsDir := flag.String("contracts", "", "docs/contracts of the linked Ploeg")
	flag.Parse()
	var recorded consumers.Expectations
	var later features
	read(*expectationsFile, &recorded)
	read(*featuresFile, &later)
	version := linkedPloeg()
	provider := consumers.Provider{ContractsDir: *contractsDir, Served: contracts.Lookup, Routes: (&httpapi.Server{}).ServesRoute}
	problems, without := judge(version, recorded, later.Features, func(interaction consumers.Interaction) []error {
		one := recorded
		one.Interactions = []consumers.Interaction{interaction}
		return provider.Verify(one)
	})
	if len(problems) > 0 {
		fmt.Fprintf(os.Stderr, "Unfold does not work with Ploeg %s:\n- %s\n", version, strings.Join(problems, "\n- "))
		os.Exit(1)
	}
	fmt.Printf("Unfold works with Ploeg %s%s\n", version, summary(without))
}

func judge(version string, recorded consumers.Expectations, later []feature, broken verify) (problems []string, without []string) {
	interactions := map[string]consumers.Interaction{}
	for _, interaction := range recorded.Interactions {
		interactions[interaction.Method+" "+interaction.Path] = interaction
	}
	optional := map[string]bool{}
	for _, each := range later {
		var lacking []string
		for _, one := range each.Uses {
			interaction, whole, err := usedBy(one, interactions)
			if err != nil {
				problems = append(problems, fmt.Sprintf("%s: %v", each.ID, err))
				continue
			}
			if whole {
				optional[interaction.Method+" "+interaction.Path] = true
			}
			for _, problem := range broken(interaction) {
				lacking = append(lacking, fmt.Sprintf("%s (since %s): %v", each.ID, each.Since, problem))
			}
		}
		switch older := before(version, each.Since); {
		case older && len(lacking) == 0:
			problems = append(problems, fmt.Sprintf("%s: this Ploeg already serves it, so it came before %s; correct its since", each.ID, each.Since))
		case older:
			without = append(without, each.ID)
		default:
			problems = append(problems, lacking...)
		}
	}
	for _, interaction := range recorded.Interactions {
		if optional[interaction.Method+" "+interaction.Path] {
			continue
		}
		for _, problem := range broken(interaction) {
			problems = append(problems, problem.Error())
		}
	}
	return problems, without
}

func usedBy(one use, interactions map[string]consumers.Interaction) (interaction consumers.Interaction, whole bool, err error) {
	interaction, ok := interactions[one.Call]
	if !ok {
		return interaction, false, fmt.Errorf("%s is not in the expectation set", one.Call)
	}
	if len(one.Sends) == 0 {
		return interaction, true, nil
	}
	if interaction.Request == nil {
		return interaction, false, fmt.Errorf("%s sends no recorded body", one.Call)
	}
	body := map[string]any{}
	if err := json.Unmarshal(interaction.Request.Example, &body); err != nil {
		return interaction, false, fmt.Errorf("%s: %w", one.Call, err)
	}
	maps.Copy(body, one.Sends)
	example, err := json.Marshal(body)
	interaction.Request = &consumers.Body{Definition: interaction.Request.Definition, Example: example}
	return interaction, false, err
}

func before(version, since string) bool {
	left, right := numbers(version), numbers(since)
	for i := range left {
		if left[i] != right[i] {
			return left[i] < right[i]
		}
	}
	return false
}

func numbers(version string) [4]int {
	match := release.FindStringSubmatch(version)
	if match == nil {
		fail(fmt.Errorf("%q is not a Ploeg release", version))
	}
	var parts [4]int
	for i := range parts {
		parts[i], _ = strconv.Atoi(match[i+1])
	}
	if match[4] == "" {
		parts[3] = int(^uint(0) >> 1)
	}
	return parts
}

func summary(without []string) string {
	if len(without) == 0 {
		return ", with every feature."
	}
	return fmt.Sprintf(", without %d features that came later: %s.", len(without), strings.Join(without, ", "))
}

func linkedPloeg() string {
	info, ok := debug.ReadBuildInfo()
	if ok {
		for _, dependency := range info.Deps {
			if dependency.Path == ploegModule {
				return strings.TrimPrefix(dependency.Version, "v")
			}
		}
	}
	fail(fmt.Errorf("this build names no %s", ploegModule))
	return ""
}

func read(file string, into any) {
	raw, err := os.ReadFile(file)
	if err == nil {
		err = json.Unmarshal(raw, into)
	}
	if err != nil {
		fail(fmt.Errorf("%s: %w", file, err))
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(2)
}
