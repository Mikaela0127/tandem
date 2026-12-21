# State

## Working on
Public name **Tandem** (not renamed yet). Design: `docs/design/translation.md`
(decisions 13.4, 4.4). 0.1.0 = full plan steps 1-3 (decision 7); parked ideas 13.5.
Step 1 (13.1) done. Step 2 (13.6): item 1 (design gaps: 6.5, 11, 11.1) committed.

## Next step
- Next: user decides D1-D4 (13.6, "Decisions for step 2"); then step 2 item 2, AO3
  pacing in `main/web/requestManager.js` (`getUrl`). Items 8-9 on iOS Sim.
- Before release: native redirect guard for provider requests (design section 12).

## Build environment (this Mac)
- Android SDK, Gradle, AVD `tandem_api36`, iOS DerivedData in `<dev volume>/` (external drive;
  iCloud xattrs break codesign). `npm install` replaces the `node_modules` symlink.

## Known broken / left alone
- Pre-push blockers (design doc 13.3): CO3 CI publishes debug-key-signed APKs on every
  push; CO3 tags, FUNDING.yml, onboarding "Buy me a coffee" link, dependabot; rename;
  hard-coded `/data/data/com.co3`.
- CO3: console logging in release builds (design 2); saves before the incognito setting
  loads; `WebviewFetcher.jsx:72` null crash after the anti-bot notice; `from3to4` falls
  through; first launch after clearing data: `Tried to start task LibraryUpdate ...`.
- Testing: a debugger-eval `.then` that outlives its session crashes Hermes. iOS Sim:
  no on-device translation, no JS console. Device locale detection: unit tests only. Language JSON needs a full app restart;
  `zh-Hant.json` is generated (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only (13.2).
- Decisions D1-D4 in 13.6 (glossary DB, background jobs, segmenting, tag default).
- No GitHub repo yet: creating it and any push need the user's OK, 13.3 cleared first.

## Last verified (2026-12-21: `npx jest` 975 pass; items 8-9 on emulator-5554; 7 on iOS Sim)
Metro: `npx react-native start`. Android (`ANDROID_HOME`, `JAVA_HOME`, `GRADLE_USER_HOME`
as above): `cd android && ./gradlew assembleDebug`, then
`adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
Native checks: temp block in `index.js` (never committed); `adb logcat` / `simctl log show`.
