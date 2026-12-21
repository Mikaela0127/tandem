# State

## Working on
Public name **Tandem**. Design: `docs/design/translation.md` (13.4, 4.4). 0.1.0 = plan
steps 1-3, all done. App id `io.github.mikaela0127.tandem`, version V0.1.0 (`fb88433`).
First push to a new public repo `Mikaela0127/tandem` is in progress (user said push,
no app release yet). Push reviews running: Gemini T2 on high-risk files, T1 on the rest
(prompts and output in the session scratchpad `review/`).

## Next step
- Read the two Gemini results; fix or answer findings (3 rounds max, same conversation).
- The user decides the commit email: 91 commits use their personal address; their
  public repos use `239263172+Mikaela0127@users.noreply.github.com`. Rewrite before the
  first push, set it as this repo's `user.email`, then `gh repo create Mikaela0127/tandem
  --public` and `git push origin main` (never `--tags` or `--follow-tags`).

## Build environment (this Mac)
- SDK, Gradle, AVD `tandem_api36`, iOS DerivedData: `<dev volume>/` (iCloud breaks codesign).

## Known broken / left alone
- Never push CO3's 21 tags. Lint has 56 old CO3 errors (CI lint is advisory).
- `assembleDebug` after the package move failed once in `packageDebug` (disk 99% full,
  8 GB free); rerun pending. Type-check is `npx tsc -p tsconfig.translation.json`.
- CO3 bugs left alone: release-build console logging; `WebviewFetcher.jsx:72` null crash
  after the anti-bot notice; `from3to4` falls through; details sheet "undefined/? Chapters".
- Testing: iOS Sim has no on-device translation and no JS console (use an `Alert`).
  `zh-Hant.json` is generated (`node scripts/make-zh-hant.js`), never edit it by hand.

## Needs a human
- Real API keys, free-account sign-ups, real-iPhone on-device test: the user only (13.2).
- Commit email choice before the push (above); internal docs (`docs/idea/`, this file,
  `CLAUDE.md`) would be public with the full history. No release yet; the user runs
  `scripts/build-release-apk.sh` (copy `scripts/local.env.example` to `scripts/local.env`).

## Last verified (2026-12-21: `npx jest` 1182 pass; Tandem name, icon, About, credit on emulator)
Metro: `npx react-native start`. Android (env as above): `cd android && ./gradlew
assembleDebug`, `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.
iOS: `xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug -sdk
iphonesimulator -derivedDataPath <dev volume>/xcode-derived/ao3-reader build`.
Native checks: a temp block in `index.js`, never committed.
