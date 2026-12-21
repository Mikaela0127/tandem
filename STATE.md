# State

## Working on
Public name **Tandem**, app id `io.github.mikaela0127.tandem`, V0.1.0. Pushed to the public
repo https://github.com/Mikaela0127/tandem (`main` only, no tags; no app release yet) after
all push reviews converged (storage: Gemini T3, 3 rounds). CO3's history ends at the
fork point `86c10d2`. The working copy is outside iCloud (where: the gitignored
`CLAUDE.local.md`); dependencies and builds use their plain folder names.

## Next step
- Check the first GitHub Actions runs: `gh run list --repo Mikaela0127/tandem --limit 10`,
  then `gh run view <id> --log-failed`; fix what fails.
- Every push gets the disclosure check and the Gemini push review (`~/.claude/CLAUDE.md`);
  push with `git push origin main`, never `--tags`.

## Known broken / left alone
- Deferred follow-ups: native on-device hardening and the native redirect guard (design
  doc section 12); Android 7-10 backup export (needs SAF); CSS from imported backups;
  tag cache schema v4; word-rule pattern limits; restore writes downloads before the
  database swap; a backup taken when the startup open failed may miss a hot journal;
  streaming zip (react-native-zip-archive, needs approval); on Android a library update
  already running during a restore can write its pre-restore results after the restart.
- Lint has 56 old CO3 errors (CI lint is advisory). `zh-Hant.json` is generated
  (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only.
- Release builds: the user runs `scripts/build-release-apk.sh`.
- Deleting the old iCloud working copy needs the user's yes (see `CLAUDE.local.md`).

## Last verified (2026-12-21)
`npx jest` 69 suites / 1408 pass; `npx tsc -p tsconfig.translation.json` exit 0 (from the
new location after `npm ci` and `LANG=en_US.UTF-8 pod install`).
Android debug build on `emulator-5554`: backup, restore and restart, glossaries, on-device
translation, forced library update in the foreground. iOS simulator Debug build succeeded.
