import importlib.util
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('docs_decisions', Path(__file__).with_name('docs-decisions.py'))
decisions = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decisions)


class DecisionRegister(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        system = self.base / 'docs/adr'
        ploeg = self.base / 'apps/ploeg/docs/adrs'
        unfold = self.base / 'apps/unfold/docs/adrs'
        for folder in [system, ploeg, unfold]:
            folder.mkdir(parents=True)
        (system / 'adr-0000-template.md').write_text('---\nstatus: proposed\ndate: 2026-01-01\n---\n\n# Template\n')
        (system / 'adr-0001-first.md').write_text('---\nstatus: accepted\ndate: 2026-09-12\n---\n\n# First system decision\n')
        (system / 'adr-0002-second.md').write_text('---\nstatus: accepted\ndate: 2026-09-22\nsupersedes: 0001\n---\n\n# Second system decision\n')
        (ploeg / '0001-ledger.md').write_text('---\nstatus: accepted\ndate: 2026-07-29\nsupersedes: none\n---\n\n# Ploeg ledger\n')
        (ploeg / '0002-open.md').write_text('---\nstatus: proposed\ndate: 2026-08-01\n---\n\n# Open question | with a pipe\n')
        (ploeg / '0003-old.md').write_text('---\nstatus: superseded by ADR-0001\ndate: 2026-07-01\n---\n\n# Old choice\n')
        (unfold / '0001-inline.md').write_text('# 0001 — Inline record\n\nDate: 2026-09-09. Status: accepted for v0.1.\n')
        (unfold / '0002-inline-proposal.md').write_text('# 0002 — Inline proposal\n\nDate: 2026-09-10. Status: proposed; nothing implemented.\n')
        (self.base / 'apps/ploeg/pkg').mkdir(parents=True)
        (self.base / 'apps/ploeg/pkg/open.go').write_text('package pkg\n')
        (self.base / 'docs/reference').mkdir(parents=True)
        self.evidence = self.base / decisions.EVIDENCE
        self.evidence.write_text('checked: 2026-09-22\nploeg:\n  "0002":\n    implemented: partial\n    note: Half done\n    evidence: apps/ploeg/pkg/open.go\n')

    def test_accepted_proposed_and_rest_are_separate_tables(self):
        page = decisions.render(self.base)
        accepted, rest = page.split('## Proposed')
        proposed, other = rest.split('## Other statuses')
        self.assertIn('mise run docs-decisions', page.split('## Accepted')[0])
        self.assertIn('| System | [0001](../adr/adr-0001-first.md) | First system decision | 2026-09-12 | System [0002](../adr/adr-0002-second.md) |', accepted)
        self.assertIn('| Unfold | [0001](../../apps/unfold/docs/adrs/0001-inline.md) | Inline record | 2026-09-09 | — |', accepted)
        self.assertNotIn('Template', page)
        self.assertIn('| Ploeg | [0002](../../apps/ploeg/docs/adrs/0002-open.md) | Open question \\| with a pipe | 2026-08-01 | partial | Half done ([source](../../apps/ploeg/pkg/open.go)) |', proposed)
        self.assertIn('| Unfold | [0002](../../apps/unfold/docs/adrs/0002-inline-proposal.md) | Inline proposal | 2026-09-10 | unknown | — |', proposed)
        self.assertIn('| Ploeg | [0003](../../apps/ploeg/docs/adrs/0003-old.md) | Old choice | superseded by ADR-0001 | 2026-07-01 | Ploeg [0001](../../apps/ploeg/docs/adrs/0001-ledger.md) |', other)
        self.assertLess(page.index('| System | [0001]'), page.index('| Ploeg | [0001]'))
        self.assertLess(page.index('| Ploeg | [0001]'), page.index('| Unfold | [0001]'))

    def test_evidence_must_name_a_proposed_record_and_an_existing_file(self):
        self.assertEqual(decisions.unknown_evidence(self.base), [])
        self.evidence.write_text('ploeg:\n  "0001":\n    implemented: maybe\n    evidence: apps/missing.go\n')
        problems = decisions.unknown_evidence(self.base)
        self.assertIn('ploeg 0001: not a proposed record', problems)
        self.assertIn('ploeg 0001: implemented must be yes, partial or no', problems)
        self.assertIn('ploeg 0001: missing evidence apps/missing.go', problems)

    def test_evidence_may_name_a_ploeg_file_the_contract_bundle_lists_but_leaves_out(self):
        (self.base / 'apps/ploeg/files.txt').write_text('pkg/open.go\npkg/open_test.go\n')
        self.evidence.write_text('ploeg:\n  "0002":\n    implemented: partial\n    evidence: apps/ploeg/pkg/open_test.go\n')
        self.assertEqual(decisions.unknown_evidence(self.base), [])
        self.evidence.write_text('ploeg:\n  "0002":\n    implemented: partial\n    evidence: apps/ploeg/pkg/gone_test.go\n')
        self.assertEqual(decisions.unknown_evidence(self.base), ['ploeg 0002: missing evidence apps/ploeg/pkg/gone_test.go'])

    def run_script(self, *arguments):
        script = self.base / 'scripts/docs-decisions.py'
        script.parent.mkdir(exist_ok=True)
        shutil.copy(decisions.__file__, script)
        return subprocess.run([sys.executable, str(script), *arguments], capture_output=True, text=True)

    def test_regenerating_drops_the_evidence_of_a_record_ploeg_settled_and_the_check_does_not(self):
        settled = '  "0001":\n    implemented: "yes"\n    evidence: apps/ploeg/pkg/open.go\n'
        still_proposed = '  "0002":\n    implemented: partial\n    note: Half done\n'
        withdrawn = '  "0003":\n    implemented: "yes"\n'
        unfold = 'unfold:\n  "0002":\n    implemented: "yes"\n'
        committed = 'checked: 2026-09-22\nploeg:\n' + settled + still_proposed + withdrawn + unfold
        self.evidence.write_text(committed)

        refused = self.run_script('--check')
        self.assertEqual(refused.returncode, 1)
        self.assertIn('ploeg 0001: not a proposed record', refused.stderr)
        self.assertEqual(self.evidence.read_text(), committed)

        regenerated = self.run_script()
        self.assertEqual(regenerated.returncode, 0, regenerated.stderr)
        self.assertIn('Dropped the evidence of ploeg 0001: now accepted\nDropped the evidence of ploeg 0003: now superseded\n', regenerated.stdout)
        self.assertEqual(self.evidence.read_text(), 'checked: 2026-09-22\nploeg:\n' + still_proposed + unfold)
        self.assertEqual(self.run_script('--check').returncode, 0)

    def test_regenerating_survives_ploeg_settling_every_record_with_evidence(self):
        (self.base / 'apps/ploeg/docs/adrs/0004-new-question.md').write_text('---\nstatus: proposed\ndate: 2026-12-01\n---\n\n# New question\n')
        self.evidence.write_text('ploeg:\n  "0001":\n    implemented: "yes"\n')
        self.assertEqual(self.run_script().returncode, 0)
        self.assertEqual(self.evidence.read_text(), 'ploeg:\n')
        self.assertEqual(self.run_script().returncode, 0)

    def test_regenerating_keeps_evidence_that_names_no_ploeg_record_or_a_settled_unfold_record(self):
        committed = 'ploeg:\n  "0099":\n    implemented: "yes"\nunfold:\n  "0001":\n    implemented: "yes"\n'
        self.evidence.write_text(committed)
        regenerated = self.run_script()
        self.assertEqual(regenerated.returncode, 1)
        self.assertIn('ploeg 0099: not a proposed record\nunfold 0001: not a proposed record', regenerated.stderr)
        self.assertEqual(self.evidence.read_text(), committed)


if __name__ == '__main__':
    unittest.main()
