# State

## Working on
Public name **Tandem**. Design: `docs/design/translation.md` (13.4, 4.4). 0.1.0 = plan
steps 1-3; parked ideas 13.5. Steps 1, 2 (13.6) and the 13.3 release work are done
(status at the end of 13.3); 0.1.0 waits only on the user's decisions below.

## Next step
- The user picks the app id and version name; then change `applicationId`/`namespace`
  in `android/app/build.gradle` (and `package com.co3` in `android/app/src/main/java`),
  `PRODUCT_BUNDLE_IDENTIFIER` in `ios/CO3.xcodeproj/project.pbxproj`, `versionName` and
  `co3Version` in `main/constant.js`. Then create the repo, set `projectUrl` in
  `main/constant.js`, Gemini T2 + disclosure check, `git push origin main` (no tags).

## Build environment (this Mac)
- SDK, Gradle, AVD `tandem_api36`, iOS DerivedData: `<dev volume>/` (iCloud breaks codesign).

## Known broken / left alone
- Never push CO3's 21 tags. Lint has 56 old CO3 errors (CI lint is advisory).
- CO3 bugs left alone: release-build console logging; `WebviewFetcher.jsx:72` null crash
  after the anti-bot notice; `from3to4` falls through; details sheet "undefined/? Chapters".
- Testing: iOS Sim has no on-device translation and no JS console (use an `Alert`).
  `zh-Hant.json` is generated (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only (13.2).
- No GitHub repo yet: creating it, any push or release upload need the user's OK.
- App id, version name (CO3's `V0.1.0-RC1`), repo. Release: the user runs
  `scripts/build-release-apk.sh` (copy `scripts/local.env.example` to `scripts/local.env`).

## Last verified (2026-12-21: `npx jest` 1182 pass; Tandem name, icon, About, credit on emulator)
Metro: `npx react-native start`. Android (env as above): `cd android && ./gradlew
assembleDebug`, `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
Native checks: a temp block in `index.js`, never committed.
