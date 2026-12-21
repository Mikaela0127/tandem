# State

## Working on
Public name **Tandem**. Design: `docs/design/translation.md` (13.4, 4.4). 0.1.0 = plan
steps 1-3; parked ideas 13.5. Steps 1 (13.1) and 2 (13.6, items 1-9) are done.

## Next step
- Autonomous run to a launch-ready MVP (user, 2026-12-21 02:31 UTC). 13.3 in progress:
  redirect guard done (`203f4ab`). Workflow `wf_1814f9bb-6ca` built branches
  `worktree-wf_1814f9bb-6ca-1` (CI), `-2` (rename, icons), `-3` (ML Kit credit, README,
  PRIVACY.md) in `.claude/worktrees/`. Next: cold-review the CI branch and
  `scripts/build-release-apk.sh` (uncommitted), `git merge` the three branches into main
  (language files: take one side, append the other's keys, `node scripts/make-zh-hant.js`),
  then check name, icons, About and attribution on emulator-5554.

## Build environment (this Mac)
- Android SDK, Gradle, AVD `tandem_api36`, iOS DerivedData in `<dev volume>/` (external drive;
  iCloud xattrs break codesign). `npm install` replaces the `node_modules` symlink.

## Known broken / left alone
- Pre-push blockers (design 13.3), fixed on the unmerged branches above: CO3 CI and
  release workflows, FUNDING.yml, dependabot, donation links, rename, `/data/data/com.co3`.
  Still open: the 21 CO3 tags must not be pushed; app id is still `com.co3`.
- CO3: console logging in release builds (design 2); saves before the incognito setting
  loads; `WebviewFetcher.jsx:72` null crash after the anti-bot notice; `from3to4` falls
  through; first launch after clearing data: `Tried to start task LibraryUpdate ...`.
- Testing: iOS Sim has no on-device translation and no JS console (use an `Alert`).
  `zh-Hant.json` is generated (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only (13.2).
- No GitHub repo yet: creating it, any push or release upload need the user's OK.
- Final app id (depends on the user's GitHub account). Release signing: the user runs
  `scripts/build-release-apk.sh` (needs `scripts/local.env`, Keychain password).

## Last verified (2026-12-21: `npx jest` 1159 pass; redirect guard on emulator + iOS sim)
Metro: `npx react-native start`. Android (env as above): `cd android && ./gradlew
assembleDebug`, `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
Native checks: temp block in `index.js` (never committed); `adb logcat` / `simctl log show`.
