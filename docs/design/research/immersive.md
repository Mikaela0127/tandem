# Research: how Immersive Translate (沉浸式翻译) handles AO3

Read 2026-12-19. Purpose: borrow ideas (not code, not text) for Tandem. Immersive Translate is
proprietary: neither GitHub repo below has a license (GitHub API `license` is null / 404), so all
prompt content below is paraphrased; only short phrases are quoted.

## Sources and provenance

| Id | Source | Notes |
|---|---|---|
| S1 | https://immersivetranslate.com/zh-Hans/webpage/ao3-website-translator/ | Marketing page (zh-Hans). Fetched live. |
| S2 | https://immersivetranslate.com/blog/ao3-translation-guide/ | Vendor blog, dated 2026-07-06. Promotional. |
| S3 | https://immersivetranslate.com/ao3 | English marketing page. |
| S4 | GitHub `immersive-translate/prompts` @ `7cb30f450825d314fcbca6b21ce54bbc492c620c` (2026-12-17) | `plugins/ao3.yml`, `plugins/__tests__/ao3.test.yml`, `plugins/fiction.yml`, `README-EN.md`. No license. |
| S5 | GitHub `immersive-translate/immersive-translate` @ `df16091103cf902fcca63b0364b16a7b9f795c08` (2026-12-15, "update dist"; manifest version 1.36.5) | `dist/chrome/default_config.json` (bundled config), `dist/chrome/locales/en.json` (UI strings), `dist/chrome/styles/inject.css`, `dist/chrome/content_main.js` (minified; only facts extracted). No license. |
| S6 | Official docs: `/docs/usage/`, `/docs/prompts/`, `/docs/advanced/`, `/docs/faq/`, `/docs/services/openai/`, `/docs/installation/`, `/docs/features/webpage/`, `/docs/features/hover/`, `/docs/CHANGELOG/` (all under https://immersivetranslate.com) | Fetched live except webpage/hover (saved copies, see below). |
| S7 | Built-in AO3 glossary on the vendor CDN: `https://assets.immersivetranslate.cn/static/terms/meta/ao3.json`, `.../glossaries/ao3_zh-CN.csv` | URL pattern `static/terms/meta/<id>.json` and `glossaries/<id>_<lang>.csv` taken from `content_main.js` (S5). |
| S8 | GitHub issues in `immersive-translate/immersive-translate`: #279, #760, #1311, #1511, #2440, #2591, #2622, #3010, #3376, #3504, #3689, #4120 | User reports and maintainer replies. |

Provenance check of material saved earlier in the scratchpad:

- `pages/ao3.yml` is byte-identical to `plugins/ao3.yml` in S4 (verified with `diff`).
- `pages/prompts-readme-en.md` is identical to `README-EN.md` in S4.
- `pages/changelog-en.txt` matches the live `/docs/CHANGELOG/`: newest entry "1.36.5 Release (2026-12-15)",
  and seven spot-checked entries were found live under the same versions.
- `pages/doc-*.txt`, `pages/svc-*.txt`: text dumps of immersivetranslate.com docs pages (titles and
  navigation match). Installation and webpage pages were re-checked live; `svc-*` pages were not
  re-checked one by one (`svc-claude.txt` is only a stub pointing to Anthropic docs).
- `dl-config/default_config.json`: NOT the GitHub copy. It carries `buildinConfigUpdatedAt:
  2026-12-18T11:46:35Z` and `latestVersion: 1.36.5`, so it is probably the remotely served config,
  but its URL is not recorded, so I did not rely on it. It differs from the S5 copy only in `rules`,
  `advanceMergeConfig`, `translationServices.deepseek(-pro).proModel` and two metadata keys; the AO3
  rule and the AO3 preset are identical in both.

Fresh copies used for this note are in `scratchpad/imm/` (prompts/ and ext/).

---

## 1. Bilingual presentation

**Placement.** Default `translationMode: "dual"` and `translationPosition: "after"`: each translated
paragraph is shown directly after its source paragraph (S5 default_config; S2 says the translation
sits under each foreign paragraph without overwriting it). A setting "Translation first, original text
follows" flips the order per paragraph (S5 en.json `translationPosition`). The translation lives in a
`<font class="immersive-translate-target-wrapper">` node (`targetWrapperTag: "font"`) with either a
block wrapper (spacing `--immersive-translate-translation-spacing`, default 8px top margin) or an
inline wrapper for short text; `wrapperPrefix/Suffix: "smart"` decides (S5 config + inject.css). The
renderer keeps three paragraph states: original, dual, translation-only (S5 content_main.js state
transitions "original/dual/translation").

**Styles ("translation themes").** 24 themes documented in `/docs/advanced/` (S6) and labelled in
en.json (S5): none, grey ("Black Gray", text colour #2f4f4f), dashed/dotted/thinDashed/wavy and
native* underlines, underline, dashedBorder, solidBorder, dividingLine, highlight (yellow background),
marker, marker2, blockquote, weakening, italic, bold, paper (white paper shadow), opacity, background,
and `mask` = "Blur effect (learning mode)" (translation blurred until hovered). Every theme colour is
a CSS custom property, e.g. `--immersive-translate-theme-underline-borderColor` (S5 inject.css).
Per-site themes via `translationThemePatterns`; custom CSS via `injectedCss` (S6 advanced). The font
for translations can be chosen from a list (`translationFonts`), spacing became adjustable in 1.32.5,
and the mobile app gained quick style settings (bold, underline, colour, background) in 1.23.8 (S6
changelog). When source and target share a writing system (zh-CN to zh-TW) a special style is used
(`sameLangTranslationTheme: "background"`, changelog 1.13.1) and translation-only becomes the default
for that pair (changelog 1.9.3). The default theme appears to be `none` in code (not confirmed).

**Translation-only mode and toggling.** Popup button left of "Translate" switches bilingual vs
translation-only; "More > Show Translation Only" also exists (S6 usage, webpage, FAQ). Since 1.9.3 the
mode chosen in the panel is remembered; exceptions per language and per site
(`translationModeLanguagePattern`, `translationModeUrlPattern`) (S6 changelog 1.9.1/1.9.3). Shortcuts:
Alt+A translate / show original, Alt+W whole page, Alt+S side panel; a "toggleOnlyTransation" shortcut
exists but is unbound by default (S5 `shortcuts`). On touch devices a four-finger tap toggles page
translation by default (`touchShortcutsToggleTranslatePage: "fingers.4"`); other gestures (swipe,
double/triple tap) are opt-in (S5; changelog 1.1.6). Hover translation: hold a modifier over a paragraph
(docs say Shift, S6 hover; the bundled config's `mouseHoverPreferenceKey` is "Ctrl", S5). In
translation-only mode, hovering restores the original text (changelog 1.33.3 fixes a bug where this
hover-restore made paragraphs vanish).

**AO3 adapter (site rule `id: archiveofourown`, S5 default_config `rules`)**, matches
`archiveofourown.org` and `ao3-cn.top`:

- Excluded from translation: `.meta` (the work-page tag block: rating, warnings, categories,
  fandoms, relationships, characters, additional tags, language, series), `.navigation`, `.byline`
  (author), `.pagination`, `.datetime`, `.stats`, `#add_comment` (comment form), `#footer`, and the
  "Summary"/"Notes" headings (`.summary > h3`, `.notes > h3`).
- Therefore translated: chapter text, chapter titles, summary body, notes body. Comments (`#comments`)
  are not excluded by the rule; only the comment form is (marketing pages S1/S2 claim comments and tags
  are filtered; config only partly supports that, see "Unverified").
- AO3-specific tweaks: `.notranslate` and `[translate=no]` are removed from the default exclusions on
  AO3; `<sub>` is translated instead of kept original, with a CSS fix for its line height; `em` is
  removed from `skipBuildContainerSelectors` (italic text; matches bug #3689 where full-page translate
  skipped italic passages on AO3); `longBuildPageLength: 1000` (vs 50 globally; semantics unclear).
- AI batch policy on AO3: `sameTextFallback: true` (if the model returns the source unchanged for
  items of at least 4 characters, fall back) and `enableArticleTerminology: true` (automatic per-work
  term extraction, see section 3). In-app copy calls Smart Term Extraction "experimental and available
  on AO3" (S5 en.json `description.enableAIContextArticleTerminology`).
- An "AO3 Premium Translation" preset exists (`accurateConfigs.AO3`, disabled by default): it locks
  the site to the vendor's paid DeepSeek service with the AO3 expert, AI context and the built-in AO3
  glossary, also matching mirror domains and the vendor's ebook reader (S5).
- AO3 EPUB route: download EPUB from AO3, translate it bilingual or single-language, import to an
  e-reader (S3).

## 2. Segmentation and request limits

**Paragraph detection** (S5 `generalRule`, S6 advanced): block vs inline tag lists decide paragraphs;
`paragraphMinTextCount: 2`, `paragraphMinWordCount: 1`, `blockMinTextCount: 24`,
`blockMinWordCount: 4`; minimum characters to translate a paragraph is a user setting ("default 4",
changelog 1.1.0). Code, `pre`, math, `sup`, `img` etc. are "stay original" tags; email addresses and
prices are regex-skipped. Lazy translation: the first `immediateTranslationTextCount` (4999) characters
translate at once, the rest as they scroll into view (`translationStartMode: "dynamic"`, deferred render
with 35% bottom margin); an option "Immediately translate to the bottom" exists but the UI says it is
not recommended (S5 en.json).

**Long paragraphs.** Per-service `maxTextLengthPerRequest` caps characters per request; Enhanced mode
has `textLengthPerItem: 200` and "Text that is too long is still split automatically" (S5 en.json).
Optional "automatic line wrapping for long paragraphs" inserts breaks after sentences for readability
(display only). Changelog 1.22.7 "Enhanced accuracy in segmenting long paragraphs" (S6).

**Inline markup ("rich text").** `enableRichTranslate` preserves links and styles by sending HTML and
asking the model to place tags (`{{html_only}}` hint). For AI services it is ON in translation-only
mode but OFF in bilingual mode (`dualEnableRichTranslate: false`) because, per the UI, rich text "may
affect translation quality" (S5 en.json `description.aiDualEnableRichTranslate`). DeepL uses
`tag_handling: smart`. Placeholders for protected spans: `{` `}` for OpenAI, `{{` `}}` for Claude.
Complaint #4120 (2026-10): HTML restored in the wrong place.

**Limits per engine** (S5 bundled config; field labels from en.json: `limit` = "Max requests per
second", `maxTextLengthPerRequest` = "Maximum text length per request", `maxTextGroupLengthPerRequest` =
"Maximum number of paragraphs per request"):

| Engine | req/s | chars/request | paragraphs/request | other |
|---|---|---|---|---|
| Google (free web API) | 20 | - | 50 | concurrency 50, timeout 15 s, retry 2 |
| Bing / Microsoft (free) | 20 | 1800 | - | timeout 10 s, retry 2 |
| DeepL | 10 | 1800 | 50 | timeout 30 s, tag_handling smart |
| DeepLX | 3 | - | - | users report missing output above 1 paragraph/request (#2440) |
| OpenAI | not set in config; docs: default 10 since 0.5.0, recommend about 5 | - | 4 | interval 1350 ms, timeout 101 s, fallback enabled |
| Claude | 0.3 | 2000 | 4 | temperature 0, `max_tokens` 4096, `anthropic-version: 2023-06-01`, `anthropic-dangerous-direct-browser-access: true`, path `/messages` |
| Gemini | 0.2 | 3000 | 4 | retry 1 |
| DeepSeek | 10 | - | 4 | timeout 200 s |
| OpenRouter / Ollama / Azure OpenAI | 5 | - | 4 (Ollama not set) | |
| Groq | 4 | - | - | |
| Custom AI (generic) | - | - | 4 | |
| AO3 expert override | - | - | 4 | |

**Two AI batch modes** (S5 en.json + config):

- *Compatibility mode* (legacy): paragraphs joined with `\n\n%%\n\n`; the system prompt tells the model
  to echo `%%` between translations; recommended max 4 paragraphs, because "larger values are more
  likely to cause missing, misaligned, or truncated output". Issue #1511 (2024) shows `%%` leaking
  into the page and paragraph misalignment when the model did not keep the separators.
- *Enhanced mode* ("recommended"): each item gets an id title line, the list ends with a sentinel
  line, and the model must return every id exactly once (any order), or fill a native response schema
  when the API supports one. The UI says it "automatically verifies paragraph completeness, retries
  only missing content, and adjusts batch size". Defaults: 8 items per request (cap 32),
  `recoveryPolicy: budgeted_fallback`, at most 2 recovery requests, then fall back to a free machine
  engine (Bing) for non-Pro users. Rolled out by condition `versionNumber>13301 && abTagNumber<10`.
- Quality guard (S6 advanced): if output/input token ratio is abnormal (config `maxTokensRatio 8`,
  `minTokensRatio 0.05`) the next service is tried; refusal-shaped replies ("I'm sorry, but I cannot",
  Chinese apology patterns) are ignored via `ignoreResRegexs` on OpenAI.

Retries: per-service `retry` (Google/Bing 2, Gemini 1); Enhanced mode re-requests only missing items.
Complaint #2622: "Max requests per second" timing misbehaves. Complaint #2591: short paragraphs are
often sent alone, wasting long prompts.

## 3. Context for the model

**AI Experts** = installable prompt packs (YAML) from the public prompts repo (S4 README). The AO3
expert (`plugins/ao3.yml` v1.1.9, auto-matched on archiveofourown.org and mirrors, "Auto-Select"
must be on for site matching):

- Enhanced-mode task prompt, paraphrased: translate AO3 fan and original fiction into the target
  language; keep narrative voice, characterisation, dialogue tone, idioms and fandom conventions,
  relationship markers, ratings and warnings; for relationship tags, tropes, ratings and archive
  warnings prefer the established target-language fandom term over a literal coinage (its example maps
  "slow-burn" to the common Chinese fandom term); use canonical/fandom translations of names where they
  exist, else stay consistent; treat every item, even one word or a heading, as complete input and
  never ask for more context; return only the translation or the original if nothing needs translating;
  then append title, summary and terms slots.
- Legacy prompts: a numbered rule list (output only translation; same paragraph count and format; place
  HTML tags sensibly; keep proper nouns and code; preserve fandom terms; mind fanfic conventions,
  character names, canon references) plus a `%%` input/output example. 4 paragraphs per request.
  (The legacy `multiplePrompt` key is misspelled `multiplePrompt::` in the file, so that template is
  effectively dead.)
- Regression test file (`plugins/__tests__/ao3.test.yml`): en to zh-CN cases checking that names
  (Hermione, Draco), "slow-burn", a rating ("Teen And Up Audiences") and a warning ("Major Character
  Death") come out as accepted Chinese forms, with output length at most 2x the source; human review
  criteria: keep AO3 rating/warning/relationship context and natural voice, add no plot.
- History: a longer rule set with regression cases was added 2026-12-08 and reverted 2026-12-11; on
  2026-12-17 the short prompt was re-published as 1.1.9 "to override the old long prompt" (commit
  messages 40937caf, 2b149987, 3dd23d0b, 5954e4af, 1adb7d9f). The repo CI flags any prompt field that
  grows more than 50% in tokens (S4 README).
- A generic "Fiction" expert (`plugins/fiction.yml`) targets Wattpad, FanFiction.net, Royal Road etc.
  with the same idea minus the AO3 tag vocabulary.

**What context is sent** (S6 prompts page, S5 config):

- `{{title_prompt}}` = page title (`imt_title`), inserted as a "Context Awareness / Document Metadata /
  Title" block. On AO3 the page title contains work title, chapter, author and fandom.
- `{{summary_prompt}}` = `imt_theme`, an AI-made summary of the whole page, not AO3's own Summary
  field. Pro-only. With "AI Context-Aware Translation" (Pro; popup label "AI Enhanced Translation")
  the AI first analyses the article's theme and writing style; the result fills `imt_theme` and
  `imt_style_guide`. UI warns it uses about 50% more tokens, may translate batches sequentially and
  lowers cache hits (S5 en.json). Introduced 1.12.4 for OpenAI only, extended to DeepSeek/Gemini/Claude
  in 1.14.16 (S6 changelog).
- Neighbouring text: in Enhanced mode the other items in the same batch are given "only as context"
  (protocol prompt). No sliding window of previous paragraphs was found.
- `{{terms_prompt}}` = glossary hits for the current text, injected as
  `'source[domain]': 'target'` pairs joined by commas after a "Terms ->" line, with rules: terms
  without a domain tag apply with absolute priority (keep the source if source == target); terms with
  a `[domain]` tag apply only when the context matches (S5 config env + content_main.js).

**Glossaries ("AI Terms").** AI-only; for machine engines they work by placeholder replacement and are
off by default (`enableMachineTranslateTerms: false`) (S5 en.json, S6 advanced). Each glossary has a
name, description, target language, URL match rules ("*" = all sites) and an option to pass the
glossary name to the model as a context label. Import/export as CSV; Pro users get cloud versions and
restore (changelog 1.34.2). Built-in glossaries include programming, Web3, education, AO3, X/Twitter
(S5 en.json). The built-in AO3 glossary (S7) is for zh-CN and zh-TW; the zh-CN CSV has header
`source,target,tgt_lng` and about 49 rows: fan-work categories, ratings, archive warnings, relationship
notation (M/M, F/F, Gen, Slash...), tropes (AU, canon divergence, crossover, fusion), and site words
(Kudos, WIP, Beta). No character names.

**Automatic per-work term extraction** ("Smart Term Extraction", enabled on AO3 by the site rule;
needs Enhanced mode; about 30% more tokens; body translated sequentially, S5 en.json). Mechanism
(paraphrasing the batch prompt in S5 config `ai_batch_terminology_enabled_prompt`): after the
translation blocks the model appends a terms section listing up to 12 new source-to-target pairs it
actually used, limited to things whose rendering could drift (personal names and their reliable short
forms, places, organisations, invented concepts, domain terms), excluding ordinary words and terms
already supplied. Full names may be split into separately reusable given/family names. These terms are
fed into later batches of the same page. A side panel shows "Terms used in this translation" and "New
AI-extracted terms" with match counts and "Locate in article", and lets the reader save terms to a
glossary or add/correct a term manually; saving re-translates affected text immediately (S5 en.json
`articleTerminology.*`; changelog 1.33.3).

## 4. Caching

- Local translation cache on by default (`cache: true`); setting text: "Enable local translation
  caching (reduce translation requests for repeated paragraphs)"; About page shows cache size and a
  Clear button; popup toggle since 1.29.9 (S5, S6 changelog).
- Entries expire after 30 days (`cacheMaxAgeDay: 30`, cleanup daily; changelog 1.8.3; docs advanced).
- Keyed per paragraph, not per page (maintainer, #1311, 2024), so "clear cache for this page" was not
  offered. For AI services the key prefix hashes model, API URL, every prompt template and batch mode
  (S5 content_main.js `getCacheKeyPrefix`), so changing prompt or model re-translates (fix in 0.12.13).
- No way to re-translate or edit one cached paragraph (#760 closed by maintainers to keep the product
  simple); an `enableEditTranslation` flag exists but is off by default (S5).
- Storage: IndexedDB in the extension; Tampermonkey version caches per site (FAQ).

## 5. Settings and onboarding for own keys; mobile

- Out of the box no key is needed: the default service is a "Free Translation Service" (an aggregate of
  free AI models) or free Bing, depending on version, locale and A/B conditions (S5
  `advanceMergeConfig`). Free use has a daily fair-use limit with prompts to register or upgrade, and
  can fall back to "basic translation" (machine) with a toast saying quality may be lower (S5 en.json
  `usageLimit.*`, `translationUsageLimit`).
- Own key: services list includes OpenAI, Claude, Gemini, DeepSeek, OpenRouter, Ollama, Groq, Azure
  OpenAI, many Chinese providers, plus user-added "OpenAI 1" / "Claude 1" custom entries and a generic
  "Custom AI". The API URL field accepts a base URL or a full endpoint, with examples using OpenRouter;
  OpenAI and Anthropic paths are auto-completed from a base URL since 1.30.2. Model dropdown with
  "Set more models". "Test service" and "Test all" buttons, plus a separate streaming check. A service
  cannot be enabled until a key is entered. Several OpenAI keys can be comma-separated for load
  balancing (S6 openai). Helpful error copy exists for OpenAI free-tier 3 RPM and a warning against
  Gemini free-tier abuse detection (S5 en.json).
- Per-service advanced fields: requests per second, characters per request, paragraphs per request,
  timeout, temperature, custom headers/body JSON, prompt overrides per language (S6 advanced;
  changelog 1.34.2 for body JSON).
- Key handling: keys can sync to the vendor account; optional AES-256 local encryption with a
  user password before sync; settings export strips secrets by default (S5 en.json `secretKey.*`,
  `enableAutoSyncAPIKey`, `settingsV2.importExport.secretsDefault`).
- Mobile: Safari extension on iOS/macOS (must be enabled and given "Always Allow on Every Website");
  Android: vendor browser with the extension preinstalled (APK or Google Play) or Edge/Firefox/Kiwi/
  Lemur; userscript route via Userscripts (iOS) or Tampermonkey on Firefox Android (S6 installation).
  Floating ball on the page; long-press it to change languages; four-finger tap toggles translation.
  Many Safari/iOS fixes in the changelog (taps not registering on old iOS, settings page stuck, Screen
  Time blocking extensions per FAQ).

## 6. Cost and token display

- No per-request token or cost meter for own-key users was found in the UI strings (absence, not
  proven).
- Pro: monthly token pool per model tier, "View Usage Records", quota-exhausted errors, token add-on
  packs, 50,000-token login gift (S5 en.json; FAQ).
- Cost is communicated as relative warnings: AI context about +50% tokens, term extraction about +30%
  (S5 en.json). The OpenAI docs page still carries a gpt-3.5-era character-to-dollar estimate (S6).
- Vendor-side guard: prompt-repo CI fails prompt edits that grow a field by more than 50% in tokens
  (S4 README).

## 7. Complaints and limitations worth avoiding

1. Separator-based batching misaligns or leaks `%%` (#1511); the vendor's own UI now warns that more
   than 4 paragraphs per request in that mode causes missing/misaligned/truncated output. Their fix is
   an id-tagged protocol with completeness checks and targeted retries.
2. Partial translation of a paragraph with inline italics on AO3 (#3689); fixed via the AO3 rule.
3. Glossary not applied in some environments (Edge on Android, on AO3, #3376); glossary markers lost
   (#3504).
4. HTML/inline formatting restored in the wrong place (#4120); rich text disabled for AI in bilingual
   mode because it hurts quality.
5. No single-paragraph re-translate; cache only clearable globally (#760, #1311).
6. Short paragraphs sent alone waste prompt tokens (#2591); rate-limit setting unreliable (#2622).
7. Translation-only language selection is tedious (#3010).
8. Best context features (page summary, style guide, auto terms beyond AO3) are Pro-only and cost
   +30-50% tokens; context mode lowers cache hits.
9. Model refusals on sensitive text are handled only by pattern-matching apology strings and falling
   back to another engine; relevant to AO3's explicit content.
10. Marketing pages (S1, S2) overstate the AO3 adapter (they say tags and comments are filtered; the
    rule only drops the work-page tag block and the comment form).

## Ideas for Tandem (own words)

- Paragraph-id batch protocol with a sentinel, completeness check, retry only missing ids, then a
  bounded fallback; default about 4-8 paragraphs per request; never rely on a free-text separator.
- AO3 DOM rule set: skip the `.meta` tag block, byline, stats, navigation, comment form, section
  headings; translate summary, notes, chapter titles and body; keep italics inside the paragraph.
- Render translation after each paragraph by default, option for before; translation-only toggle;
  a small set of themes (none, grey, dashed underline, blur-until-tap "learning mode").
- Optional AO3 tag glossary (ratings, warnings, relationship notation, tropes) for zh-Hans/zh-Hant,
  shipped as data; let readers add per-work name glossaries.
- Per-work term memory: ask the model to append newly used name/term pairs (max ~12 per batch,
  including short forms of names), reuse them in later batches and chapters, and show them in a
  reviewable list the reader can correct.
- Cache per paragraph keyed by text + provider + model + endpoint + prompt version + glossary version;
  add per-paragraph and per-chapter re-translate (a gap in Immersive Translate).
- Treat "returned the source unchanged" and refusal-shaped replies as failures for that paragraph.
- Show estimated token cost before translating a chapter (Immersive Translate does not for own keys).
- Setup: base URL or full endpoint accepted, auto-complete known paths, model list, Test button with a
  clear error message per common failure (401, 429, free-tier limits).

## Unverified / gaps

- Exact DOM insertion point (inside vs after the `<p>`) beyond what config and CSS show.
- Default translation theme (`none` inferred from code, not documented).
- Whether AO3 comments get translated in practice (not excluded by the rule; marketing says filtered).
- Whether listing-page tags (work blurbs, which use `ul.tags`, not `.meta`) are translated.
- Default OpenAI requests/second is only stated in docs (10, recommended 5), not in the bundled config.
- Units of `translationUsageLimit` (10 unregistered / 40 registered) and whether `limit: 0.3` for Claude
  is shown to users as per-minute.
- Whether `title_prompt` is filled for non-Pro own-key users (docs mark only summary/terms Pro-only).
- CSV import column format for user glossaries (built-in file uses `source,target,tgt_lng`).
- `dl-config/default_config.json` source URL.
- Whether the Enhanced batch mode A/B condition reaches all users.
