---
type: added
---
A reviewer now hears when an agent's test failed and it changed the test instead of the code, and when it pushed while its tests failed.

Unfold reads how each test run of an agent ended, from the summary that the common test runners print. **Look here first** names the test file, and the course of the Run shows both. A test that was made to agree with a mistake passes in CI as well, so it is told whatever CI says. Before this, a test run counted as tested even when it failed.

After a repair, the files and the CI result of the change before it no longer count: the page says that it does not know the changed files yet, until Ploeg has read the pull request again.

The list of reviewer findings says "The agent says it fixed 3 of 3" where it said "Fixed by the agent", because it is the agent's own answer.
