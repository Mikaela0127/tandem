# State

## Working on
Public name **Tandem** (not renamed yet). Gate 0 passed 2026-12-19 on both emulators.
Design: `docs/design/translation.md` (decisions 13.4, free-first 4.4; research in
`docs/design/research/`). Step 1 in progress; no translation code yet.

## Next step
- Step 1 (design doc 13.1) started 2026-12-19. Item 1 done: allowlist serialiser
  `main/web/worksScreen/serializeHtml.js` (Gemini T1, 3 rounds, converged), also run on
  downloaded chapters. Tests: `npx jest` (14 pass).
- Next: item 2, anchor progress: add `from6to7` next to `from5to6` in
  `main/storage/Database.js`. Data migration is high-risk: Gemini T1 before commit
  (weekly quota was 15% on 2026-12-19; under 10% means the Claude fallback).
- Approved, not installed yet: ML Kit, `@anthropic-ai/sdk`, `opencc-js`.

## Build environment (this Mac)
- Android SDK, Gradle cache, AVD `tandem_api36`: `<dev volume>/{android-sdk,gradle,avd}`
  (DevTools sparsebundle on the external drive); JDK 17 from Homebrew `openjdk@17`.
- iOS DerivedData: `<dev volume>/xcode-derived/ao3-reader`, outside `~/Documents`
  (iCloud xattrs break codesign even under `*.nosync`, which holds the dependencies).

## Known broken / left alone
- Pre-push blockers (design doc 13.3): CO3 CI publishes debug-key-signed APKs on every
  push; CO3 tags, FUNDING.yml, dependabot; rename; hard-coded `/data/data/com.co3`.
- No working tests; console logging in release builds (design doc section 2).
- `upstream` push is disabled on purpose.

## Needs a human
- Go-ahead to start step 1. Real API keys and free-account sign-ups: only the user
  tests with them (design doc 13.2).
- iOS ships as unsigned builds (no Apple Developer account).

## Last verified (2026-12-19, both apps opened a chapter from AO3)
Metro: `npx react-native start`. Android (env `ANDROID_HOME`, `JAVA_HOME`,
`GRADLE_USER_HOME` as above): `cd android && ./gradlew assembleDebug`, then
`adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
