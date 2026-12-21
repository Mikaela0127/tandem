# State

## Working on
Public name **Tandem**, app id `io.github.mikaela0127.tandem`, V0.1.0. First push to the new
public repo `Mikaela0127/tandem` (no app release yet). All push reviews have converged,
including the critical storage review (Gemini T3, 3 rounds): `DatabaseManager.hold()` keeps
library.db closed during backups and restores and runs the interrupted-restore recovery;
backups and restores run one at a time; a restore keeps the database held until the
restarted app mounts (`endRestoreHold()` in app.jsx; react-native-restart keeps the JS
runtime on Android); backup entry names are allowlisted (Android react-native-fs decodes
`%2e%2e%2f`).

## Next step
- Mirror backup, then `git filter-repo --refs 86c10d2..main --force --prune-empty never
  --prune-degenerate never` with the mailmap (old address to noreply) and `--replace-text`
  (old address, local dev paths, one old wording in this file's history). CO3's commits
  must keep their hashes. Verify with `git log --format='%ae %ce' | sort | uniq -c`.
- Rescan, `gh repo create Mikaela0127/tandem --public`, add `origin`, `git push origin main`
  (never `--tags` or `--follow-tags`; CO3's 21 tags stay local).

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

## Last verified (2026-12-21)
`npx jest` 69 suites / 1408 pass; `npx tsc -p tsconfig.translation.json` exit 0.
Android debug build on `emulator-5554`: backup, restore and restart, glossaries, on-device
translation, forced library update in the foreground. iOS simulator Debug build succeeded.
