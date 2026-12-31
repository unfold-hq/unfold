import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from publish_release import HOME, HOME_NAMESPACE, HOME_REGISTRY, HOME_REPOSITORY, api, git, github_release, promoted_candidate, publishable_tag
from release_registry import GITHUB_SOURCE, Registry, digest, published_manifest, require_same, verify_signed_at_tag


ROOT = Path(__file__).resolve().parent.parent
MARKETPLACE = ROOT / '.claude-plugin/marketplace.json'
TRUNK = 'origin/development'
CANDIDATE_TAG = re.compile(r'unfold-v(0\.(?:0|[1-9][0-9]*)\.(0|[1-9][0-9]*))-rc\.[1-9][0-9]*')
MINOR_SOAK = timedelta(days=3)
PATCH_SOAK = timedelta(days=1)
MAINTAINS = {'admin', 'write'}
QUESTIONS = ('Candidate', 'Gates', 'Where the candidate ran', 'Reason to skip the soak', 'Release notes')
QUESTION = re.compile(rf'^### ({"|".join(QUESTIONS)})[ \t]*$', re.M)
UNANSWERED = {'', '_No response_'}
OPEN_GATE = re.compile(r'^\s*[-*] \[ \] (.+)$', re.M)
CLOSED_GATE = re.compile(r'^\s*[-*] \[[xX]\] ', re.M)


def stable_version(candidate):
    match = CANDIDATE_TAG.fullmatch(candidate)
    if match is None:
        raise ValueError(f'{candidate!r} is not a candidate tag such as unfold-v0.4.0-rc.213')
    return match[1]


def soak(version):
    return MINOR_SOAK if version.endswith('.0') else PATCH_SOAK


def answer(body, question):
    sections = QUESTION.split(body.replace('\r\n', '\n'))
    text = dict(zip(sections[1::2], sections[2::2])).get(question, '').strip()
    return '' if text in UNANSWERED else text


def issue_refusals(candidate, issue):
    body = issue.get('body') or ''
    refusals = []
    if issue.get('pull_request') or issue['state'] != 'open':
        refusals.append('the release issue must be an open issue')
    if answer(body, 'Candidate') != candidate:
        refusals.append(f'the release issue names {answer(body, "Candidate") or "no candidate"}, not {candidate}')
    gates = answer(body, 'Gates')
    refusals += [f'this gate is still open: {gate}' for gate in OPEN_GATE.findall(gates)]
    if not CLOSED_GATE.search(gates):
        refusals.append('the release issue lists no ticked gate')
    refusals += [f'the release issue does not answer "{question}"' for question in ('Where the candidate ran', 'Release notes') if not answer(body, question)]
    return refusals


def soak_refusals(version, release, issue, now):
    if release is None or release['draft']:
        return ['the candidate is not published, so nobody can have run it']
    ends = datetime.fromisoformat(release['published_at']) + soak(version)
    if now >= ends or answer(issue.get('body') or '', 'Reason to skip the soak'):
        return []
    return [f'the candidate soaks until {ends:%Y-%m-%d %H:%M} UTC; an urgent fix may skip that when the release issue says why']


def author_refusals(issue, token):
    author = issue['user']['login']
    access = api(f'{HOME}/collaborators/{quote(author, safe="")}/permission', token, missing=True) or {}
    return [] if access.get('permission') in MAINTAINS else [f'a maintainer must have opened the release issue, and {author} cannot write to {HOME_REPOSITORY}']


def on_trunk(candidate):
    return git('branch', '--remotes', '--list', TRUNK, '--contains', f'{candidate}^{{commit}}') != ''


def require_promotable(candidate, number, token, now=None):
    version = stable_version(candidate)
    publishable_tag('unfold', version)
    issue = api(f'{HOME}/issues/{int(number)}', token)
    release = api(f'{HOME}/releases/tags/{candidate}', token, missing=True)
    refusals = issue_refusals(candidate, issue) + author_refusals(issue, token) + soak_refusals(version, release, issue, now or datetime.now(timezone.utc))
    if not on_trunk(candidate):
        refusals.append(f'{candidate} is not on development')
    if refusals:
        raise RuntimeError(f'{candidate} cannot become unfold-v{version} yet:\n' + '\n'.join(f'- {refusal}' for refusal in refusals))
    return version, issue


def stable_notes(candidate, issue):
    return f'{answer(issue["body"], "Release notes")}\n\n---\n\nThis release is [`{candidate}`](https://github.com/{HOME_REPOSITORY}/releases/tag/{candidate}), promoted in #{issue["number"]}. It runs that candidate\'s images, so Unfold names `{candidate.removeprefix("unfold-v")}` as its version.\n'


def tag_commit(tag, revision, token):
    existing = api(f'{HOME}/git/ref/tags/{tag}', token, missing=True)
    if existing is None:
        api(f'{HOME}/git/refs', token, 'POST', {'ref': f'refs/tags/{tag}', 'sha': revision})
    else:
        require_same(existing['object']['sha'], revision, f'the commit of {tag}')


def promote(candidate, number, token):
    version, issue = require_promotable(candidate, number, token)
    tag = publishable_tag('unfold', version)
    revision = git('rev-parse', f'{candidate}^{{commit}}')
    tag_commit(tag, revision, token)
    if github_release(tag, token) is None:
        api(f'{HOME}/releases', token, 'POST', {'tag_name': tag, 'target_commitish': revision, 'name': tag, 'body': stable_notes(candidate, issue), 'draft': True, 'prerelease': False})
    return tag


def copy_image(registry, name, version, candidate):
    repository = f'{HOME_NAMESPACE}/{name}'
    manifest = registry.manifest(repository, candidate)
    verify_signed_at_tag(f'{registry.host}/{repository}@{digest(manifest)}', f'unfold-v{candidate}')
    if registry.manifest(repository, version, missing=True) is None:
        registry.tag(repository, version, manifest)
    require_same(digest(published_manifest(registry, repository, version)), digest(manifest), f'{registry.host}/{repository}:{version}')
    return digest(manifest)


def pinned_marketplace(marketplace, version, revision):
    def pinned(entry):
        source = entry['source']
        path = source['path'] if isinstance(source, dict) else source.removeprefix('./')
        return {**entry, 'source': {'source': 'git-subdir', 'url': f'{GITHUB_SOURCE}.git', 'path': path, 'ref': f'unfold-v{version}', 'sha': revision}}
    return {**marketplace, 'plugins': [pinned(entry) for entry in marketplace['plugins']]}


def check_command(candidate, number):
    version, _ = require_promotable(candidate, number, os.environ['GITHUB_TOKEN'])
    print(f'{candidate} can become unfold-v{version}')


def promote_command(candidate, number):
    tag = promote(candidate, number, os.environ['GITHUB_TOKEN'])
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
        output.write(f'tag={tag}\n')
    print(f'{tag} names the commit of {candidate}')


def copy_image_command(name, version):
    candidate = promoted_candidate(version)
    registry = Registry(HOME_REGISTRY, os.environ['GITHUB_ACTOR'], os.environ['GITHUB_TOKEN'])
    print(f'{name}:{version} is {name}:{candidate}, {copy_image(registry, name, version, candidate)}')


def pin_plugin_command(version):
    promoted_candidate(version)
    revision = git('rev-parse', f'unfold-v{version}^{{commit}}')
    pinned = pinned_marketplace(json.loads(MARKETPLACE.read_text(encoding='utf-8')), version, revision)
    MARKETPLACE.write_text(json.dumps(pinned, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{MARKETPLACE.relative_to(ROOT)} installs the plugins of unfold-v{version}')


COMMANDS = {'check': check_command, 'promote': promote_command, 'copy-image': copy_image_command, 'pin-plugin': pin_plugin_command}


if __name__ == '__main__':
    try:
        COMMANDS[sys.argv[1]](*sys.argv[2:])
    except (RuntimeError, ValueError) as error:
        raise SystemExit(str(error)) from None
