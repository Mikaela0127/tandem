# State

## Working on
Public name **Tandem**, app id `io.github.mikaela0127.tandem`, V0.1.0. First push to the new
public repo `Mikaela0127/tandem` (no app release yet). Gemini push reviews are done, their
findings verified (`confirmed.json`); 11 fix groups each returned a patch, all tests and the
type-check passing in their worktrees. Not yet integrated. Branch `fix/push-review` holds
only the xcworkspace `Pods` path fix (uncommitted) and this file.

## Next step
- Patches and per-group results (`results.json`): `~/Library/Application Support/Claude/
  side-session-notes/local_b442747e-4d0c-4bc3-97c5-a99283a3c8e1/ao3-reader-push-fixes/`.
  On `fix/push-review`, `git apply --3way <group>.patch` each; add the i18n keys and doc
  changes in `results.json`; `npx jest`; type-check; Android and iOS builds; emulator smoke.
- Gemini T1 on the integrated diff, commit, round 2 of the push reviews (same conversation
  ids, 3 rounds max), merge into `main`.
- Commit email (user chose A, noreply): `git clone --mirror` backup, then `git filter-repo
  --refs main` mapping `239263172+Mikaela0127@users.noreply.github.com` to `239263172+Mikaela0127@users.noreply.github.com`
  (repo-local `user.email` already set). Then `gh repo create Mikaela0127/tandem --public`,
  `git push origin main` (never `--tags` or `--follow-tags`).

## Build environment (this Mac)
- SDK, Gradle, AVD `tandem_api36`, iOS DerivedData: `<dev volume>/` (iCloud breaks codesign).

## Known broken / left alone
- Review items deferred to follow-ups: native on-device hardening (timeouts, invalidation);
  native redirect guard; Android 7-10
  backup export (needs SAF); CSS from imported backups.
- Never push CO3's 21 tags. Lint has 56 old CO3 errors (CI lint is advisory).
- `zh-Hant.json` is generated (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only (13.2).
- Decision: free-tier presets (Microsoft, Groq, Cloudflare) never ask for cost approval,
  even for paid-plan readers. Release builds: the user runs `scripts/build-release-apk.sh`.

## Last verified (2026-12-21, main `ed38570`: `npx jest` 1182 pass, app launches on emulator)
Type-check `npx tsc -p tsconfig.translation.json`. Android: `cd android && ./gradlew
assembleDebug`, `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
