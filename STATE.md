# State

## Working on
Public name **Tandem** (not renamed yet). Design: `docs/design/translation.md`
(decisions 13.4, 4.4). 0.1.0 = full plan steps 1-3 (decision 7); parked ideas 13.5.
Step 1 (13.1): items 1-7 committed locally (item 7: reader bridge, design 8.6).

## Next step
- Next: item 8 "Estimate and usage" (design 10, 9): new `main/translation/estimate.ts`,
  cost in `main/screens/translation/useChapterTranslation.jsx`, usage + storage screens.
- Before release: native redirect guard for provider requests (design section 12).

## Build environment (this Mac)
- Android SDK, Gradle, AVD `tandem_api36` in `<dev volume>/` (external drive); JDK 17.
  iOS DerivedData `<dev volume>/xcode-derived/ao3-reader` (iCloud xattrs break
  codesign). `npm install` replaces the `node_modules` symlink: move it back to `.nosync`.

## Known broken / left alone
- Pre-push blockers (design doc 13.3): CO3 CI publishes debug-key-signed APKs on every
  push; CO3 tags, FUNDING.yml, dependabot; rename; hard-coded `/data/data/com.co3`.
- Console logging in release builds (design doc section 2). Saves can run before the
  incognito setting loads (state starts `false`). `WebviewFetcher.jsx:72` null crash
  after the anti-bot notice. `from3to4` switch falls through. First launch after
  clearing app data can crash: `Tried to start task LibraryUpdate while in foreground`.
- Testing: a `.then` from a debugger eval that outlives its session crashes Hermes;
  drive native calls from app code. iOS Sim has no on-device translation; JS console
  output is not in its log. Reader WebView: `adb forward` its devtools socket.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only (13.2).
- No GitHub repo yet: creating it and any push need the user's OK, 13.3 cleared first.

## Last verified (2026-12-21: `npx jest` 912 pass; reader translation on emulator-5554 + iOS Sim)
Metro: `npx react-native start`. Android (`ANDROID_HOME`, `JAVA_HOME`, `GRADLE_USER_HOME`
as above): `cd android && ./gradlew assembleDebug`, then
`adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
Native checks: temporary block appended to `index.js` (never committed); read output via
`adb logcat` / `xcrun simctl spawn booted log show --predicate 'process == "CO3"'`.
