import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class ReadAgain(unittest.TestCase):
    def read(self, failures):
        with tempfile.TemporaryDirectory() as directory:
            calls = Path(directory) / 'calls'
            scanner = Path(directory) / 'scanner'
            scanner.write_text(f'#!/usr/bin/env bash\necho "$*" >> "{calls}"\n[ "$(wc -l < "{calls}")" -gt {failures} ] || exit 7\n')
            scanner.chmod(0o755)
            result = subprocess.run(['bash', str(ROOT / 'scripts/read-again.sh'), str(scanner), 'registry:image@sha256:1', '--file', 'a report.json'],
                                    env={**os.environ, 'READ_AGAIN_SECONDS': '0'}, capture_output=True, text=True, timeout=30)
            return result, calls.read_text().splitlines()

    def test_a_scan_that_succeeds_runs_once_and_says_nothing(self):
        result, calls = self.read(failures=0)
        self.assertEqual((result.returncode, result.stdout, calls), (0, '', ['registry:image@sha256:1 --file a report.json']))

    def test_a_connection_lost_halfway_is_tried_again_and_reported(self):
        result, calls = self.read(failures=2)
        self.assertEqual((result.returncode, len(calls)), (0, 3))
        self.assertIn('::warning::Attempt 1 of 3 failed with exit code 7', result.stdout)
        self.assertIn('::warning::Attempt 2 of 3 failed with exit code 7', result.stdout)

    def test_a_scan_that_keeps_failing_fails_with_its_own_exit_code(self):
        result, calls = self.read(failures=9)
        self.assertEqual((result.returncode, len(calls)), (7, 3))


class PublicationReadsAgain(unittest.TestCase):
    def test_every_scan_of_a_published_image_is_tried_again(self):
        for path in ['.github/actions/cve-gate/action.yml', '.github/workflows/on_release_published.yml']:
            scans = [line.strip() for line in (ROOT / path).read_text().splitlines() if ' syft scan ' in line or 'grype "${IMAGE_SOURCE}:${IMAGE_REF}"' in line]
            self.assertTrue(scans, path)
            for scan in scans:
                self.assertTrue(scan.startswith('bash scripts/read-again.sh '), scan)


if __name__ == '__main__':
    unittest.main()
