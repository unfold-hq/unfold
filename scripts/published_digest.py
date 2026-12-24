import os
import sys

from publish_release import HOME_NAMESPACE, HOME_REGISTRY
from release_registry import Registry, digest, published_manifest


def published_digest(registry, name, version):
    return digest(published_manifest(registry, f'{HOME_NAMESPACE}/{name}', version))


if __name__ == '__main__':
    print(published_digest(Registry(HOME_REGISTRY, os.environ['GITHUB_ACTOR'], os.environ['GITHUB_TOKEN']), sys.argv[1], sys.argv[2]))
