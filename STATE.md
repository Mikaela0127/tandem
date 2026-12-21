# State

## Working on
Public name **Tandem** (not renamed yet). Design: `docs/design/translation.md`
(decisions 13.4, free-first 4.4). 0.1.0 = full plan steps 1-3 (decision 7). Parked
ideas: design doc 13.5. Step 1: items 1-5 committed; item 6 next.

## Next step
- Step 1 (design doc 13.1): items 1-5 committed (last `509f3fa`, keys and setup).
- Next: item 6 "Cache" (design doc section 9): `translations.db`, lookup, write,
  usage rows; new file `main/translation/cache.ts`. Not high-risk.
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
- No GitHub repo yet: creating it and any push need the user's OK, 13.3 cleared first.

## Last verified (2026-12-20: `npx jest` 864 pass; item 5 flows on emulator-5554 + iOS Sim)
Metro: `npx react-native start`. Android (env `ANDROID_HOME`, `JAVA_HOME`,
`GRADLE_USER_HOME` as above): `cd android && ./gradlew assembleDebug`, then
`adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
