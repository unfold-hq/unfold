import copy
import json
import re
import unittest

import yaml

import compatibility
from compatibility import ACCEPTED, REMOVED, SENT, Comparison


CONFIG = 'apps/unfold/docs/contracts/config.v1.schema.json'
API = 'apps/unfold/docs/contracts/openapi.yaml'
DECISION = 'docs/adr/adr-0066-a-stable-unfold-release-is-a-candidate-that-ran-for-days-promoted-by-a-workflow.md'

SCHEMA = {
    'type': 'object',
    'required': ['id'],
    'properties': {
        'id': {'type': 'string', 'maxLength': 40},
        'state': {'enum': ['queued', 'active', 'done']},
        'cost': {'type': 'number'},
        'item': {'$ref': '#/$defs/item'},
        'tags': {'type': 'array', 'items': {'type': 'string'}},
        'limits': {'type': 'object', 'additionalProperties': {'type': 'integer'}},
        'target': {'anyOf': [{'type': 'string'}, {'type': 'object', 'properties': {'url': {'type': 'string'}}}]},
        'retired': {'not': {}, 'description': 'Removed. Set state instead.'},
    },
    '$defs': {'item': {'type': 'object', 'properties': {'name': {'type': 'string'}, 'inside': {'$ref': '#/$defs/item'}}}},
}

EITHER_WAY = {
    'a removed field': (lambda s: s['properties'].pop('cost'), '/properties/cost'),
    'a removed field behind a reference': (lambda s: s['$defs']['item']['properties'].pop('name'), '/$defs/item/properties/name'),
    'a field that is refused from now on': (lambda s: s['properties'].update(cost={'not': {}}), '/properties/cost'),
    'a removed value': (lambda s: s['properties']['state']['enum'].remove('active'), '/properties/state/enum/active'),
    'a changed type': (lambda s: s['properties']['id'].update(type='integer'), '/properties/id/type'),
    'a changed type in a list': (lambda s: s['properties']['tags']['items'].update(type='integer'), '/properties/tags/items/type'),
    'a changed type in a map': (lambda s: s['properties']['limits']['additionalProperties'].update(type='string'), '/properties/limits/additionalProperties/type'),
    'a removed form': (lambda s: s['properties']['target']['anyOf'].pop(0), '/properties/target/anyOf/0'),
    'one form where there were two': (lambda s: s['properties'].update(target={'type': 'string'}), '/properties/target/anyOf/1'),
    'a field removed from one form': (lambda s: s['properties']['target']['anyOf'][1]['properties'].pop('url'), '/properties/target/anyOf/1'),
}
WHEN_ACCEPTED = {
    'a field that became required': (lambda s: s['required'].append('state'), '/required/state'),
    'a longer text that is refused': (lambda s: s['properties']['id'].update(maxLength=20), '/properties/id/maxLength'),
    'a new lower limit': (lambda s: s['properties']['cost'].update(minimum=0), '/properties/cost/minimum'),
    'a list of values where any was accepted': (lambda s: s['properties']['id'].update(enum=['a']), '/properties/id/enum'),
    'unknown keys that are refused': (lambda s: s.update(additionalProperties=False), '/additionalProperties'),
}
WHEN_SENT = {
    'a field that can be missing': (lambda s: s['required'].remove('id'), '/required/id'),
    'a field that can be null': (lambda s: s['properties']['id'].update(type=['string', 'null']), '/properties/id/type'),
    'a field that can be null through a form': (lambda s: s['properties'].update(item={'description': 'Nothing before the first run.', 'anyOf': [{'$ref': '#/$defs/item'}, {'type': 'null'}]}), '/$defs/item/anyOf'),
    'another form where there was one': (lambda s: s['properties'].update(cost={'oneOf': [{'type': 'number'}, {'type': 'string'}]}), '/properties/cost/anyOf'),
}
COMPATIBLE = {
    'no change': lambda s: None,
    'a new optional field': lambda s: s['properties'].update(note={'type': 'string'}),
    'a new value': lambda s: s['properties']['state']['enum'].append('stale'),
    'a deprecation': lambda s: s['properties']['cost'].update(deprecated=True, description='Use spend.'),
    'a definition written out where it is used': lambda s: s['properties'].update(tags=copy.deepcopy(s['properties']['tags'])),
    'a renamed definition': lambda s: (s['$defs'].update(part=s['$defs'].pop('item')), s['properties'].update(item={'$ref': '#/$defs/part'}), s['$defs']['part']['properties'].update(inside={'$ref': '#/$defs/part'})),
    'two forms that agree with the one there was': lambda s: s['properties'].update(cost={'type': 'number', 'oneOf': [{'description': 'In dollars.'}, {'description': 'In euros.'}]}),
    'forms in another order': lambda s: s['properties']['target']['anyOf'].reverse(),
    'a new form next to the others': lambda s: s['properties']['target']['anyOf'].append({'type': 'boolean'}),
    'the end of a field that was refused already': lambda s: s['properties'].pop('retired'),
}


def compared(released, change, direction):
    current = copy.deepcopy(released)
    change(current)
    comparison = Comparison(released, current)
    comparison.schemas(released, current, '', direction)
    return comparison.breaks


def checkout_with(changes):
    def read(path):
        if path in changes:
            if changes[path] is None:
                raise FileNotFoundError(path)
            return changes[path]
        return compatibility.in_checkout(path)
    return read


def changed(path, change):
    text = compatibility.in_checkout(path)
    document = json.loads(text) if path.endswith('.json') else yaml.safe_load(text)
    change(document)
    return {path: json.dumps(document)}


def recorded(**fields):
    return {compatibility.REGISTER: json.dumps({'breaks': [{'surface': CONFIG, 'pointer': '/properties/crews', 'adr': DECISION, **fields}]})}


class SchemaTest(unittest.TestCase):
    def assert_breaks(self, cases, directions):
        for name, (change, pointer) in cases.items():
            for direction in directions:
                with self.subTest(name, direction=direction):
                    self.assertEqual([pointer], list(compared(SCHEMA, change, direction)))

    def test_what_breaks_a_reader_and_a_writer(self):
        self.assert_breaks(EITHER_WAY, (ACCEPTED, SENT))

    def test_what_breaks_only_somebody_who_writes_it(self):
        self.assert_breaks(WHEN_ACCEPTED, (ACCEPTED,))
        for name, (change, _) in WHEN_ACCEPTED.items():
            with self.subTest(name):
                self.assertEqual({}, compared(SCHEMA, change, SENT))

    def test_what_breaks_only_somebody_who_reads_it(self):
        self.assert_breaks(WHEN_SENT, (SENT,))
        for name, (change, _) in WHEN_SENT.items():
            with self.subTest(name):
                self.assertEqual({}, compared(SCHEMA, change, ACCEPTED))

    def test_a_field_whose_schema_was_a_slip_of_text_promised_nothing(self):
        released = {'properties': {'summary': '{ type: string }'}}
        for direction in (ACCEPTED, SENT):
            self.assertEqual({}, compared(released, lambda s: s['properties'].update(summary={'type': 'string'}), direction))

    def test_what_breaks_nobody(self):
        for name, change in COMPATIBLE.items():
            for direction in (ACCEPTED, SENT):
                with self.subTest(name, direction=direction):
                    self.assertEqual({}, compared(SCHEMA, change, direction))


class SurfaceTest(unittest.TestCase):
    def breaks(self, changes, released=None):
        return compatibility.breaks_since(checkout_with(released or {}), checkout_with(changes))

    def test_no_surface_breaks_itself(self):
        for surface, (load, compare) in compatibility.SURFACES.items():
            with self.subTest(surface):
                document = load(compatibility.in_checkout, surface)
                comparison = Comparison(document, document)
                compare(comparison)
                self.assertEqual({}, comparison.breaks)

    def test_every_contract_file_is_covered_or_says_why_not(self):
        contracts = {path.name for path in (compatibility.ROOT / compatibility.CONTRACTS).iterdir() if path.suffix != '.md'}
        covered = {surface.removeprefix(f'{compatibility.CONTRACTS}/') for surface in compatibility.SURFACES if surface.startswith(compatibility.CONTRACTS)}
        self.assertEqual(contracts, covered | set(compatibility.UNCOVERED))

    def test_the_tool_names_are_all_found(self):
        listed = re.findall(r"'(unfold_\w+)'", compatibility.in_checkout('apps/unfold/test/mcp-tools-listed.ts'))
        found = [name for name, _ in compatibility.MCP_TOOL.findall(compatibility.in_checkout('apps/unfold/src/mcp.ts'))]
        self.assertEqual(sorted(listed), sorted(found))

    def test_one_break_in_each_surface(self):
        chart = 'apps/unfold/ops/helm/unfold'
        extension = 'apps/unfold/extensions/vscode/package.json'
        mcp = 'apps/unfold/src/mcp.ts'
        environment = 'apps/unfold/docs/contracts/config.v1.environment.json'
        candidate = 'apps/unfold/docs/contracts/agent-candidate.v2.schema.json'
        theme = 'apps/unfold/docs/contracts/card-theme.v1.schema.json'
        events = 'apps/unfold/docs/contracts/events.asyncapi.yaml'
        settings = json.loads(compatibility.in_checkout(extension))['contributes']['configuration']
        self.assertIsInstance(settings, dict)
        field = next(iter(json.loads(compatibility.in_checkout(candidate))['properties']))
        look = next(iter(json.loads(compatibility.in_checkout(theme))['properties']))
        cases = [
            (changed(API, lambda d: d['paths'].pop('/api/sessions')), API, '/paths/~1api~1sessions'),
            (changed(API, lambda d: d['paths']['/api/sessions'].pop('post')), API, '/paths/~1api~1sessions/post'),
            (changed(API, lambda d: d['components']['schemas']['Session']['properties'].pop('crewId')), API, '/components/schemas/Session/properties/crewId'),
            (changed(API, lambda d: d['paths']['/api/sessions']['post']['responses'].pop('201')), API, '/paths/~1api~1sessions/post/responses/201'),
            (changed(events, lambda d: d['components']['messages'].pop('runFinished')), events, '/components/messages/runFinished'),
            (changed(candidate, lambda d: d['properties'].pop(field)), candidate, f'/properties/{field}'),
            (changed(theme, lambda d: d['properties'].pop(look)), theme, f'/properties/{look}'),
            (changed(CONFIG, lambda d: d['properties'].pop('crews')), CONFIG, '/properties/crews'),
            (changed(environment, lambda d: d['variables'].pop(0)), environment, '/variables/UNFOLD_CONFIG'),
            (changed(environment, lambda d: d['workspaceVariables']['names'].remove('WORK_BRANCH')), environment, '/workspaceVariables/WORK_BRANCH'),
            (changed(f'{chart}/values.schema.json', lambda d: d['properties'].pop('workspaceCpu')), chart, '/schema/properties/workspaceCpu'),
            (changed(extension, lambda d: d['contributes']['configuration']['properties'].pop('unfold.serverUrl')), extension, '/settings/unfold.serverUrl'),
            (changed(extension, lambda d: d['contributes']['commands'].pop(0)), extension, '/commands/unfold.connect'),
            ({mcp: compatibility.in_checkout(mcp).replace("name: 'unfold_spend'", "name: 'unfold_costs'")}, mcp, '/tools/unfold_spend'),
            ({events: None}, events, ''),
        ]
        for changes, surface, pointer in cases:
            with self.subTest(surface, pointer=pointer):
                self.assertEqual({(surface, pointer): REMOVED}, self.breaks(changes))

    def test_a_chart_value_that_only_the_defaults_name(self):
        schema = json.dumps({'properties': {'image': {'type': 'object'}}})
        defaults = 'image: {}\nservice:\n  port: 80\n'
        chart = 'apps/unfold/ops/helm/unfold'
        released = {f'{chart}/values.schema.json': schema, f'{chart}/values.yaml': defaults}
        current = {f'{chart}/values.schema.json': schema, f'{chart}/values.yaml': 'image: {}\n'}
        load, compare = compatibility.SURFACES[chart]
        comparison = Comparison(load(released.get, chart), load(current.get, chart))
        compare(comparison)
        self.assertEqual({'/defaults/service': REMOVED}, comparison.breaks)

    def test_a_request_that_asks_for_more(self):
        body = {'post': {'requestBody': {'content': {'application/json': {'schema': {'type': 'object', 'properties': {'a': {'type': 'string'}}}}}}, 'responses': {'200': {}}}}
        released = {API: json.dumps({'paths': {'/x/{id}': body}})}
        stricter = copy.deepcopy(body)
        stricter['post']['requestBody']['required'] = True
        stricter['post']['parameters'] = [{'in': 'query', 'name': 'page', 'required': True}]
        found = self.breaks({API: json.dumps({'paths': {'/x/{name}': stricter}})}, released)
        self.assertEqual({(API, '/paths/~1x~1{id}/post/requestBody/required'), (API, '/paths/~1x~1{id}/post/parameters/query.page/required')}, set(found))

    def test_a_query_parameter_that_disappears(self):
        operation = {'get': {'parameters': [{'in': 'query', 'name': 'page'}], 'responses': {}}}
        released = {API: json.dumps({'paths': {'/x': operation}})}
        self.assertEqual({(API, '/paths/~1x/get/parameters/query.page'): REMOVED}, self.breaks({API: json.dumps({'paths': {'/x': {'get': {'responses': {}}}}})}, released))


class RegisterTest(unittest.TestCase):
    without_crews = changed(CONFIG, lambda document: document['properties'].pop('crews'))
    unmarked = changed(CONFIG, lambda document: document['properties']['crews'].pop('deprecated'))

    def judged(self, current, released=None, stable=None):
        return compatibility.judged(checkout_with(released or {}), checkout_with(current), lambda tag: checkout_with(stable or {}))

    def test_a_break_without_a_record_is_reported(self):
        problems, unrecorded, covered = self.judged(self.without_crews)
        self.assertEqual(([], {(CONFIG, '/properties/crews'): REMOVED}, {}), (problems, unrecorded, covered))

    def test_a_break_is_recorded_once_a_stable_release_warned(self):
        problems, unrecorded, covered = self.judged({**self.without_crews, **recorded(warned_in='unfold-v0.4.0')})
        self.assertEqual(([], {}, {(CONFIG, '/properties/crews'): DECISION}), (problems, unrecorded, covered))

    def test_a_break_without_a_warning_says_why(self):
        self.assertEqual([], self.judged({**self.without_crews, **recorded(without_warning='It leaks a secret.')})[0])
        self.assertIn('without_warning says why', self.judged({**self.without_crews, **recorded(without_warning=' ')})[0][0])

    def test_the_stable_release_has_to_have_marked_it(self):
        problems, _, _ = self.judged({**self.without_crews, **recorded(warned_in='unfold-v0.4.0')}, stable=self.unmarked)
        self.assertEqual([f'{CONFIG}#/properties/crews: unfold-v0.4.0 did not mark /properties/crews as deprecated'], problems)

    def test_a_candidate_is_no_warning(self):
        problems, _, _ = self.judged({**self.without_crews, **recorded(warned_in='unfold-v0.4.0-rc.3')})
        self.assertIn('names a stable release', problems[0])

    def test_a_record_that_a_release_already_carries_excuses_nothing_new(self):
        record = recorded(warned_in='unfold-v0.4.0')
        _, unrecorded, _ = self.judged({**self.without_crews, **record}, released=record)
        self.assertEqual({(CONFIG, '/properties/crews'): REMOVED}, unrecorded)

    def test_a_record_covers_what_is_under_its_pointer_and_nothing_beside_it(self):
        entry = {'surface': CONFIG, 'pointer': '/properties/team'}
        self.assertTrue(compatibility.covers(entry, CONFIG, '/properties/team/items'))
        self.assertFalse(compatibility.covers(entry, CONFIG, '/properties/teams'))
        self.assertFalse(compatibility.covers(entry, API, '/properties/team'))

    def test_a_record_of_nothing_a_missing_decision_and_a_misspelt_key_are_refused(self):
        self.assertIn('nothing at this pointer broke', self.judged(recorded(warned_in='unfold-v0.4.0'))[0][0])
        self.assertIn('is not a decision record', self.judged({**self.without_crews, **recorded(warned_in='unfold-v0.4.0', adr='docs/adr/none.md')})[0][0])
        self.assertIn('an entry has surface', self.judged({**self.without_crews, **recorded(warnedIn='unfold-v0.4.0')})[0][0])

    def test_a_deprecated_route_parameter_setting_or_tool_counts_as_a_warning(self):
        operation = {'parameters': [{'in': 'query', 'name': 'page', 'deprecated': True}]}
        document = {'paths': {'/x': {'get': {'deprecated': True}, 'post': operation}, '/y': {'get': {'deprecated': True}}}}
        release = checkout_with({API: json.dumps(document)})
        self.assertTrue(compatibility.warned(release, API, '/paths/~1y'))
        self.assertTrue(compatibility.warned(release, API, '/paths/~1x/get'))
        self.assertTrue(compatibility.warned(release, API, '/paths/~1x/post/parameters/query.page'))
        self.assertFalse(compatibility.warned(release, API, '/paths/~1x'))
        self.assertFalse(compatibility.warned(release, API, '/paths/~1x/post'))
        self.assertTrue(compatibility.announces_its_end({'deprecationMessage': 'Use unfold.serverUrl.'}))
        self.assertTrue(compatibility.announces_its_end({'title': 'Deprecated: Spend and stuck holds'}))


if __name__ == '__main__':
    unittest.main()
