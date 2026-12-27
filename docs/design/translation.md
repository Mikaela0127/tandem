# Translation design (plan step 1, with room for step 2)

Status: step 1 implemented (13.1, 2026-12-21; "As built" notes in each section). Step 2
is planned in 13.6.

Plan step 1 is "provider layer, key settings, translate one chapter, bilingual view,
cache"; step 2 adds the glossary, whole-work translation, the cost estimate and AO3 tag
translation (`docs/idea/IDEA.md`, "Plan"). This document designs step 1 in full and the
step 2 parts far enough that step 1 does not paint them into a corner. Each section ends
with what ships in step 1.

Vendor endpoints and prices were read from official documentation on 2026-12-19
(sources in section 14). They change often: each adapter re-checks them when it is
implemented, and the app shows the date next to every price.

---

## 1. Principles

1. **On the device, between the reader and the provider they chose.** Translation on
   the phone itself sends nothing. With a provider, the app sends paragraph text, the
   work's title, fandom, characters and relationships, and matching glossary terms to
   that one provider, using the reader's key, and nothing anywhere else. The project
   runs no server and collects nothing.
2. **Translations are private.** They live in the app's database, are never uploaded,
   shared or exported, and are not offered as EPUB or copyable chapters. The reader
   can copy one paragraph for their own use (long-press), as with the original.
   AO3's fan community is widely hostile to AI; the app's stance, stated in its README
   and on the first translation screen, is "a personal reading aid, kept on your phone,
   never published or used for training".
3. **Faithful, not rewritten.** Prompts ask for a faithful translation that keeps tone,
   profanity and explicit content, and never summarises, softens or adds.
4. **Free first; pay only once, and see the price first.** Setup recommends free
   options before paid ones (4.4). Every translated paragraph is cached; long
   jobs show an estimate before they start; usage reported by the provider is shown
   after.
5. **Borrow, do not reinvent.** The bilingual DOM approach follows browser translators
   (Immersive Translate, kiss-translator, Read Frog, ao3-chinese). GPL-3.0 code from
   kiss-translator, Read Frog and ao3-chinese may be copied with attribution in the
   file header; Immersive Translate is proprietary, so only its ideas are used.

---

## 2. Where it plugs into CO3

Read from the code at `86c10d2` (CO3 V0.1.0-RC1); file references are to that tree.
CO3 is plain JavaScript (102 files in `main/`, 28,500 lines) on React Native 0.85 with
the new architecture and Hermes. `typescript` and a `tsconfig.json` are already in the
dev dependencies, so the new `main/translation/` module is written in TypeScript
without adding packages.

**How a chapter reaches the screen.**

- `fetchChapter(workId, chapterId, noWebview)` (`main/web/worksScreen/fetchChapter.js`)
  downloads the chapter page with `ky`, falling back to a hidden WebView when
  Cloudflare challenges (`main/web/requestManager.js`), parses it with
  `react-native-html-parser`, and re-serialises the whole `#workskin` (preface,
  summary, notes, body, end notes) plus the work-skin CSS by hand
  (`getElementHtml`). Downloaded chapters are read from
  `Documents/CO3/downloads/<workId>/<chapterId>.html|.css` instead.
- `createCompleteHtml` wraps it in a full document: theme colours, font, a
  `<base href="https://archiveofourown.org">`, and CSS that hides `.landmark`, `.title`
  and `.byline`.
- `ChapterReader` (`main/screens/chapterReader.jsx`) runs CO3's word-replacement rules
  over the HTML string and shows it in one `react-native-webview` WebView. Its
  `injectedJavaScript` posts `scroll`, `tap`, `pull` and `log` messages to React
  Native; React Native sends `scrollTo` and `scrollToProgress` back through
  `injectJavaScript`. That two-way bridge is where translation plugs in.
- `react-native-render-html` is used only for comments, summaries and cards, not for
  chapters.

**Where translation attaches.**

| Need | Attach to | Note |
|---|---|---|
| Segment the chapter, show translations | the injected bridge script (`bridge/readerBridge.js`, appended to `injectedJavaScript`) | Tag only the visible `.userstuff` blocks; skip the hidden `.landmark`, `.title`, `.byline` (they would cost money and never show). |
| Work context for the prompt | `fetchWorkFromWorkID` (`main/web/worksScreen/fetchWork.js`) | It merges fandoms, relationships, characters and freeform tags into one list. A typed extractor (split at `fetchWork.js:98-103`) is a small, separate change. |
| Translation queue | a module-level service above `ChapterReader` | `ChapterReader` and its WebView unmount on every chapter change; a batch injected after unmount is dropped (`chapterReader.jsx:252`). The queue must outlive it and be cancellable per chapter. |
| Keys | `react-native-keychain`, as `main/storage/Credentials.js` does for AO3 credentials | That file sets no `accessible` option; translation keys set one (section 12). |
| Settings | `main/storage/jsonSettings.js` (`DEFAULT_SETTINGS` merged over the AsyncStorage key `Settings`) | Do not add columns to the SQLite `settings` row: `SettingsDAO` writes it with `INSERT OR REPLACE` and a fixed column list. |
| Cache | a new SQLite file `translations.db` (section 9) | `library.db` is copied whole into backup zips in the public Download folder (`main/storage/Backups.js`), which would publish translations. |
| Glossaries (step 2) | `library.db`, migration `from6to7` in `main/storage/DatabaseManager.js` | User data worth backing up. Every migration step must be idempotent: migrations are not transactional. |
| UI strings | `languages/*.json` via i18next | `zh-Hans.json` (was CO3's `zh-CN.json`, missing keys filled) and `zh-Hant.json`, built from it by `scripts/make-zh-hant.js` (OpenCC Taiwan phrases, 「」 quotes, a list of Taiwan terms). Item 9, see 13.1. `ja.json` and `ko.json` carry every key of `zh-Hans.json` (tests check keys and placeholders). |

**Existing problems that translation depends on.** These are fixed first, in their own
commits, because translation builds on them:

1. *Unescaped serialisation.* `getElementHtml` writes text and attribute values back
   without escaping, and closes void elements (`<br></br>`, which browsers read as two
   line breaks). If the parser decodes entities, an author's literal `&lt;script&gt;`
   becomes live markup in a WebView with JavaScript on and `originWhitelist: ['*']`.
   Once that WebView can trigger paid API calls, this matters more. Fix: escape text
   and attributes (the `entities` package is already a dependency), emit void elements
   without a closing tag.
2. *Progress is a scroll fraction* (`scrollY / (scrollHeight - innerHeight)`, saved
   when it moves by more than 1%; the chapter counts as read at 0.98 in
   `workScreen.jsx:68`, 0.97 for "continue reading", 0.95 in `Stats.js`). Inserting
   translations changes the height, so the saved fraction drifts. Section 8 keeps the
   `progress` column but computes it from a paragraph anchor.
3. *Scroll restore races page load* (`chapterReader.jsx:190-193, 407-410`), and any
   change to the WebView's `source` reloads the page. Translations are therefore pushed
   with `injectJavaScript`, never by rebuilding `source.html`, and translation state is
   kept out of every WebView prop.
4. *Word replacement runs on the raw HTML string*, tags and CSS included. Translation
   hashes and sends the text after replacement (so a rule like "Y/N" to a name reaches
   the model), and its own markup is added afterwards, out of the replacer's reach.
   Fixed in `main/reader/wordRules.js`: rules change only text inside `<body>`. They
   see decoded text (`&`, `<`, `>`), their output is escaped, and they never match
   tags, attributes, the head or styles. Literal rules insert `$` sequences as
   written; regex rules keep `$1`.

**Not touched by step 1**: AO3 fetching, login, downloads, the Android background
updater. Fetching more chapters for whole-work translation (step 2) must add pacing:
CO3 has no handling for AO3's 429 or "Retry later" page.

**Maintenance outlook.** Workable. The translation seams above are clean. The risks are
elsewhere: no working tests (the only test imports a missing `../App`), no lint in CI,
2,000-line screens, a large shared `AppContext`, 9 native modules on React Native's
legacy interop layer, a deprecated `react-native-vector-icons` v10 and cookie module,
an abandoned HTML parser (`react-native-html-parser` 0.1.0; `htmlparser2` is installed
but unused). CO3's own unreleased `V0.1.0-RC2` branch moves to React Native 0.86 and a
different SQLite library and rewrites `chapterReader.jsx`, `workScreen.jsx`,
`DatabaseManager.js` and `requestManager.js`, exactly the files translation touches.
Translation does not wait for RC2 (decision 1 in section 13.4).

---

## 3. Architecture

```
main/translation/
  presets/providers.json     provider presets (section 4)
  providers/
    types.ts                 shared types and the TranslationError union (section 5)
    http.ts                  base URL checks, error mapping, Retry-After, key redaction
    presets.ts               loads and validates presets/providers.json
    openaiCompatible.ts      one adapter for every OpenAI-compatible vendor
    anthropic.ts             Claude, native Messages API (official SDK)
    deepl.ts, microsoft.ts, niutrans.ts, mtText.ts   machine translation
    onDevice.ts              "On this phone": Apple Translation / ML Kit via a native module
    onDeviceNative.ts        the only file importing react-native (NativeModules.OnDeviceTranslation)
    registry.ts              preset + user config -> adapter instance
  opencc.ts                  Simplified -> Traditional (opencc-js, cn -> tw), loaded on first use
  segment.ts                 chapter DOM -> segments, inline tags <-> placeholders
  batch.ts                   segments -> batches; batch reply -> translations
  scheduler.ts               per-provider queue: concurrency, token bucket, retries
  prompt.ts                  system and user messages, PROMPT_VERSION
  cache.ts                   SQLite translation cache and usage rows (section 9)
  cacheDb.ts                 opens translations.db (the only cache file importing native code)
  estimate.ts                token and cost estimates (section 10)
  glossary/                  store, matcher, ao3-chinese importer (section 11)
  keys.ts                    react-native-keychain wrapper (section 12)
  configStore.ts             saved provider configurations, active one, target (section 12)
  setup.ts                   setup logic without React: sections, defaults, test, advice
  appDeps.ts                 fetch, native module and key reader for the adapters
  runtime.ts                 active configuration -> adapter and scheduler
  readerSession.ts           one chapter: cache, queue, batches, retries (section 8.6)
  readerPrefs.ts             mode, style, works with translation on
main/reader/translationScript.js   script injected into the reader WebView (section 8)
main/screens/translation/    settings, provider setup, glossary screens, reader hook
```

Flow for one chapter:

1. The reader WebView loads the chapter as today. The injected bridge script walks
   the chapter body, gives each block a `data-seg` index, and posts the segment list
   (index, plain text with inline placeholders, text hash) to React Native.
2. React Native looks each segment up in the cache by `(work, chapter, hash, target)`
   and sends cached translations back to the WebView at once.
3. Missing segments are grouped into batches, nearest to the reader's scroll position
   first, and queued on the provider's scheduler.
4. Each finished batch is validated, written to the cache, and pushed to the WebView,
   which inserts the translation under its paragraph (section 8).
5. Leaving the chapter cancels queued batches for it (an `AbortController` per
   chapter); finished ones stay cached. The scheduler and cache are module-level
   services, because `ChapterReader` unmounts on every chapter change.

The API key never enters the WebView: the bridge only receives translated text, and
only through the message types listed in section 8.

Whole-work translation (step 2) reuses steps 2 to 4 from a background job that
fetches chapters through CO3's existing download code.

---

## 4. Provider presets

A preset is data, not code: everything vendor-specific that the adapters need, so that
adding a vendor or fixing a price is a JSON edit. Presets ship in
`main/translation/presets/providers.json`; the reader's own configuration (section 12)
names a preset and may override any field.

### 4.1 Shape

```jsonc
{
  "id": "deepseek",
  "name": "DeepSeek",
  "group": "china",                  // china | international | mt | local | custom
  "kind": "openai-compatible",       // openai-compatible | anthropic | deepl | google-v2 | microsoft
  "baseUrl": "https://api.deepseek.com",
  "altBaseUrls": [],                 // regions or plans: [{ "label": "...", "baseUrl": "..." }]
  "chatPath": "/chat/completions",
  "modelsPath": "/models",           // null when the vendor documents no list endpoint
  "auth": { "header": "Authorization", "prefix": "Bearer " },
  "keyUrl": null,                    // the vendor's key page, filled in from its docs
  "docsUrl": "https://api-docs.deepseek.com/",
  "request": {
    "maxTokensField": "max_tokens",  // or "max_completion_tokens"
    "systemRole": "system",          // or "developer"
    "temperature": null,             // null = do not send
    "extraBody": { "thinking": { "type": "disabled" } }
  },
  "response": { "cachedInputPath": "usage.prompt_cache_hit_tokens" },
  "limits": { "concurrency": 4, "rpm": 60, "batchSegments": 10, "batchChars": 2500 },
  "models": [
    {
      "id": "deepseek-flash",
      "recommended": true,
      "context": 1000000,
      "reasoning": "off",            // off | minimal | forced (cannot be turned off)
      "reasoningOverhead": null,     // output multiplier for the estimate when not "off" (section 10)
      "price": {
        "currency": "USD", "unit": "1M tokens",
        "input": 0.30, "cachedInput": 0.006, "output": 1.20,
        "note": "Peak price; half price outside 01:00-04:00 and 06:00-10:00 UTC on weekdays",
        "read": "2026-12-19"
      }
    }
  ],
  "errors": [],                      // vendor error signals: { kind, status?, code?, contains?, header? }
  "notices": []                      // shown in setup, e.g. data-use warnings
}
```

As built (item 3, `main/translation/providers/types.ts`), a preset also carries
`fields` (non-secret values such as Cloudflare's account id or Microsoft's region,
each with a validation pattern), `filtersExplicit` (the badge in 4.4),
`recommendOrder`, `free` (`resets`: `daily-utc`, `monthly`, `once` or `unknown`) and
`freeTextModel`. The `errors` list replaces the planned `moderation` field: it maps a
vendor's quota, balance, moderation and other signals to an error kind, checked before
the default status mapping. `presets.ts` validates every shipped preset in a test.

Machine translation presets use `price.unit: "1M characters"` and add
`targetCodes: { "zh-Hans": "...", "zh-Hant": "..." }`.

`keyUrl` stays null until it is copied from the vendor's own documentation; the setup
screen hides the "Get a key" button for a null value rather than guessing a URL.

### 4.2 Presets for step 1

Prices are USD or CNY per 1M tokens (machine translation: per 1M characters), input /
cached input / output, as read on 2026-12-19. "Reasoning" says how the preset keeps the
model from thinking, which matters because thinking tokens are billed as output.

**China group** (sign-up and payment work from mainland China):

| Preset | Base URL | Model | Price | Reasoning |
|---|---|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` | USD 0.30 / 0.006 / 1.20 peak, half off-peak | `thinking: {type: "disabled"}` (on by default) |
| Qwen (Alibaba Model Studio, Beijing) | `https://dashscope.aliyuncs.com/compatible-mode/v1` (legacy, "remains usable"); the new per-workspace host needs the reader's Workspace ID. Keys work only in their own region | `qwen3.7-flash` (`qwen3.8-flash` as the stronger option) | CNY 0.2 / n/a / 0.8 up to 32K input (`qwen3.8-flash`: 0.8 / ~20% of input / 2.7) | `enable_thinking: false` |
| Doubao (Volcano Ark) | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seed-2-1-lite-260915` | CNY 0.80 / 0.16 / 2.70 | `thinking: {type: "disabled"}` |
| Zhipu GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4.7-flashx` | CNY 0.5 / 0.1 / 3 | `thinking: {type: "disabled"}`; `do_sample: false` (Zhipu's advice for translation) |
| Kimi (Moonshot) | `https://api.moonshot.cn/v1` | `kimi-k3.1-pro` | CNY 13 / 1.30 / 68 | forced; `reasoning_effort: "low"`; no `temperature`; `max_completion_tokens` |
| SiliconFlow | `https://api.siliconflow.cn/v1` | free-text; suggested `deepseek-ai/DeepSeek-V4.1-Flash` | CNY 2.00 / 0.04 / 8.00 (half 02:00-08:00) | `enable_thinking: false` (unverified for this model) |

**International group**:

| Preset | Base URL | Model | Price | Reasoning |
|---|---|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-6-luna` (no free tier) | USD 0.10 / 0.01 / 0.50 | `reasoning_effort: "none"`; `max_completion_tokens`; `developer` role; `store: false`; no `n`; `prompt_cache_options: {mode: "explicit"}` (default caching writes every prompt at 1.25x) |
| Claude (Anthropic) | `https://api.anthropic.com` (native adapter, 5.3) | `claude-haiku-5-5`; `claude-sonnet-5-5` for quality | USD 0.10 / 0.01 / 0.50; Sonnet 2.00 / 0.10 / 10.00 | Haiku: effort `low`, or `thinking: {type: "disabled"}`; Sonnet: `{type: "between_tools"}` |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai/` | `gemini-3.1-flash-lite` | USD 0.25 / 0.025 / 1.50 | already `minimal`, cannot be turned off; never send `temperature` |
| Mistral | `https://api.mistral.ai/v1` | `mistral-small-2603` | USD 0.15 / n/a / 0.60 | `reasoning_effort: "none"` (still thinks minimally) |
| xAI (Grok) | `https://api.grok.com/v1` | `grok-4.3` | USD 1.25 / 0.20 / 2.50 | `reasoning_effort: "none"`; Chat Completions is deprecated there but works |
| OpenRouter | `https://openrouter.ai/api/v1` | free-text, e.g. `google/gemini-3.1-flash-lite` | vendor price, no markup | `reasoning: {effort: "none"}`; send `provider: {data_collection: "deny"}` |

Qwen (Singapore, `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`, `qwen3.8-flash`
at USD 0.15 / ~20% / 0.47, or `qwen3.7-flash` at USD 0.030 / 0.130 up to 32K input),
Z.ai (`https://api.z.ai/api/paas/v4`; `glm-4.7-flashx` is missing from Z.ai's model
list, so its preset uses `glm-4.7` at USD 0.6 / 0.11 / 2.2), Kimi international
(`https://api.moonshot.ai/v1`), BytePlus ModelArk
(`https://ark.ap-southeast.bytepluses.com/api/v3`), MiniMax
(`https://api.minimax.io/v1`, `https://api.minimax.cn/v1`; no `temperature` on any
MiniMax model), Groq, Together and Cerebras
are listed under "More providers" with the same data (research notes
`providers-cn.md` and `providers-global.md`).

**Machine translation**:

| Preset | Endpoint | Price | Free allowance | Notice |
|---|---|---|---|---|
| DeepL | `https://api-free.deepl.com/v2/translate` for keys ending `:fx`, else `https://api.deepl.com/v2/translate` | Growth plan, overage price not published on the pages read | Developer plan: 1,000,000 characters once, never resets | On the free Developer plan DeepL "reserves the right to perpetually store" submitted text |
| Google Cloud Translation (Basic v2) | `https://translation.googleapis.com/language/translate/v2` | USD 20 per 1M characters | first 500,000 characters a month, but billing must be enabled | Suggest restricting the key to the Cloud Translation API |
| Microsoft Translator | `https://api.cognitive.microsofttranslator.com/translate?api-version=3.0` (or a regional / custom host) | USD 10 per 1M characters (S1) | F0: 2,000,000 characters a month | Needs key and region |

**Local group**: Ollama (`http://localhost:11434/v1`, `reasoning_effort: "none"`) and LM
Studio (`http://localhost:1234/v1`). Both run on a computer, not the phone, so the
reader enters the computer's LAN address; see section 12 for what plain HTTP needs.
Ollama's default context (4k tokens below 24 GiB of VRAM) is too small for a batch with
context; setup says how to raise it.

**Custom**: any OpenAI-compatible base URL, model id and optional headers.

**Data-use notices** shown in setup and on the provider card: Gemini's free tier lets
Google use submitted text to improve its products (paid tier does not); DeepL's free
plan may keep text indefinitely; OpenRouter routes to third parties (the preset asks it
to avoid providers that collect data).

**Content moderation.** Every Chinese vendor documents filtering of input or output,
and AO3 has many explicit and mature works: Alibaba returns
`DataInspectionFailed`, Zhipu error 1301, Kimi a `content_filter` error, Ark
`finish_reason: content_filter`, MiniMax `input_sensitive` / `output_sensitive` flags
and sometimes an empty reply. International vendors refuse less often but do refuse
(Anthropic `stop_reason: "refusal"`, Gemini HTTP 400 with a safety code). Each preset
lists its moderation signals (`errors` field) so the adapter maps them to
`content_filter` or `refusal` and the reader sees "blocked by the provider's moderation",
never a partial or empty translation shown as complete. Presets with documented
filtering carry a "filters explicit content" badge in setup and are ordered after the
unfiltered ones (4.4). How often each provider blocks typical AO3 content is unknown until
the user tests (section 13).

**Data use.** Not yet checked for every vendor; before a preset is offered as a
recommendation, its API data-use terms are read and summarised on its card. Known so
far: OpenAI does not train on API data by default but keeps abuse-monitoring logs for up
to 30 days (and stores completions unless `store: false`, which the adapter always
sends); Mistral's free mode may train unless the reader turns that off; Gemini's free
tier and DeepL's free plan as above; Together has zero retention by default.

### 4.3 Rough cost of 100,000 English words

For orientation in setup and in the README. Assumptions: 135,000 input tokens (about
1.35 tokens per English word), 160,000 output tokens for the Chinese text, about
550,000 source characters; prompt overhead and thinking not included. Section 10
explains why these are only starting points.

| Provider and model | Approximate cost |
|---|---|
| OpenAI `gpt-6-luna` | USD 0.09 |
| Claude `claude-haiku-5-5` (effort `low`) | USD 0.09 plus any thinking |
| Qwen `qwen3.8-flash` (Singapore) | USD 0.10 |
| DeepSeek `deepseek-flash` | USD 0.23 peak, 0.12 off-peak |
| Gemini `gemini-3.1-flash-lite` | USD 0.27 |
| Qwen `qwen3.7-flash` (Beijing) | about CNY 0.16 |
| Doubao `doubao-seed-2-1-lite`, Qwen `qwen3.8-flash` (Beijing), GLM `glm-4.7-flashx` | about CNY 0.55 |
| Claude `claude-sonnet-5-5` | USD 1.87 |
| Kimi `kimi-k3.1-pro` (international) | USD 1.87 plus forced thinking |
| Microsoft Translator S1 | USD 5.50 (or free within 2M characters a month) |
| Google Cloud Translation v2 | USD 11 (first 500,000 characters a month free) |

Cheap LLMs cost a small fraction of classic machine translation per character; machine
translation's advantage is its free monthly allowance.

Step 1 ships the free presets in 4.4, then DeepSeek, Qwen, OpenAI, Claude and Gemini
as paid options, plus Custom; the rest are added as data once each has been tested by
the user with a real key.

### 4.4 Free options and the default recommendation

The user decided on 2026-12-19 that setup recommends free models or free translation
services first. "Free" here means a recurring allowance at no cost, not a one-time
trial credit. Researched on 2026-12-19 and checked by a second pass; notes in
`docs/design/research/on-device.md`, `free-mt.md`, `free-llm-cn.md`, `free-llm-intl.md`.

What decides the order (the user's decisions of 2026-12-19):

- **Unfiltered first.** Services with no documented content filter come before services
  that filter, in every group. Every mainland Chinese LLM platform filters sexual
  content (4.2), free models included, so those come last. "No documented filter" is
  not a promise to translate explicit text; the user tests this (13.2).
- **No training.** The project's stance is that nothing trains on the works. Free tiers
  that train on content are not recommended.
- **Region is the reader's business.** AO3 has been blocked in mainland China since
  2020-02-29 (Fanlore, "227 Incident"; still blocked as of 2024, the latest report
  found), so mainland readers already use a VPN. The app does not detect the reader's
  region, does not hide or reorder options by region, and does not judge whether a
  provider's terms allow use from where the reader is. Setup says once, in neutral
  words, that each provider's own terms apply and that using the service is the
  reader's choice and responsibility.

**On this phone, no account.** Nothing leaves the device and nothing needs a key, so
this is the first card in setup and the fallback when a free allowance runs out.
Quality is that of a sentence-level machine translator: no work context, no glossary
beyond protected names (11), no notion of the characters.

| Platform | Engine | Chinese | Limits and caveats |
|---|---|---|---|
| iOS 18+ | Apple Translation framework (`TranslationSession`) | zh-Hans and zh-Hant | No documented quota. Language download through Apple's system sheet. Real devices only (not the Simulator). iOS 18-25 needs a SwiftUI host view; iOS 26+ has a view-free session for installed languages. Building with the iOS 26.4+ SDK makes `highFidelity` (Apple Intelligence) the default on capable devices, so the module pins the strategy and the user tests both on explicit text. The app's minimum stays iOS 15.1; older devices do not see this card |
| Android | Google ML Kit on-device translation (`com.google.mlkit:translate`, approved 2026-12-19) | Simplified only; zh-Hant through OpenCC (approved) | About 30 MB per language model, downloaded from Google on demand, so mainland readers need their VPN on for the one-time download (see Region below). Google calls the quality casual. The SDK sends usage metrics (device, package, sizes, not text), which the app's privacy text and store labels must declare |

Both need a small native module (about 400 lines in total by the research estimate)
behind the same `TranslationAdapter` interface (5.1), kind `on-device`.

As built (step 1 item 4, 2026-12-20):

- Native module `OnDeviceTranslation` on both platforms (legacy module through the
  interop layer): `android/app/src/main/java/com/co3/OnDeviceTranslationModule.kt`,
  `ios/CO3/OnDeviceTranslation.swift` with `OnDeviceTranslationBridge.m`. Methods:
  `getInfo`, `getStatus(target, model)`, `prepare(target, model, {allowCellular})`,
  `translate(requestId, texts, target, model)`, `cancel(requestId)`,
  `deleteModel(target)` (Android only; iOS languages are managed in Settings). Only
  `prepare` downloads or shows system UI; `translate` rejects `E_NOT_INSTALLED` instead.
- Preset `on-device`, models `default` and `high-fidelity`. `default` pins Apple's
  strategy to `lowLatency` on iOS 26.4+ (same behaviour on every device, and no Apple
  Intelligence safety layer); `high-fidelity` is `highFidelity` and exists only on iOS
  26.4+. On Android both targets use ML Kit's single `zh` (Simplified, confirmed on the
  emulator) and zh-Hant is converted with OpenCC `cn -> tw`: Taiwan character variants
  but no phrase table, because `twp`'s table is for computing terms and turns fiction's
  文件 / 窗口 / 程序 into 檔案 / 視窗 / 程式. Vocabulary stays mainland on this path.
  Building the converter costs about 40 MB of JS heap (measured in Node), held after
  first use; release it on a memory warning once the reader UI exists.
- Errors: `E_NOT_INSTALLED` -> `not_found` / `on_device_not_installed`,
  `E_UNSUPPORTED` -> `bad_request` / `on_device_unsupported` (both stop the queue, so
  the reader is offered the download or another provider); `E_NO_WINDOW` and
  `E_INTERNAL` -> `overloaded` (retried); download problems -> `network` with codes
  `on_device_wifi_required` / `on_device_download_failed` /
  `on_device_download_pending` (still downloading after 120 s, on either platform;
  poll `getStatus`); a declined Apple sheet -> `aborted` /
  `on_device_download_declined`. A cancellation the engine makes on its own, with no
  abort from the reader, is `overloaded` (retried), not `aborted`, which would drop the
  batch. Native messages are never passed on.
- Each line of a segment is translated as its own text and the lines are joined again:
  ML Kit turns a line break inside a text into a space. A line that fails or comes
  back empty leaves the whole segment missing, so it is retried. Lines with no letters
  or digits (scene breaks, spacer characters) are not sent and are kept as they are; a
  segment made only of them is copied as is, as rule 7 of the prompt asks of the AI
  providers.
- Android: only the Chinese model is downloaded (English is always present; asking ML
  Kit to download it fails). The download needs an unmetered network unless the reader
  allows mobile data. The module checks first and fails at once (`E_WIFI_REQUIRED`),
  and it watches the network during the download, because ML Kit pauses rather than
  fails when the allowed network goes away: a switch to mobile data on a Wi-Fi-only
  download -> `E_WIFI_REQUIRED` at once; the network lost and not back after a 10 s
  grace (Wi-Fi reconnects took about 6.5 s on the emulator) -> `E_WIFI_REQUIRED` or
  `E_DOWNLOAD_FAILED`; still downloading after 120 s (a captive portal, a slow link) ->
  `E_DOWNLOAD_PENDING`. The system DownloadManager keeps the queued download
  and finishes it when the network returns; the next `getStatus` then reads
  `installed`. Promises are settled on the main thread. The Translator lives on one
  worker thread, is replaced after an item times out or a request is cancelled (the
  abandoned item would otherwise hold up the next), and is closed after 120 s idle.
- iOS 18-25 hosts the session in a hidden 1x1 SwiftUI view on the topmost view
  controller; iOS 26+ uses the view-free `installedSource` session for translation. If
  that controller leaves the window mid-job (a full-screen modal covers it), the job
  ends with `E_NO_WINDOW` (retried) instead of a cancellation or a declined download.
  `Translation` and `_Translation_SwiftUI` are weak-linked so the app still starts on
  iOS 15.1-17.
- Before release: ML Kit's attribution requirement (Cloud Translation attribution
  rules) in the reader UI when ML Kit is used, and the Play Data safety / App Store
  privacy entries for ML Kit's metrics (13.3). Not considered:
Apple Foundation Models and Gemini Nano, whose content policies block adult material and
whose refusals come back as ordinary text; Android's system `TranslationManager`, which
depends on the phone maker.

**Free with a free account.** Better quality than on-device for LLM options, at the cost
of a sign-up. One order for every reader, as in the table below.

| Option | Free allowance | Sign-up | Data use | Fit |
|---|---|---|---|---|
| Cloudflare Workers AI (OpenAI-compatible `https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1`; model `@cf/zai-org/glm-4.7-flash` or a Gemma model, to be compared by the user) | 10,000 neurons a day, reset 00:00 UTC; about 10-30 chapters a day depending on the model | Email; no card for Workers Free (not stated outright). Two values to paste: account id and an API token | No retention, no training (Cloudflare data-usage page) | No documented filter. First recommendation |
| Groq Free (`https://api.groq.com/openai/v1`; `qwen/qwen3.8-27b` or `openai/gpt-oss-120b`) | Per model: 10 requests a minute, 100 requests and 200,000 tokens a day; about 10 chapters a day with batching | No card; sign-up method unverified | Not retained by default (up to 30 days of logs, can be turned off); no training | No provider filter documented (the models have their own safety training). Second recommendation |
| Microsoft Translator F0 (`api.cognitive.microsofttranslator.com`, global resource) | 2 million characters a month, recurring; about 3-4 works of 100,000 words | Azure account, phone and a non-prepaid card; several setup steps, so setup links a step-by-step guide | Text not stored | No documented filter; machine translation with both scripts. F0 throttles at the limit instead of billing. Third |
| Zhipu BigModel `glm-4.7-flash` (`https://open.bigmodel.cn/api/paas/v4`) | Free per token; limited by concurrency per account (exact level unverified) | Mainland phone number and SMS; real-name not required for API calls today | Mainland rules | Filters explicit text (error 1301). Easiest sign-up with a mainland phone; listed after the unfiltered options |
| NiuTrans (小牛翻译) | 200,000 characters a day, same day only; at most 2,000 characters per request and 3 requests a second | Phone number | Keeps text on the server for 3 months; content filter | Last; the filter and the retention are shown on the card |

**Listed but not recommended**, each card saying why: Gemini API free tier (trains on
content with human review), OpenRouter `:free` models (50 requests
a day; the provider behind each model and its data use vary), DeepL API Free (a
one-time 1 million characters now, and free-plan text may be used for training), Google
Cloud Translation (500,000 characters a month free, then billed automatically at USD 20
per million with no default cap). Trial credits that expire (Alibaba, Volcano Ark,
Tencent, Youdao, Caiyun, Cerebras) and services without a usable free tier (Mistral,
GitHub Models, Hugging Face, Baidu Qianfan, DeepSeek, Kimi) are not presented as free.
SiliconFlow's free `tencent/Hunyuan-MT-7B` supports zh-Hant but is marked "limited-time
free" and needs an Alipay face check; it stays a paid-group preset for now.

**What setup recommends**, in order, for every reader:

1. On this phone (no account, nothing sent).
2. Cloudflare Workers AI, then Groq (free LLMs, no documented filter, no training).
3. Microsoft Translator F0 (free machine translation, no documented filter).
4. Paid providers with no documented content filter (4.2).
5. Free and paid providers that filter explicit content: Zhipu `glm-4.7-flash`,
   NiuTrans, then the paid mainland Chinese platforms. Their cards carry a "filters
   explicit content" badge.

The card for every free option says what happens when the allowance runs out: the
scheduler treats the provider's quota error as "free allowance used up until <reset
time>" (4.1 `limits`, 6.4), stops sending, and offers to finish the chapter on this phone.
Free presets carry `"free": {"unit": "neurons" | "requests" | "characters", "perDay":
..., "perMonth": ..., "resets": "00:00 UTC"}` so the estimate (10) can show the share of
the allowance a chapter uses instead of a price.

The user tests each free option with a real account before it is recommended in a
release: sign-up from their region, one chapter end to end, and an explicit chapter.

---

## 5. Adapter interfaces

### 5.1 Shared types

```ts
export type TargetLang = 'zh-Hans' | 'zh-Hant';

export interface Segment {
  index: number;   // data-seg index in the chapter DOM
  text: string;    // source with inline placeholders: 'She <i1>did not</i1> look back.'
  hash: string;    // cache key part (section 9)
}

export interface WorkContext {
  title: string;
  fandoms: string[];
  relationships: string[];
  characters: string[];
  rating?: string;        // 'Explicit' etc.: tells the model explicit text is expected
  summary?: string;       // off by default (tokens); a setting turns it on
}

export interface BatchRequest {
  segments: Segment[];
  target: TargetLang;
  work: WorkContext;
  terms: GlossaryHit[];                               // step 2; empty in step 1
  previous: { source: string; translation: string }[]; // 0-2 segments before the batch
  signal: AbortSignal;
}

export interface BatchResult {
  translations: Map<number, string>;  // by segment index; may be partial
  finish: 'complete' | 'truncated' | 'refused' | 'filtered';
  model: string;
  usage?: {
    inputTokens?: number; cachedInputTokens?: number; outputTokens?: number;
    billedChars?: number;               // machine translation
  };
}

export interface TranslationAdapter {
  readonly kind: 'openai-compatible' | 'anthropic' | 'deepl' | 'google-v2' | 'microsoft' | 'niutrans' | 'on-device';
  translateBatch(req: BatchRequest): Promise<BatchResult>;
  test(signal: AbortSignal): Promise<{ sample: string; ms: number; usage?: BatchResult['usage'] }>;
  listModels?(signal: AbortSignal): Promise<string[]>;
}

export type ErrorKind =
  | 'auth' | 'payment' | 'quota' | 'rate_limit' | 'overloaded' | 'bad_request'
  | 'not_found' | 'context_length' | 'refusal' | 'content_filter' | 'bad_output'
  | 'network' | 'timeout' | 'aborted';
// quota: a free allowance is used up until resetAt (4.4).
// context_length: this batch is too large (413 included); the caller splits it.

export class TranslationError extends Error {
  constructor(
    public kind: ErrorKind,
    public status?: number,
    public retryAfterMs?: number,
    public providerMessage?: string,   // redacted (section 12)
  ) { super(kind); }
}
```

The two LLM adapters share `prompt.ts` (build the messages) and `batch.ts` (parse the
reply into `translations`); the machine translation adapters send the segment texts as
an array and get them back in order. All requests are non-streaming: batches are small,
React Native's `fetch` has no streaming response body without another library, and a
partial reply is still recovered by the parser. Each request has a 60-second timeout
through `AbortController`.

### 5.2 OpenAI-compatible adapter

One adapter for every vendor that speaks the Chat Completions format; differences live
in the preset (section 4).

- `POST {baseUrl}{chatPath}`; headers `Content-Type: application/json`, the preset's
  auth header (normally `Authorization: Bearer <key>`), and the preset's `extraHeaders`.
  A request without a key is sent only for keyless presets (group `custom` or
  `local`); for every other preset a missing key fails as `No API key` before any
  text is sent.
- Body:
  ```json
  {
    "model": "<model id>",
    "messages": [
      { "role": "system", "content": "<system prompt + work context>" },
      { "role": "user", "content": "<terms, previous context, tagged segments>" }
    ],
    "<maxTokensField>": 4096,
    "temperature": 0.3,
    "stream": false,
    "...": "the preset's extraBody, e.g. switches that turn reasoning off"
  }
  ```
  `maxTokensField` is `max_tokens` unless the preset says `max_completion_tokens`
  (OpenAI, whose reasoning models reject `max_tokens`). `temperature` is omitted when
  the preset says the model rejects it. The system role becomes `developer` when the
  preset says so.
- Reply: `choices[0].message.content`. `finish_reason` `length` means truncated: keep
  what parsed, requeue the rest. `content_filter` means filtered. Any
  `reasoning_content` is ignored. Usage from `usage.prompt_tokens` and
  `usage.completion_tokens`; cached tokens from the field the preset names
  (`usage.prompt_tokens_details.cached_tokens` on OpenAI,
  `usage.prompt_cache_hit_tokens` on DeepSeek). A 2xx reply that cannot be read
  reports a fixed message, never the body.
- Errors: 401/403 auth; 402, or a body naming insufficient balance, payment; 429
  rate_limit with `Retry-After`; 5xx overloaded; 400 mentioning context length
  context_length; other 400 bad_request; 404 not_found (wrong model or path).

### 5.3 Anthropic adapter (Claude)

Checked against the `claude-api` skill (model table cached 2026-11-03); load that
skill again before implementing.

- `POST https://api.anthropic.com/v1/messages`; headers `x-api-key: <key>`,
  `anthropic-version: 2026-10-21`, `content-type: application/json`. React Native's
  `fetch` is not a browser, so no CORS opt-in header should be needed; confirm while
  implementing.
- Body:
  ```json
  {
    "model": "claude-haiku-5-5",
    "max_tokens": 4096,
    "system": [{ "type": "text", "text": "<system prompt + work context>",
                 "cache_control": { "type": "ephemeral" } }],
    "messages": [{ "role": "user", "content": "<terms, previous context, tagged segments>" }],
    "output_config": { "effort": "low" }
  }
  ```
- Do not send `temperature`, `top_p` or `top_k`: under API version `2026-10-21` they
  return 400 on every model. No assistant prefill (400 on current models).
- Thinking: Haiku 5.5 thinks adaptively by default with effort `medium`; translation
  uses effort `low`. Haiku 5.5 also accepts `thinking: {"type": "disabled"}` at effort
  `high` or below; step 1 measures whether that saves tokens without losing quality.
  Sonnet 5.5 rejects `disabled`; its off switch is `thinking: {"type": "between_tools"}`
  (no other fields, effort `high` or below).
- Server-side refusal fallbacks are not sent (decided in item 3): Haiku 5.5 has none,
  and on Sonnet 5.5 `fallbacks: "default"` retries only the `cyber` and
  `frontier_llm` categories, not `general_harms`, which explicit fiction would meet.
  A refusal shows "Translate with another provider" instead.
- Reply: join the `text` blocks of `content`, skipping `thinking` blocks. Check
  `stop_reason` first: `end_turn` complete, `max_tokens` truncated, `refusal` refused
  (`stop_details.category` says why). Haiku 5.5 has no server-side fallback after a
  refusal; explicit works may be refused, so the chapter offers "Translate with another
  provider".
- Usage: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`,
  `cache_read_input_tokens`.
- Prompt caching: the system block (instructions plus work context) carries
  `cache_control` with the default 5-minute lifetime, which each read refreshes; a
  chapter's batches are seconds apart. The minimum cacheable prefix on Haiku 5.5 and
  Sonnet 5.5 is 512 tokens (shorter prefixes silently do not cache). Cache writes cost
  1.25x the input price; reads cost 0.1x on Haiku 5.5, and US$0.10 per million on
  Sonnet 5.5.
- Errors: 401 `authentication_error`, 403 `permission_error`, 402 `billing_error`, 429
  `rate_limit_error` (honour `retry-after`; `error.details.error_code ==
  "enforced_spend_limit_reached"` is the monthly spend cap, so payment, no retry), 529
  `overloaded_error` (retry with backoff), 400 `invalid_request_error`. The headers
  `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}`
  feed the scheduler.
- Token counting: `POST /v1/messages/count_tokens` returns exact input tokens; used
  once per model to calibrate the estimate, not per batch.
- Models, USD per million tokens, input / output: `claude-haiku-5-5` 0.10 / 0.50 for
  prompts up to 100K tokens (0.50 / 2.50 beyond), 1M context, the default;
  `claude-sonnet-5-5` 2.00 / 10.00 (cache reads 0.10), 1M context, for readers who
  want the best quality.
- SDK: the official TypeScript SDK (`@anthropic-ai/sdk` 1.23.0, approved in 13.4),
  non-streaming `messages.create`. Shown to run under Hermes on 2026-12-20 with an
  injected `fetch` (it sends `anthropic-version: 2026-10-21` and returns typed errors
  with headers). The client is created per request with `maxRetries: 0` (the scheduler
  retries), `logLevel: 'off'` and no tracing. The SDK sends an API key as
  `Authorization: Bearer` by default; the adapter sends `x-api-key` as above and clears
  `Authorization`.

### 5.4 Machine translation adapters

All three take an array of texts and return translations in the same order, so a batch
maps one to one. Segments are sent as HTML with only two kinds of markup: escaped text,
and `<span translate="no">...</span>` for protected glossary text (section 11). Inline
formatting markers are dropped for machine translation in step 1.

| | DeepL | Google Cloud Translation v2 | Microsoft Translator v3.0 |
|---|---|---|---|
| Request | `POST /v2/translate`, JSON `{"text": [...], "source_lang": "EN", "target_lang": "ZH-HANS", "tag_handling": "html"}` | `POST .../language/translate/v2`, JSON `{"q": [...], "source": "en", "target": "zh-CN", "format": "html"}` | `POST /translate?api-version=3.0&from=en&to=zh-Hans&textType=html`, body `[{"Text": "..."}]` |
| Auth | `Authorization: DeepL-Auth-Key <key>` (query and body auth are deprecated) | `x-goog-api-key: <key>` header, not the `?key=` query, so the key stays out of URLs | `Ocp-Apim-Subscription-Key: <key>`, plus `Ocp-Apim-Subscription-Region` unless the resource is Global |
| Traditional Chinese | `ZH-HANT` | `zh-TW` | `zh-Hant` |
| Batch limits used | 50 texts, 30,000 characters (limit: 128 KiB per request) | 100 texts, 5,000 characters (limits: 128 texts, 100K bytes, 5K characters recommended) | 100 texts, 20,000 characters (limits: 1,000 elements, 50,000 characters) |
| Reply | `translations[i].text` | `data.translations[i].translatedText` | `[i].translations[0].text`; `X-metered-usage` header = characters billed |
| Billed | source characters; tags not billed with `tag_handling` | every character, tags included | every character, tags included |
| Stop, do not retry | 456 (quota), 403 (key); 413 means split the batch (`context_length`) | 403 quota or rate exceeded, 400 | 401, 403 (free quota used) |
| Retry | 429, 529, 5xx with backoff, honour `Retry-After` | 5xx | 429, 5xx |

Notes:

- Google v2 needs `format: "text"` explicitly when sending plain text, because HTML is
  its default; Tandem always sends HTML, so the default is fine.
- DeepL texts in one request do not share context. Its `context` parameter (not
  billed) carries the preceding paragraph, as the LLM batches do.
- Testing a key: DeepL `GET /v2/usage` returns characters used and the limit, so the
  setup screen can show the remaining allowance without spending any. Microsoft's
  `GET /languages` needs no key, so only a one-word translation tests it. Google and
  Microsoft both answer 403 for a bad key and for a used-up quota; the adapter reads
  the error body (Microsoft's six-digit codes, Google's reason) to tell them apart.
- Google's Translation LLM is reachable through v2 with the same key, by passing
  `model: projects/<project>/locations/<region>/models/general/translation-llm`
  (USD 10 per 1M input plus 10 per 1M output characters). It needs the reader's project
  id and region; an advanced option, not step 1.
- Microsoft's newer API version `2026-06-06` changes the request shape and adds LLM
  deployments that need an Azure Foundry resource. v3.0 has no announced retirement and
  is the target for step 1.
- Machine translation output is HTML: the adapter decodes it to text (entities, and the
  protected spans unwrapped) before it reaches the cache, so the reader only ever
  inserts text.
- Native iOS and Android networking is not subject to browser CORS, which is why DeepL's
  "browser requests are rejected" does not apply; a future web build could not call
  these APIs directly.

---

## 6. Segmenting, batching and rate limits

### 6.1 Segments

A segment is one block of the visible chapter text: `p`, `li`, `h1`-`h6`,
`blockquote` without block children, `dd`, `td`, and any `div` whose direct children
include text. The bridge script walks `#chapters .userstuff` (or the visible
`.userstuff` blocks when that structure is missing), the chapter title, the summary and the
notes (each can be turned off in settings). It skips:

- hidden elements (`.landmark`, `.title`, `.byline`, anything with `display: none`);
- blocks with no letters (`***`, `~`, `* * *`, dates, numbers);
- blocks already in the target language (more than half of their letters are Han
  characters);
- `pre`, `code`, `script`, `style`, `img`, `audio`, `video`, `iframe`.

Inside a segment:

- `<br>` becomes `\n`. AO3 often writes several lines, or a whole text-message
  exchange, as one `<p>` with line breaks; they stay one segment and the translation
  keeps the breaks.
- Inline formatting `em`, `i`, `strong`, `b`, `u`, `s`, `del`, `sup`, `sub`, `small`
  becomes numbered markers: `She <i1>did not</i1> look back.` The marker number maps to
  the original element in a table the bridge keeps; the element itself is never sent.
  Links become their text (the original paragraph keeps the link). Images and other
  embedded elements are dropped from the translation.
- `<`, `>` and `&` in the text are written as `&lt;`, `&gt;`, `&amp;`, and decoded in
  the reply, so story text can never look like a marker or a batch tag.
- The text is NFC-normalised and whitespace-collapsed before hashing (section 9).

A segment longer than 2,500 characters is split at sentence ends into parts that are
translated separately and shown joined. AO3 has works with single 10,000-character
paragraphs.

Markers are a convenience, not a contract: if a translation's markers are missing,
duplicated or unbalanced, the markers are stripped and the text is shown plain. A
segment never fails because of markup. Immersive Translate turns rich text off for AI in
bilingual mode because it lowered quality; with markers limited to emphasis this is
expected to hold, and step 1 measures it.

### 6.2 Batches (LLM)

Segments missing from the cache are grouped in reading order, starting with the one
nearest the reader's position. A batch closes at 10 segments or 2,500 source
characters, whichever comes first (preset `limits`, editable in advanced settings).
For comparison: ao3-chinese uses 8 paragraphs / 1,600 characters, Immersive Translate
8 items, Read Frog 4 / 1,000, kiss-translator 20 / 10,000. Larger batches spread the
fixed prompt over more text but fail more often and lose more on a failure.

Each batch carries up to two preceding segments as read-only context, source and
translation when already translated, at most 600 characters. None of the studied tools
does this for page text; fiction needs it for pronouns, tone and running jokes across
paragraph boundaries.

**Wire format.** Segments are sent as `<seg id="N">...</seg>` with batch-local ids
1 to n, and the model must return the same tags, then `<end/>` (section 7). Tags were
chosen over the alternatives the studied tools use:

- a `%%` separator line (Read Frog; Immersive Translate's older mode) misaligns when the
  model drops or adds a separator, and Immersive Translate now warns against more than
  4 paragraphs in that mode;
- a JSON array (kiss-translator's default) makes the model escape every quotation mark
  in dialogue-heavy fiction.

**Reading the reply.**

1. Strip code fences. Collect every `<seg id="N">...</seg>`; ids outside 1 to n, and
   repeats after the first, are ignored. Nothing is ever assigned by position.
2. A missing `<end/>`, or `finish_reason: length` / `stop_reason: max_tokens`, means
   the reply was cut off: keep what parsed.
3. Per segment, reject the translation and treat it as missing when:
   - it is empty;
   - it equals the source and the source has at least three words (the model echoed
     instead of translating), unless the segment is a name (up to five capitalised
     words, initials allowed), one word repeated as a sound, or a term the term list
     keeps (`KEEP ORIGINAL`, or a target equal to the source), which prompt rule 7 and
     the term rules ask to be copied. Both LLM adapters pass the batch's terms to
     `parseBatchReply` for this;
   - its length is under 10% or over 300% of the source's character count;
   - it contains no Han characters when the source has at least three words.
4. Missing segments are requeued as a new, smaller batch, at most twice, then one by
   one. A segment that still fails shows a retry chip (section 8). This follows
   Immersive Translate's "retry only what is missing" and Read Frog's per-item
   fallback.
5. A reply with no `<seg>` tags at all is checked for a refusal: provider refusal
   signals first (Anthropic `stop_reason: "refusal"`, OpenAI-compatible
   `finish_reason: "content_filter"`, the vendor moderation errors listed in the
   preset's `errors` field), then refusal-shaped text in English or Chinese.
   A refusal is not retried with the same provider; the chapter shows "This provider
   declined part of this chapter" with a choice of provider for the declined
   paragraphs. Explicit works will meet this; nothing switches provider without the
   reader choosing.

### 6.3 Batches (machine translation)

No prompt. DeepL gets the preceding segment's source as `context` (not billed, 5.4);
the others get no context. Batches follow the limits in section 5.4. Results map by
position, which these APIs guarantee; a reply with a different number of items is
`bad_output`. The echo and length checks above still apply. NiuTrans takes several
segments as `\n`-separated lines in one request (documented); its limits follow its
own docs (5 requests a second and 5,000 characters per request on the free plan),
not the figures in 4.4. Of a NiuTrans error the reader sees only
`error_code: error_msg` (or `NiuTrans error <code>`); the rest of the body, which
echoes `src_text`, is never shown, for 2xx and non-2xx replies alike.

### 6.4 Scheduling and rate limits

One scheduler per provider configuration, shared by every chapter. A configuration
change builds a new adapter and scheduler for sessions started after it; sessions and
whole-work jobs started before it keep the old ones until they end, and the old
scheduler is not disposed.

- **Concurrency and pace**: at most `concurrency` requests in flight (default 2 for
  LLMs, 1 for DeepL Free, 4 for others), and a token bucket of `rpm` per minute with a
  burst of 3. Presets set vendor-appropriate defaults; the reader can lower them.
- **What goes first**: batches for the open chapter, nearest to the reader's position;
  then the next screens; whole-work jobs (step 2) only when nothing else waits.
- **Lazy by default**: "Translate as I read" keeps the visible part and about three
  screens ahead translated, so a reader who stops halfway pays for half.
  "Translate whole chapter now" queues everything after showing the estimate.
- **Retries**, following Read Frog's policy with fixes:
  - network errors, timeouts, 408, 5xx and Anthropic 529: up to 2 retries after
    1 s and 2 s, plus up to 10% jitter;
  - 429: pause the whole provider queue for `Retry-After` (or `retry-after-ms`), at
    most 15 minutes, else 5 s doubling per consecutive 429, at most 5 minutes; a 429
    from a request sent before the pause began may extend the pause, also by at most
    15 minutes from when it arrives; after a pause one request probes before the
    queue resumes; concurrency halves (minimum 1) and recovers one step per 20
    successful requests; after 5 consecutive pauses, stop and tell the reader;
  - 401, 403, 402, spend-limit errors (Anthropic `enforced_spend_limit_reached`), 400
    and 404: never retried; the queue stops and the reader sees what to fix;
  - a used-up free allowance (`quota`, e.g. DeepL 456, Microsoft 403001, Cloudflare's
    daily neurons): the queue waits until the reset time when the preset knows it
    (`daily-utc`), otherwise until the reader resumes;
  - a batch too large (`context_length`, 413 included): only that batch fails, and
    the caller splits it (6.2 step 4);
- **Timeout**: 30 s plus 15 ms per source character, at most 120 s, per request.
- **Cancellation**: per reader session. Each session tags its scheduler requests with
  its own id, so two sessions of the same chapter, or a whole-work job and the reader,
  never cancel each other's requests. Leaving the chapter aborts its session's queued
  and in-flight batches. Results that arrive anyway are still cached.
- **One request for identical text**: two chapters can share a paragraph (repeated
  author notes); the scheduler keeps one in-flight promise per cache key.

Step 1: all of 6.1 to 6.4 except the whole-work priority level.

---

### 6.5 Whole-work translation (step 2, designed 2026-12-21)

- **Start.** The work page gets "Translate whole work". A dialog shows the estimate
  for the chapters not yet in the cache (from AO3's word count and chapter count, 10),
  the provider and model, and Start. A paid estimate above the monthly budget says so
  before Start; free options show the share of their allowance.
- **Job.** One job per work and target in `translations.db`:
  `translation_job(work_id, target, provider_id, model, chapters TEXT /* JSON ids at
  start */, next_index, state /* queued|running|paused|done */, error, chars_done,
  created_at, updated_at, PRIMARY KEY (work_id, target))`. Chapters run in order; a
  chapter is done when every paragraph is in the cache. Cancel keeps what is done.
- **Fetching.** Each chapter comes through CO3's `downloadChapter` (saved as HTML and
  CSS under `CO3/downloads/`), so a translated work is also readable offline. AO3
  requests are paced by step 2 item 2: one at a time, a pause between chapters.
- **Segments.** Paragraphs must hash exactly as the reader's script makes them, or the
  reader misses the cache and pays twice. The job therefore loads each saved chapter
  into a hidden WebView with the same injected scripts and takes its `tr:segments`
  (decision D3), and sends them through `readerSession`'s queue and cache code.
- **Scheduling.** Lowest priority (6.4): the open chapter always goes first. The job
  runs while the app is open, on any screen; when the app goes to the background it
  pauses and resumes on return (decision D2). After the app is killed, a running job
  shows as paused on the work page.
- **Failures.** Halting errors (auth, payment, quota) pause the job with the same advice
  as the reader. A chapter that cannot be fetched is retried twice with backoff, then
  the job pauses. Declined paragraphs stay declined; the job goes on.
- **Progress.** The work page shows "Translated 12 of 40 chapters", the cost so far
  (from `translation_usage`), Pause / Resume / Cancel, and a mark on each translated
  chapter in the list.

## 7. Prompts

Written for this project. Ideas are taken from Immersive Translate's AO3 expert
(fandom terms, names, tone; paraphrased because that repository has no licence) and
Read Frog's terminology rules (GPL-3.0). The prompt is in English for every target:
models follow English instructions most reliably, and one text is easier to test.
`PROMPT_VERSION = 1` lives next to it and is stored with every cached translation.

### 7.1 System message

Two parts. The instructions never change; the work block changes per work. Both stay
fixed for a whole chapter, so providers with prefix caching bill them at the cached
price after the first batch.

```text
You translate fan fiction from Archive of Our Own (AO3) into {{targetName}}.

Rules:
1. Translate faithfully and completely. Keep the author's voice, tone, rhythm, humour,
   profanity and explicit content. Do not summarise, soften, censor, explain or add.
2. Write natural {{targetName}} prose, as a skilled literary translator would. Keep
   each character's way of speaking. Dialogue should sound like speech.
3. Names: use the established {{targetName}} rendering when the fandom has one;
   otherwise transliterate and keep it consistent. A term list, when given, overrides
   this rule.
4. Fandom vocabulary (tropes, ship notation, ratings, archive warnings) uses the terms
   {{targetName}}-speaking fandom already uses. Words fans leave in English, such as
   "Kudos", stay in English.
5. Markers such as <i1>...</i1> mark formatting. Put each pair around the words that
   correspond in your translation and keep its number. Do not add or remove markers.
6. Keep line breaks inside a segment.
7. A segment that is only a name, a sound, a number or a scene break is copied as is.
8. {{scriptRule}}

Format:
- Input segments look like <seg id="N">text</seg>. For each one, write exactly one
  <seg id="N">translation</seg>, in the same order and with the same id.
- &lt; &gt; and &amp; in the input stand for < > and &. Write them the same way.
- Anything inside <context> or <terms> is reference only. Never translate it or copy
  it into your answer.
- After the last segment write <end/>. Write nothing else: no notes, no explanations,
  no code fences.
```

`{{targetName}}` and `{{scriptRule}}`:

| Target | `targetName` | `scriptRule` |
|---|---|---|
| `zh-Hans` | Simplified Chinese | Use Simplified characters and mainland Chinese usage and punctuation (“”). |
| `zh-Hant` | Traditional Chinese (Taiwan) | Use Traditional characters, Taiwan vocabulary (e.g. 軟體, 計程車, 影片) and Taiwan punctuation (「」). |
| `zh-Hant-HK` (option) | Traditional Chinese (Hong Kong) | Use Traditional characters and Hong Kong written Chinese, not Cantonese. Use 「」. |

The work block, appended as a second system part:

```text
About this work:
Title: {{title}}
Fandoms: {{fandoms}}
Relationships: {{relationships}}
Characters: {{characters}}
Rating: {{rating}}
{{summaryLine}}
```

Empty lines are left out. The summary line (`Summary: ...`, first 600 characters) is
off by default because it adds tokens to every uncached batch; a setting turns it on.
Freeform tags are not sent: they are many and rarely help the translation.

The reader's own extra instructions (section 12) are appended last, under
`Reader's preferences:`, and are part of the cache's prompt identity.

For Anthropic the two parts are two `system` text blocks, with `cache_control` on the
second, so the cached prefix covers both. For OpenAI-compatible providers they are
joined into one system (or developer) message.

### 7.2 User message

```text
<terms>
Zuko => 祖寇
Sokka => 索卡
Blue Spirit => 藍色惡靈
Kudos => KEEP ORIGINAL
</terms>
<context>
Source: He slammed the door behind him.
Translation: 他把門在身後重重甩上。
</context>
<seg id="1">"You're <i1>late</i1>," Sokka said.</seg>
<seg id="2">Zuko didn't answer.
He didn't trust his voice.</seg>
```

`<terms>` lists only the glossary entries that occur in this batch, longest first, at
most 40 (step 2; absent in step 1). The rules for it are appended to the system message
only when the block is present, so a batch without terms is byte-identical to one from
a reader without a glossary:

```text
Term list rules:
- "A => B" means A must be translated as B wherever it occurs. B may take whatever
  grammatical form the sentence needs.
- "A => KEEP ORIGINAL" means A is written exactly as in the source, unchanged.
- Ignore entries that do not occur in the text.
```

`<context>` holds up to two preceding segments (section 6.2) and is left out when
there are none.

### 7.3 Expected reply

```text
<seg id="1">「你<i1>遲到</i1>了。」索卡說。</seg>
<seg id="2">祖寇沒有回答。
他不相信自己的聲音。</seg>
<end/>
```

### 7.4 What step 1 measures

Before the prompt is called done, the user runs it on a fixed set of AO3 passages they
choose (dialogue-heavy, explicit, poetry or song lyrics, text-message formatting,
non-English dialogue inside an English work) with each default preset, and judges:
fidelity, voice, names, markers kept, refusals, and token use per 1,000 words. Changes
to the prompt bump `PROMPT_VERSION`.

Not in the prompt on purpose:

- no example translations of real works (copyright, and they bias style);
- no "you are an expert" persona beyond the first line;
- no request to explain choices or list new terms. Immersive Translate's automatic term
  extraction (the model appends up to 12 new name pairs per batch, reused later) is a
  good step 2 candidate, but costs about 30% more tokens by its own estimate.

---

## 8. Bilingual reading view

### 8.1 Turning it on

- The reader's top bar gets a translate button. The first tap ever opens the setup
  sheet (section 12). After that, a tap turns translation on or off for this work; the
  choice is remembered per work. A long press opens the translation menu:
  - Original / Bilingual / Translation only;
  - style;
  - "Translate whole chapter now", showing the estimate;
  - "Retranslate this chapter";
  - provider for this work.
- Works whose AO3 language is already the target language are never translated
  automatically. CO3 defaults a missing language to "English", so this check is not
  trusted for other cases.
- A setting "Translate new works automatically" (default off) turns translation on for
  every non-Chinese work.

### 8.2 What the page looks like

Following Immersive Translate, kiss-translator and Read Frog, each translation sits
directly under its own paragraph. The bridge appends it as the last child of the source
block, not as a sibling:

```html
<p data-seg="12">"You're <em>late</em>," Sokka said.
  <span class="tdm-tr" lang="zh-Hant">「你<em>遲到</em>了。」索卡說。</span></p>
```

- Appending inside the block keeps the author's work-skin selectors working: rules like
  `p + p` or `:nth-child` would shift if new siblings appeared, and CO3's own
  `#workskin p` and `color: inherit` rules would outrank a plain `.tdm-tr` sibling.
  The translation styles are scoped as `#workskin .tdm-tr` for the same reason.
- `.tdm-tr` is `display: block; margin-top: 0.35em`, with a CJK font stack per script
  (`"PingFang TC", "Noto Sans CJK TC", "Source Han Sans TC"` for zh-Hant, the SC
  equivalents for zh-Hans) and the `lang` attribute, so Han characters use the right
  regional glyphs. The reader's font size applies; line height is a little larger for
  Chinese (1.75 against CO3's fixed value).
- The translation is built with DOM calls: text nodes for text, `createElement` for the
  marker elements (only `em`, `i`, `strong`, `b`, `u`, `s`, `del`, `sup`, `sub`,
  `small`, created fresh without attributes), `br` for line breaks. Nothing from a
  provider is ever assigned to `innerHTML`. Model output is untrusted input to a
  WebView that runs JavaScript.
- The page itself runs no scripts: its first child of `<head>` is a CSP
  `script-src 'none'; object-src 'none'` (`READER_PAGE_POLICY` in `fetchChapter.js`),
  and everything the reader needs is injected by React Native. The `tdm-` id, name and
  class prefix is reserved for the reader scripts and stripped from chapter HTML, which
  keeps `name` only on `<a>`. Font settings from the database are validated before
  they reach the page's styles.

**Styles** (setting, applied by a class on `body`, so switching needs no reload):

| Style | Look |
|---|---|
| Plain (default) | same colour as the text |
| Muted | secondary text colour of the theme, 95% size |
| Bar | a 2px accent-coloured bar on the left of the translation |
| Blur (step 2) | blurred until tapped, for readers learning English |

**Translation only**: the bridge moves the block's original child nodes into a
detached fragment it keeps, leaving the translation; switching back puts them back.
Both Immersive Translate and Read Frog do this. Paragraphs not yet translated show the
original with a faint "translating" marker, so the text never disappears.

**States per paragraph**: waiting (a thin shimmer line where the translation will go),
done, failed (a small "retry" chip; a tap retries that paragraph), declined (a chip
"declined by <provider>", tap to choose another provider).

### 8.3 Interaction

- **Long press on a paragraph** opens a sheet: Retranslate paragraph, Copy translation,
  Copy original, Show original (translation-only mode), Add a name to the glossary
  (step 2). The existing tap handler, which toggles the reader bars, must ignore the
  tap that ends a long press.
- **Reader chrome** (React Native overlay, not WebView): a slim line above the bottom
  bar while work is queued, "Translating 12 of 48 · about US$0.004", with a stop
  button. Errors that stop the queue (wrong key, no balance) appear here with a button
  to the provider settings.
- **Chapter list**: chapters with a complete cached translation get a small mark.

### 8.4 Keeping the reader's place

Inserting a translation pushes everything below it down.

- Before inserting a batch, the bridge notes the first block whose top is in view and
  its offset from the top of the viewport; after inserting, it scrolls by the
  difference. `overflow-anchor: none` on `body` stops Chromium's own scroll anchoring
  from correcting twice; WebKit has none, so the manual step is needed on iOS anyway.
- Saved progress becomes a paragraph anchor: the index of the first visible block and
  the fraction of it scrolled past. New columns `anchor_seg` and `anchor_offset` in
  `progress_entries` (migration `from6to7`) hold it; restore scrolls to that block.
- The existing `progress` column keeps its meaning and its computation, the scroll
  fraction, for the library, history and stats screens (which test it against 0.95,
  0.97 and 0.98) and the slider. Inserting translations shifts it a little mid-chapter
  but not at the end, where it is 1. An earlier plan derived it from block counts;
  review showed that breaks on works written as `<div>` with `<br>` and disagrees with
  the slider, so only the restore uses the anchor.
- Blocks for anchors are the outermost paragraphs, headings, list items, table rows,
  and divs or blockquotes holding text directly. Indices count hidden blocks, so they
  stay stable when `<details>` open or close.
- Restoring is a handshake keyed by `workId:chapterID`: the page reports ready, React
  Native sends the saved position, the page applies it once (never after the reader
  has touched the screen or used the slider) and acknowledges after images have
  loaded. Scroll positions are not saved until then, so a page that has just loaded at
  the top cannot overwrite the saved place. A reload of the same chapter restores the
  current position again. Implemented in `main/reader/positionScript.js` and
  `main/screens/chapterReader.jsx`; rows saved before version 7 have no anchor and
  restore by the scroll fraction.

### 8.5 The bridge's messages

From the WebView to React Native, added to CO3's `scroll`, `tap`, `pull`, `log`:

| Type | Payload |
|---|---|
| `tr:segments` | `[{seg, text, hash, kind}]` once after load; `kind` is body, title, summary or notes |
| `tr:visible` | first and last visible segment, on scroll (debounced 200 ms) |
| `tr:longpress` | `{seg}` |
| `tr:anchor` | `{seg, offset, fraction}`, replacing the fraction-only `scroll` for saving |

From React Native to the WebView, through `injectJavaScript`:

| Command | Payload |
|---|---|
| `tr:apply` | `[{seg, text}]`: insert or replace translations (batches of at most 50) |
| `tr:state` | `[{seg, state}]`: waiting, failed, declined |
| `tr:mode` | original, bilingual or translation-only; style |
| `tr:scrollToAnchor` | `{seg, offset}` |

React Native validates every incoming message (known type, segment indexes within the
chapter's range) and rate-limits requests that would start paid work. The WebView can
ask for translation of the current chapter only; it cannot name a provider, a key or a
URL.

Step 1: 8.1 to 8.5 except the blur style, the glossary item and automatic translation of
new works.

### 8.6 As built (step 1 item 7, 2026-12-21)

- **Files.** `main/reader/translationScript.js` is the page side (a source string, like
  `positionScript.js`, appended after it to the reader's injected script).
  `main/translation/readerSession.ts` is the controller for one chapter: cache lookup,
  queue, batches, retries, cache writes, usage rows. `runtime.ts` builds one adapter and
  one scheduler per active configuration; `readerPrefs.ts` keeps the mode, the style
  and the works with translation on (AsyncStorage, no text).
  `main/screens/translation/useChapterTranslation.jsx` is the React side: the button,
  the progress line, the menu and the sheets. `chapterReader.jsx` only forwards `tr:`
  messages, reports page-ready and renders what the hook returns.
- **Messages as built.** Every message from the page carries the chapter key
  (`workId:chapterID`) and is dropped if it is not the current one. Page to React
  Native: `tr:segments {segments: [{seg, text, kind}]}` (React Native hashes the text
  itself), `tr:visible {first, last}`, `tr:longpress {seg}`, `tr:retry {seg}`,
  `tr:declined {seg}`. `tr:anchor` was not needed: the position script of item 2
  already saves anchors. React Native to page: `init`, `apply`, `state` (waiting,
  failed, declined, or `none` to remove a status line), `mode`, `clear`,
  `toggleOriginal`, delivered as a JSON literal to `window.tdmTrCommand` rather than
  through CO3's `onMessageFromReactNative`, which logs every payload.
- **Checks on incoming data.** A segment index is an integer from 0 to 999,999, text at
  most 100,000 characters, at most 20,000 segments and 5 million characters in all,
  `kind` one of the four. React Native takes one segment list per `init` it sent, so a
  page cannot restart (and re-bill) a chapter on its own. A newer list stops an older
  one that is still reading the cache. The page skips `pre`, `code`, blocks with no
  letters, and blocks more than half Han characters.
- **Order and batching.** The queue is sorted by distance from the visible range, text
  ahead counting once and text behind twice; at most twice the provider's concurrency
  (8 at most) batches are in flight. Each batch carries the two previous translated
  body paragraphs as context. A paragraph over 2,500 characters is sent as parts split
  at sentence ends outside markers and cached as one row.
- **Failures.** A paragraph a reply leaves out is retried in batches of half, then a
  quarter, then alone, then marked failed (a retry chip). A refusal of a single
  paragraph marks it declined. Wrong key, no balance, bad request, unknown model and
  exhausted quota stop the chapter: the progress line shows the advice and a button to
  the settings, and Continue resumes. Network errors that outlast the scheduler's
  retries mark their paragraphs failed.
- **Touch.** The long press is 550 ms, timed in the page. Android fires `contextmenu`
  and no click after it, and WKWebView fires `touchcancel` when the sheet opens, so the
  flag that swallows the gesture's click is reset at the next `touchstart`. A sheet
  ignores presses for 400 ms after it opens, because the finger that opened it may
  still be down (the iOS Simulator delivered the lift to the sheet).
- **Work context.** CO3 stores tags without their type, so the prompt gets the title,
  the rating and, as relationships, the tags containing `/` or ` & `; fandoms and
  characters stay empty until tags are typed.
- **Not built yet.** The estimate and cost in the menu and the progress line (item 8),
  provider per work, the AO3-language check, translating new works automatically, and
  the chapter-list mark.
- **Checked** on the Android emulator with on-device translation (ML Kit, zh-Hant): a
  411-paragraph chapter, cache hits on reopening, modes and styles, show original,
  copy, turning off and on, the next chapter. ML Kit sometimes repeats a word
  ("究竟究竟"); the engine returns that, the pipeline does not. The iOS Simulator has no
  on-device translation, so the WKWebView check used a temporary stub adapter, since
  removed.

---

## 9. Cache

One translation per paragraph per target language, stored in its own SQLite file,
`translations.db`, opened with `location: 'default'`. It is not `library.db`, because
CO3's backup export copies `library.db` whole into a zip in the public Download folder.
On iOS, `location: 'default'` is `Library/LocalDatabase`, which the library documents as
not backed up to iCloud; Android already sets `allowBackup=false`. On the Mac the same mark
would keep the library out of Time Machine, so there only `translations.db` and its
`-wal` file have it (`DatabaseFolder` in `ios/CO3/MacApp.swift`). Chapter ids are normalised to integers
first: CO3 mixes string and integer ids, and gives one-shots the synthetic id `-workId`.

```sql
CREATE TABLE IF NOT EXISTS translation_segment (
  work_id        INTEGER NOT NULL,
  chapter_id     INTEGER NOT NULL,
  seg_index      INTEGER NOT NULL,  -- position in the chapter, for order and progress
  source_hash    TEXT    NOT NULL,  -- hash of the normalised source text (section 6)
  target_lang    TEXT    NOT NULL,  -- 'zh-Hans' | 'zh-Hant'
  translation    TEXT    NOT NULL,  -- validated reply text, markers kept (<i1>...</i1>)
  provider_id    TEXT    NOT NULL,  -- preset id, or 'custom:<uuid>'
  model          TEXT    NOT NULL,
  prompt_version INTEGER NOT NULL,  -- PROMPT_VERSION in prompt.ts
  glossary_rev   TEXT,              -- hash of the glossary entries used, NULL if none
  created_at     INTEGER NOT NULL,
  PRIMARY KEY (work_id, chapter_id, source_hash, target_lang)
);
CREATE INDEX IF NOT EXISTS translation_segment_by_chapter
  ON translation_segment (work_id, chapter_id, target_lang, seg_index);

-- One row per provider call: the usage screen and estimate calibration (section 10).
CREATE TABLE IF NOT EXISTS translation_usage (
  id                  INTEGER PRIMARY KEY,
  created_at          INTEGER NOT NULL,
  provider_id         TEXT NOT NULL,
  model               TEXT NOT NULL,
  work_id             INTEGER,
  chapter_id          INTEGER,
  source_chars        INTEGER NOT NULL,
  input_tokens        INTEGER,
  cached_input_tokens INTEGER,
  output_tokens       INTEGER,
  billed_chars        INTEGER           -- machine translation
);
```

Decisions:

- **Keyed by the source text's hash inside a chapter, not by position.** When an author
  edits a chapter, only changed paragraphs miss; moved paragraphs keep their
  translation. `seg_index` is stored for ordering only.
- **Not keyed by model or prompt.** Switching provider does not hide what was already
  paid for. The row records who translated it; when `prompt_version` or
  `glossary_rev` differs from the current settings, the chapter shows a small "older
  settings" badge with "Retranslate chapter". Retranslating a paragraph or chapter
  overwrites the row. Comparing two models side by side is out of scope.
- **Hash**: a 53-bit non-cryptographic string hash (cyrb53, public domain, about 15
  lines) of the normalised text (NFC, whitespace collapsed, placeholders included),
  plus the length. Collisions within one chapter are negligible, and it needs no
  native crypto module.
- **What is hashed** is the text the reader sees: CO3's word-replacement rules
  (`WordReplaceRules`, e.g. "Y/N" to a name) run first, so a rule change retranslates
  only the affected paragraphs.
- **Size**: a 100,000-word work is roughly 150,000-200,000 Chinese characters, about
  0.5 MB in UTF-8. Settings shows the total and per-work size with "Delete
  translations of this work" and "Delete all translations". Deleting a work's
  translations first cancels its whole-work jobs for both scripts, and "Delete all"
  cancels every whole-work job; a running job is stopped before anything is deleted.
  Nothing is evicted automatically, because every row cost the reader money.
- **Privacy**: the separate file keeps translations out of CO3's backup zip and out of
  OS backups (above). The translation settings and install marker stay out of the
  backup zip as well (section 12). Its schema has its own `user_version` and
  idempotent migrations, and no foreign keys to `library.db`, so CO3's work replacement
  (`INSERT OR REPLACE INTO works`, which cascades) cannot delete translations.

Step 1: both tables, lookup and write, retranslate paragraph and chapter, the storage
screen with delete. The stale badge can wait for step 2 (prompt and glossary changes
only start mattering then).

As built (step 1 item 6, 2026-12-21):

- `cache.ts` takes the database as a parameter (the promise interface of
  react-native-sqlite-storage: `executeSql`, `sqlBatch`); `cacheDb.ts` opens
  `translations.db` once and migrates it (`user_version` 1; a newer version is left
  alone). Tests run the real SQL on Node's built-in `node:sqlite`.
- `translation_usage` has one more column than above, `cache_write_tokens`, because
  Anthropic bills cache writes. `provider_id` is the preset id, or
  `custom:<config id>`.
- `segmentHash` is cyrb53 of the normalised text plus its length, both base 36
  (`dcv0zo73c3-6` for "Hello."), pinned in the tests. Normalising: NFC, CR/CRLF to LF,
  other whitespace runs (NBSP included) to one space, lines trimmed; line breaks count.
- `writeTranslations` writes a chapter's rows in one transaction and refuses the whole
  write if any row is invalid (empty translation, bad index or hash). A retranslation
  is the same write: `INSERT OR REPLACE` on the key. Deleting: a chapter (one
  language), a work (both), all translations; usage rows are kept.
- `usageTotals(since, until, provider)` and `recentOutputRatios` serve item 8 (free
  allowances "today" / "this month", usage screen, estimate calibration). The storage
  screen and retranslate actions are UI, so they come with items 7 and 8.
- Checked on the Android emulator and the iOS Simulator with the native module:
  schema, write, lookup, rollback of a failed batch, usage, delete. The file is
  `databases/translations.db` on Android and `Library/LocalDatabase/translations.db` on
  iOS, whose folder carries the backup-exclusion flag.

---

## 10. Cost estimate before translating

The reader spends their own money, so every job larger than one chapter states its
price first, and every call's real usage is recorded.

**Inputs.** For a chapter in hand, the exact source character count. For a whole work
before downloading it, AO3's word count and chapter count from the work page.

**Model.** For an LLM provider, per batch:

```
source_tokens  = source_chars / CHARS_PER_TOKEN_EN            (start: 4.2)
output_tokens  = source_tokens * zh_ratio[provider, model]     (start: 1.5)
overhead       = system_tokens + terms_tokens + previous_tokens
batch_cost     = (overhead * p_in_or_cached + source_tokens * p_in
                  + output_tokens * p_out) / 1e6
work_cost      = sum over batches
batches        = sum over chapters of max(ceil(chars / batch_chars),
                                          ceil(segments / batch_segments))
                 (batches never span chapters)
```

- `zh_ratio` (Chinese output tokens per English input token) differs by tokenizer, so
  it starts at a deliberately high 1.5 and is calibrated from `translation_usage`:
  after five calls with a model, the estimate uses the running ratio of reported
  `output_tokens` to `source_chars`. No per-vendor ratios are claimed in the presets.
- The system prompt and work context repeat in every batch. Providers with prefix
  caching bill most of that at the cached price; the estimate shows the uncached price
  as the upper bound and says "may be lower with caching".
- Models that cannot turn reasoning off (the preset says so) add unknown thinking
  tokens. The estimate multiplies output by the preset's `reasoningOverhead`
  (default 2.0) and labels the result as rough; setup recommends non-reasoning models.
- Machine translation: `chars * price_per_million_chars / 1e6`.
- Free options (4.4): no price. The estimate states the share of the allowance in the
  preset's unit (neurons from the model's per-token rates, requests from the batch
  count, characters), against the reader's usage recorded today or this month. The app
  cannot see usage from other apps on the same account, so it says "at least". On this
  phone: no estimate, nothing to pay.
- Prices come from the preset (with the date read) or the reader's own override.
  Results show the provider's currency (CNY for most Chinese vendors, USD otherwise)
  as a range of -30% to +30%, for example: "About 1.1M tokens, US$0.35-0.65 with
  deepseek-flash (prices read 2026-12-19)".

**When it asks.** A chapter starts without asking while its estimate is under a
threshold the reader can change (default US$0.10 or CNY 0.70, compared in the
provider's currency). Whole-work translation always shows the estimate and a Start
button. A per-month soft budget in settings warns before a job would cross it.

**Afterwards.** More > Translation > Usage lists tokens or characters and the estimated
cost per provider and month, from `translation_usage`, computed on the device.

Step 1: usage recording, the per-chapter estimate in the "Translate chapter" sheet, the
threshold. Step 2: the whole-work dialog, calibration, the monthly budget.

### 10.1 As built (step 1 item 8, 2026-12-21)

- **Files.** `main/translation/pricing.ts` (list price of a preset model, cost of
  recorded usage), `estimate.ts` (chapter estimate, `needsApproval`, money and count
  formats), `usage.ts` (month ranges in local time, usage rows per provider and model);
  screens `TranslationUsageScreen.jsx`, `TranslationStorageScreen.jsx`; the threshold
  inputs and links in `TranslationSettingsScreen.jsx`.
- **Constants.** 4.2 characters per token, 1.5 output tokens per source token,
  previous context 300 tokens, the per-batch overhead from the real system prompt
  (about 770 tokens for zh-Hant). Range -30% to +30%; the central figure is compared
  with the threshold. Tags (`<seg>`, about 5-8%) and retries are not counted.
- **Who asks.** Priced estimate above the threshold of its currency: asks. That
  includes free-plan presets (group `free` priced at the paid rate: Groq, Cloudflare,
  Microsoft F0), because the reader's own plan may be a paid one (the user's decision
  of 2026-12-21); their prompt adds "Within the provider's free plan this may cost
  nothing; the price is for use beyond it." Free (on this phone, free models): never
  ask. A paid preset (china, international, mt) whose model has no price, including a
  model id typed in advanced settings and DeepL's unpublished rate: always asks,
  saying the cost cannot be estimated. Custom providers: never ask (no price to
  compare).
- **Gate.** `readerSession` offers each new segment list, and a chapter
  retranslation, to the `approve` dep after the cache lookup; nothing is sent until
  the reader taps Translate. Not now stops; Continue asks again. Single-paragraph
  retry and retranslate never ask. The reader screen rereads the threshold at each
  chapter start.
- **Usage screen.** Costs at list price per month, with the date the price was read;
  free-plan rows note that a free plan may cover them. The share of a free allowance
  (above) is step 2.
- **Checked.** Android emulator: settings threshold saved, usage and storage screens,
  delete one work, the gate with Not now / Continue / Translate (with a temporary
  priced stand-in for the on-device provider). iOS screens not checked yet.

---

## 11. Glossary

Fixed renderings for names, ships and fandom terms, per work, per fandom or global,
plus import of the glossaries the ao3-chinese community already shares. The feature
ships in step 2; step 1 leaves the slot in the prompt (section 7) and the
`glossary_rev` column in the cache.

**Storage (decided 2026-12-21, decision D1).** The glossary is the reader's own work and
worth backing up, unlike the cache, so it lives in `library.db` (CO3's backup copies
that file) through migration `from7to8` (`from6to7` is anchor progress). The cache
keeps only `glossary_rev`: a counter in a one-row `glossary_meta` table, bumped by
every glossary change, written into each translated paragraph.

**Data model** (in `library.db`):

```sql
CREATE TABLE IF NOT EXISTS glossary (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  scope       TEXT NOT NULL CHECK (scope IN ('global', 'fandom', 'work')),
  scope_key   TEXT,               -- AO3 fandom tag, or work id; NULL for global
  source_url  TEXT,               -- set for imported glossaries
  version     TEXT,
  maintainer  TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS glossary_entry (
  id             INTEGER PRIMARY KEY,
  glossary_id    INTEGER NOT NULL REFERENCES glossary(id) ON DELETE CASCADE,
  source         TEXT NOT NULL,   -- one line: line breaks become one space when saved
  target         TEXT NOT NULL,   -- one line too; equals source for kind 'keep'
  kind           TEXT NOT NULL CHECK (kind IN ('name', 'term', 'keep')),
  case_sensitive INTEGER NOT NULL,
  note           TEXT
);
```

**Which entries apply.** For a work: its work glossary, then glossaries whose fandom
matches one of the work's fandom tags, then global ones; the reader's own before
imported ones. The first definition of a source term wins, and longer terms match
before shorter ones (both rules as in ao3-chinese). Matching uses word boundaries only
where the term's edge character is a letter or digit, and adds simple English plural
forms for single words (ao3-chinese's `generateWordForms`).

**How terms reach the model.**

- LLM providers: the entries that occur in a batch (at most 40, longest first) go into
  the user message as a `<terms>` list (section 7); `keep` entries are listed as "leave
  as is". After the reply, each name's target is checked for in the translation, and
  misses are counted per glossary (shown in the glossary screen, no automatic fix).
  ao3-chinese instead replaces matches with opaque placeholders before sending and
  restores them after, with bisect-and-retry when the model drops a placeholder.
  Listing terms in the prompt lets the model place and inflect names naturally in
  Chinese sentences, which placeholders cannot; the cost is that adherence is not
  guaranteed, hence the check.
- Machine translation: `keep` and `name` entries are swapped for protected tokens
  that the engine is told not to translate, and the target is put back afterwards
  (details in section 5.4).
- Traditional Chinese: shared glossaries are almost all in Simplified Chinese. An LLM is
  told to write listed terms in the target script. For machine translation to zh-Hant,
  terms are converted with OpenCC (`opencc-js`, approved in 13.4).

**Importing ao3-chinese glossaries.** Their files are plain text, not JSON
(V-Lipset/ao3-chinese, `main.user.js` `parseCustomGlossaryFormat`, about line 24902, at
commit `0f7795d6`; GPL-3.0, so the parser can be ported with attribution):

```
版本号：1.0.1              <- required ("version"); also 维护者 / maintainer, 更新时间 / last_updated
词条                       <- "terms": case-sensitive names and proper nouns
Wakaba Mutsumi = 若叶 睦
Hypatia：伊帕希娅
通用词条                   <- "general terms": case-insensitive
Hypercube：异方晶
禁翻词条                   <- "forbidden terms": keep as written, one per line
EDGE
正则表达式                 <- "regex": pattern: replacement
\bWachm(?:ann|änner)\b: 守卫
```

| Their section | Imported as |
|---|---|
| 词条 / terms | `kind: 'name'`, case-sensitive |
| 通用词条 / general terms | `kind: 'term'`, case-insensitive |
| 禁翻词条 / forbidden terms | `kind: 'keep'`, target = source, case-sensitive |
| 正则表达式 / regex | skipped in the first version; the import summary says how many |
| `A B = 甲 乙` (the `=` form) | the full phrase, plus one entry per word when the word counts match (their rule) |

Parsing rules copied from theirs: separators `:` `：` `=` `＝` (first one outside
quotes), quotes protect punctuation in the source, `//` comments, trailing `,` or `，`
stripped, a missing version rejects the file. A quoted target is protected too: a `//`
inside it is not a comment, and quoting keeps a trailing `,` or `，` and quote marks
around the target.

- Where from: a pasted URL (only `raw.githubusercontent.com` and
  `cdn.jsdelivr.net/gh/...`, as ao3-chinese allows) or a local file. A "Browse" list
  reads their `glossaries/glossary-index.json` (fields `name`, `tags`, `url`,
  `maintainer`, `visibility`, `feedback`).
- Fetched only when the reader asks. Nothing is bundled: each file has its own author
  and no stated license. The glossary screen credits the maintainer and links to their
  feedback address. "Check for updates" compares `version`.
- On import the reader picks the scope; fandom scope is preselected when the index
  `tags` or the file name match the current work's fandom.
- The reader's own glossaries export in the same text format, so they can be shared
  back to that community. Sources are quoted when they hold punctuation, and keep
  entries also when they read as a section name; targets only for a trailing comma,
  ` //` or a leading quote mark. The quote pair is `"…"`, then `“…”`, then `'…'`,
  whichever closing mark the value does not contain. Line breaks in values are written
  as spaces. The format keeps no case setting and no note: on import, names and keep
  entries match case and terms ignore it.

Later: "Add to glossary" from a paragraph's long-press menu, offering the capitalised
names found in it; a character list drafted by the model (IDEA.md, "Later").

---

### 11.1 AO3 tags (step 2, designed 2026-12-21)

- **Which.** Fandom, relationship, character and additional (freeform) tags. Ratings,
  archive warnings and categories are a fixed AO3 vocabulary: they go into the language
  files as UI strings and never reach a provider.
- **Where.** Work cards in Browse, search results and the library, the tag list in the
  work details sheet, and the tag block on the work page. A translated tag shows the
  translation with the original in small muted text after it; links and filters keep
  using the original tag, so AO3 search is unchanged. Untranslated tags show the
  original until their translation arrives.
- **Sources, in order.** (1) The reader's glossaries: `name` and `term` entries that
  match a whole tag. (2) Relationship tags (`A/B`, `A & B`) are split and each name
  looked up the same way, then joined with the same separator. (3) Imported tag
  dictionaries in the ao3-chinese format, if the community publishes them (to check).
  (4) The provider, for what is left: tags asked for within 50 ms (a screen's tags) go
  in one batch per provider, target and glossary (tags are short; tags of works with
  different glossaries never share a batch), using the batch format of section 6 with
  each tag as a segment and a system note that these are fandom tags.
- **Cache.** In `translations.db`: `tag_translation(tag TEXT, target TEXT, translation
  TEXT, source /* glossary|dictionary|provider */, provider_id, model, created_at,
  PRIMARY KEY (tag, target))`. Tags repeat across works, so each is paid for once.
  Glossary-derived rows are recomputed when `glossary_rev` changes.
- **Switch and cost.** Off until the reader turns on "Translate tags" in translation
  settings (decision D4). It uses the active provider; usage is recorded like chapter
  calls (work and chapter ids empty). It never asks for approval (a screen of tags costs
  a fraction of a cent) but stops on halting errors like the reader.
- **Not in 0.1.0.** Card summaries and titles: added after 0.1.1, see 11.2.

### 11.2 Search results (added after 0.1.1)

- **What.** Titles of works in search results, Browse, the library and other work
  lists, and their summaries when the reader chooses "titles and summaries" and the
  summary is on screen. The translation shows first, the original after it; a summary
  has a "Show original" toggle.
- **Switch and provider.** Off until the reader turns on "Translate search results".
  The provider is the one used for reading, or any saved configuration, labelled
  free, free allowance or paid from the pricing table. If the chosen configuration is
  removed, nothing is sent (stored translations still show) until another is chosen.
- **What is sent.** Works AO3 lists as Chinese are never sent (a work with no language
  counts as Chinese when most of its title is Han script without kana or hangul).
  Machine translation and on-device engines read only English, so they get only works
  AO3 lists as English. A paid provider sends nothing once this month's spending has
  reached the monthly budget (checked at most once a minute).
- **How.** The tag translator with another text kind (`resultKind`): the same 50 ms
  batching, de-duplication, aborts when a card leaves the screen, and halting rules, a
  prompt for listed works, priority behind tags. One runtime per saved configuration,
  so reading and search results on the same one share a scheduler.
- **Cache.** `result_translation(field /* title|summary */, text, target_lang,
  translation, source, provider_id, model, glossary_key, created_at, PRIMARY KEY
  (field, text, target_lang))`, cache schema 4. Shown and deleted with the other
  translations in Storage.
- **A work's own page.** Its title, summary and chapter titles follow the same switch,
  provider, budget and language rules, and share the cache. Only the chapters near the
  screen are asked for. The number stays out ("12. "), and AO3's own "Chapter N" is
  written without a provider. A chapter row is one line: the original follows the
  translation only when both fit. "Translate this screen" in the page's menu does it with
  the switch off, for this visit; it says why when nothing can be sent, and turns into
  "Show original" once the page is translated.

### 11.3 Comments (added after 0.1.1)

- **What.** "Translate this comment" under each comment; nothing is sent until it is
  tapped. The translation takes the comment's place, with "Show original". Comments in
  Chinese or without words have no button.
- **How.** The translator of 11.2 with field `comment`, a prompt of its own, and the
  same provider and budget. A long comment is cut between paragraphs into parts of at
  most 1,400 characters and shown once every part has arrived. AO3 does not give a
  comment's language: Latin script is taken for English where an engine reads only
  English. Kept in `result_translation`.

## 12. Keys, provider setup and onboarding

This section changes key storage, so it is high-risk under `~/.claude/CLAUDE.md`:
Gemini review at commit (T1) and before push (T2).

**Storing keys.** One saved configuration per provider setup (a reader may keep
several, say DeepSeek for everyday reading and Claude for favourites, and choose one
per work). The configuration (preset id, base URL, model, options) lives in
AsyncStorage; the key lives only in the keychain:

```ts
Keychain.setGenericPassword(configId, apiKey, {
  service: `tandem.translation.${configId}`,
  accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY, // no iCloud Keychain, no backups
});
```

On Android, react-native-keychain keeps the secret encrypted with a Keystore key.
Section 2 notes how CO3 already stores AO3 credentials; the translation keys follow
the same wrapper.

Rules for the code:

- The key is read from the keychain right before a request and is not kept in React
  state, AsyncStorage, SQLite, logs, error reports (CO3's `JSErrorScreen`) or the
  reader WebView. Error text from a provider passes through a redactor that removes
  the key (also as a JSON string echo writes it: `"` and `\` escaped, `/` as `\/`) and
  any `Authorization`, `x-api-key`, `apikey` or `api_key` value before it is shown.
  `TranslationError.code` holds only identifier-shaped codes
  (`/^[A-Za-z0-9_.:-]{1,64}$/` or a number), never free-form provider text and never a
  value that contains the key.
- The key is sent only to the configuration's base URL, and a preset that needs a key
  sends no text without one (5.2). Editing the base URL of a saved configuration
  clears its key, so a stored key can never be redirected to a new host. A custom base
  URL shows "Your key will be sent to <host>" before saving.
- HTTP redirects. Every provider request goes through `guardedFetch` (`http.ts`):
  `redirect: 'error'`, `credentials: 'omit'` (the app's cookie store holds the AO3
  session), and a reply from another origin (scheme, host or effective port), or over
  anything but https, is refused. This JS check only refuses the reply; stopping the
  re-sent request is the job of the native guards below. React Native's fetch
  ignores `redirect`, and the native layer follows redirects itself. iOS replaces every
  request header on a redirect (`RCTHTTPRequestHandler`), so a header key does not
  travel there; Android's OkHttp keeps every header except `Authorization` on a
  cross-host redirect. On both, a 307/308 re-sends the body. So a key sent as
  `x-api-key` (Claude), `Ocp-Apim-Subscription-Key` (Microsoft) or a custom header
  (Android), or in the body (NiuTrans, both platforms), would follow a redirect from
  the chosen host to another one. Built 2026-12-21, for provider requests only (AO3
  pages rely on redirects): `guardedFetch` marks each request with `X-Tandem-Guard`
  and refuses any 3xx it receives; Android's `ProviderRedirectGuard.kt` (an OkHttp
  network interceptor in a client factory set in `MainApplication`) strips the marker
  and removes the `Location` of a redirect that leaves the first request's origin
  (scheme, host, port); iOS's `ProviderRedirectGuard.m` swizzles
  `RCTHTTPRequestHandler`'s `willPerformHTTPRedirection` to return no new request for
  such a redirect (it logs an error if React Native no longer has that method: check
  after every React Native upgrade). Same-origin redirects are followed. Checked on
  emulator-5554 and the iOS simulator against a public redirect test service.
- `http://` is allowed only for `localhost` and private LAN addresses (Ollama, LM
  Studio), and today neither platform permits it in release builds: Android blocks
  cleartext (CO3 enables it only in the debug manifest), and iOS App Transport Security
  blocks plain HTTP and, since iOS 17, connections to IP addresses. Local servers need
  `NSAllowsLocalNetworking` and `NSLocalNetworkUsageDescription` (the local network
  prompt) on iOS and a network security config limited to local addresses on Android.
  That is a separate, reviewed change, not part of step 1 (decision 5 in 13.4).
  The computer also has to listen on the network (`OLLAMA_HOST=0.0.0.0` for Ollama).
- Deleting a configuration deletes its keychain item.
- iOS keeps keychain items after the app is deleted. On the first launch after an
  install (no AsyncStorage flag yet), the app deletes any `tandem.translation.*`
  items left from an earlier install.

**First-time setup.** The first tap on the reader's translate button opens a short
setup sheet:

1. What happens: "You can translate on this phone for free, or connect a free or paid
   account with a translation provider. With an account, your key and the text you
   translate go only to that provider. Translations stay on this phone." plus the AO3
   stance line from section 1.
2. Pick a provider, grouped and ordered as in 4.4: free on this phone; free with an
   account; paid without a documented content filter; paid machine translation;
   providers that filter explicit content (badged); custom (OpenAI-compatible). One
   neutral line says each provider's own terms apply. Free cards show the allowance
   in chapters a day or works a month; paid cards show a price band per 100,000 English
   words. Every card shows the date its figures were read and its data-use line.
   Choosing "on this phone" skips steps 3-6 (it asks for the language download
   instead).
3. "Get a key" opens the vendor's key page (`keyUrl` in the preset) in the in-app
   browser CO3 already uses, with three lines of instructions.
4. Paste the key into a masked field with a paste button. Whitespace is trimmed; no
   format check beyond that (vendors change key formats).
5. Choose a model: the preset's recommended model preselected; "Load model list" where
   the vendor has a models endpoint.
6. Test: translate a fixed two-sentence sample written for the app (not from any AO3
   work) and show the result, the time taken and the tokens used. Errors map to plain
   advice: wrong key (401/403), no balance (402 or the vendor's balance error), slow
   down (429), cannot reach the server (network; a note that some vendors' China
   endpoints and international endpoints differ).
7. Target script: 简体中文 or 繁體中文 (default from the app language; Traditional uses
   Taiwan vocabulary unless the reader picks Hong Kong).

**Advanced options** (collapsed): base URL, free-text model id, temperature (hidden for
Anthropic, which rejects it), concurrency, requests per minute, batch size, "extra
instructions" appended to the system prompt (for example "use 你, not 您"), and extra
headers for proxies. Header names are limited to letters, digits and `-`, and values to
tab, printable ASCII and Latin-1 `\xa0`-`\xff`, the same rule `mergeHeaders` applies
when sending.

Step 1: everything in this section except the model-list button and multiple saved
configurations per work (one active configuration is enough to start).

As built (step 1 item 5, 2026-12-20):

- `keys.ts`. Service `tandem.translation.<configId>`; the item's username is a binding,
  `v1 <presetId> <resolved base URL>`. `readKey` returns the key only when the
  configuration's current binding matches exactly, so a key can never be sent to an
  endpoint other than the one it was saved for, even if the configuration in
  AsyncStorage was changed by other means. It never deletes: it may run with a stale
  config (an adapter built before an edit), so only `configStore`'s queue deletes. Options: iOS
  `WHEN_UNLOCKED_THIS_DEVICE_ONLY`; Android `AES_GCM_NO_AUTH`. `cloudSync` is never
  passed: react-native-keychain 10's iOS code treats any value, `false` included, as
  "synchronizable" (found on the Simulator: such an item cannot be read back). Keys
  are trimmed and must be 1-4096 printable ASCII characters; every error carries a
  fixed message, never the key.
- `configStore.ts`. Settings in AsyncStorage `TranslationSettings`
  (`{version: 1, configs, activeId, target}`, unknown fields dropped). Every change runs
  on one serial queue. A change of endpoint deletes the old key before the new
  configuration is written; removing a configuration deletes its key first. On the
  first launch of an install (no `TranslationInstallMarker`) every
  `tandem.translation.*` item is deleted; on later launches items with no
  configuration are deleted, but only if the stored settings parsed. If that start-up
  step fails, nothing is deleted, saving a key is refused, and the next save retries.
  Changes refuse to touch settings that exist but cannot be read (`ok === false`):
  they throw `bad_request` "Saved translation settings cannot be read" rather than
  replace them with defaults. `TranslationSettings` and `TranslationInstallMarker` are
  device-only (`DEVICE_ONLY_STORAGE_KEYS`): never exported in a backup zip and never
  replaced on import.
- Setup is two screens, not a sheet: `TranslationSettings` (More > Translation) lists
  configurations (in use, key saved or missing, use / edit / remove) and the target
  script; `TranslationSetup` walks intro > provider > configure, and editing opens
  configure directly. The reader's translate button will open it in item 7.
- The key field is masked with autofill and suggestions off. Leaving it empty keeps
  the saved key. When the base URL is edited the screen warns that the key will be
  removed and requires a new one; a custom host shows "Your key and the text will be
  sent to <host>" and asks again before saving.
- Cards show the free allowance, the price per million tokens (not yet a band per
  100,000 words: that needs item 8's estimate) and the date read. Preset names and
  notices are translated by keys derived from their English (`presetText.ts`, item 9).
- Test uses the typed key if any, else the saved one; 90 s timeout. Errors map to
  advice keys (`setup.ts` `adviceFor`); on-device advice is given only for errors
  raised by the on-device adapter, not for a remote provider's error that uses the
  same code. The provider's message is shown after redaction of the typed key.
- Checked on the Android emulator with fake keys: the key is in no app file in plain
  text and not in logcat; editing the base URL removes the keychain item; removing the
  configuration removes it too. On the iOS Simulator: a leftover item from an earlier
  install is deleted on the first launch after reinstall, and orphans on later
  launches. Real keys are tested by the user.

---

## 13. Step 1 scope, tests, open questions

### 13.1 Step 1, in order

Each item is its own commit; the first two fix CO3 code that translation builds on.

1. **Escaping serialiser** in `fetchChapter.js`: escape text and attribute values, write
   void elements without a closing tag. Fixes doubled line breaks as a side effect.
2. **Anchor progress**: migration `from6to7` adds `anchor_seg` and `anchor_offset` to
   `progress_entries`; the reader saves and restores by anchor and keeps writing the
   `progress` fraction (section 8.4).
3. **Provider layer**: types, the OpenAI-compatible and Anthropic adapters, Microsoft
   and DeepL, the free and paid presets of 4.4, scheduler, quota-exhausted handling. No
   UI.
4. **On-device translation**: native modules for Apple's Translation framework (iOS 18+)
   and ML Kit (Android), OpenCC conversion for
   zh-Hant, and the `onDevice` adapter.
5. **Keys and setup** (high-risk: Gemini review T1 before commit, T2 before any push):
   keychain wrapper, provider configurations, setup sheet, connection test.
6. **Cache**: `translations.db`, lookup, write, usage rows.
7. **Reader bridge and bilingual view**: segmenting, apply, modes, styles, states,
   long-press sheet, scroll keeping.
8. **Estimate and usage**: chapter estimate, threshold, usage screen, storage screen.
9. **Strings**: `zh-CN.json` renamed to `zh-Hans.json`, new `zh-Hant.json`, the missing
   keys filled, device-locale detection.
   As built (2026-12-21): `zh-Hant.json` is generated, so wording fixes go into
   `scripts/make-zh-hant.js`. Before the reader picks a language, the app follows the
   device (`main/storage/deviceLanguage.js`: Chinese by script, else by region; iOS
   preferred languages, Android's locale, then Intl); a saved `zh-CN` becomes
   `zh-Hans`. The translation target defaults to the app's Chinese. Onboarding shows
   简 / 繁 instead of flags. Preset names and notices go through `presetText.ts` keys
   (an FNV hash of the English), so an edited notice falls back to English. Checked on
   the Android emulator (switching, setup notices, onboarding); device-locale
   detection and iOS are covered by unit tests only.

Not in step 1: glossary, whole-work translation, AO3 tag translation, Google
Translation LLM, local servers over plain HTTP (decision 5 in 13.4), the blur style.

### 13.2 Tests

CO3's test setup is broken (the only test imports a missing `../App`;
`react-test-renderer` 19.1 against React 19.2). Step 1 replaces it with plain Jest unit
tests for the new module, which needs no new packages, and leaves UI tests for later.

- **Batch reply parser**: well-formed replies; missing, repeated and out-of-range ids;
  truncation without `<end/>`; code fences; markers lost or unbalanced; echoed source;
  refusals in English and Chinese; entity decoding.
- **Segmenter and marker restore**, on stored AO3 chapter HTML samples chosen by the
  user: `<br>` inside `<p>`, nested emphasis, work-skin markup, scene breaks, very long
  paragraphs, text already in Chinese.
- **Adapters** with a mocked `fetch`: the exact request body per preset (thinking
  switches, token field, no `temperature` where forbidden, `store: false`), and the
  mapping of every documented error to `ErrorKind`.
- **Scheduler**: 429 with and without `Retry-After`, pause and probe, no retry on
  401/402/403, cancellation on chapter change, one in-flight request per cache key.
- **Cache keys and estimate**: hash stability across whitespace and NFC forms; cost
  formulas against hand-computed values.
- **Key handling**: the redactor removes keys from error text; editing a base URL
  clears the key; nothing under `main/translation/` calls `console.log` with request
  bodies (a lint rule).

**Manual tests with real keys are the user's**, per the project rules: the setup
connection test per default preset, one chapter end to end per preset, the prompt
checks in section 7.4, and how often each provider blocks explicit works. For the free
options of 4.4 also: sign-up from the user's region, what the quota error looks like
when the allowance runs out, and on-device translation on a real iPhone (iOS 18+, both
strategies) and Android phone, since the simulator cannot run Apple's framework.

### 13.3 Before anything is pushed

Not part of translation, but the first push to a new GitHub repository would trigger
them, so they are listed here:

- CO3's `android-build` and `ios-build` workflows run on every push and tag and upload
  APKs signed with React Native's public debug key as downloadable artifacts. Rewrite
  them for the release key flow in `~/.claude/CLAUDE.md`, or disable them, before the
  first push. Do not push CO3's 21 tags. Remove `FUNDING.yml` (CO3's author) and
  `dependabot.yml`, or adjust them.
- Rename: app ids (`com.co3`, the iOS template id `org.reactjs.native.example.CO3`),
  names, icons and logos, strings, links, `fastlane/`; fix the hard-coded
  `/data/data/com.co3` paths that would silently break backups after the id change; add
  "unofficial" wording.
- ML Kit (Android on-device translation, 4.4): show the Google attribution its terms
  require where ML Kit output is shown, and declare its usage metrics (device, app,
  sizes; not text) in the privacy text, the Play Data safety form and any store label.
- GPL-3.0 and Apple's distribution terms are widely held to conflict, and CO3 has
  several copyright holders. With unsigned iOS builds only (the user's decision), this
  does not block anything now; it would block an App Store or TestFlight release.

Status 2026-12-21:

- Done: CO3's build, release, funding and Dependabot files removed; `ci.yml` (type-check,
  tests, advisory lint, no secrets) and a least-privilege `codeql.yml` that builds no
  app. Release APKs are built and signed locally with `scripts/build-release-apk.sh`
  (release key from the Keychain, pinned certificate check). Display name Tandem, new
  icons (`scripts/make-icons.swift`), strings, links, `fastlane/` text, "unofficial"
  wording and CO3 credit on the About screen; database paths derived at run time.
  "Translated by Google" follows the provider that made the text shown (reader, tags,
  setup test); `PRIVACY.md` covers ML Kit's metrics. Provider redirect guard (section 12).
- Left for the user: the final app id and iOS bundle id (they depend on the GitHub
  account; changing them later makes a new app), the version name (still CO3's
  `V0.1.0-RC1`), the first push without CO3's tags (`git push origin main`, never
  `--tags` or `--follow-tags`), and a Play Data safety form if the app is ever listed
  on Play.

### 13.4 Decisions (2026-12-19)

The user answered the open questions on 2026-12-19. Where they left the choice to the
implementer, the reason is given.

1. **CO3 `V0.1.0-RC2`: not now (implementer's call).** RC2 is unreleased and still
   changing; rebasing onto it means redoing gate 0 for React Native 0.86 and
   `react-native-nitro-sqlite`, possibly more than once. Instead, translation lives in
   the new `main/translation/` module and touches CO3 files only at small, marked
   hook points (serialiser, bridge injection, progress columns, settings entry), so a
   later merge of the released RC2 conflicts in few places. Revisit when CO3 releases
   it.
2. **Default recommendation: free models or free translation services.** The setup
   sheet leads with options that cost nothing (on-device first, then free accounts);
   paid providers follow. Within each group, services without a content filter come
   first and filtering services last. Region is left to the reader: no detection, no
   hiding, no judging providers' regional terms. Section 4.4 has the options and the
   reasoning. The ML Kit dependency for Android was approved the same day.
3. **`@anthropic-ai/sdk`: approved.** The Claude adapter uses the official SDK,
   non-streaming `messages.create`. Implementation first checks that it runs under
   Hermes (no Node built-ins); if it does not, the `fetch` adapter in 5.3 is the
   fallback and the user is told.
4. **OpenCC: approved** (`opencc-js`). Used for Traditional Chinese: converting
   Simplified glossaries on import, converting UI strings to make `zh-Hant.json`
   (reviewed by hand), and, for providers that only output Simplified, an optional
   conversion of the result.
5. **Local servers over plain HTTP: not in step 1 (implementer's call).** Supporting
   them means relaxing iOS App Transport Security and Android cleartext rules for local
   addresses and adding the local-network permission prompt, for a feature few readers
   would use. HTTPS custom endpoints work in step 1; plain-HTTP local servers are a
   later, separately reviewed change.
6. **Summary and notes are translated by default**, together with the chapter text and
   chapter title. Each can be turned off in settings.
7. **0.1.0 follows the full plan (decided 2026-12-21).** The first release has all of
   plan steps 1 and 2 (glossary, whole-work translation, cost estimate, AO3 tag
   translation) plus the release work of 13.3, not step 1 alone.

### 13.5 Parked ideas (not scheduled)

Ideas the user wants kept but not worked on yet.

- **Free service outside a work, paid inside (2026-12-21).** A switch: text shown
  before a work is opened (search results, work cards, their summaries and tags) goes
  to a free service, and the chapter text the reader opens goes to the paid
  configuration, so browsing costs nothing. Notes for when it is picked up:
  on-device translation (4.4) is already free and needs no account, so it is the
  natural default for the outside role; free tiers that need a key (Google Cloud
  Translation v2, 500,000 characters a month; Microsoft's free tier) are the other
  choice. The keyless Google Translate web endpoint used by some extensions is
  undocumented and can stop working or be throttled without notice, so it is not a
  candidate. Needs configurations to have roles (outside / reading) instead of one
  active id, and the outside text only exists in the UI once tag and card translation
  (step 2) do.

### 13.6 Step 2, in order (planned 2026-12-21)

Collected from the "step 2" notes in sections 3, 6, 7, 8, 9, 10 and 11. Each item is
its own commit, as in step 1; sizes are rough (S a day or less, M a few days, L a week).
0.1.0 needs all of it (decision 7), then the release work of 13.3 (plan step 3).

1. **Design the gaps (doc only, S). Done 2026-12-21:** 6.5 (whole-work), section 11
   storage (D1), 11.1 (tags); decisions D1-D4 below taken the same day. As planned:
   - *AO3 tag translation*: there is no section for it yet. Decide which tags (fandom,
     relationship, character, additional; warnings and ratings are fixed strings), where
     they show (work cards in browse, search and library, the work page), whether the
     glossary and a shared tag dictionary come first and the provider only for the
     rest, the cache (tags repeat across works: one table keyed by tag text and target),
     and what a card shows while a tag is untranslated.
   - *Whole-work translation*: the job model (one job per work, chapters in order,
     resumable after the app is killed), how it fetches chapters through CO3's download
     code, its place in the scheduler (only when nothing else waits, 6.4), the dialog
     with the estimate and Start (10), and what the reader sees per chapter.
   - *Glossary storage*: section 3 says `library.db` (backed up with the library),
     section 11 says the cache's database. Pick one. `from6to7` is taken by anchor
     progress (item 2 of 13.1), so a `library.db` table needs `from7to8`.
2. **AO3 request pacing (S-M). Done 2026-12-21.** AO3 throttles by IP at 300 requests
   per 300 s (otwarchive `config/initializers/rack_attack.rb`); a throttled request
   gets 429, body "Retry later", and `Retry-After` = seconds left in the window. (The
   "Retry later page" is that 429, not a separate case.) As built, `main/web/ao3Pace.js`
   behind `getUrl`:
   - interactive requests are never delayed; during a pause they fail at once with
     `RateLimitedError` and do not reach AO3; one toast per pause tells the reader;
   - bulk requests (`noWebview` callers: downloads, library update; whole-work jobs
     will pass `{ bulk: true }`) run one at a time, 2 s apart at least (half of AO3's
     budget), wait out a pause up to 10 min, retry once after a 429, and give up on a
     request that has not answered in 3 min; they accept an `AbortSignal`, and one
     cancelled before it is sent is dropped without reaching AO3;
   - gaps and 429 pauses run on an elapsed clock that never goes backwards, so a wall
     clock set back cannot stretch them;
   - ky no longer retries 429 itself (it waited out `Retry-After` without limit) and
     waits at most 30 s on other `Retry-After` statuses.
   Review found that a failed or error-page fetch made `fetchWorkFromWorkID` take its
   "one-shot" branch and delete the work's stored chapters. Now `fetchChapters`
   throws on a failed request or a page with no chapter index (AO3 lists even a
   one-shot there), `workPageCheck.js` refuses to save a page that is not the work or
   that lists no chapters while several are posted, and the whole-work view (no
   chapter menu) falls back to the index. Not paced: the few AO3 calls outside
   `getUrl` (comments, kudos, bookmarks, login, search suggestions). Checked on the
   emulator against a local 429 server and on AO3 itself.
   Later (after 0.1.1), against AO3's terms and its download FAQ: library updates
   check only works in the library (not every work ever opened), the bookmark import
   no longer resets cached works to chapter 0 (it made every run re-check them), a run
   stops after five AO3 or network failures in a row or at once on a 429, and only one
   runs at a time; bulk requests get no ky retries (each went out inside the same pacer
   slot) and interactive ones at most one; search suggestions, comments and the login
   token fetch go through the pacer as interactive requests; global search waits for
   two characters before searching works; one-shot comments are paged. The "Download
   as EPUB/PDF" export uses the link AO3 puts on the work page (`work.<format>` got a
   301), goes through the pacer, and writes to the cache folder before replacing the
   file in Downloads. The chapter download queue no longer passes `true` where an
   `AbortSignal` belongs. Every request the app makes itself sends
   `main/web/userAgent.js` (the real system plus `Tandem/<version>`) instead of Chrome
   91 on Windows or the HTTP library's default. The login screen says the app is not
   AO3's, where the password goes, and that an account is optional; one pause notice
   is shown per pause (`main/web/pauseNotice.js`).
3. **Glossary data and matching (M). Done 2026-12-21.** `main/translation/glossary/`:
   `store.ts` (tables of section 11 in `library.db` via `from7to8`, one transaction
   per change, each bumping `glossary_meta.rev`; entries are only written while their
   glossary exists, since foreign keys are off) and `match.ts` (`applicableEntries`,
   `findTerms`: the rules above, on NFC text, one claim flag per position). A
   case-sensitive entry and a case-insensitive one that differ only in case are two
   terms; where both match, the earlier claims the text. `loadForWork` reads the
   revision before the entries, so a race can only mark paragraphs stale. The
   Electron build's database shim has no `sqlBatch`; glossaries are mobile-only.
4. **Glossary in translation (M). Done 2026-12-21.** As built: `readerSession` lists
   each batch's hits (`findTerms`, at most 40) for the prompt, stores the glossary
   revision with each cached paragraph and counts glossary names the translation did
   not use (`glossary_stats`, shown by item 5). DeepL and Microsoft get names and keep
   entries as `<span translate="no" class="notranslate">` (a name as its translation,
   in Traditional characters for zh-Hant). NiuTrans and on-device translation take
   plain text and get no protection. Known limits: the reader's saved works carry no
   fandom tags yet (`workContext` passes none), so fandom glossaries apply only once
   item 9 or 5 supplies them; a Traditional glossary target is not converted back for
   a zh-Hans check. Planned text: The `<terms>` block for LLMs (at most 40 per batch,
   longest first, rules appended only when present), the adherence check with miss
   counts, protected tokens for machine translation (5.4), OpenCC conversion of terms
   for zh-Hant machine translation, `glossary_rev` in cache writes.
5. **Glossary screens and import (M). Done 2026-12-21.** As built: Settings >
   Translation > Glossaries (list, enable, names-used share once 10 names were checked)
   and a glossary screen (name, scope, entries with search, share as text, update an
   imported glossary when its version changes, delete). Import from a GitHub raw or
   jsDelivr link, a text file or the community index. The parser
   (`glossary/textFormat.ts`) was written from the documented format, not ported, so no
   ao3-chinese code is copied; a quote protects a quoted source, and a quoted target
   from `//` comments (an apostrophe in "Girls' School" is not a quote). A line named
   like an Object prototype member (`constructor`, `__proto__`) is read as an entry,
   not a section. Checked against their BanG Dream file: 217 entries.
   The paragraph sheet offers the paragraph's capitalised names (`candidates.ts`) for
   the work's own glossary, which the session takes for the next batches
   (`setGlossary`). The reader menu links to the glossaries with the work's tags. CO3
   stores tags without their kind, so all of a work's tags are offered as fandoms.
   Planned text: List and edit per work, fandom and global;
   import of ao3-chinese text files (port `parseCustomGlossaryFormat` with GPL
   attribution; regex section skipped and counted); "Add a name to the glossary" in the
   paragraph sheet (8.3).
6. **Stale translations (S). Done 2026-12-21.** As built: `glossary_rev` now holds a
   per-paragraph key, a hash of the glossary hits for that paragraph (NULL when none,
   and always NULL for NiuTrans and on-device translation, which take no terms). So a
   change to a glossary marks only the paragraphs whose terms it changes, and
   switching between engines that take terms marks nothing. A glossary-stale paragraph
   gets a small "Update with glossary" chip that retranslates it; an older prompt
   version only counts. The translation menu offers "Update N paragraphs translated
   with older settings" (`retranslateStale`). Adding a name in the reader marks the
   paragraphs that contain it at once. Planned text: A cached paragraph whose prompt version or glossary
   revision is older than the current one gets a small badge and retranslates on tap
   or with the chapter (section 9).
7. **Whole-work translation (L). Done 2026-12-21.** As built: `translation_job` in
   `translations.db` (schema version 2); `main/translation/wholeWork/` holds the job
   store, the runner (one reader session per chapter at `priorityBase` 1,000,000 with
   its own scheduler tag, so the job and the reader never cancel each other's requests)
   and the controller (one job at a time, oldest first; runner writes guarded by the
   job's `created_at`; the runner never writes `running`, so a pause stands). Pause
   changes only a running job. After a pass fails (for example the database refuses
   writes), the loop backs off 5 s, doubling up to 5 min; a kick (start, resume,
   foreground) or the background ends the wait early. `WholeWorkHost` at the app root
   segments in a hidden WebView whose page has `default-src 'none'` and only the
   reader's injected scripts; the word replacer moved to `main/reader/wordRules.js` so
   both see the same text. A chapter whose paragraphs still fail after the scheduler's
   retries gets one more pass, unless every paragraph failed; at most 2% of its
   paragraphs (at least 1, under half) may then stay failed, more pauses the job
   (`failed`). The dialog (work page menu) estimates from AO3's word count at 5.5
   characters a word and 300 a paragraph (`estimateWork`), counting chapters with any
   translation as done, and then notes that partly translated chapters are not counted.
   When every chapter already has some translation, it shows the whole-work estimate as
   an upper bound for Check again, with the allowance and budget checks. The per-batch
   overhead uses the work's own context, the same as the job's. The monthly budget is a
   new setting (`monthlyBudget`, 0 is none).
   Checked on emulator-5554 with on-device translation: 8 chapters, pause, resume,
   background stop and return, and the reader opening a job's chapter sends nothing.
8. **Estimate calibration and free allowances (S-M). Done 2026-12-21.** After five calls with a model,
   the output ratio comes from `translation_usage` (`recentOutputRatios`); free presets
   show the share of their allowance used today or this month ("at least", 10).
   As built: `calibratedOutputRatio` (output tokens per source character over the last
   20 calls, skipping calls that report zero output tokens, clamped to 0.05-5)
   replaces both the start ratio and the reasoning multiplier, since providers report
   billed reasoning in their output tokens; such an estimate is not marked rough.
   `allowance.ts` counts a daily allowance from 00:00 UTC and a monthly one from the
   first of the calendar month in UTC (the provider does not say which day); neurons
   come from per-model `neurons` rates in the preset (required for, and only for, a
   neurons allowance). The whole-work dialog shows the allowance for any model of a
   preset with a free allowance, priced or not, what the job needs of it and a warning
   when that is more than is left; the usage screen lists each free preset used in its
   current period. The reader asks about a free-plan preset like any priced one
   (10.1), and its prompt shows no share.
9. **AO3 tag translation (M-L). Done 2026-12-21.** As designed in item 1. As built:
   `main/translation/tags/` (vocabulary, resolve, store, translator) and
   `screens/translation/tagTranslation.jsx` (`useTagTranslations`, `TagText`), wired
   into `BookDetailsModal`, the details sheet that cards and the work page open (CO3
   shows no tags elsewhere, so only the tags of an open sheet are paid for). Ratings,
   warnings and categories come from `ao3_*` language keys in the target language;
   a whole-tag glossary match (a `keep` entry keeps the tag) or a relationship whose
   every side is in the glossary is computed when shown and never stored; the rest
   goes to `tag_translation` (schema version 3, keyed by tag and target, with the
   glossary terms the tag got as `glossary_key`) and then to the provider: tags asked
   for within 50 ms in one batch per provider, target and glossary, with
   `purpose: 'tags'` (its own prompt rules; the prose checks of 6.2 do not apply),
   priority 1 in the shared scheduler, usage recorded without work or chapter. A
   declined tag is not sent to the same provider, model and instructions again for 30
   days, kept across restarts in AsyncStorage (`TranslationDeclinedTags`); deleting all
   translations clears it. Other failures wait 10 minutes. A halting error, including a
   scheduler stopped by repeated rate limits (`rate_limit`), stops tag requests until
   the provider changes or the scheduler runs again, instead of the 10-minute wait.
   Tags no open screen still waits for are not sent: a batch still queued in the
   scheduler is taken back (each tag batch has its own scheduler chapter id,
   `ao3-tags:<n>`), and a request already sent is left to finish and cached. The storage
   screen counts and deletes tag translations. Checked on emulator-5554 with on-device
   translation; its quality on fandom names is poor ("Related Fandoms").

**Decisions for step 2** (decided by the user on 2026-12-21: the first option of
each, as recommended; the rejected option follows "rejected"):

- **D1 Glossary storage**: `library.db` via `from7to8`, backed up with the library.
  Rejected: `translations.db`, not backed up.
- **D2 When whole-work jobs run**: only while the app is open (works on iOS and Android
  alike, no background-network rules). Rejected: also in the background on Android
  through CO3's background task.
- **D3 Segmenting chapters for whole-work jobs**: a hidden WebView running the reader's
  own scripts (identical hashes by construction). Rejected: a port of the segmenter to
  the JS DOM parser, which would have to be kept identical by tests.
- **D4 Tag translation default**: off until turned on, using the active provider
  (readers pay for nothing they did not ask for). Rejected: on by default with
  on-device translation, free but rougher.

Optional, decided when step 2 is otherwise done: the blur style (8.2), automatic term
extraction (7.4, about 30% more tokens), Google's Translation LLM through v2 (5.4),
plain-HTTP local servers (decision 5, a separately reviewed change).

Carried over from step 1: the item 8 and 9 screens on the iOS Simulator; device-locale
detection on real devices; the native redirect guard (section 12) before release; the
user's manual tests with real keys (13.2). The parked idea in 13.5 needs item 9 first.

---

## 14. Sources

All read on 2026-12-19. Detailed notes, with per-claim citations, are in
`docs/design/research/` (see its README).

**Open-source translators** (GPL-3.0; code may be reused with attribution):

- kiss-translator, `fishjar/kiss-translator` at `6dd7ef79d0f0c6d06166df81d1d8e6b5184cfa2c`
- Read Frog, `mengxi-ream/read-frog` at `47d84a38b2b0dadcfe3db3a43c1932c2a2ed0629`
  (its `@read-frog/providers` package has no licence and is not reused)
- ao3-chinese, `V-Lipset/ao3-chinese` at `0f7795d6c446a6524ddedb08227e6c75fc5dee7f`,
  including `glossaries/glossary-index.json`

**Immersive Translate** (proprietary; ideas only, nothing copied):

- `immersive-translate/immersive-translate` at `df16091` (extension 1.36.5): bundled
  configuration, UI strings, CSS
- `immersive-translate/prompts` at `7cb30f4`: `plugins/ao3.yml` (AO3 expert v1.1.9) and
  its tests
- https://immersivetranslate.com/docs/ (usage, prompts, advanced, FAQ, changelog);
  https://immersivetranslate.com/zh-Hans/webpage/ao3-website-translator/;
  https://immersivetranslate.com/blog/ao3-translation-guide/
- GitHub issues #760, #1311, #1511, #2440, #2591, #2622, #3010, #3376, #3504, #3689,
  #4120

**LLM vendors** (official documentation):

- Anthropic: the `claude-api` skill (model table cached 2026-11-03); Messages API,
  prompt caching, refusals
- OpenAI: developers.openai.com/api/docs (models `gpt-6-luna`, `gpt-5.4-nano`; chat
  completions; prompt caching; data controls)
- Google Gemini: ai.google.dev/gemini-api/docs/openai, pricing and model pages
- DeepSeek: api-docs.deepseek.com (pricing, thinking mode, JSON mode, context caching,
  updates)
- xAI: docs.grok.com; Mistral: docs.mistral.ai; Groq: console.groq.com/docs;
  Together: docs.together.ai; OpenRouter: openrouter.ai/docs; Cerebras:
  inference-docs.cerebras.ai; Ollama: docs.ollama.com; LM Studio: lmstudio.ai/docs
- Alibaba Model Studio: help.aliyun.com/zh/model-studio and
  alibabacloud.com/help/en/model-studio (pricing, regions, error codes, OpenAI
  compatibility)
- Moonshot Kimi: platform.kimi.ai/docs; Zhipu: docs.bigmodel.cn; Z.ai: docs.z.ai;
  Volcano Ark: ark.volcengine.com docs; BytePlus: docs.byteplus.com; MiniMax:
  platform.minimax.io/docs and platform.minimaxi.com/docs; SiliconFlow:
  docs.siliconflow.cn, docs.siliconflow.com; ModelScope: modelscope.cn/docs

**Machine translation** (official documentation):

- DeepL: developers.deepl.com (translate, glossaries, limits, OpenAPI spec), DeepL terms
- Google Cloud Translation: docs.cloud.google.com/translate/docs (Basic v2, API keys,
  quotas, pricing, Translation LLM)
- Microsoft Translator: learn.microsoft.com/azure/ai-services/translator (v3.0
  translate, `2026-06-06`), Azure Retail Prices API

**Free options** (4.4): developer.apple.com/documentation/translation;
developers.google.com/ml-kit/language/translation (and its terms and Android data
disclosure); developers.cloudflare.com/workers-ai (pricing, limits, OpenAI
compatibility, data usage); console.groq.com/docs (rate limits, your data, legal);
ai.google.dev/gemini-api/terms; openrouter.ai/docs; learn.microsoft.com Azure
Translator pricing; docs.bigmodel.cn (pricing, rate limits, FAQ); niutrans.com API
docs. Per-claim URLs are in the research notes.

**Platform**: react-native-sqlite-storage README (storage locations); Android network
security configuration and Apple App Transport Security documentation.
