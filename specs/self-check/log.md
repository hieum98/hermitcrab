# Log: self-check
- S1. The earlier tests keep their questions: the test terminal goes through the groups (`c`), which asks as before, and then says yes. So 469 tests hold the old behaviour, and the new ones hold the one list.
- S1. 18 new tests, 17 seen failing against the code as it was. Locked tests changed for R14: `cli.ts` and `cut-off.ts` (the made-up users go through the groups), `cli-codes` and `cli-packed` (keys pressed in a real terminal), `review-5` (a made-up terminal needs `write`). The earlier assertions are untouched.
- S2. Conversions are kept while the user goes through the list, since starting rulesync takes a second.
- Found on the way: new servers stood in the list twice, once by name and once together. That was so before too. Fixed, with a test.
- S5. Found: `codex debug prompt-input` starts every server in Codex's settings. So the check first lists them and switches each off for that one call. A test with two made-up servers holds that.
- S5. A missing variable or program for a server gives exit code 2 (needs the user), but only when Codex could be asked.
- S6. 25 new tests, 22 seen failing first. Two expectations were corrected before locking: the arrow stands after the name, and the lines under a name are indented by six.
- S7, S8. `applyPlan` stays as it was: a fix changes only what Codex gets, on the way to the plan. What Codex read is remembered as a print of the texts, so an unchanged setup isn't read twice.
- Whole suite after M3: 545 tests in four processes at once. Two missed their time limit there (a property over many runs, and a speed limit of 5 s) and pass when run alone, so nothing was changed for them.
