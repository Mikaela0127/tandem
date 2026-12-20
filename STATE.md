# State

## Working on
Public name **Tandem** (not renamed yet). Design: `docs/design/translation.md`
(decisions 13.4, free-first 4.4). Step 1: items 1-4 committed; item 5 next.

## Next step
- Step 1 (design doc 13.1). Done: items 1 serialiser, 2 anchor progress (schema 7),
  3 provider layer (`471cb3d`), 4 on-device translation (ML Kit / Apple, OpenCC `tw`).
- Next: item 5 "Keys and setup" (keychain wrapper, provider configs, setup sheet,
  connection test). High-risk: Gemini T1 review before its commit.
- Before release: native redirect guard for provider requests (design section 12).

## Build environment (this Mac)
- Android SDK, Gradle, AVD `tandem_api36` in `<dev volume>/` (external drive); JDK 17
  `openjdk@17`. iOS DerivedData `<dev volume>/xcode-derived/ao3-reader` (iCloud
  xattrs break codesign even under `*.nosync`). `npm install` replaces the
  `node_modules` symlink: move the folder back into `node_modules.nosync`.

## Known broken / left alone
- Pre-push blockers (design doc 13.3): CO3 CI publishes debug-key-signed APKs on every
  push; CO3 tags, FUNDING.yml, dependabot; rename; hard-coded `/data/data/com.co3`.
- Console logging in release builds (design doc section 2). Saves can run before the
  incognito setting loads (state starts `false`). `WebviewFetcher.jsx:72` null crash
  after the anti-bot notice. `from3to4` switch falls through. First launch after
  clearing app data can crash: `Tried to start task LibraryUpdate while in foreground`.
- Testing: a `.then` made by a debugger eval that runs after its session closes crashes
  Hermes. Drive long native calls from app code (see `research/on-device.md`).

## Needs a human
- Real API keys and free-account sign-ups: only the user tests with them (13.2).
  On-device on a real iPhone (iOS 18+). iOS ships unsigned (no Apple account).

## Last verified (2026-12-20: `npx jest` 824 pass; ML Kit download/translate on emulator-5554)
Metro: `npx react-native start`. Android (env `ANDROID_HOME`, `JAVA_HOME`,
`GRADLE_USER_HOME` as above): `cd android && ./gradlew assembleDebug`, then
`adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
