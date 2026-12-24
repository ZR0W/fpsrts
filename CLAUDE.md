# Notes for Claude

- **No fairness tests.** Don't write, restore or enforce tests that check whether the game is fair or balanced between Allies and Axis (win rates, mirrored maps, equal armies). The owner turned them off on purpose. Tests of what a rule or a weapon does are welcome.
- Every balance number lives in `shared/config/` and must be listed in `shared/tuning.ts`, which puts it in the in-game stat editor.
- After changing a range, sight or falloff, run `npm run ranges`.
- The server decides; the page predicts movement with the same code (`shared/control.ts`). Whatever changes a player's pace or aim must reach both.
