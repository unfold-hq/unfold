import test from 'node:test';
import assert from 'node:assert/strict';
import { testResult } from '../public/core/test-result.js';

const failed = {
  'node --test': '✔ a cart adds up (0.7ms)\n✖ an invoice (1.0ms)\nℹ tests 5\nℹ suites 0\nℹ pass 4\nℹ fail 1\nℹ cancelled 0\n\n✖ failing tests:\n',
  'node --test, TAP': '# tests 5\n# pass 4\n# fail 1\n',
  jest: 'Test Suites: 1 failed, 4 passed, 5 total\nTests:       2 failed, 1 skipped, 31 passed, 34 total\nSnapshots:   0 total\n',
  vitest: ' Test Files  1 failed | 3 passed (4)\n      Tests  1 failed | 12 passed (13)\n   Duration  1.2s\n',
  pytest: '=========================== short test summary info ===========================\nFAILED tests/test_a.py::test_b - assert 1 == 2\n========================= 1 failed, 4 passed in 0.12s =========================\n',
  'pytest, an error while collecting': '=============================== 1 error in 0.10s ===============================\n',
  unittest: 'Ran 3 tests in 0.001s\n\nFAILED (failures=1)\n',
  phpunit: 'FAILURES!\nTests: 12, Assertions: 30, Failures: 1.\n',
  pest: '  Tests:    1 failed, 8 passed (21 assertions)\n  Duration: 0.42s\n',
  'go test ./... with a later package that passes': '--- FAIL: TestA (0.00s)\nFAIL\nFAIL\texample.com/a\t0.01s\nok  \texample.com/b\t0.02s\nFAIL\n',
  cargo: 'test result: FAILED. 3 passed; 1 failed; 0 ignored\n\nerror: test failed, to rerun pass `--lib`\n',
  mocha: '  12 passing (30ms)\n  1 failing\n',
  rspec: 'Finished in 0.1 seconds\n14 examples, 2 failures\n',
  maven: '[ERROR] Tests run: 5, Failures: 1, Errors: 0, Skipped: 0\n[INFO] BUILD FAILURE\n',
  dotnet: 'Failed!  - Failed:     1, Passed:     4, Skipped:     0, Total:     5\n',
};
const passed = {
  'node --test': 'ℹ tests 5\nℹ pass 5\nℹ fail 0\nℹ cancelled 0\n',
  jest: 'Tests:       1 skipped, 31 passed, 32 total\n',
  vitest: '      Tests  13 passed (13)\n',
  pytest: '========================= 5 passed, 1 warning in 0.12s =========================\n',
  unittest: 'Ran 3 tests in 0.001s\n\nOK\n',
  phpunit: 'OK (12 tests, 30 assertions)\n',
  pest: '  Tests:    9 passed (22 assertions)\n',
  'go test ./...': 'ok  \texample.com/a\t0.01s\nok  \texample.com/b\t(cached)\n',
  cargo: 'test result: ok. 4 passed; 0 failed; 0 ignored\n',
  mocha: '  12 passing (30ms)\n',
  rspec: '14 examples, 0 failures\n',
  maven: '[INFO] Tests run: 5, Failures: 0, Errors: 0, Skipped: 0\n[INFO] BUILD SUCCESS\n',
  dotnet: 'Passed!  - Failed:     0, Passed:     5, Skipped:     0, Total:     5\n',
};

for (const [runner, output] of Object.entries(failed)) test(`a failed test run is read as failed: ${runner}`, () => assert.equal(testResult(output), 'failed'));
for (const [runner, output] of Object.entries(passed)) test(`a passed test run is read as passed: ${runner}`, () => assert.equal(testResult(output), 'passed'));

test('output without a summary says nothing, however much it looks like trouble', () => {
  for (const output of [
    '', undefined, 'bash: vendor/bin/phpunit: No such file or directory\n', 'sh: 1: vitest: not found\n', '✖ an invoice (1.0ms)\n✔ a cart',
    'src/a.js\n  3:1  error  Unexpected console statement  no-console\n\n1 problem (1 error, 0 warnings)\n', 'FAILED to fetch the base image, retrying\n', 'The build failed 2 times before.\n',
  ]) assert.equal(testResult(output), null, String(output));
});

test('the last summary counts when one command runs several suites', () => {
  assert.equal(testResult(`${failed.jest}\nretrying\n${passed.jest}`), 'passed');
  assert.equal(testResult(`${passed.pytest}\n${failed.jest}`), 'failed');
});
