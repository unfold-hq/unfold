import json
import io
import os
import re
import shutil
import sys
import tarfile
import tempfile
from pathlib import Path

from publish_release import HOME_NAMESPACE, HOME_REGISTRY, publishable_tag
from release_registry import PUSHED_MANIFEST_NOT_SHOWN, Registry, await_shown, command, digest, published_blob, published_manifest, require_same, sign_keyless_once

IMAGE = f'{HOME_REGISTRY}/{HOME_NAMESPACE}/unfold'
DIGEST = re.compile(r'^sha256:[0-9a-f]{64}$')


def released_digest(registry, version, environ=os.environ):
    value = environ.get('UNFOLD_IMAGE_DIGEST', '')
    if not DIGEST.match(value):
        raise RuntimeError(f'UNFOLD_IMAGE_DIGEST must be the pushed digest of {IMAGE}:{version}, got {value!r}; the chart is published only after the image of the release')
    require_same(digest(registry.manifest(f'{HOME_NAMESPACE}/unfold', version)), value, f'{IMAGE}:{version}')
    return value


def release_values(values, version, image_digest):
    block = re.compile(r'^(image:\n)  repository: (\S+)\n  tag: ""\n  digest: ""\n', re.M)
    values, stamped = block.subn(lambda match: f'{match[1]}  repository: {IMAGE}\n  tag: "{version}"\n  digest: "{image_digest}"\n', values)
    if stamped != 1:
        raise RuntimeError('values.yaml must hold one image block with an empty tag and digest for the release to fill')
    return values


def rendered_images(archive_path):
    rendered = command('helm', 'template', 'unfold', archive_path, '--set', 'ploeg.enabled=false', '--set', 'mode=live', '--set', 'baseUrl=https://unfold.invalid', '--set', 'config.ploeg.url=https://ploeg.invalid', '--set', 'config.ploeg.tokenEnv=PLOEG_OPERATOR_TOKEN')
    return sorted(set(re.findall(r'^\s*(?:- )?image: "?([^"\s]+)"?\s*$', rendered, re.M)))


def locked_ploeg(chart_directory):
    lock = (Path(chart_directory) / 'Chart.lock').read_text()
    match = re.search(r'^- name: ploeg\n(?:  .*\n)*?  version: (\S+)$', lock, re.M)
    if not match:
        raise RuntimeError('Chart.lock lists no ploeg dependency')
    return match[1]


def require_complete(archive_path, archive, image_digest, ploeg):
    images = rendered_images(archive_path)
    unpinned = [image for image in images if '@sha256:' not in image]
    if unpinned or f'{IMAGE}@{image_digest}' not in images:
        raise RuntimeError(f'the packaged chart must render the Unfold image by its released digest; rendered {images}')
    with tarfile.open(fileobj=io.BytesIO(archive)) as source:
        try:
            carried = source.extractfile('unfold/charts/ploeg/Chart.yaml').read().decode()
        except KeyError:
            carried = ''
    match = re.search(r'^version: (\S+)$', carried, re.M)
    require_same(match[1] if match else None, ploeg, 'the Ploeg chart the packaged chart carries')


def release_metadata(metadata, version):
    stamped, count = re.subn(r'^(version|appVersion): .*$', rf'\g<1>: {version}', metadata, flags=re.M)
    if count != 2:
        raise RuntimeError('Chart metadata must declare one version and one appVersion')
    return stamped


def package_release_chart(staged, destination, version):
    command('helm', 'package', str(staged), '--destination', str(destination), '--version', version, '--app-version', version)
    return Path(destination) / f'{Path(staged).name}-{version}.tgz'


def push_chart(packaged, destination):
    return await_shown(lambda: command('helm', 'push', packaged, destination), PUSHED_MANIFEST_NOT_SHOWN, f'the manifest of {Path(packaged).name}')


def publish(application, version):
    publishable_tag(application, version)
    chart = 'unfold'
    path = f'apps/{application}/ops/helm/{chart}'
    metadata = release_metadata(command('helm', 'show', 'chart', path), version)
    registry = Registry(HOME_REGISTRY, os.environ['GITHUB_ACTOR'], os.environ['GITHUB_TOKEN'])
    image_digest = released_digest(registry, version)
    repository = f'{HOME_NAMESPACE}/charts/{chart}'
    existing = registry.manifest(repository, version, missing=True)
    with tempfile.TemporaryDirectory() as directory:
        staged = Path(directory) / 'source' / chart
        shutil.copytree(path, staged, ignore=shutil.ignore_patterns('charts'))
        values = staged / 'values.yaml'
        values.write_text(release_values(values.read_text(), version, image_digest))
        command('helm', 'dependency', 'build', str(staged))
        packaged = str(package_release_chart(staged, directory, version))
        archive = Path(packaged).read_bytes()
        shown = command('helm', 'show', 'chart', packaged)
        require_same(shown, metadata, 'packaged chart metadata')
        require_complete(packaged, archive, image_digest, locked_ploeg(staged))
        if existing is None:
            push_chart(packaged, f'oci://{registry.host}/{HOME_NAMESPACE}/charts')
    pushed = published_manifest(registry, repository, version)
    manifest = json.loads(pushed)
    config = json.loads(published_blob(registry, repository, manifest['config']['digest']))
    require_same(config['version'], version, 'published chart version')
    require_same(config['appVersion'], version, 'published chart appVersion')
    layer = next(layer for layer in manifest['layers'] if layer['mediaType'] == 'application/vnd.cncf.helm.chart.content.v1.tar+gzip')
    published = published_blob(registry, repository, layer['digest'])
    require_same(chart_files(published), chart_files(archive), 'published chart contents')
    reference = f'{registry.host}/{repository}@{digest(pushed)}'
    signed = sign_keyless_once(reference)
    print(f'{"Signed" if signed else "Kept the existing signature of"} {reference}')
    print(f'Published {repository}:{version} with {IMAGE}@{image_digest}')


def chart_files(archive):
    with tarfile.open(fileobj=io.BytesIO(archive)) as source:
        return {entry.name: digest(source.extractfile(entry).read()) for entry in source if entry.isfile()}


if __name__ == '__main__':
    publish(sys.argv[1], sys.argv[2])
