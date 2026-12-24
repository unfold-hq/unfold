import json
import re
import subprocess
import sys
from functools import cache
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parent.parent
CONTRACTS = 'apps/unfold/docs/contracts'
REGISTER = f'{CONTRACTS}/breaking-changes.yaml'
POLICY = 'docs/operations/compatibility.md'
RELEASE_TAGS = 'unfold-v*'
STABLE_TAG = re.compile(r'unfold-v0\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)')
METHODS = ('get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace')
MCP_TOOL = re.compile(r"(?:name: |workAction\()'(unfold_[a-z0-9_]+)', (?:title: )?'([^']*)'")
FLOORS = ('minimum', 'exclusiveMinimum', 'minLength', 'minItems', 'minProperties')
CEILINGS = ('maximum', 'exclusiveMaximum', 'maxLength', 'maxItems', 'maxProperties')
ACCEPTED = 'accepted'
SENT = 'sent'
REMOVED = 'removed'


class CompatibilityError(Exception):
    pass


def escaped(key):
    return str(key).replace('~', '~0').replace('/', '~1')


def child(pointer, *keys):
    return pointer + ''.join(f'/{escaped(key)}' for key in keys)


def member(document, node, key):
    if isinstance(node, list):
        named = {str(index): item for index, item in enumerate(node)}
        for item in node:
            item = at(document, item['$ref'][1:]) if isinstance(item, dict) and '$ref' in item else item
            if isinstance(item, dict) and 'in' in item:
                named[f'{item["in"]}.{item["name"]}'] = item
        node = named
    return node.get(key) if isinstance(node, dict) else None


def along(document, pointer):
    nodes = [document]
    for token in pointer.split('/')[1:]:
        nodes.append(member(document, nodes[-1], token.replace('~1', '/').replace('~0', '~')))
    return nodes


def at(document, pointer):
    return along(document, pointer)[-1]


def refuses_everything(schema):
    return schema is False or isinstance(schema, dict) and schema.get('not') == {}


def allowed_values(schema):
    if 'const' in schema:
        return [schema['const']]
    return schema.get('enum')


def type_of(value):
    if value is None:
        return 'null'
    names = {bool: 'boolean', int: 'integer', float: 'number', str: 'string', list: 'array', dict: 'object'}
    return names[type(value)]


def types(schema):
    declared = schema.get('type')
    if declared is None:
        values = allowed_values(schema)
        return None if values is None else {type_of(value) for value in values}
    names = set(declared if isinstance(declared, list) else [declared])
    return names | {'integer'} if 'number' in names else names


def listed(values):
    return ', '.join(sorted(json.dumps(value) for value in values))


def forms(schema, pointer=''):
    keyword = 'anyOf' if schema.get('anyOf') else 'oneOf'
    return [(form, child(pointer, keyword, index)) for index, form in enumerate(schema.get(keyword, []))]


def combined(schema, form):
    whole = {keyword: value for keyword, value in schema.items() if keyword not in ('anyOf', 'oneOf')}
    return {
        **whole,
        **form,
        'properties': {**whole.get('properties', {}), **form.get('properties', {})},
        'required': [*whole.get('required', []), *form.get('required', [])],
    }


class Comparison:
    def __init__(self, released, current):
        self.released = released
        self.current = current
        self.seen = set()
        self.breaks = {}

    def report(self, pointer, reason):
        self.breaks.setdefault(pointer, reason)

    def resolved(self, document, schema, pointer):
        if schema is True:
            return {}, pointer
        if schema is False:
            return {'not': {}}, pointer
        reference = schema.get('$ref', '')
        if not reference.startswith('#/'):
            return schema, pointer
        target, where = self.resolved(document, at(document, reference[1:]), reference[1:])
        return {**target, **{key: value for key, value in schema.items() if key != '$ref'}}, where

    def schemas(self, released, current, pointer, direction, current_pointer=None):
        if not isinstance(released, (dict, bool)):
            return
        released, pointer = self.resolved(self.released, released, pointer)
        current, current_pointer = self.resolved(self.current, current, current_pointer or pointer)
        pair = (pointer, current_pointer, direction)
        if pair in self.seen or refuses_everything(released):
            return
        self.seen.add(pair)
        if refuses_everything(current):
            self.report(pointer, REMOVED)
            return
        if released.get('$ref') != current.get('$ref'):
            self.report(child(pointer, '$ref'), f'changed from {released.get("$ref")} to {current.get("$ref")}')
            return
        if bool(forms(released)) != bool(forms(current)):
            self.alternatives(released, current, pointer, direction, current_pointer)
            return
        self.values(released, current, pointer, direction)
        self.properties(released, current, pointer, direction, current_pointer)
        for keyword in ('items', 'additionalProperties', 'propertyNames'):
            if isinstance(released.get(keyword), dict) and keyword in current:
                self.schemas(released[keyword], current[keyword], child(pointer, keyword), direction, child(current_pointer, keyword))
        self.parts(released, current, pointer, direction, current_pointer)
        self.forms(released, current, pointer, direction, current_pointer)

    def values(self, released, current, pointer, direction):
        old, new = types(released), types(current)
        if direction == ACCEPTED and new is not None and (old is None or old - new):
            self.report(child(pointer, 'type'), f'accepts only {listed(new)} where it accepted {listed(old) if old else "anything"}')
        if direction == SENT and old is not None and (new is None or new - old):
            self.report(child(pointer, 'type'), f'can be {listed(new - old) if new else "anything"} where it was always {listed(old)}')
        old, new = allowed_values(released), allowed_values(current)
        if new is not None and old is None and direction == ACCEPTED:
            self.report(child(pointer, 'enum'), f'accepts only {listed(new)} where it accepted any value')
        if new is not None and old is not None:
            for value in old:
                if value not in new:
                    self.report(child(pointer, 'enum', value), 'value no longer used')
        if direction == SENT:
            return
        for keyword, tightened in [(name, max) for name in FLOORS] + [(name, min) for name in CEILINGS]:
            old, new = released.get(keyword), current.get(keyword)
            if new is not None and new != old and (old is None or tightened(old, new) == new):
                self.report(child(pointer, keyword), f'{keyword} is now {new}' + ('' if old is None else f', was {old}'))

    def properties(self, released, current, pointer, direction, current_pointer):
        old, new = released.get('properties', {}), current.get('properties', {})
        for name, schema in old.items():
            if name in new:
                self.schemas(schema, new[name], child(pointer, 'properties', name), direction, child(current_pointer, 'properties', name))
            elif not refuses_everything(schema):
                self.report(child(pointer, 'properties', name), REMOVED)
        was_required, is_required = set(released.get('required', [])), set(current.get('required', []))
        if direction == ACCEPTED:
            for name in is_required - was_required:
                self.report(child(pointer, 'required', name), 'became required')
            if current.get('additionalProperties') is False and released.get('additionalProperties') is not False:
                self.report(child(pointer, 'additionalProperties'), 'unknown keys are now refused')
        else:
            for name in (was_required - is_required) & set(new):
                self.report(child(pointer, 'required', name), 'can now be missing')

    def parts(self, released, current, pointer, direction, current_pointer):
        old, new = released.get('allOf', []), current.get('allOf', [])
        if len(old) != len(new):
            self.report(child(pointer, 'allOf'), f'{len(old)} parts became {len(new)}')
            return
        for index, (part, other) in enumerate(zip(old, new)):
            self.schemas(part, other, child(pointer, 'allOf', index), direction, child(current_pointer, 'allOf', index))

    def forms(self, released, current, pointer, direction, current_pointer):
        for form, where in forms(released, pointer):
            if not any(self.matches(form, where, *other, direction) for other in forms(current, current_pointer)):
                self.report(where, 'form no longer used')

    def alternatives(self, released, current, pointer, direction, current_pointer):
        if forms(released):
            for form, where in forms(released, pointer):
                form, place = self.resolved(self.released, form, where)
                if not self.matches(combined(released, form), place, current, current_pointer, direction):
                    self.report(where, 'form no longer used')
            return
        fits = all if direction == SENT else any
        resolved = [self.resolved(self.current, form, where) for form, where in forms(current, current_pointer)]
        if not fits(self.matches(released, pointer, combined(current, form), place, direction) for form, place in resolved):
            self.report(child(pointer, 'anyOf'), 'has forms a reader never handled' if direction == SENT else 'no form accepts everything it accepted')

    def matches(self, released, pointer, current, current_pointer, direction):
        trial = Comparison(self.released, self.current)
        trial.seen = set(self.seen)
        trial.schemas(released, current, pointer, direction, current_pointer)
        return not trial.breaks


def by_position(path):
    return re.sub(r'\{[^}]*\}', '{}', path)


def parameters(comparison, document, *holders):
    found = {}
    for holder in holders:
        for parameter in holder.get('parameters', []):
            parameter, _ = comparison.resolved(document, parameter, '')
            if parameter['in'] != 'path':
                found[parameter['in'], parameter['name']] = parameter
    return found


def compare_operation(comparison, released, current, holders, pointer):
    old = parameters(comparison, comparison.released, holders[0], released)
    new = parameters(comparison, comparison.current, holders[1], current)
    for key, parameter in old.items():
        where = child(pointer, 'parameters', '.'.join(key))
        if key in new:
            comparison.schemas(parameter.get('schema', {}), new[key].get('schema', {}), child(where, 'schema'), ACCEPTED)
        else:
            comparison.report(where, REMOVED)
    for key, parameter in new.items():
        if parameter.get('required') and not old.get(key, {}).get('required'):
            comparison.report(child(pointer, 'parameters', '.'.join(key), 'required'), 'became required')
    old, where = comparison.resolved(comparison.released, released.get('requestBody', {}), child(pointer, 'requestBody'))
    new, _ = comparison.resolved(comparison.current, current.get('requestBody', {}), where)
    if new.get('required') and not old.get('required'):
        comparison.report(child(where, 'required'), 'became required')
    compare_content(comparison, old, new, where, ACCEPTED)
    answers = current.get('responses', {})
    for status, answer in released.get('responses', {}).items():
        old, where = comparison.resolved(comparison.released, answer, child(pointer, 'responses', status))
        if status in answers:
            new, _ = comparison.resolved(comparison.current, answers[status], where)
            compare_content(comparison, old, new, where, SENT)
        elif str(status).startswith('2'):
            comparison.report(child(pointer, 'responses', status), REMOVED)


def compare_content(comparison, released, current, pointer, direction):
    for media, content in released.get('content', {}).items():
        where = child(pointer, 'content', media)
        if media not in current.get('content', {}):
            comparison.report(where, REMOVED)
            continue
        comparison.schemas(content.get('schema', {}), current['content'][media].get('schema', {}), child(where, 'schema'), direction)


def compare_api(comparison):
    routes = {by_position(path): item for path, item in comparison.current['paths'].items()}
    for path, item in comparison.released['paths'].items():
        pointer = child('/paths', path)
        now = routes.get(by_position(path))
        if now is None:
            comparison.report(pointer, REMOVED)
            continue
        for method in METHODS:
            if method in item and method not in now:
                comparison.report(child(pointer, method), REMOVED)
            elif method in item:
                compare_operation(comparison, item[method], now[method], (item, now), child(pointer, method))


def compare_events(comparison):
    messages = {message['name']: message for message in comparison.current['components']['messages'].values()}
    for key, message in comparison.released['components']['messages'].items():
        pointer = child('/components/messages', key)
        now = messages.get(message['name'])
        if now is None:
            comparison.report(pointer, REMOVED)
            continue
        for part in ('headers', 'payload'):
            comparison.schemas(message.get(part, {}), now.get(part, {}), child(pointer, part), SENT)


def compare_accepted(comparison):
    comparison.schemas(comparison.released, comparison.current, '', ACCEPTED)


def compare_sent(comparison):
    comparison.schemas(comparison.released, comparison.current, '', SENT)


def compare_names(comparison):
    for group, names in comparison.released.items():
        for name in names:
            if name not in comparison.current.get(group, {}):
                comparison.report(child('', group, name), REMOVED)


def undeclared(defaults, schema, path=()):
    for key, value in defaults.items():
        declared = schema.get('properties', {}).get(key)
        if declared is None and not isinstance(schema.get('additionalProperties'), dict):
            yield (*path, key)
        if isinstance(value, dict):
            yield from undeclared(value, declared or {}, (*path, key))


def knows(values, path):
    defaults, schema = values['defaults'], values['schema']
    for key in path:
        defaults = (defaults[key] or {}) if isinstance(defaults, dict) and key in defaults else None
        schema = (schema or {}).get('properties', {}).get(key)
    return defaults is not None or schema is not None


def compare_chart(comparison):
    declared = Comparison(comparison.released['schema'], comparison.current['schema'])
    compare_accepted(declared)
    for pointer, reason in declared.breaks.items():
        comparison.report('/schema' + pointer, reason)
    for path in undeclared(comparison.released['defaults'], comparison.released['schema']):
        if knows(comparison.current, path[:-1]) and not knows(comparison.current, path):
            comparison.report(child('/defaults', *path), REMOVED)


@cache
def parsed(text, path):
    return json.loads(text) if path.endswith('.json') else yaml.load(text, Loader=getattr(yaml, 'CSafeLoader', yaml.SafeLoader))


def document(read, path):
    return parsed(read(path), path)


def chart(read, path):
    return {'schema': document(read, f'{path}/values.schema.json'), 'defaults': document(read, f'{path}/values.yaml')}


def environment(read, path):
    listing = document(read, path)
    return {
        'variables': {variable['name']: variable for variable in listing['variables']},
        'workspaceVariables': {name: {} for name in listing['workspaceVariables']['names']},
    }


def extension(read, path):
    contributes = document(read, path)['contributes']
    sections = contributes['configuration']
    sections = sections if isinstance(sections, list) else [sections]
    return {
        'settings': {name: setting for section in sections for name, setting in section['properties'].items()},
        'commands': {command['command']: command for command in contributes['commands']},
    }


def mcp_tools(read, path):
    return {'tools': {name: {'title': title} for name, title in MCP_TOOL.findall(read(path))}}


SURFACES = {
    f'{CONTRACTS}/openapi.yaml': (document, compare_api),
    f'{CONTRACTS}/events.asyncapi.yaml': (document, compare_events),
    f'{CONTRACTS}/agent-candidate.v2.schema.json': (document, compare_sent),
    f'{CONTRACTS}/card-theme.v1.schema.json': (document, compare_accepted),
    f'{CONTRACTS}/config.v1.schema.json': (document, compare_accepted),
    f'{CONTRACTS}/config.v1.environment.json': (environment, compare_names),
    f'{CONTRACTS}/installation.v1.schema.json': (document, compare_accepted),
    'apps/unfold/ops/helm/unfold': (chart, compare_chart),
    'apps/unfold/extensions/vscode/package.json': (extension, compare_names),
    'apps/unfold/src/mcp.ts': (mcp_tools, compare_names),
}
UNCOVERED = {
    'cloudevent.v1.schema.json': 'the same events as events.asyncapi.yaml, generated from the same catalogue',
    'event-envelope.v1.schema.json': 'superseded, never shipped',
    'work-order.v1.schema.json': 'a proposal, not a shipped interface',
    'breaking-changes.yaml': 'the register itself',
}


def git(*arguments):
    return subprocess.run(['git', *arguments], cwd=ROOT, capture_output=True, text=True)


def newest_release():
    found = git('describe', '--tags', '--match', RELEASE_TAGS, '--abbrev=0', 'HEAD')
    if found.returncode:
        raise CompatibilityError('no Unfold release tag is reachable from HEAD; run `git fetch --tags https://github.com/unfold-hq/unfold` first, without a shallow clone')
    return found.stdout.strip()


def at_release(tag):
    if git('rev-parse', '--verify', '--quiet', f'{tag}^{{commit}}').returncode:
        raise CompatibilityError(f'{tag} is not a tag in this checkout')

    def read(path):
        found = git('show', f'{tag}:{path}')
        if found.returncode:
            raise FileNotFoundError(path)
        return found.stdout
    return read


def in_checkout(path):
    return (ROOT / path).read_text(encoding='utf-8')


def loaded(load, read, path):
    try:
        return load(read, path)
    except FileNotFoundError:
        return None


def breaks_since(released, current):
    found = {}
    for surface, (load, compare) in SURFACES.items():
        old, new = loaded(load, released, surface), loaded(load, current, surface)
        if old is None or old == new:
            continue
        if new is None:
            found[surface, ''] = REMOVED
            continue
        comparison = Comparison(old, new)
        compare(comparison)
        found.update({(surface, pointer): reason for pointer, reason in comparison.breaks.items()})
    return found


def register(read):
    try:
        return document(read, REGISTER)['breaks']
    except FileNotFoundError:
        return []


def covers(entry, surface, pointer):
    return entry['surface'] == surface and (pointer == entry['pointer'] or pointer.startswith(entry['pointer'] + '/'))


def announces_its_end(node):
    if not isinstance(node, dict):
        return False
    operations = [node[method] for method in METHODS if isinstance(node.get(method), dict)]
    if operations:
        return all(operation.get('deprecated') is True for operation in operations)
    return any(node.get(mark) for mark in ('deprecated', 'deprecationMessage', 'markdownDeprecationMessage')) or str(node.get('title', '')).startswith('Deprecated')


def warned(release, surface, pointer):
    load, _ = SURFACES[surface]
    contract = loaded(load, release, surface)
    return contract is not None and any(announces_its_end(node) for node in along(contract, pointer))


def entry_problems(entry, found, release_at=at_release):
    name = f'{entry.get("surface")}#{entry.get("pointer")}'
    if set(entry) not in ({'surface', 'pointer', 'adr', 'warned_in'}, {'surface', 'pointer', 'adr', 'without_warning'}):
        return [f'{name}: an entry has surface, pointer, adr and either warned_in or without_warning']
    problems = []
    if not (ROOT / entry['adr']).is_file():
        problems.append(f'{name}: {entry["adr"]} is not a decision record in this repository')
    covered = {pointer: reason for (surface, pointer), reason in found.items() if covers(entry, surface, pointer)}
    if not covered:
        problems.append(f'{name}: nothing at this pointer broke since the last release')
    if 'without_warning' in entry:
        return problems if str(entry['without_warning']).strip() else [*problems, f'{name}: without_warning says why nobody could be warned']
    tag = entry['warned_in']
    if not STABLE_TAG.fullmatch(tag):
        return [*problems, f'{name}: warned_in names a stable release such as unfold-v0.4.0, not {tag}']
    release = release_at(tag)
    problems += [f'{name}: {tag} did not mark {pointer} as deprecated' for pointer, reason in covered.items() if reason == REMOVED and not warned(release, entry['surface'], pointer)]
    return problems


def judged(released, current, release_at=at_release):
    found = breaks_since(released, current)
    published = register(released)
    fresh = [entry for entry in register(current) if entry not in published]
    problems = [problem for entry in fresh for problem in entry_problems(entry, found, release_at)]
    recorded = {key: next((entry['adr'] for entry in fresh if covers(entry, *key)), None) for key in found}
    unrecorded = {key: reason for key, reason in found.items() if recorded[key] is None}
    return problems, unrecorded, {key: adr for key, adr in recorded.items() if adr}


def main(arguments):
    if len(arguments) > 1:
        raise CompatibilityError('usage: compatibility.py [release tag to compare with]')
    base = arguments[0] if arguments else newest_release()
    problems, unrecorded, recorded = judged(at_release(base), in_checkout)
    for (surface, pointer), adr in recorded.items():
        print(f'recorded: {surface}#{pointer} ({adr})')
    for problem in problems:
        print(f'{REGISTER}: {problem}', file=sys.stderr)
    for (surface, pointer), reason in unrecorded.items():
        print(f'{surface}#{pointer}: {reason}', file=sys.stderr)
    if unrecorded:
        print(f'\nPeople who run {base} rely on {"this" if len(unrecorded) == 1 else "these"}. Keep the old form working and mark it deprecated, or record the break in {REGISTER}: {POLICY} says when and how.', file=sys.stderr)
    if problems or unrecorded:
        return 1
    print(f'Nothing people build on broke since {base} without a record.')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv[1:]))
    except CompatibilityError as error:
        sys.exit(str(error))
