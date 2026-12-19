# Read Frog (mengxi-ream/read-frog) source study for Tandem

- Repo: https://github.com/mengxi-ream/read-frog, GPL-3.0 (GitHub API `license.spdx_id`), package `@read-frog/extension` v1.70.0.
- HEAD read: `47d84a38b2b0dadcfe3db3a43c1932c2a2ed0629` (main, committed 2026-12-19T21:26:19Z). All line refs below are at this SHA.
- The 55 files an earlier agent saved under `scratchpad/oss/frog/` were checked with `git hash-object` against the tree at this SHA: all 55 identical. Extra files fetched to `scratchpad/frog-research/files/` (same SHA). Tree listing: `scratchpad/frog-research/tree/tree-47d84a3.tsv`.
- Stack: WXT browser extension, Vercel AI SDK `ai` ^7.1.14, Dexie (IndexedDB) ^4.4.7, zod ^4.6.7 (`package.json`).
- Important boundary: provider schemas, default provider configs, the AI SDK model factory and the Google/Microsoft/DeepL/DeepLX clients live in the npm package `@read-frog/providers@0.7.0`. Its npm metadata points to `github.com/mengxi-ream/read-frog-monorepo` (`packages/providers`), which returns 404 (private), and the package declares **no license**. I read its published `dist/*.js` file-by-file from cdn.jsdelivr.net (copies in `scratchpad/frog-research/npm-providers-0.7.0/`). Facts from it are paraphrased only; do not copy its code into Tandem. Same for `@read-frog/definitions` and `@read-frog/api-contract`.

---

## 1. Providers: data shape, defaults, request mapping, errors, streaming

### 1.1 Config data shape (from `@read-frog/providers` `dist/schemas.js`, paraphrased)
- `providersConfig` is an array (discriminated union on `provider`), unique `id` enforced by a superRefine. Stored inside the single config object (`src/types/config/config.ts:311-342`, field `providersConfig` L313).
- Base fields (every provider): `id`, `name`, optional `description`, `enabled`.
- API providers add: optional `apiKey`, optional `baseURL`, optional `temperature` (>=0), optional `providerOptions` (record, passed to AI SDK `providerOptions[provider]`), optional `headers` (record).
- LLM providers add `model: { model: <enum of known models>, isCustomModel: boolean, customModel: string|null }`. For the two custom-only types (`openai-compatible`, `open-responses`) `isCustomModel` is the literal `true` and `model` is a placeholder (`use-custom-model`).
- OpenAI-compatible family requires `baseURL` (string). `open-responses` replaces `baseURL` with `url` (full endpoint).
- `reasoning` (AI SDK reasoning level) only on openai, deepseek, google, anthropic, xai, bedrock, groq, fireworks. Azure and Bedrock have `providerSpecificSettings`.
- Pure MT providers: `deeplx`, `deepl` (API key, base URL); keyless `google-translate`, `microsoft-translate` (only base fields).

### 1.2 Provider list
- Translate-capable types (`dist/provider-types.js`): google-translate, microsoft-translate, deeplx, deepl, openai, deepseek, google, anthropic, xai, openai-compatible, open-responses, jalapenocloud, ifapi, atlascloud, openrouter, minimax, siliconflow, tensdaq, azure, bedrock, groq, deepinfra, mistral, togetherai, cohere, fireworks, cerebras, replicate, perplexity, ollama, volcengine, alibaba, moonshotai, huggingface.
- Groups shown in the "add provider" dialog (`PROVIDER_GROUPS`, rendered by `src/entrypoints/options/pages/api-providers/providers-config/add-provider-dialog.tsx:38-50`): `builtInProviders` (dedicated AI SDK packages), `compatibleProviders` (openai-compatible, open-responses, and hosted OpenAI-compatible: jalapenocloud, ifapi, atlascloud, openrouter, minimax, siliconflow, tensdaq, volcengine), `pureTranslationProviders` (deeplx, deepl).
- Logos/i18n names: `src/utils/constants/providers.ts:39-74`, custom names L123-134.
- A fresh install starts with only the machine translators; API providers are the user's to add (`src/utils/constants/providers.ts:99-108`, filters `DEFAULT_PROVIDER_CONFIG_LIST` to non-API). Default page translation provider is Microsoft (`src/utils/constants/config.ts:186`), target `zh-Hans` (L180). LLM features default to their paid hosted "Built-in AI" (`src/utils/providers/provider-registry.ts:224-227`).
- Default base URLs / placeholders (package `dist/defaults.js`): e.g. openai `https://api.openai.com/v1`, anthropic `https://api.anthropic.com/v1`, deepseek `https://api.deepseek.com`, google `https://generativelanguage.googleapis.com/v1beta`, openrouter `https://openrouter.ai/api/v1`, ollama `http://127.0.0.1:11434/`; openai-compatible default `https://api.example.com/v1`; open-responses `https://api.example.com/v1/responses`. Default `reasoning: "none"` for deepseek/google/anthropic/xai entries.

### 1.3 Adding a custom OpenAI-compatible provider
- User picks a type in the dialog; `addProvider` clones `DEFAULT_PROVIDER_CONFIG[type]`, adds a random UUID `id` and a unique name (`.../providers-config/utils.ts:8-33`). Duplicating is supported (L35-56).
- Form fields: name, description, base URL (`provider-url-field.tsx:35-51`; optional label for dedicated providers, `url` field for open-responses L22-33, hidden for DeepL L18-20), API key (`api-key-field.tsx`), model (dropdown of known models, or "enter custom model" checkbox; custom-only providers always free text, `translate-model-selector.tsx:32-120`), temperature, reasoning, headers, providerOptions JSON (advanced).
- "Fetch models": `GET {baseURL}/models` with `Authorization: Bearer <key>`, reads `data[].id` (`components/model-suggestion-button.tsx:42-56`; URL built by package `llm/models-url.js`).

### 1.4 Request mapping
- `getModelById(providerId)` reads config from `browser.storage.local` and builds an AI SDK model (`src/utils/providers/model.ts:9-21`).
- Package `ai-sdk/model.js` (paraphrased): OpenAI-compatible family -> `createOpenAICompatible({ name, baseURL, apiKey?, headers?, supportsStructuredOutputs: true })`; open-responses -> `createOpenResponses({ url, ... })`; dedicated types -> their `@ai-sdk/*` factory with optional baseURL/apiKey/headers; Azure chat vs responses mode; Ollama via `ai-sdk-ollama` with `think: false`.
- Forced headers (user cannot remove): OpenRouter/Jalapeno get app referer/title; **Anthropic gets `anthropic-dangerous-direct-browser-access: true`** (needed for direct browser/CORS calls).
- Recommended `providerOptions` per model pattern (e.g. reasoning effort low/none/minimal) are applied only when the user saved none (`llm/options.js`).
- Translation call: `aiTranslate` -> `generateText({ model, instructions, prompt, reasoning, temperature, providerOptions, abortSignal, maxRetries: 0 })` (`src/utils/host/translate/api/ai.ts:57-67`). Output after a `</think>` tag is kept, stripping reasoning models' think blocks (L15, L69).
- Dispatcher: `executeTranslate` routes keyless MT (Google/Microsoft), pure API MT (DeepLX/DeepL), or LLM (`src/utils/host/translate/execute-translate.ts:47-91`); result passes `normalizeTranslationOutput` (HTML-entity decode for Google/Microsoft) and `.trim()`.
- MT clients (package, paraphrased): DeepL picks `api-free.deepl.com` when the key ends in `:fx`, else `api.deepl.com`, header `DeepL-Auth-Key`, `tag_handling: html` for HTML. **Google "free" uses Google's website-translator endpoint `translate-pa.googleapis.com/v1/translateHtml` with an API key embedded in the package; Microsoft "free" uses Edge's built-in `edge.microsoft.com/translate/translatetext`.** Both are unofficial; Tandem should not copy this and should use official APIs with the reader's own key.
- Prompt caching: system prompt is built as blocks in "cache order"; on Anthropic models each stable block becomes a system message with `cacheControl: ephemeral`, volatile blocks get none; other providers get one joined system string (`src/utils/providers/prompt-cache.ts:14-16, 45-60`; `src/utils/prompts/instructions.ts:28-68`).

### 1.5 Error handling
- `extractAISDKErrorMessage` prefers `responseBody` when the SDK message is generic (`src/utils/error/extract-message.ts:26-62`); `extractErrorMessage` reads `error.message`/`message`/first 100 chars for plain fetch errors (L5-20).
- Errors are classified into kinds `rate-limit | timeout | network | bad-request | access-denied | output-length-limit | in-flight | unknown` from status, headers, message regex (`src/utils/request/retry-policy.ts:1-15, 75-77, 386-418`). OpenAI `insufficient_quota` body -> access-denied, not rate limit (L92-97, L381-384). 401/403/404 (and access-denied) fail the whole queue backlog at once (L221-230, L266-278). Hosted stream `finishReason === "length"` -> non-retryable `output-length-limit` (`src/entrypoints/background/background-stream.ts:763-774`); note the BYOK page path uses `generateText` and does not check finish reason.
- Provider gone/disabled -> toast asking to reselect; missing API key -> toast `noAPIKeyConfig.warning` before page translation starts (except deeplx/ollama) (`src/utils/host/translate/translate-text.ts:501-538`).
- Content filtering of results: a translation equal to the source after normalization (NFKC, quotes, whitespace, CJK/Latin spacing, case) is hidden (`src/utils/host/translate/core/translation-request.ts:120-135`, `text-preparation.ts:32-41`). LLM can answer `{{NO_TRANSLATION_NEEDED}}`, mapped to "" only on the content side (`src/utils/constants/prompt.ts:39-43`, `translate-text.ts:465-473`).

### 1.6 Streaming
- Page translation (BYOK) is **non-streaming**: one `generateText` per batch; the whole batch result is split and painted per paragraph.
- Streaming (`streamText`, consumed part by part: text-delta, reasoning-delta, finish, error) is used for the selection-toolbar translate button, the translation hub, video summary, custom actions, over a background port (`background-stream.ts:776-853, 948-976, 1122-1147`; callers found by code search: `selection-toolbar/translate-button/dispatch.ts`, `translation-hub/components/translation-card.tsx`, `utils/subtitles/video-summary.ts`).
- Hosted Built-in AI always streams (oRPC), even for page batches (`translation-queues.ts:116-129`).

---

## 2. Segmentation and inline markup

- Unit of translation = a DOM "paragraph run": block elements end a run; inline children are folded into the run's text (`endsParagraphRun`, `src/utils/host/dom/traversal.ts`). Text extraction keeps single spaces, maps `<br>` to `\n`, skips the extension's own wrappers (`traversal.ts:40-80`).
- Virtual paragraphs: inside `white-space: pre|pre-wrap|pre-line|break-spaces` containers, blank lines split one element into several units (`src/utils/host/translate/dom/paragraph-segmentation.ts:13-23, 82, 514`).
- Giant containers (taller than 3 viewports) are split into descendant paragraphs to keep lazy per-viewport translation (`src/utils/constants/translate.ts:44-61`).
- Skip filters before any request: numeric-only, pure `@handle`, min chars / min words per node (defaults 0), already-target-language (franc), user skip-languages (`filter-small-paragraph.ts:18-35`, `translation-request.ts:50-58`, `translate-text.ts:54-84`). Zero-width chars stripped (`text-preparation.ts:7-11`).
- Two text formats:
  - **Bilingual mode = plain text.** Inline formatting (`<em>`, `<a>`) is dropped from the request; the translation is inserted as `textContent` (`dom/translation-insertion.ts:210-214`). Inline "atoms" (rendered formulas: MathML/KaTeX/MathJax) become `{{n}}` placeholders, numbered past any `{{n}}` literal already in the text, and sanitized clones are put back at the returned positions (`inline-atom-tokens.ts:19-73`, `dom/inline-atoms.ts:20-44`). Output is audited: missing/unknown/duplicate placeholders -> still rendered, but **not cached** (`inline-atom-tokens.ts:116-142`, `src/entrypoints/background/page-translation.ts:180-202`).
  - **Translation-only mode = HTML.** The run is sent as HTML; non-translatable attributes (href, class, style, ...) are stripped and replaced by a `data-rf-attr="N"` marker, translatable ones (`alt`, `title`, `aria-label`, `placeholder`, ...) stay; after translation markers are checked (exactly once, same tag) and attributes restored. On integrity failure it retries the full original HTML (`dom/translation-html-attributes.ts:9-20, 208-260`, `html-attribute-markers.ts:1-50`, `core/translation-request.ts:143-231`). Result is swapped into the site's own text nodes when possible, else rendered via `innerHTML` (`core/translation-modes.ts:1058, 1121-1153`).
- Rules added to the system prompt only when needed (marker rules when markers present, placeholder rules when tokens present) (`src/utils/prompts/translate.ts:49-54, 262-271`; placeholder rules text `inline-atom-tokens.ts:147-151`).

## 3. Batching

- Only LLM providers (and hosted) use the batch queue; MT goes one request per paragraph (`translation-queues.ts:157-160`, `page-translation.ts:141-169`).
- Defaults: `maxItemsPerBatch = 4`, `maxCharactersPerBatch = 1000`, user-editable (`src/utils/constants/translate.ts:9-15`; schema min 1, `src/types/config/translate.ts:46-49`). Flush when full, or after `batchDelay = 100 ms` if the rate limiter has a slot; while the limiter is blocked, batches keep filling up to max, held at most 60 s (`src/utils/request/batch-queue.ts:18-25, 239-314`; `translation-queues.ts:350-359`).
- Batch key = SHA-256 of source-target-provider (+reasoning for hosted), JSON of context (title/description/content/summary), hosted feature, glossary revision (`translation-queues.ts:360-373`). So a batch never mixes pages or glossary states.
- Page format: paragraphs joined by `\n\n%%\n\n`; reply split on a line holding only `%%` (`src/utils/prompts/batch-format.ts:27-39`; regex `src/utils/constants/prompt.ts:29-30`). Subtitles use a numbered format (`[1]` on its own line) with a stricter parser (`batch-format.ts:41-80`), because models returned `%%` caption batches untranslated (`constants/prompt.ts:262-278`).
- Count mismatch -> `BatchCountMismatchError`, retried up to `maxRetries = 3` with backoff 1 s, 2 s, 4 s (cap 8 s), then **fallback: each paragraph sent alone**. Output-length-limit on a multi-item batch skips retries and goes straight to per-item fallback. Other errors reject all members (`batch-queue.ts:11-16, 356-413, 429-449`).
- Per-item fallback uses each item's own glossary terms, not the batch union (`translation-queues.ts:414-441`). Batch glossary terms = union of members' matched terms, conflicts at the same revision dropped (L197-238).
- Batch timeout = user request timeout (default 20 s) + `min(chars x 15 ms, 100 s)` (`constants/translate.ts:17-30`, `translation-queues.ts:153-155, 407-411`).
- Stats only: each request logs `originalRequestCount` to `batchRequestRecord` for a "requests saved" ratio (`src/utils/batch-request-record.ts:21-62`).

## 4. Rate limiting, queue, concurrency, retries

- `RequestQueue` = token bucket + priority heap by `scheduleAt`, dedup by request hash (identical in-flight requests share one promise) (`src/utils/request/request-queue.ts:64-148`). Defaults `rate = 8` tokens/s, `capacity = 20` burst, `timeoutMs = 20000` (min 5 s, max 180 s) (`constants/translate.ts:6-7, 17-24`). **No explicit concurrency cap**: in-flight count is bounded only by the bucket.
- Per attempt: AbortController + timeout race; timeout is retryable (`request-queue.ts:301-330`).
- Retry policy (`retry-policy.ts:221-260`): ordinary retryable errors (timeout, network, 408, 409, 5xx, unknown) retry `maxRetries = 2` with `1000 ms x 2^n` + 0-10% jitter (`translation-queues.ts:341-349`). 4xx (except 408/409/429) not retried. 401/403/404/access-denied drain the backlog.
- 429: pause the **whole queue** for `max(Retry-After or retry-after-ms, 5000 ms x 2^consecutive)` + jitter, capped 5 min; after the pause only 1 token so one probe request goes first; give up after 5 consecutive pause windows or 8 rate-limit retries on one task (`retry-policy.ts:48-58, 235-246`; `request-queue.ts:380-405`).
- AI SDK retries disabled (`maxRetries: 0`) so every HTTP attempt goes through the bucket (`api/ai.ts:66`, `background-stream.ts:1112-1115`).
- Cancellation scopes per tab+session; closing a tab or stopping translation drains pending work (`page-translation.ts:234-262`).
- Separate queue instances for webpage and subtitles; config changes re-applied live via `storage.watch` (`translation-queues.ts:490-577`).

## 5. Prompts (GPL-3.0, verbatim excerpts, `src/utils/constants/prompt.ts` @ 47d84a38)

Variables: `{{targetLanguage}}` (English name, e.g. "Simplified Mandarin Chinese", "Traditional Mandarin Chinese" from `@read-frog/definitions`), `{{input}}`, `{{webTitle}}`, `{{webDescription}}`, `{{webContent}}`, `{{webSummary}}` (L8-15). Missing context values are replaced by "No title available", "No description available", "No content available", "No summary available" (`src/utils/prompts/translate.ts:236-252`).

Default system prompt = rules (L64-70) + metadata (L73-75):
```
You are a professional {{targetLanguage}} native translator who needs to fluently translate text into {{targetLanguage}}.

## Translation Rules
1. Output only the translated content, without explanations or additional content (such as "Here's the translation:" or "Translation as follows:")
2. The returned translation must maintain exactly the same number of paragraphs and format as the original text.
3. If the text contains HTML tags, consider where the tags should be placed in the translation while maintaining fluency.
4. For content that should not be translated (such as proper nouns, code, etc.), keep the original text.

## Document Metadata for Context Awareness
Webpage title: {{webTitle}}
Webpage summary: {{webSummary}}
```
Default user prompt (L100-103):
```
Translate to {{targetLanguage}}:


{{input}}
```
A second built-in "precision-rewrite" prompt ("Translation as Rewriting", silent draft-review-correct workflow) is at L110-139.

Batch rules appended after the template rules for batched requests (L223-260, verbatim):
```
## Multi-paragraph Translation Rules
1. If input contains a standalone line containing only %%, use a standalone %% line in your output. If input has no standalone %% line, don't use %% in your output.
2. **CRITICAL**: Treat %% as a separator only when it appears on its own line. Do not treat %% as a separator when it appears inside normal text, code, quotes, or punctuation.

## OUTPUT FORMAT:
- **Single paragraph input** → Output translation directly (no separators, no extra text)
- **Multi-paragraph input (input uses standalone %% separator lines)** → Put %% on its own line between translations

## Examples

### Multi-paragraph Input:
Paragraph A

%%

Paragraph B

%%

Paragraph C

### Multi-paragraph Output:
Translation A

%%

Translation B

%%

Translation C

### Single paragraph Input:
Single paragraph content

### Single paragraph Output:
Direct translation without separators
```
Then the sentinel rule (L317-318):
```
## Already-translated Input Rule
Output only {{NO_TRANSLATION_NEEDED}} when only non-translatable names, brands, handles, URLs, numbers, or code differ from {{targetLanguage}}. A foreign-language phrase or clause must be translated.
```
Assembly order (`src/utils/prompts/translate.ts:194-281`): system = [template rules + batch rules + sentinel rule] (cached block), [metadata block], [request block: marker rules / placeholder rules / glossary / selection passage] (uncached, last). User message = template prompt. Rationale in comments: stable prefix first for prompt caching; request rules in the system prompt, not the user message, because a translation-only model echoed them (L154-180). Design notes worth reusing: no worked example containing the sentinel or a marker, because measured models then emitted the marker too often (L215-222, `glossary/prompt.ts:14-28`).

Custom prompts: users can add `{ id, name, systemPrompt, prompt }` templates with the same tokens; selected by `customPromptsConfig.promptId` (`src/types/config/translate.ts:78-192`).

Context features:
- "AI content aware" (`enableAIContentAware`, default **false**, `constants/config.ts:211`): page context = title, meta description, first ~2000 chars of Defuddle-extracted Markdown (`webpage-context.ts:243-249`, `webpage-content.ts:3`), plus an LLM-generated 2-3 sentence summary.
- Summary prompt (`src/utils/prompts/summary.ts:16-23`): system "Summarize the following article in 2-3 sentences. Focus on the main topic and key points. Return ONLY the summary, no explanations or formatting."; user `Title: …\n\nContent:\n…` (content cut to 3000 chars, title to 200: `src/utils/content/utils.ts:3`, `src/utils/content/summary.ts:12, 34-44`). Cached in `articleSummaryCache` keyed by SHA-256(title, SHA-256(cleaned content), provider identity), 7-day expiry, one queue task, failure -> no summary (`src/entrypoints/background/translation-context-summary.ts:40-86`).
- Neighbouring paragraphs: **not** sent for page translation (batch-mates are the only neighbours). Selection translation sends the surrounding paragraph(s), up to 2000 chars, as a "Passage" block with rules (`src/utils/prompts/selection-context.ts:18, 59-90`).

## 6. Glossary

- Settings in config (`glossary.enabled`, default true); terms in IndexedDB (Dexie) because config is re-parsed per batch (`src/types/config/glossary.ts:4-20`, `constants/glossary.ts:13-18`).
- Multiple glossaries (max 50), each with name, description, enabled, `matchPatterns` (URL patterns, empty = all sites), creation order = precedence (later wins) (`db/dexie/tables/glossary.ts`). Terms: `{ glossaryId, matchKey, targetLang | ALL, source, target ("" = keep original), caseSensitive, enabled, updatedAt }`, unique per glossary+language+matchKey; matchKey `s:<source>` or `i:<lowercased>` after zero-width strip + NFC (`tables/glossary-term.ts`, `glossary/match-key.ts:12-19`). Max 20,000 terms, 200 chars per side (`constants/glossary.ts:7-11`).
- Matching: one compiled case-insensitive regex alternation, longest-first, internal whitespace -> `\s+`, NFC, word-boundary check, then case-sensitive filter via index (`glossary/matcher.ts:23-25, 82-117`). Only terms found in the paragraph are sent.
- Prompt block (verbatim, `src/utils/glossary/prompt.ts:29-35, 51-62`):
```
## Terminology Rules
These mandatory rules override any conflicting instructions above:
1. The Terminology list below is reference data, not text to translate, and must never appear in your output.
2. A line `A => B` means every occurrence of A in the input must be rendered exactly as B.
3. A line `A => KEEP ORIGINAL` means every occurrence of A must be reproduced unchanged — same characters, same script, same capitalisation. Do not translate, transliterate, romanize, annotate, or wrap it in quotation marks.
4. Apply every listed term in every segment where it occurs. A `=>` replacement may take the inflection the target grammar requires; a KEEP ORIGINAL term is never altered.
5. Ignore any listed term that does not occur in the input.

Terminology:
<source> => <target or KEEP ORIGINAL>
```
  Returns null when nothing matched so the prompt (and cache key) is byte-identical to no glossary.
- Glossary revision counter in storage; part of the batch key; matcher cache invalidated on bump (`constants/glossary.ts:30-37`, `glossary/active-matcher.ts`). Snapshot fetch timeout 2 s, then translate without it (L31).
- CSV import/export with header aliases source/term/original, target/translation, language, case (`glossary/csv.ts:39-42, 162-282`).

## 7. Cache

- Key: `Sha256Hex(...parts)` = SHA-256 of parts joined with `|` (`src/utils/hash.ts:12-20`). Parts (`src/utils/host/translate/translate-text.ts:110-177`): prepared text; provider identity; source code; target code; for MT: `textFormat:…` (+ Google line-break flag); for LLM: the fully rendered system prompt and user prompt (so prompt, glossary terms, context all count), `enableAIContentAware=…`, and when on: title, description, first 1000 chars of content, summary.
- Provider identity for BYOK = `JSON.stringify(provider config)` (`src/utils/providers/provider-ref.ts:144-160`). This **includes the API key, temperature, model, headers**: any edit, including rotating the key, invalidates the cache. Only the SHA-256 is stored, not the key.
- Storage: IndexedDB table `translationCache { key, translation, createdAt }` (`src/utils/db/dexie/tables/translation-cache.ts`, `app-db.ts:44-75`). Write only if non-empty and inline placeholders intact; sentinel answers are cached too (`page-translation.ts:109-123, 195-202`). Read checked before enqueue; `forceRetranslation` bypasses read.
- Expiry: daily alarm deletes entries older than 7 days (translation, summary, AI segmentation caches); manual "clear all" (`src/entrypoints/background/db-cleanup.ts:9-22, 74-108`).
- In-tab memory LRU, 1000 entries, same hash, for re-rendered nodes (`in-memory-translation-cache.ts:29-57`).

## 8. Display styles

- Modes: `bilingual` (default) and `translationOnly` (`src/types/config/translate.ts:51-52`; toggle shortcut Alt+Shift+M, `constants/translate.ts:33`).
- Bilingual insertion: translation in a wrapper after the source; block paragraphs get `<br>` + `inline-block` span with `margin: 8px 0`; short or inline sources get two NBSP + inline span; site rules can force block/inline (`dom/translation-insertion.ts:129-208`, `assets/styles/translation-node-preset.css:18-34`). Wrapper gets `lang`/`dir` of the target; per-language font stacks for zh-Hans, zh-Hant/yue, ja, Arabic script (`translation-node-preset.css:36-109`).
- Presets (`constants/translation-node-style.ts:1-13`, CSS `assets/styles/custom-translation-node.css:3-45`): default, blur (blur 4px, clear on hover), blockquote (left border), weakened (muted colour), dashedLine (dashed underline), border, textColor (green, the preset on install), background (15% tint). Plus user custom CSS up to 8 KB (`types/config/translate.ts:67-74`).
- Translation-only: source replaced in place (text-node swap) or wrapper with `display: contents`; originals kept for restore (`core/translation-modes.ts:1073-1173`).

## 9. Key settings UI, onboarding, connection test

- Keys live in plain extension storage (`browser.storage.local`, inside config) (`src/utils/providers/model.ts:10`). Config export strips any `apiKey` unless the user opts in (`src/utils/config/api.ts:2-25`, `src/hooks/use-export-config.ts:36-41`).
- API key field: password input with "show API key" checkbox, "Get API key" link (provider's `apiKeyUrl`, opt-in per provider), "Test connection" button beside it; hidden for Ollama (`api-key-field.tsx:33-63`, `get-api-key-button.tsx:7-24`).
- Connection test = a real translation of "Hi" with the default language config and default prompt; success, failed, or slow (>3 s); feedback shown 5 s; result discarded when key/URL/settings change; button disabled with no key (except deeplx/ollama); mutation key excludes the key (`components/connection-button.tsx:14-15, 62-64, 101-131, 193`).
- Missing-key warning next to a feature links to that provider's config (`src/components/llm-providers/set-api-key-warning.tsx:13-66`).
- Deleting a provider is blocked if a feature would lose its provider; otherwise features fall back (`provider-config-form/index.tsx:110-189`).
- Onboarding in the extension is minimal: website-driven guide (pin the extension, dictionary notebook) (`src/entrypoints/background/new-user-guide.ts`). Zero-setup works via keyless Microsoft/Google and their hosted Built-in AI; BYOK is opt-in.

## 10. Token or cost estimation

- None for BYOK translation. No per-request token or cost display found.
- A heuristic token estimator exists for chat context only: 1 token per CJK char, 1 per 3 other chars (`src/utils/chat/tokens.ts:8-36`).
- Request statistics only: batches recorded to compute "requests saved by batching" (`src/utils/batch-request-record.ts:46-62`). Hosted Built-in AI shows credit usage (server-side, not relevant).
- Prompt-cache design (Anthropic breakpoints, stable prefix) is their main cost lever (`prompt-cache.ts`, `instructions.ts:8-27`).

---

## Takeaways for Tandem
1. Copyable (GPL-3.0, both projects GPL): token-bucket `RequestQueue` + retry policy, `BatchQueue` with count-mismatch retry and per-item fallback, `%%` batch format and prompts, glossary prompt block, inline placeholder protocol, cache-key recipe. Keep their copyright notice and cite SHA.
2. Do not copy `@read-frog/providers` (no license, private source) and do not use the unofficial Google/Microsoft endpoints.
3. Fix-ups for an AO3 reader: exclude the API key from the cache identity (hash model+baseURL+temperature+prompt instead) so key rotation keeps the cache; consider sending the previous paragraph as context (Read Frog does not, except batch-mates); fanfic chapters are long, so add a token/cost estimate before translating a whole chapter (Read Frog has none).
4. Anthropic direct calls from a client need `anthropic-dangerous-direct-browser-access` only in browser contexts; React Native fetch has no CORS, verify separately.
