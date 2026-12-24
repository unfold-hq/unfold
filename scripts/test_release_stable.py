import json
import re
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import publish_release
import release_registry
import stable_release
from release_registry import digest
from test_release_distribution import MemoryRegistry


ROOT = Path(__file__).resolve().parent.parent
CANDIDATE = 'unfold-v0.4.0-rc.213'
PUBLISHED = datetime(2027, 1, 4, 9, 0, tzinfo=timezone.utc)
SOAKED = PUBLISHED + timedelta(days=3)
FORM = ROOT / '.github/ISSUE_TEMPLATE/stable-release.yml'


def issue(gates='- [x] It soaked\n- [X] It upgrades', candidate=CANDIDATE, ran='A test installation, from 4 to 7 January.', skip='_No response_', notes='#### Changes\n\n- Faster.\n\n### Security\n\nNone', **fields):
    body = f'### Candidate\r\n\r\n{candidate}\r\n\r\n### Gates\r\n\r\n{gates}\r\n\r\n### Where the candidate ran\r\n\r\n{ran}\r\n\r\n### Reason to skip the soak\r\n\r\n{skip}\r\n\r\n### Release notes\r\n\r\n{notes}'
    return {'number': 412, 'state': 'open', 'user': {'login': 'maintainer'}, 'body': body, **fields}


def published(at=PUBLISHED, draft=False):
    return {'draft': draft, 'published_at': None if draft else at.isoformat().replace('+00:00', 'Z')}


class PromotionTests(unittest.TestCase):
    def check(self, candidate=CANDIDATE, record=None, release=None, now=SOAKED, trunk=True):
        answers = {
            '/issues/412': record or issue(),
            f'/releases/tags/{candidate}': release or published(),
            '/collaborators/maintainer/permission': {'permission': 'write'},
            '/collaborators/reader/permission': {'permission': 'read'},
            '/collaborators/some-app%5Bbot%5D/permission': None,
        }
        with patch.object(stable_release, 'api', lambda url, token, missing=False: answers[url.removeprefix(publish_release.HOME)]), \
                patch.object(stable_release, 'on_trunk', lambda _: trunk):
            return stable_release.require_promotable(candidate, '412', 'token', now)

    def refused(self, reason, **case):
        with self.assertRaisesRegex(RuntimeError, reason):
            self.check(**case)

    def test_a_soaked_candidate_with_every_gate_ticked_becomes_the_stable_version(self):
        self.assertEqual(self.check()[0], '0.4.0')

    def test_a_minor_soaks_three_days_and_a_patch_one(self):
        self.refused('soaks until 2027-01-07 09:00 UTC', now=SOAKED - timedelta(minutes=1))
        patch_candidate = 'unfold-v0.4.1-rc.2'
        record = issue(candidate=patch_candidate)
        self.assertEqual(self.check(patch_candidate, record, now=PUBLISHED + timedelta(days=1))[0], '0.4.1')
        self.refused('soaks until 2027-01-05 09:00 UTC', candidate=patch_candidate, record=record, now=PUBLISHED + timedelta(hours=23))

    def test_an_urgent_fix_skips_the_soak_only_with_a_reason_and_no_other_gate(self):
        urgent = issue(skip='A published advisory affects every installation.')
        self.assertEqual(self.check(record=urgent, now=PUBLISHED)[0], '0.4.0')
        self.refused('soaks until', record=issue(skip=' '), now=PUBLISHED)
        self.refused('still open: It upgrades', record=issue(skip='An advisory.', gates='- [x] It soaked\n- [ ] It upgrades'), now=PUBLISHED)
        self.refused('not published', record=urgent, release=published(draft=True), now=PUBLISHED)

    def test_the_release_issue_decides(self):
        for reason, record in [
            ('still open: It soaked', issue(gates='- [ ] It soaked\n- [x] It upgrades')),
            ('lists no ticked gate', issue(gates='_No response_')),
            ('names unfold-v0.4.0-rc.212, not', issue(candidate='unfold-v0.4.0-rc.212')),
            ('does not answer "Release notes"', issue(notes='_No response_')),
            ('does not answer "Where the candidate ran"', issue(ran='_No response_')),
            ('must be an open issue', issue(state='closed')),
            ('must be an open issue', issue(pull_request={'url': 'x'})),
            ('a maintainer must have opened the release issue, and reader cannot', issue(user={'login': 'reader'})),
            ('a maintainer must have opened the release issue, and some-app', issue(user={'login': 'some-app[bot]'})),
            ('names no candidate', issue(body=None)),
        ]:
            with self.subTest(reason=reason):
                self.refused(reason, record=record)

    def test_every_refusal_is_named_at_once(self):
        with self.assertRaises(RuntimeError) as refusal:
            self.check(record=issue(gates='- [ ] It soaked'), now=PUBLISHED, trunk=False)
        self.assertEqual(str(refusal.exception).count('\n- '), 4)
        self.assertIn('is not on development', str(refusal.exception))

    def test_only_a_zero_major_candidate_can_be_promoted(self):
        for tag in ['unfold-v0.4.0', 'unfold-v1.0.0-rc.1', 'unfold-site-v0.4.0-rc.1', 'unfold-v0.4.0-rc.0', 'development', '0.4.0-rc.213']:
            with self.subTest(tag=tag), self.assertRaisesRegex(ValueError, 'is not a candidate tag'):
                self.check(tag)

    def test_the_form_asks_what_the_workflow_reads(self):
        text = FORM.read_text(encoding='utf-8')
        labels = re.findall(r'^      label: (.+)$', text, re.M)
        self.assertEqual(tuple(labels), stable_release.QUESTIONS)
        self.assertEqual(len(re.findall(r'^        - label: ', text, re.M)), 5)

    def promoted(self, tag=None, draft=None):
        calls = []

        def api(url, token, method='GET', data=None, missing=False):
            calls.append((method, url.removeprefix(publish_release.HOME), data))
            return tag

        with patch.object(stable_release, 'require_promotable', lambda *a: ('0.4.0', issue())), patch.object(stable_release, 'git', lambda *a: 'c' * 40), \
                patch.object(stable_release, 'api', api), patch.object(stable_release, 'github_release', lambda *a: draft):
            result = stable_release.promote(CANDIDATE, '412', 'token')
        return result, [call for call in calls if call[0] == 'POST']

    def test_promotion_tags_the_candidate_commit_and_drafts_the_notes_of_the_issue(self):
        tag, writes = self.promoted()
        self.assertEqual(tag, 'unfold-v0.4.0')
        self.assertEqual(writes[0], ('POST', '/git/refs', {'ref': 'refs/tags/unfold-v0.4.0', 'sha': 'c' * 40}))
        draft = writes[1][2]
        self.assertEqual((writes[1][1], draft['tag_name'], draft['target_commitish'], draft['draft'], draft['prerelease']), ('/releases', 'unfold-v0.4.0', 'c' * 40, True, False))
        self.assertTrue(draft['body'].startswith('#### Changes\n\n- Faster.\n\n### Security\n\nNone\n\n---\n\n'), 'a heading inside the notes does not cut them off')
        self.assertIn('[`unfold-v0.4.0-rc.213`](https://github.com/unfold-hq/unfold/releases/tag/unfold-v0.4.0-rc.213), promoted in #412', draft['body'])

    def test_a_repeated_promotion_writes_nothing_twice_and_never_moves_a_tag(self):
        self.assertEqual(self.promoted(tag={'object': {'sha': 'c' * 40}}, draft={'draft': True}), ('unfold-v0.4.0', []))
        with self.assertRaisesRegex(RuntimeError, 'the commit of unfold-v0.4.0'):
            self.promoted(tag={'object': {'sha': 'd' * 40}})


class CandidateCommitTests(unittest.TestCase):
    def test_a_stable_tag_publishes_only_on_the_commit_of_one_of_its_candidates(self):
        with tempfile.TemporaryDirectory() as directory:
            def run(*args):
                return subprocess.run(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', *args], cwd=directory, capture_output=True, text=True, check=True).stdout.strip()

            run('init', '--quiet')
            run('commit', '--quiet', '--allow-empty', '-m', 'one')
            for tag in ['unfold-v0.4.0-rc.1', 'unfold-v0.4.0', 'unfold-v0.4.1', 'unfold-site-v0.4.0-rc.1']:
                run('tag', tag)
            run('commit', '--quiet', '--allow-empty', '-m', 'two')
            run('tag', 'unfold-v0.5.0')
            with patch.object(publish_release, 'git', run):
                self.assertEqual(publish_release.promoted_candidate('0.4.0'), '0.4.0-rc.1')
                for version in ['0.4.1', '0.5.0']:
                    with self.subTest(version=version), self.assertRaisesRegex(RuntimeError, 'exactly one of its candidates'):
                        publish_release.promoted_candidate(version)
                with self.assertRaisesRegex(ValueError, 'is a candidate'):
                    publish_release.promoted_candidate('0.4.0-rc.1')


class ImageTests(unittest.TestCase):
    def setUp(self):
        self.registry = MemoryRegistry()
        self.manifest = b'{"mediaType": "application/vnd.oci.image.index.v1+json"}'
        self.registry.manifests['unfold-hq/unfold', '0.4.0-rc.213'] = self.manifest
        self.registry.tag = lambda repository, reference, manifest: self.registry.manifests.__setitem__((repository, reference), manifest)
        self.verified = []

    def copy(self, verify=None):
        with patch.object(stable_release, 'verify_signed_at_tag', verify or (lambda *a: self.verified.append(a))):
            return stable_release.copy_image(self.registry, 'unfold', '0.4.0', '0.4.0-rc.213')

    def test_the_stable_tag_gets_the_exact_manifest_its_candidate_signed(self):
        self.assertEqual(self.copy(), digest(self.manifest))
        self.assertEqual(self.registry.manifests['unfold-hq/unfold', '0.4.0'], self.manifest)
        self.assertEqual(self.verified, [(f'ghcr.io/unfold-hq/unfold@{digest(self.manifest)}', 'unfold-v0.4.0-rc.213')])
        self.assertEqual(self.copy(), digest(self.manifest), 'a retry finds the tag and leaves it')

    def test_an_image_the_candidate_did_not_sign_is_never_tagged(self):
        def refuse(*_):
            raise RuntimeError('no matching signatures')

        with self.assertRaisesRegex(RuntimeError, 'no matching signatures'):
            self.copy(refuse)
        self.assertNotIn(('unfold-hq/unfold', '0.4.0'), self.registry.manifests)

    def test_a_stable_tag_that_holds_other_bytes_is_never_replaced(self):
        self.registry.manifests['unfold-hq/unfold', '0.4.0'] = b'{}'
        with self.assertRaisesRegex(RuntimeError, 'existing versions are immutable'):
            self.copy()
        self.assertEqual(self.registry.manifests['unfold-hq/unfold', '0.4.0'], b'{}')

    def test_tagging_writes_the_manifest_unchanged_under_its_own_media_type(self):
        writes = []
        registry = release_registry.Registry('ghcr.io')
        registry.tokens['unfold-hq/unfold', 'pull,push'] = {'Authorization': 'Bearer t'}
        with patch.object(release_registry, 'request', lambda url, **options: writes.append((url, options))):
            registry.tag('unfold-hq/unfold', '0.4.0', self.manifest)
        self.assertEqual(writes, [('https://ghcr.io/v2/unfold-hq/unfold/manifests/0.4.0', {'method': 'PUT', 'data': self.manifest, 'headers': {'Authorization': 'Bearer t', 'Content-Type': 'application/vnd.oci.image.index.v1+json'}})])

    def test_the_candidate_signature_must_come_from_its_own_tag(self):
        commands = []
        with patch.object(release_registry, 'command', lambda *args: commands.append(args)):
            release_registry.verify_signed_at_tag('ghcr.io/x@sha256:1', CANDIDATE)
        self.assertEqual(commands[0][commands[0].index('--certificate-identity') + 1], f'https://github.com/unfold-hq/unfold/.github/workflows/on_release_published.yml@refs/tags/{CANDIDATE}')


class PluginTests(unittest.TestCase):
    def test_the_marketplace_moves_every_plugin_to_the_stable_release_and_from_one_to_the_next(self):
        committed = json.loads(stable_release.MARKETPLACE.read_text(encoding='utf-8'))
        first = stable_release.pinned_marketplace(committed, '0.4.0', 'a' * 40)
        self.assertEqual(first['plugins'][0]['source'], {'source': 'git-subdir', 'url': 'https://github.com/unfold-hq/unfold.git', 'path': 'apps/unfold/extensions/claude-code', 'ref': 'unfold-v0.4.0', 'sha': 'a' * 40})
        second = stable_release.pinned_marketplace(first, '0.5.0', 'b' * 40)
        self.assertEqual([(entry['source']['ref'], entry['source']['sha']) for entry in second['plugins']], [('unfold-v0.5.0', 'b' * 40)] * len(committed['plugins']))
        without_source = lambda marketplace: [{key: value for key, value in entry.items() if key != 'source'} for entry in marketplace['plugins']]
        self.assertEqual(without_source(second), without_source(committed))


if __name__ == '__main__':
    unittest.main()
