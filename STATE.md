# State

## Working on
Public name **Tandem** (not renamed yet). Design: `docs/design/translation.md`
(decisions 13.4, free-first 4.4). Step 1 in progress: items 1-3 committed.

## Next step
- Step 1 (design doc 13.1). Done: item 1 serialiser; item 2 anchor progress (schema
  7); item 3 provider layer `main/translation/` (`471cb3d`; `npx jest`: 767 pass,
  `npx tsc -p tsconfig.translation.json` clean, Metro + hermesc bundle OK).
- Next: item 4, on-device translation: native modules for Apple Translation (iOS 18+)
  and ML Kit (Android), OpenCC for zh-Hant, the `onDevice` adapter. Install
  `opencc-js` and `com.google.mlkit:translate` (approved). Emulator exited; restart.
- Before release: native redirect guard for provider requests (design section 12).

## Build environment (this Mac)
- Android SDK, Gradle cache, AVD `tandem_api36`: `<dev volume>/{android-sdk,gradle,avd}`
  (DevTools sparsebundle on the external drive); JDK 17 from Homebrew `openjdk@17`.
- iOS DerivedData: `<dev volume>/xcode-derived/ao3-reader`, outside `~/Documents`
  (iCloud xattrs break codesign even under `*.nosync`, which holds the dependencies).

## Known broken / left alone
- Pre-push blockers (design doc 13.3): CO3 CI publishes debug-key-signed APKs on every
  push; CO3 tags, FUNDING.yml, dependabot; rename; hard-coded `/data/data/com.co3`.
- Console logging in release builds (design doc section 2). Saves can run before the
  incognito setting loads (state starts `false`). `WebviewFetcher.jsx:72` null crash
  after the anti-bot notice. `from3to4` switch falls through.

## Needs a human
- Real API keys and free-account sign-ups: only the user tests with them (13.2).
  ML Kit and `opencc-js` are approved; installed with item 4.
- iOS ships as unsigned builds (no Apple Developer account).

## Last verified (2026-12-20: `npx jest` 767 pass; Android reopened a chapter at its saved place)
Metro: `npx react-native start`. Android (env `ANDROID_HOME`, `JAVA_HOME`,
`GRADLE_USER_HOME` as above): `cd android && ./gradlew assembleDebug`, then
`adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
