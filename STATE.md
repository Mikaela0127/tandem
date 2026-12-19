# State

## Working on
New project, seeded 2026-12-19 from CO3 V0.1.0-RC1 (commit `86c10d2`, history kept).
Nothing changed in the app yet. Plan: `docs/idea/IDEA.md`, section "Plan".

## Next step
- Gate 0 (`docs/idea/IDEA.md`, "Smallest test"): install dependencies (with `*.nosync`
  folders, see `CLAUDE.md`), build and run Android and iOS on this Mac, read the code.
  If both run and the code is workable, go on to plan step 1; if not, report back.
- Study how Immersive Translate (沉浸式翻譯) presents and runs translation, plus the
  open-source GPL-3.0 projects kiss-translator and Read Frog, before designing step 1.

## Known broken / left alone
- iOS was never tested by CO3's authors (they own no Apple device).
- `upstream` push is disabled on purpose.

## Needs a human
- Public name for the app (CO3's name and logo cannot be reused).
- Whether the user has an Apple Developer account (TestFlight / App Store) or iOS ships
  as unsigned builds.
- Real API keys: only the user tests with them.

## Last verified
`git -C ~/Documents/Claude/ao3-reader log --oneline -2 && git -C ~/Documents/Claude/ao3-reader remote -v`
(2026-12-19: clone of CO3 plus project notes; nothing built yet)
