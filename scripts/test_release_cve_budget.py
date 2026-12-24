import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from datetime import date
from unittest import mock

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

import cve_budget  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def match(identifier, severity, package='openssl', version='1.0'):
    return {'vulnerability': {'id': identifier, 'severity': severity}, 'artifact': {'name': package, 'version': version}}


ZERO = 'defaults:\n  mode: enforce\n  critical: 0\n  high: 0\n'
NO_BASELINE = object()


class CveBudget(unittest.TestCase):
    def run_gate(self, matches, budgets, image='unfold', ignored=0, baseline=NO_BASELINE):
        status, predicate, _, _ = self.run_gate_with_output(matches, budgets, image, ignored, baseline)
        return status, predicate

    def run_gate_with_output(self, matches, budgets, image='unfold', ignored=0, baseline=NO_BASELINE):
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / 'grype.json'
            report.write_text(json.dumps({'descriptor': {'version': '0.121.0'}, 'matches': matches, 'ignoredMatches': [{}] * ignored}))
            budget_file = Path(directory) / 'budgets.yaml'
            budget_file.write_text(budgets)
            output = Path(directory) / 'cve-budget.json'
            summary = Path(directory) / 'summary.md'
            extra = []
            if baseline is not NO_BASELINE:
                base_report = Path(directory) / 'grype-baseline.json'
                if isinstance(baseline, str):
                    base_report.write_text(baseline)
                elif baseline is not None:
                    base_report.write_text(json.dumps({'matches': baseline}))
                extra = [str(base_report), 'unfold:base']
            printed = io.StringIO()
            with contextlib.redirect_stdout(printed), mock.patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': str(summary)}):
                status = cve_budget.main(str(report), str(budget_file), image, 'ghcr.io/unfold-hq/unfold@sha256:' + 'a' * 64, str(output), *extra)
            text = summary.read_text()
            self.assertIn(f'### CVE budget: {image}', text)
            return status, json.loads(output.read_text()), text, printed.getvalue()

    def test_without_a_baseline_every_finding_counts_against_the_absolute_budget(self):
        status, predicate = self.run_gate([match('CVE-10', 'High')], ZERO)
        self.assertEqual((status, predicate['met'], predicate['counts'], predicate['baseline']), (1, False, 'all-findings', {'state': 'none'}))

    def test_a_finding_the_base_does_not_have_fails_the_gate(self):
        status, predicate, text, printed = self.run_gate_with_output([match('CVE-11', 'High', 'tar'), match('CVE-12', 'High', 'zlib')], ZERO, baseline=[match('CVE-11', 'High', 'tar')])
        self.assertEqual((status, predicate['met'], predicate['counts']), (1, False, 'findings-added-against-base'))
        self.assertEqual((predicate['found']['high'], predicate['counted']['high']), (2, 1))
        self.assertIn('❌ **unfold adds findings over its CVE budget: 1 high.**', text)
        self.assertIn('1 finding(s) inherited from the base commit', text)
        self.assertIn('adds findings over its CVE budget: 1 high (CVE-12 in zlib 1.0)', printed)

    def test_a_finding_the_base_already_has_is_inherited_and_passes(self):
        status, predicate, text, printed = self.run_gate_with_output([match('CVE-13', 'High', 'tar')], ZERO, baseline=[match('CVE-13', 'High', 'tar')])
        self.assertEqual((status, predicate['met'], predicate['baseline']), (0, True, {'state': 'used', 'reference': 'unfold:base'}))
        self.assertEqual((predicate['found']['high'], predicate['counted']['high']), (1, 0))
        self.assertIn('every one of those findings is inherited from the base commit', text)
        self.assertIn('The release train, the run on `development` and the publication hold the image to the absolute budget.', text)
        self.assertIn('::warning title=CVE budget: unfold::unfold is over the absolute CVE budget with findings inherited from the base commit (1 high)', printed)

    def test_the_same_vulnerability_in_another_version_of_the_same_package_is_inherited(self):
        status, predicate = self.run_gate([match('CVE-14', 'High', 'tar', '7.5.22')], ZERO, baseline=[match('CVE-14', 'High', 'tar', '7.5.21')])
        self.assertEqual((status, predicate['met']), (0, True))

    def test_the_same_vulnerability_in_another_package_is_added(self):
        status, predicate = self.run_gate([match('CVE-15', 'High', 'minizlib')], ZERO, baseline=[match('CVE-15', 'High', 'tar')])
        self.assertEqual((status, predicate['met']), (1, False))

    def test_a_base_that_could_not_be_built_or_scanned_falls_back_to_the_absolute_budget(self):
        for baseline in [None, '{"matches": [']:
            with self.subTest(baseline=baseline):
                status, predicate, text, printed = self.run_gate_with_output([match('CVE-16', 'High', 'tar')], ZERO, baseline=baseline)
                self.assertEqual((status, predicate['met'], predicate['counts'], predicate['baseline']), (1, False, 'all-findings', {'state': 'unavailable', 'reference': 'unfold:base'}))
                self.assertIn('could not be built or scanned, so this gate holds the image to the absolute budget', text)
                self.assertIn('is held to the absolute CVE budget', printed)

    def test_the_committed_budgets_enforce_zero_critical_and_high_for_the_workbench(self):
        budgets = (ROOT / 'apps/unfold/ops/security/cve-budgets.yaml').read_text()
        status, predicate = self.run_gate([match('CVE-1', 'Medium')], budgets, 'unfold')
        self.assertEqual((status, predicate['met']), (0, True))
        status, predicate = self.run_gate([match('CVE-2', 'High')], budgets, 'unfold')
        self.assertEqual((status, predicate['met']), (1, False))

    def test_the_agent_image_only_reports_until_its_end_date_and_holds_zero_critical_and_high_from_then_on(self):
        budgets = yaml.safe_load((ROOT / 'apps/unfold/ops/security/cve-budgets.yaml').read_text())
        agent = cve_budget.budget_for(budgets, 'unfold-agent', today=date(2026, 12, 16))
        self.assertEqual((agent['mode'], agent['until'], agent['critical'], agent['high']), ('report', '2027-01-31', 0, 0))
        self.assertEqual(cve_budget.budget_for(budgets, 'unfold-agent', today=date(2027, 1, 31))['mode'], 'report')
        self.assertEqual(cve_budget.budget_for(budgets, 'unfold-agent', today=date(2027, 2, 1))['mode'], 'enforce')

    def test_a_report_budget_past_its_end_date_fails_like_an_enforced_one(self):
        status, predicate = self.run_gate([match('CVE-2', 'High')], 'defaults:\n  mode: report\n  until: 2020-01-01\n  high: 0\n')
        self.assertEqual((status, predicate['met'], predicate['budget']['mode'], predicate['budget']['until']), (1, False, 'enforce', '2020-01-01'))

    def test_a_report_budget_before_its_end_date_warns_and_names_the_date(self):
        status, predicate, _, printed = self.run_gate_with_output([match('CVE-2', 'High')], 'defaults:\n  mode: report\n  until: 2999-01-01\n  high: 0\n')
        self.assertEqual((status, predicate['met'], predicate['budget']['until']), (0, False, '2999-01-01'))
        self.assertIn('which only reports until 2999-01-01, when it enforces again', printed)

    def test_an_end_date_on_an_enforced_budget_is_refused(self):
        with self.assertRaisesRegex(ValueError, 'only a report budget can carry'):
            self.run_gate([], 'defaults:\n  mode: enforce\n  until: 2999-01-01\n  high: 0\n')

    def test_a_vulnerability_found_twice_in_one_package_counts_once(self):
        status, predicate = self.run_gate([match('CVE-3', 'High'), match('CVE-3', 'High')], 'defaults:\n  mode: enforce\n  high: 1\n')
        self.assertEqual((status, predicate['found']['high']), (0, 1))

    def test_a_reporting_budget_warns_instead_of_failing(self):
        status, predicate = self.run_gate([match('CVE-4', 'Critical')], 'defaults:\n  mode: report\n  critical: 0\n', ignored=2)
        self.assertEqual((status, predicate['met'], predicate['suppressedByVex']), (0, False, 2))

    def test_the_summary_names_what_is_over_the_budget_and_where(self):
        finding = {
            'vulnerability': {'id': 'GHSA-fc5q-39xc-vjpf', 'severity': 'High', 'dataSource': 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf', 'fix': {'versions': [], 'state': 'not-fixed'}},
            'relatedVulnerabilities': [{'id': 'CVE-2026-112366'}],
            'artifact': {'name': 'picomatch', 'version': '4.0.7', 'type': 'npm', 'locations': [{'path': '/usr/lib/node_modules/node-gyp/node_modules/picomatch/package.json'}]},
        }
        fixed = {'vulnerability': {'id': 'CVE-5', 'severity': 'Medium', 'fix': {'versions': ['1.1']}}, 'artifact': {'name': 'openssl', 'version': '1.0', 'type': 'apk'}}
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / 'grype.json'
            report.write_text(json.dumps({'matches': [finding, fixed]}))
            budget_file = Path(directory) / 'budgets.yaml'
            budget_file.write_text('defaults:\n  mode: enforce\n  high: 0\n')
            summary = Path(directory) / 'summary.md'
            printed = io.StringIO()
            with contextlib.redirect_stdout(printed), mock.patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': str(summary)}):
                status = cve_budget.main(str(report), str(budget_file), 'unfold-agent', 'ref', str(Path(directory) / 'out.json'))
            text = summary.read_text()
        self.assertEqual(status, 1)
        self.assertIn('❌ **unfold-agent is over its CVE budget: 1 high.**', text)
        self.assertIn('| high | [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) (CVE-2026-112366) | `picomatch` (npm) | 4.0.7 | no fix released | `/usr/lib/node_modules/node-gyp/node_modules/picomatch/package.json` |', text)
        self.assertIn('1 other finding(s) within the budget', text)
        self.assertIn('| medium | [CVE-5](https://nvd.nist.gov/vuln/detail/CVE-5) | `openssl` (apk) | 1.0 | 1.1 |  |', text)
        self.assertIn('::error title=CVE budget: unfold-agent::unfold-agent is over its CVE budget: 1 high (GHSA-fc5q-39xc-vjpf in picomatch 4.0.7)', printed.getvalue())

    def test_a_clean_image_says_so(self):
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / 'grype.json'
            report.write_text(json.dumps({'matches': []}))
            budget_file = Path(directory) / 'budgets.yaml'
            budget_file.write_text('defaults:\n  mode: enforce\n  critical: 0\n  high: 0\n')
            summary = Path(directory) / 'summary.md'
            with contextlib.redirect_stdout(io.StringIO()), mock.patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': str(summary)}):
                cve_budget.main(str(report), str(budget_file), 'unfold', 'ref', str(Path(directory) / 'out.json'))
            text = summary.read_text()
        self.assertIn('✅ **unfold is within its CVE budget.**', text)
        self.assertNotIn('What is over the budget', text)

    def test_a_budget_without_a_mode_reaches_no_verdict(self):
        with self.assertRaisesRegex(ValueError, 'mode enforce or report'):
            self.run_gate([], 'defaults:\n  high: 0\n')


if __name__ == '__main__':
    unittest.main()
