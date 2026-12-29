import contextlib
import io
import json
import tarfile
import unittest
from pathlib import Path
from unittest.mock import patch

import publish_chart
import published_digest
import release_registry
from release_registry import Registry, digest

ROOT = Path(__file__).resolve().parent.parent
VERSION = '0.4.0-rc.900'
CHART = 'unfold-hq/charts/unfold'
TAG_NOT_FOUND = 'helm push failed: Error: failed to perform "Tag" on destination: sha256:' + 'f' * 64 + ': not found'
MANIFEST_UNKNOWN = 'GET ghcr.io returned HTTP 404: {"errors":[{"code":"MANIFEST_UNKNOWN","message":"manifest unknown"}]}'
BLOB_UNKNOWN = 'GET ghcr.io returned HTTP 404: {"errors":[{"code":"BLOB_UNKNOWN","message":"blob unknown to registry"}]}'
NO_SIGNATURES = 'cosign verify failed: Error: no signatures found'


class LateRegistry:
    host = 'ghcr.io'

    def __init__(self, late_chart_reads, late_blobs):
        self.late_chart_reads = late_chart_reads
        self.late_blobs = late_blobs
        self.manifests = {}
        self.blobs = {}
        self.refused = {}

    def manifest(self, repository, reference, missing=False):
        stored = self.manifests.get((repository, reference))
        if stored is not None and repository == CHART and self.late_chart_reads:
            self.late_chart_reads -= 1
            stored = None
        if stored is None and not missing:
            raise RuntimeError(MANIFEST_UNKNOWN)
        return stored

    def blob(self, repository, reference):
        if self.refused.get(reference, 0) < self.late_blobs:
            self.refused[reference] = self.refused.get(reference, 0) + 1
            raise RuntimeError(BLOB_UNKNOWN)
        return self.blobs[reference]


class ReleaseTools:
    def __init__(self, registry, late_pushes, late_signatures):
        self.registry = registry
        self.late_pushes = late_pushes
        self.late_signatures = late_signatures
        self.signed = False
        self.calls = []

    def __call__(self, *args):
        self.calls.append(args[:2])
        return getattr(self, '_'.join(args[:2]))(*args[2:])

    def helm_show(self, *args):
        return f'version: {VERSION}\nappVersion: {VERSION}'

    def helm_dependency(self, *args):
        return ''

    def helm_package(self, staged, _, destination, *args):
        carried = f'version: {publish_chart.locked_ploeg(staged)}\n'.encode()
        with tarfile.open(Path(destination) / f'unfold-{VERSION}.tgz', 'w:gz') as package:
            entry = tarfile.TarInfo('unfold/charts/ploeg/Chart.yaml')
            entry.size = len(carried)
            package.addfile(entry, io.BytesIO(carried))
        return ''

    def helm_template(self, *args):
        workbench, agent = (digest(self.registry.manifests[f'unfold-hq/{name}', VERSION]) for name in ['unfold', 'unfold-agent'])
        return f'image: ghcr.io/unfold-hq/unfold@{workbench}\nimage: ghcr.io/unfold-hq/unfold-agent:{VERSION}@{agent}'

    def helm_push(self, packaged, destination):
        if self.late_pushes:
            self.late_pushes -= 1
            raise RuntimeError(TAG_NOT_FOUND)
        archive = Path(packaged).read_bytes()
        config = json.dumps({'version': VERSION, 'appVersion': VERSION}).encode()
        layer = {'mediaType': 'application/vnd.cncf.helm.chart.content.v1.tar+gzip', 'digest': digest(archive)}
        self.registry.blobs.update({digest(archive): archive, digest(config): config})
        self.registry.manifests[CHART, VERSION] = json.dumps({'config': {'digest': digest(config)}, 'layers': [layer]}).encode()
        return ''

    def cosign_sign(self, *args):
        self.signed = True
        return ''

    def cosign_verify(self, *args):
        if not self.signed:
            raise RuntimeError(NO_SIGNATURES)
        if self.late_signatures:
            self.late_signatures -= 1
            raise RuntimeError(NO_SIGNATURES)
        return 'verified'


def refusing(message):
    calls = []

    def attempt(*args, **kwargs):
        calls.append(args)
        raise RuntimeError(message)

    return calls, attempt


class LateRegistryTests(unittest.TestCase):
    def setUp(self):
        sleep = patch.object(release_registry.time, 'sleep')
        self.sleep = sleep.start()
        self.addCleanup(sleep.stop)
        stderr = patch('sys.stderr')
        stderr.start()
        self.addCleanup(stderr.stop)

    def publish_chart(self, late_pushes=0, late_chart_reads=0, late_blobs=0, late_signatures=0):
        registry = LateRegistry(late_chart_reads, late_blobs)
        environment = {'GITHUB_ACTOR': 'actor', 'GITHUB_TOKEN': 'token'}
        for name, variable in publish_chart.IMAGE_DIGESTS.items():
            registry.manifests[f'unfold-hq/{name}', VERSION] = name.encode()
            environment[variable] = digest(name.encode())
        tools = ReleaseTools(registry, late_pushes, late_signatures)
        with contextlib.chdir(ROOT), patch.dict('os.environ', environment), patch('builtins.print'), \
                patch.object(publish_chart, 'Registry', lambda *credentials: registry), \
                patch.object(publish_chart, 'command', tools), patch.object(release_registry, 'command', tools):
            publish_chart.publish('unfold', VERSION)
        return tools.calls

    def test_a_chart_is_published_although_the_registry_shows_the_push_the_tag_the_contents_and_the_signature_late(self):
        calls = self.publish_chart(late_pushes=2, late_chart_reads=2, late_blobs=1, late_signatures=2)
        self.assertEqual(calls.count(('helm', 'push')), 3)
        self.assertEqual(calls.count(('cosign', 'sign')), 1, 'waiting for a signature never signs again')
        self.assertEqual(self.sleep.call_args_list, [((release_registry.SHOWN_INTERVAL,),)] * 8)

    def test_a_registry_that_shows_every_write_at_once_is_pushed_to_once_without_waiting(self):
        calls = self.publish_chart()
        self.assertEqual((calls.count(('helm', 'push')), calls.count(('cosign', 'sign'))), (1, 1))
        self.sleep.assert_not_called()

    def test_an_image_tag_the_registry_shows_late_still_resolves_to_its_digest(self):
        answers = [RuntimeError(MANIFEST_UNKNOWN), RuntimeError(MANIFEST_UNKNOWN), b'index']
        registry = Registry('ghcr.io')
        with patch.object(registry, 'manifest', side_effect=answers) as manifest:
            self.assertEqual(published_digest.published_digest(registry, 'unfold-agent', VERSION), digest(b'index'))
        manifest.assert_called_with('unfold-hq/unfold-agent', VERSION)
        self.assertEqual(manifest.call_count, 3)

    def test_a_write_the_registry_never_shows_fails_after_a_bounded_wait_and_names_the_last_answer(self):
        pushes, push = refusing(TAG_NOT_FOUND)
        with patch.object(publish_chart, 'command', push), self.assertRaisesRegex(RuntimeError, f'unfold-{VERSION}.tgz but still does not show it after 10 attempts.*failed to perform "Tag"'):
            publish_chart.push_chart(f'/release/unfold-{VERSION}.tgz', 'oci://ghcr.io/unfold-hq/charts')
        self.assertEqual((len(pushes), self.sleep.call_count), (release_registry.SHOWN_ATTEMPTS, release_registry.SHOWN_ATTEMPTS - 1))

    def test_any_other_refusal_of_a_push_stops_the_release_at_once(self):
        for refusal in ['helm push failed: Error: denied: permission_denied: write_package', 'helm push failed: Error: ghcr.io/unfold-hq/charts/unfold: not found']:
            pushes, push = refusing(refusal)
            with self.subTest(refusal=refusal), patch.object(publish_chart, 'command', push), self.assertRaisesRegex(RuntimeError, refusal):
                publish_chart.push_chart(f'/release/unfold-{VERSION}.tgz', 'oci://ghcr.io/unfold-hq/charts')
            self.assertEqual(len(pushes), 1)
        self.sleep.assert_not_called()

    def test_a_denied_read_and_a_signature_of_another_identity_are_answers_not_waits(self):
        reads, read = refusing('GET ghcr.io returned HTTP 403: denied')
        registry = Registry('ghcr.io')
        with patch.object(registry, 'manifest', read), self.assertRaisesRegex(RuntimeError, 'HTTP 403'):
            published_digest.published_digest(registry, 'unfold', VERSION)
        self.assertEqual(len(reads), 1)
        with patch.object(release_registry, 'command', side_effect=[RuntimeError(NO_SIGNATURES), '', RuntimeError('cosign verify failed: Error: no matching signatures: none of the expected identities matched')]):
            with self.assertRaisesRegex(RuntimeError, 'none of the expected identities matched'):
                release_registry.sign_keyless_once('ghcr.io/unfold-hq/charts/unfold@' + digest(b'chart'))
        self.sleep.assert_not_called()


if __name__ == '__main__':
    unittest.main()
