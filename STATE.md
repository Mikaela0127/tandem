# State

## Working on
Public name **Tandem**, app id `io.github.mikaela0127.tandem`, V0.1.0. First push to the new
public repo `Mikaela0127/tandem` (no app release yet). The push-review fixes are integrated,
reviewed (Gemini T1, 3 rounds, converged) and on `main` (`e617a0d`). Round 2 of the six push
reviews is running on the final diff (prompts and answers in the session scratchpad,
`review/r2f-*.md`, `review/out2-*.txt`). Backup before the email rewrite: a `--mirror` clone
in the session scratchpad.

## Next step
- Read the six round-2 answers; fix real findings; round 3 at most (same conversation ids).
- Disclosure check found items the user must decide on before the push (see "Needs a human").
- Commit email (user chose noreply): `git filter-repo --refs main --force` with a mailmap
  from the old address to `239263172+Mikaela0127@users.noreply.github.com`, plus
  `--replace-text` for the old address, which appears in two earlier versions of this file.
  Verify with `git log --format='%ae %ce' | sort | uniq -c`.
- Then `gh repo create Mikaela0127/tandem --public`, add `origin`, `git push origin main`
  (never `--tags` or `--follow-tags`; CO3's 21 tags stay local).

## Known broken / left alone
- Deferred follow-ups: native on-device hardening and the native redirect guard (design
  doc section 12); Android 7-10 backup export (needs SAF); CSS from imported backups;
  tag cache schema v4; library update concurrency with backups; word-rule pattern limits.
- Lint has 56 old CO3 errors (CI lint is advisory). `zh-Hant.json` is generated
  (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Before the push: whether the history of this file (local dev paths, the list of deferred
  security follow-ups) may be public, or should be scrubbed in the same filter-repo run.
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only.
- Release builds: the user runs `scripts/build-release-apk.sh`.

## Last verified (2026-12-21, main `e617a0d`)
`npx jest` 69 suites / 1387 pass; `npx tsc -p tsconfig.translation.json` exit 0.
Android `cd android && ./gradlew assembleDebug`, installed on `emulator-5554`: on-device
translation of a chapter, target switch, forced library update in the foreground all work.
iOS `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <DerivedData on the external dev volume> build`: succeeded.
