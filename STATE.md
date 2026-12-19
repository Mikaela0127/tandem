# State

## Working on
Public name: **Tandem** (decided 2026-12-19; nothing renamed yet). Gate 0 passed on
2026-12-19: CO3 builds and runs on the Android emulator and the iOS simulator (search,
work page, chapter reader). Translation design in `docs/design/translation.md` is
complete, with the user's decisions (13.4) and the free-first default (4.4); research
in `docs/design/research/`. No translation code yet.

## Next step
- User answered the open questions on 2026-12-19; decisions are in design doc 13.4,
  free-first default in 4.4. ML Kit (`com.google.mlkit:translate`) approved for Android
  on-device translation; not added to the build yet.
- Then step 1 in the order of section 13.1, starting with the escaping serialiser in
  `main/web/worksScreen/fetchChapter.js` (`getElementHtml`).

## Build environment (this Mac)
- Android SDK, Gradle cache, AVD `tandem_api36`: `<dev volume>/{android-sdk,gradle,avd}`
  (DevTools sparsebundle on the external drive); JDK 17 from Homebrew `openjdk@17`.
- iOS DerivedData must stay outside `~/Documents` (iCloud xattrs break codesign even
  under `*.nosync`): `<dev volume>/xcode-derived/ao3-reader`.
- `node_modules`, `ios/Pods`, Android build dirs: plain-name symlinks to `*.nosync`.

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
