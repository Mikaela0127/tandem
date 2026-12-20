# On-device translation (no account, no key, nothing leaves the phone)

Researched 2026-12-19 from official vendor documentation, official stores and official
GitHub repos / npm registry metadata. Raw pages are saved under
`(local research scratch, not kept)/` (`apple/`, `apple-fm/`,
`mlkit/`, `google-policy/`, `android/`, `npm/`, `expo/`). Anything marked
**UNVERIFIED** could not be confirmed from an official source.

Project facts that matter here (from the repo, not the web): bare RN 0.85, iOS deployment
target 15.1 (`ios/CO3.xcodeproj/project.pbxproj`), Android `minSdkVersion = 24`
(`android/build.gradle`). `expo-modules-core` is present in `node_modules` only as a
transitive dependency of `@expo/vector-icons`; the Podfile and Gradle files do **not** wire
Expo modules (`use_expo_modules!` is absent), so Expo-module wrappers need extra setup.

---

## 1. Apple Translation framework (iOS / iPadOS / macOS)

### Versions and entry points

| Item | Availability | Source |
|---|---|---|
| Framework, system popover only (`translationPresentation`) | iOS 17.4+ | https://developer.apple.com/documentation/translation |
| `TranslationSession` via SwiftUI `.translationTask(...)` | iOS 18.0+ | https://developer.apple.com/documentation/translation/translationsession |
| `LanguageAvailability` (`supportedLanguages`, `status(from:to:)`) | iOS 18.0+ | https://developer.apple.com/documentation/translation/languageavailability |
| `TranslationSession(installedSource:target:)` — no view, no UI | **iOS 26.0+** | https://developer.apple.com/documentation/translation/translationsession/init(installedsource:target:) |
| `isReady`, `canRequestDownloads`, `TranslationError.notInstalled` | iOS 26.0+ | https://developer.apple.com/documentation/translation/translationsession/isready , .../canrequestdownloads , https://developer.apple.com/documentation/translation/translationerror/notinstalled |
| `TranslationSession.Strategy` (`lowLatency` / `highFidelity`) and `init(installedSource:target:preferredStrategy:)` | iOS 26.4+ | https://developer.apple.com/documentation/translation/translationsession/strategy |

### Can an app call it programmatically without UI?

- **iOS 18 – 25.x:** only through a SwiftUI `.translationTask` modifier. Apple's WWDC24
  session says each `TranslationSession` "is tied to the view it was anchored to, so it
  won't work if the underlying view disappears", and must not be stored outside that
  view's lifetime (https://developer.apple.com/videos/play/wwdc2024/10117/). Once the
  languages are installed and the source language is given, the batch call "returns
  results without showing any UI" (https://developer.apple.com/documentation/translation/translationsession/translate(batch:)).
  So from React Native you host an invisible SwiftUI view. The `expo-translate-text`
  wrapper does exactly this: a `UIHostingController` added as a child of the root view
  controller with a 1x1 frame and `isHidden = true` (its `ios/ExpoTranslateTextModule.swift`,
  lines ~290-335, https://github.com/TomAtterton/expo-translate-text).
- **iOS 26+:** `TranslationSession(installedSource:target:)` works "for contexts where
  there's no UI" and needs no `.translationTask()`, but it **cannot request downloads**:
  it throws `notInstalled` if the pair is not already on the device
  (https://developer.apple.com/documentation/translation/translationsession ,
  .../canrequestdownloads). A source language is mandatory for this initializer.
- Recommended shape for us: use the view-anchored session once to call
  `prepareTranslation()` (shows Apple's own download-permission sheet), then translate
  paragraphs with `installedSource` on iOS 26+ or the hidden-view session on iOS 18-25.
- Background execution (app not in foreground): **UNVERIFIED** — not documented either way.

### Languages (English → Chinese)

- The API supports "the same languages supported in the Translate app"
  (WWDC24 10117). The Translate app's App Store listing (iOS 27 era) lists
  **"Chinese (Mandarin, Simplified)" and "Chinese (Mandarin, Traditional)"** as separate
  languages, translatable "between any combination" — so en→zh-Hans and en→zh-Hant are
  both supported (https://apps.apple.com/us/app/translate/id1514844618). It also notes
  "Not all languages may be available in previous operating systems."
- Exact `Locale.Language` identifiers Apple uses for the two scripts: **UNVERIFIED** from
  Apple docs. The `expo-translate-text` README (third party) says iOS lists regional
  variants such as `zh-TW` in `supportedLanguages`. Query `LanguageAvailability().supportedLanguages`
  at runtime rather than hard-coding.
- Hong Kong: Apple's App Store listing names no separate HK written variant; Cantonese
  support for translation: **UNVERIFIED** (only Wikipedia claims it; not used).
- Same-language pairs (e.g. en-GB→en-US) are always unsupported
  (https://developer.apple.com/documentation/translation/languageavailability/status(from:to:)).

### Model download behaviour

- Models are downloaded on demand, are **shared system-wide** with all apps and the
  Translate app, and downloads continue in the background if the user dismisses the
  sheet or leaves the app (WWDC24 10117).
- The framework, not the app, asks the user for permission to download; a progress sheet
  appears; "Calls ... can take several minutes while languages download"
  (https://developer.apple.com/documentation/translation/translationsession/translate(batch:)).
- `lowLatency`: traditional models; "requires downloading languages before use", then
  available to all apps; default for devices without Apple Intelligence and for apps built
  with SDKs before iOS 26.4
  (https://developer.apple.com/documentation/translation/translationsession/strategy/lowlatency).
- `highFidelity`: "more fluent translations using Apple Intelligence"; models are already
  present when Apple Intelligence is on; "supports additional languages, but may take
  longer"; falls back to `lowLatency` on devices without Apple Intelligence
  (https://developer.apple.com/documentation/translation/translationsession/strategy/highfidelity).
- Users manage downloaded languages in Settings > Apps > Translate > Downloaded Languages
  (https://developer.apple.com/documentation/translation/translating-text-within-your-app).
- Model size per language: **UNVERIFIED** (not documented).

### Limits

- No documented rate limit, quota, character cap or cost. **UNVERIFIED** whether a hidden
  per-call length cap exists; paragraph-by-paragraph batches are the documented pattern.
- Does **not** work in the iOS Simulator; physical device only
  (WWDC24 10117; https://developer.apple.com/documentation/translation/translating-text-within-your-app).
- The wrapper `expo-translate-text` reports Apple rejects a whole batch if one item is
  already in the target language, and that concurrent calls are unsupported in its design
  (third-party README, not Apple).

### Privacy / data use

- "All translations using the `TranslationSession` class are processed on the user's
  device. Apple may collect API usage and performance metrics including the app bundle ID
  and the original and translated language, but this data does not include the original or
  translated content." (https://developer.apple.com/documentation/translation/translationsession)
- No account, no key, no sign-up for readers or for us.

### Regions

- The Apple Translate app is listed in the China mainland, Hong Kong and Taiwan App
  Stores (https://apps.apple.com/cn/app/id1514844618 , /hk/ , /tw/ — HTTP 200 with the
  localized title). Whether the Translation *framework* or its model downloads are
  restricted in mainland China: **UNVERIFIED** (no Apple statement either way; test on a
  China-region device).
- `highFidelity` needs Apple Intelligence. In mainland China Apple Intelligence is
  available from iOS 27.3 in English and Simplified Chinese, on devices purchased in China
  or with device location and Apple Account region in China, and "uses third-party
  on-device safety mechanisms ... to comply with local laws and regulations"
  (https://support.apple.com/en-us/127035). Whether those mechanisms filter Translation
  framework output: **UNVERIFIED**.

### Content moderation (explicit fiction)

- Apple documents no content filter for the Translation framework. **UNVERIFIED** whether
  `lowLatency` or `highFidelity` refuse, soften or drop explicit text. Must be tested with
  real explicit AO3 paragraphs before recommending it as default for explicit works.
- Contrast: Apple's Foundation Models framework (generic LLM) explicitly has guardrails
  that "aim to block ... adult materials" (see section 5). Whether `highFidelity`
  translation shares those guardrails is undocumented.

---

## 2. Google ML Kit on-device Translation (Android and iOS)

### Basics

- Free; runs on device; "Powered by the same models used by the Google Translate app's
  offline mode"; 50+ languages
  (https://developers.google.com/ml-kit/language/translation).
- Android: `com.google.mlkit:translate:17.0.3`, API level 23+
  (https://developers.google.com/ml-kit/language/translation/android). Last Android
  artifact update 08/07/2024 per release notes
  (https://developers.google.com/ml-kit/release-notes).
- iOS: `pod 'GoogleMLKit/Translate', '8.0.0'`, 64-bit only
  (https://developers.google.com/ml-kit/language/translation/ios). `MLKitTranslate 8.0.0`
  released 06/27/2025; ML Kit iOS minimum raised to iOS 15.5 / Xcode 16 in earlier
  releases (release notes, same URL). Our iOS target is 15.1, so adding ML Kit on iOS
  would require raising it.
- All ML Kit APIs require Android API 23+ (https://developers.google.com/ml-kit/guides);
  our minSdk 24 is fine.

### Chinese support — the big gap

- The supported-language table lists exactly one Chinese entry: **`zh` / "Chinese"**. No
  `zh-TW`, `zh-Hant` or Traditional entry
  (https://developers.google.com/ml-kit/language/translation/translation-language-support).
- Which script `zh` outputs: **UNVERIFIED** (Google does not say). Expected to be
  Simplified, but must be tested. For zh-Hant readers we would need a Simplified→Traditional
  conversion step, e.g. OpenCC (Apache-2.0, https://github.com/BYVoid/OpenCC) or its JS
  port `opencc-js` 1.4.2 (MIT AND Apache-2.0, npm, 2026-08-22). Script conversion is not
  the same as Taiwan/HK vocabulary localisation; OpenCC has phrase-level `s2twp`/`s2hk`
  profiles (repo README; quality not evaluated here).
- Models are trained to and from English; non-English pairs pivot through English
  (https://developers.google.com/ml-kit/language/translation). en→zh is a direct pair.

### Quality notes Google states

- "On-device translation is intended for casual and simple translations ... If you require
  higher fidelity, try the Cloud Translation API."
- "the translations provided might not be appropriate for all contexts or audiences ...
  allows us to disable inappropriate translations" — i.e. Google may disable specific
  outputs via model updates (https://developers.google.com/ml-kit/language/translation).
  No documented explicit-content filter otherwise; **UNVERIFIED** in practice.

### Model size and download

- "Language models are around 30MB"; download on Wi-Fi unless the user says otherwise;
  delete unneeded models; `RemoteModelManager` to list/download/delete
  (https://developers.google.com/ml-kit/language/translation/android). iOS uses
  `ModelDownloadConditions(allowsCellularAccess:, allowsBackgroundDownloading:)`
  (iOS guide).
- Models are per-app (not shared like Apple's): **UNVERIFIED** but implied by the
  per-app `RemoteModelManager`.
- Models download from Google servers. Whether this works from **mainland China**
  (Google services blocked): **UNVERIFIED** — no Google statement. High risk: assume it
  fails without a VPN until tested. Hong Kong / Taiwan: no restriction found.

### Usage limits and terms

- No usage quota or rate limit is documented for on-device Translation.
- Usage guidelines: apps "must comply with the Google Cloud Translation API attribution
  requirements" (layout, Google attribution, branding); may only be used in apps for
  smartphones, tablets, laptops and desktops — not embedded devices
  (https://developers.google.com/ml-kit/language/translation/translation-terms).
- ML Kit Terms (last modified 2025-05-14): subject to the Google APIs Terms of Service;
  no reverse engineering of models; "processing of the input data ... fully happens
  on-device, and ML Kit does not send that data and the resultant outputs to Google
  servers"; but ML Kit "may contact Google servers ... to receive ... updated models" and
  "send metrics about the performance and utilization of the APIs" to Google; the app
  developer must inform users (https://developers.google.com/ml-kit/terms).
- Play Data safety: ML Kit collects device info, app package/version, per-installation
  identifiers, performance metrics, API configuration and input/output **sizes** (not
  content), HTTPS, not shared with third parties
  (https://developers.google.com/ml-kit/android-data-disclosure). We would have to
  declare this in the Play Data safety form and App Store privacy label, and in our
  privacy text ("translations stay on the device" remains true; metrics do leave).

---

## 3. React Native wrappers (npm registry + GitHub, checked 2026-12-19)

| Package | Platforms / engine | Licence | Latest (date) | Arch | Maintenance notes |
|---|---|---|---|---|---|
| `expo-translate-text` (TomAtterton) | iOS Apple Translation (task iOS 18+, sheet 17.4+, strategy 26.4+); Android ML Kit | MIT | 0.5.1 (2026-12-18) | Expo module (works under new arch); peer `expo >=51`, RN >=0.74 | 42 stars, 0 open issues, pushed 2026-12-18. Hidden 1x1 `UIHostingController`. Supports batch input, `prepareTranslation`, `supportedLanguages`, availability, strategy. One translation at a time. |
| `@bsky.app/expo-translate-text` (Bluesky fork) | same, older API | MIT | 0.2.9 (2026-03-06) | Expo module | 13 open issues, pushed 2026-08-05; no prepare/availability API. |
| `@hzblj/expo-translation` | iOS Apple Translation (optional ML Kit for missing languages); Android ML Kit; hooks, cache, language ID | MIT | 0.1.4 (2026-10-27) | Expo module, peer `expo >=57` | 0 stars, 1 open issue; very new, single author. |
| `@react-native-ml-kit/translate-text` | ML Kit only (iOS + Android) | MIT | 0.5.0 (2025-09-01) | Old-arch bridge module (Java/ObjC; runs on new arch only via interop) | Monorepo `a7med-mahmoud/react-native-ml-kit` 588 stars, 26 open issues; README: "Don't use this in production" (alpha). |
| `fast-mlkit-translate-text` | ML Kit only | MIT | 1.0.3 (2025-11-30) | TurboModule (`codegenConfig` present) | 40 stars, 1 open issue; iOS 13+, RN 0.71+. |
| `@nitro-mlkit/translation` | ML Kit only | MIT | 0.1.0-beta.0 (2026-07-18) | Nitro modules | README: translation "compiles, unvalidated" on iOS. |
| `react-native-mlkit-translate`, `react-native-mlkit-translate-text` | ML Kit | MIT | 2021 / 2023 | old arch | abandoned. |

Sources: https://registry.npmjs.org/<package> and the GitHub repos linked from each
package's `repository` field; raw JSON/READMEs in `raw/npm/`.

Using an Expo-module wrapper in this bare app needs `npx install-expo-modules@latest`
(or the manual steps) to add Expo autolinking to the Podfile and Gradle
(https://docs.expo.dev/bare/installing-expo-modules/). That is a sizeable native-build
change for one feature.

### Writing our own module instead

Estimated scope (my estimate, not vendor-stated):

- **iOS (Swift, TurboModule or a plain bridge module with interop):** ~200-300 lines.
  `getStatus(src, tgt)` → `LanguageAvailability().status`; `prepare(src, tgt)` → a
  hidden `UIHostingController` with `.translationTask` calling `prepareTranslation()`
  (this is the only step that shows Apple UI); `translateBatch(src, tgt, [paragraphs])` →
  on iOS 26+ `TranslationSession(installedSource:target:)` + `translations(from:)`, on
  iOS 18-25 the hidden-view session. Gate with `if #available(iOS 18, *)`; app target
  stays 15.1 and the feature is hidden below iOS 18. Test on a physical device only.
- **Android (Kotlin):** ~150 lines around `Translation.getClient`, `downloadModelIfNeeded`
  (Wi-Fi by default), `translate`, `RemoteModelManager`, and `close()` on teardown. Add
  OpenCC (native or `opencc-js` in JS) for zh-Hant.
- Plus: attribution UI for ML Kit, Data safety / privacy-label updates, and an "on-device
  (free, offline, lower quality)" label in provider settings.

---

## 4. Android system translation (`android.view.translation.TranslationManager`)

- Public API since API level 31: `createOnDeviceTranslator(...)`,
  `getOnDeviceTranslationCapabilities(...)`, `getOnDeviceTranslationSettingsActivityIntent()`
  (https://developer.android.com/reference/android/view/translation/TranslationManager).
- It "bridge[s] client calls to the server translation service" — i.e. it depends on an
  OEM-provided system translation service being installed. Which devices/OEMs ship one,
  which languages (incl. zh-Hant) and whether third-party apps get usable capabilities:
  **UNVERIFIED**. Not a reliable default; at most an optional probe.

## 5. Other on-device options (officially documented for mobile)

### Apple Foundation Models (on-device LLM)

- iOS 26+, needs an Apple Intelligence device and region
  (https://developer.apple.com/documentation/foundationmodels ,
  https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel).
- Guardrails "aim to block harmful or sensitive content, such as self-harm, violence, and
  adult materials"
  (https://developer.apple.com/documentation/foundationmodels/improving-the-safety-of-generative-model-output).
  `permissiveContentTransformations` stops `guardrailViolation` errors for String output,
  "However, the model may still sometimes refuse ... in which case it generates a String
  refusal message"
  (https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel/guardrails/permissivecontenttransformations).
  Refusals arrive as normal text that cannot reliably be detected programmatically —
  unsuitable for explicit fiction.
- iOS 27 adds "Running a Core AI model in a Foundation Models session" for exported open
  models (listed on the Foundation Models index page; not researched further).

### ML Kit GenAI Prompt API (Gemini Nano via AICore, Android only)

- `com.google.mlkit:genai-prompt` 1.0.0 GA (release notes 2026-12-08). Limited device list
  (Pixel 9+, selected Honor, Samsung, Xiaomi, vivo etc.), ~4,000-token context, per-app
  inference quota (`PER_APP_BATTERY_USE_QUOTA_EXCEEDED`), foreground only
  (`BACKGROUND_USE_BLOCKED`), unlocked bootloaders unsupported
  (https://developers.google.com/ml-kit/genai ,
  https://developers.google.com/ml-kit/genai/prompt/android/get-started).
- Terms: "The Services include safety features to block harmful content"; bound by the
  Generative AI Prohibited Use Policy (https://developers.google.com/ml-kit/genai-terms),
  which bars generating "Sexually explicit content -- for example, content created for the
  purpose of pornography or sexual gratification", with possible exceptions for artistic
  considerations (https://policies.google.com/terms/generative-ai/use-policy).
  Unsuitable as a default for explicit works and too device-limited.

---

## Summary for the default-provider decision

1. **iOS 18+: Apple Translation framework** is the strongest free default: no account, no
   key, no quota, on-device, both zh-Hans and zh-Hant, shared models, Apple's own
   download-consent UI. Open questions to test on a device: explicit-content behaviour,
   mainland-China availability, quality on long literary paragraphs, hidden-view session
   robustness in RN.
2. **Android: ML Kit Translation** is the only broadly available free on-device engine,
   but: Simplified-only `zh` (needs OpenCC for Traditional), "casual" quality per Google,
   model download from Google servers (likely broken in mainland China, unverified),
   attribution requirement, and usage metrics sent to Google that must be disclosed.
3. **Not suitable as default:** Apple Foundation Models and Gemini Nano Prompt API
   (guardrails / policy against sexual content, device limits); Android `TranslationManager`
   (OEM-dependent, unverified).
4. **Wrapper:** `expo-translate-text` is the most complete and active, but needs Expo
   modules wired into this bare app. A small in-house native module (~400-450 lines across
   both platforms) avoids that dependency and fits the project's existing native setup.

---

## Measured on the Android emulator (2026-12-20, step 1 item 4)

Emulator `sdk_gphone64_arm64`, Android 16 (API 36), `com.google.mlkit:translate:17.0.3`.

- ML Kit's `zh` output is **Simplified** ("她没有回头看…"), resolving the UNVERIFIED item in
  section 2. zh-Hant therefore goes through OpenCC (`cn -> tw`, checked running inside the
  app's Hermes runtime). Not `twp`: its phrase table is for computing terms and turns
  文件 / 窗口 / 程序 into 檔案 / 視窗 / 程式 (design doc 4.4).
- `translate()` on a missing model fails (the module rejects `E_NOT_INSTALLED` first).
  The EN-ZH download (`en_zh.zip`) goes through the system DownloadManager and took
  3-35 seconds on the emulator's network.
- `downloadModelIfNeeded` with `requireWifi()` on mobile data waits instead of failing, so
  the module checks for an unmetered network itself and rejects at once.
- A line break inside one text comes back as a space ("Line one.\nLine two." ->
  "第一线。 第2行。"), so the adapter sends each line separately.
- Four short paragraphs translated in about 160 ms after the model was loaded.
- Quality on simple literary sentences is literal ("as the train pulled away" ->
  "因为火车从车站拉开"), in line with Google's "casual" description.
- Network loss during the download (emulator, no debugger attached, repeated): with Wi-Fi
  required, DownloadManager reports `QUEUED_FOR_WIFI` and resumes by itself when Wi-Fi
  returns; with mobile data allowed it reports `WAITING_FOR_NETWORK` and carries on over
  mobile data. ML Kit's Task stays pending meanwhile, hence the module's network watch.
  Force-stopping the app mid-download does not break a later download.
- Once, after the app crashed mid-download during debugger-driven tests, every later
  `download` failed with `MlKitException` 13 (INTERNAL) until the app's data was cleared;
  a leftover `no_backup/com.google.mlkit.translate.models/en_zh` folder remained. Not
  reproduced by a plain force-stop. If readers report a download that always fails, this
  is the first suspect.
- Testing caveat: functions created by a Chrome DevTools Protocol `Runtime.evaluate` and
  run after that debugger session has closed (a `.then` on a promise that settles later)
  crashed Hermes with SIGSEGV on the JS thread in this debug build. Without a debugger the
  same sequences ran cleanly, so drive long-running native calls from app code, or keep
  the debugger session open until they settle.
