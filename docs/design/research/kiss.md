# kiss-translator source study (for Tandem)

- Repo: https://github.com/fishjar/kiss-translator (GPL-3.0, default branch `dev`)
- HEAD read: `6dd7ef79d0f0c6d06166df81d1d8e6b5184cfa2c` (committed 2026-12-19T17:18:39Z,
  "fix(iframe): broadcast page messages via window.frames for shadow DOM iframes (#1527) (#1582)")
- App version in `.env` at that SHA: `REACT_APP_VERSION=2.2.10`, `REACT_APP_NAME=KISS Translator`
  (so `APP_NAME` = `KISS-Translator`, `APP_LCNAME` = `kiss-translator`).
- Method: read-only. The 63 files an earlier agent saved under
  `scratchpad/oss/kiss/src/` were verified byte-for-byte against the HEAD tree (git blob SHA-1
  of every file matched). Extra files were fetched with `gh api .../contents/PATH?ref=<SHA>` into
  `scratchpad/kiss2/src/` (same repo paths). Nothing was cloned, installed or run.
- All paths below are repo paths at that SHA; `L` = line numbers.
- Code excerpts are GPL-3.0 (kiss-translator authors).

## 0. Architecture in one paragraph

A browser extension / userscript. Two provider layers coexist:

1. **Native ("compiled") providers** — the 30+ built-in services. Request builders in
   `src/builtin-plugins/*.js`, response parsers in `src/builtin-plugins/responses.js`, SSE delta
   extraction in `src/builtin-plugins/streamResponses.js`, orchestration in
   `src/apis/trans.js` (`genTransReq`, `parseTransRes`, `handleNativeTranslate`) and the gateway
   `src/apis/index.js` (`apiTranslate` -> `executeApiTranslate`: cache + batch queue).
2. **External declarative plugins** (newer "provider SDK") — `src/providers/**`, strict wire
   format in `src/providers/sdk/segments.js` / `translation.js`, bridged by
   `src/providers/translationAdapter.js`.

Page translation: `src/libs/translator.js` (Translator class, 6.5k lines) scans the DOM,
serialises each paragraph unit to an HTML string with placeholders, calls `apiTranslate`,
then restores markup and inserts a `<kiss-translator>` wrapper after the source.

## 1. Provider config: data shape, defaults, request/response mapping, errors, streaming

### 1.1 Per-service config object (`defaultApi`, `src/config/api.js` L385-441)

```
apiSlug, apiName, apiType, sourceType ("network"|"builtin"|"local")
url, key, model, modelListUrl
systemPrompt, batchPromptSlug ("batch-translation-json"), nobatchPrompt, nobatchUserPrompt,
nobatchPromptSlug ("nobatch-translation-concise"), userPrompt, subtitlePrompt(+Slug),
dictPrompt/dictUserPrompt/dictPromptSlug, vlmPromptSlug
tone: "formal"  (BUILTIN_STONES[0]; list L38-52 incl. "Literary", "literal", "idiomatic", "transcreation")
placeholder: "{{ }}"   placetag: "i"   placetagFormat: "compact"
terms: "", termsList: [], aiTerms: ""
customHeader: "", customBody: ""  (JSON strings merged into headers/body)
reqHook/resHook: ""  (legacy, now blocked)
fetchLimit 10, fetchInterval 100 (ms), httpTimeout 120 (s)
batchInterval 400 (ms), batchSize 20, batchLength 10000 (chars), batchConcurrency 10
useBatchFetch false, useStream true, streamRenderMode "disabled"
transAllnow false, rootMargin 2000 (px)
useContext false, contextSize 3
temperature 0.0, maxTokens 20480
thinkingMode "disabled", thinkingEffort "_default"
isDisabled, region (Azure), sortOrder, placetagFormat
```
Constants: `src/config/apiConstants.js` L3-10. Built list: `DEFAULT_API_LIST` = defaults +
`NATIVE_PRESET_OVERRIDES[apiType]` (L444-454). Default selected service is Microsoft
(`DEFAULT_API_TYPE`, L513). Enabled by default: Microsoft, Google, Google2, BuiltinAI
(`src/builtin-plugins/presets.js` L224-229); everything else is in the list but disabled.

AI presets share `defaultAiApiOpts` (`presets.js` L45-51): `useBatchFetch: true`,
`thinkingMode: "disabled"`, `thinkingEffort: "_default"`, `useStream: true`,
`streamRenderMode: "realtime"`.

Multi-key: for types in `API_SPE_TYPES.mulkeys` (`apiConstants.js` L172-197) the `key` field may
hold several keys separated by newline or comma; `selectNativeEndpoint` round-robins per
`apiSlug` (`src/builtin-plugins/credentials.js` L5-27). DeepLX round-robins URLs the same way.

### 1.2 Default provider presets (`src/builtin-plugins/presets.js`)

| apiType | url | model | notes |
|---|---|---|---|
| OpenAI (L168-173) | `https://api.openai.com/v1/chat/completions` | `gpt-6-luna` | modelListUrl `/v1/models` |
| Claude (L188-193) | `https://api.anthropic.com/v1/messages` | `claude-haiku-5-5` | modelListUrl `/v1/models` |
| Gemini (L174-180) | `https://generativelanguage.googleapis.com/v1/interactions` (GEMINI_INTERACTIONS_URL, `apiConstants.js` L29-31) | `gemini-3.8-flash` | also supports `.../v1beta/models/{{model}}:generateContent` (URL-sniffed) |
| Gemini2 (L181-187) | `.../v1beta/openai/chat/completions` | `gemini-3.8-flash` | OpenAI-compatible |
| DeepL (L103-106) | `https://api-free.deepl.com/v2/translate` | - | `useBatchFetch: true` |
| DeepLFree (L107-109) | (unofficial `www2.deepl.com/jsonrpc`, `deepl-free.js` L25) | - | `fetchLimit: 1` |
| DeepLX (L156-158) | `http://localhost:1188/translate` | - | self-hosted proxy |
| Google (L67-69) | `https://translate.googleapis.com/translate_a/single` (unofficial gtx) | - | GET |
| Google2 (L70-75) | `https://translate-pa.googleapis.com/v1/translateHtml` | - | ships a hard-coded public web key; batch |
| GoogleCloud (L76-79) | `https://translation.googleapis.com/language/translate/v2` | - | official Basic v2 |
| Microsoft (L86-88) | builder hard-codes `https://edge.microsoft.com/translate/translatetext` (`microsoft.js` L4-17) | - | unauthenticated Edge endpoint; batch |
| AzureAI (L89-92) | `https://api.cognitive.microsofttranslator.com/translate?api-version=3.0` | - | key + region headers |
| Ollama (L197-202) | `http://localhost:11434/v1/chat/completions` | `qwen3.5:4b` | OpenAI-compat path |
| DeepSeek, SiliconFlow, Zai, Cerebras, Aliyun, XiaomiMimo, OpenRouter, OrcaRouter, Requesty, OpenCodeGo, APIMart, ePhoneAI | each vendor's `/chat/completions` | various | all `defaultAiApiOpts` |
| Custom (L221) | user | - | own JSON contract (below) |

Capability contract per type (`src/builtin-plugins/definitions.js` L12-241): `batch`,
`stream`, `usesMessages`. LLM chat types: batch+stream+messages. DeepL/Microsoft/Azure/
GoogleCloud/Google2/Yandex/Tencent: batch, no stream, no messages. Custom: batch, no stream,
`usesMessages: true` (prompts get rendered but `genCustom` ignores them).

### 1.3 Request mapping

- **OpenAI-compatible** (`src/builtin-plugins/openai.js` L5-62, via `openai-compat.js`):
  `{model, messages:[system?, ...history, user], temperature, max_completion_tokens: maxTokens,
  stream}`; headers `Authorization: Bearer <key>`, `Content-type: application/json`.
  System message only if non-blank (`messages.js` L6-14). Temperature dropped for one named model
  (`isGPT6Astra`). Thinking params added by `applyThinkingParameters` (`thinking.js`).
  OpenRouter adds `HTTP-Referer` and `X-OpenRouter-Title` (`routers.js` L59-64) and uses
  `max_tokens`. Gemini2 and Ollama also use `max_tokens` (`gemini.js` L181-191,
  `ollama.js` L34-43); Ollama sends `Authorization` only when a key is set (L57-59).
- **Anthropic Messages** (`src/builtin-plugins/claude.js` L10-67): `{model, system?(string),
  messages:[...history, user], temperature, max_tokens, stream}`; temperature removed when
  `rejectsClaudeTemperature(model)` (`thinkingCapabilities.js` L90-94); headers
  `anthropic-version: 2023-06-01` (`apiConstants.js` L78), `anthropic-dangerous-direct-browser-access: true`,
  `x-api-key`. A code comment at `apiConstants.js` L77 says a newer API version would reject
  sampling params (vendor claim not verified here).
- **Gemini native** (`gemini.js` L33-150): URL-sniffed. Interactions: `{model,
  system_instruction, input:[...history, {type:"user_input", content:[{type:"text"}]}], stream,
  store:false, generation_config:{max_output_tokens, temperature}}`, header `x-goog-api-key`.
  generateContent: `{systemInstruction:{parts}, contents, generationConfig:{maxOutputTokens,
  temperature}, safetySettings:[HARASSMENT, HATE_SPEECH, SEXUALLY_EXPLICIT,
  DANGEROUS_CONTENT all "BLOCK_NONE"]}` (L124-143); streaming rewrites to
  `:streamGenerateContent?alt=sse` (L89-92).
- **DeepL** (`deepl.js` L2-15): JSON `{text: texts[], target_lang, source_lang}`, header
  `Authorization: DeepL-Auth-Key <key>`. Language codes: target `ZH-HANS`/`ZH-HANT`, source
  `ZH`, auto -> `""` (`languageMappings.js` L78-83, L180-190).
- **Google Cloud v2** (`google.js` L37-50): `{q: texts[], target, format: textFormat, source?}`,
  header `X-Goog-Api-Key`. Page translation sends `format: "html"`.
- **Azure Translator** (`microsoft.js` L19-33): `?api-version=3.0&from=&to=`, body
  `[{Text}]`, headers `Ocp-Apim-Subscription-Key`, `Ocp-Apim-Subscription-Region`. Codes
  `zh-Hans`/`zh-Hant`, auto -> `""`.
- **Custom** (`requests.js` L55-65): POST `{texts, from, to}` (batch) or `{text, from, to}`,
  `Authorization: Bearer <key>`; response `{translations:[{text,src}]}` or `[{text,src}]`
  (batch) / `{text, src|from}` (`responses.js` L259-264).
- Language parameter for LLMs is the English name (`OPT_LANGS_SPEC_NAME`: "Simplified Chinese",
  "Traditional Chinese"; auto source -> "AutoDetect") (`languageDictionary.js` L1-66,
  `languageMappings.js` L94-98).
- `customHeader`/`customBody` JSON merged last (`trans.js` L711-716).

### 1.4 Response mapping (`src/builtin-plugins/responses.js`)

- OpenAI-compatible: `choices[0].message.content` -> `parseAIRes` (L144-162).
- Claude: first content block that has `.text` (skips thinking blocks) (`claude.js` L71-74);
  history stores concatenation of all text blocks (L189-234).
- Gemini: Interactions `steps[type=model_output].content[type=text].text`; generateContent
  `candidates[0].content.parts` excluding `thought` parts (`gemini.js` L10-31).
- DeepL `translations[].{text, detected_source_language}` (L82-87); Azure/Edge
  `[i].translations[].text` joined + `detectedLanguage.language` (L75-80); Google Cloud
  `data.translations[].{translatedText, detectedSourceLanguage}` (L55-62).
- Each parser returns `[[text, sourceLang], ...]` or `{id, translation:[text, src]}`.

### 1.5 Error handling

- HTTP: `parseResponse` throws `Error(JSON.stringify({url, status, statusText, response}))`
  for any non-2xx, body parsed as JSON when possible (`src/libs/response.js` L26-46). SSE
  received on a non-stream request throws (L68-73).
- Timeout: `AbortSignal.timeout(httpTimeout*1000)` merged with caller signal
  (`src/libs/request.js` `fetchPatcher` L242-266; `normalizeHttpTimeout` L23; values > 600 treated
  as legacy ms in the provider layer, `src/providers/timeout.js` L7-11).
- Empty/garbled LLM output: `"translate got an unexpected result"` when nothing parses
  (`trans.js` L1218-1220); `"translate api got empty trtext"` (`apis/index.js` L911-913).
- Mid-stream provider error events (`json.error`, Claude `type:"error"`, Gemini
  `interaction.status_update` failed/cancelled/incomplete/budget_exceeded) are terminal
  (`streamResponses.js` L42-48, L52-83, L94-99).
- Legacy user hooks (`reqHook/resHook/transStartHook`) now hard-fail with
  `LEGACY_HOOK_UNSUPPORTED` (MV3 compliance) (`trans.js` L729-737, `translator.js` L5212-5221).
- UI: each failed paragraph gets a retry icon with a hover panel showing the copyable error
  text (`translator.js` L3837-4060, L4439-4458).
- Diagnostics logging redacts the key (`diagnosticSecrets: [apiSetting.key]`, `trans.js` L1192).
- No HTTP-status-specific handling (no 401 vs 429 vs 5xx distinction; see section 4).

### 1.6 Streaming

- SSE parser: splits on blank line, keeps only `data:` lines, drops comments and `[DONE]`
  (`src/libs/stream.js` `createSSEParser` L25-58). Native fetch reader in
  `src/libs/requestStream.js` `fetchStreamNative` L231-284 (non-OK -> `HTTP error! status: N`).
- Delta extraction per vendor: `getStreamDelta` (`streamResponses.js` L23-107):
  OpenAI-compat `choices[0].delta.content`; Claude `content_block_delta.delta.text`;
  Gemini Interactions `step.delta` with `delta.type=="text"`; generateContent non-thought part.
- Batch streaming (`trans.js` `handleTranslateStreamInternal` L1290-1471): accumulates text,
  strips a leading ``` fence, detects format by first of `{`/`[`, `<t `, `N |`
  (`stream.js` `detectStreamFormat` L437-469); JSON parsed incrementally with
  `@streamparser/json` paths `$.translations.*` and `$.*` (`stream.js` L164-209); XML/LINE
  parsed on complete tags / complete lines and de-duplicated by id. In `realtime` render mode a
  second parser emits partial per-id text for a typewriter effect (`createRealtimeStreamParser`
  L471+), rendered at most once per animation frame (`translator.js` L4255-4313).
- Stream failure (any non-abort error, including missing ids) -> whole request retried once
  in non-stream mode; ids already emitted are skipped (`trans.js` L1260-1281).
- Streaming is disabled for Gemini Interactions when `useContext` is on (L1162-1171).

## 2. Segmentation and inline markup

- Unit discovery: `autoScan: "true"` by default; block-level elements break groups
  (`#shouldBreak` `translator.js` L3671-3688); `<br>`/`<wbr>` break; contiguous inline/text
  children of one host form one "node group" = one translation request item
  (`#translateChildGroups` L3174-3204). Viewport-lazy via IntersectionObserver with
  `rootMargin` 2000px above/below and debounce `transInterval` 100ms (L1298-1322).
- Ignored: `area, audio, br, canvas, data, datalist, embed, head, iframe, input, noscript, map,
  object, param, picture, progress, script, style, track, textarea, template, video, wbr,
  [contenteditable='true']` (L331-335).
- Skip filters (`#isInvalidText` L3756-3791): length < `minLength` 2 or > `maxLength` 100000
  (`setting.js` L44-46), single non-letter char, pure number, and 14 regexes (URL, email, path,
  UUID, numbers with units/currency, version, ISO date, template vars, CSS selector/hex, @user,
  HTML entity, `[n]`, time, filename) (L233-276). Also skips if detected language equals target
  or is in `skipLangs` (L3114-3157).
- Optional long-paragraph split (`splitParagraph`: disable [default] / punctuation / textlength
  with `splitLength` 100) inserts `<br class="kiss-translator-br">` after sentence ends
  `[。！？]` or `[.?!]` + space (`#splitTextNodesBySentence` L3464-3549; options `rules.js`
  L37-44, defaults L179-180).
- Plain-text `<pre>` pages are chunked to <= 3000 chars at sentence/newline/space boundaries
  (`translator.js` L835-844, `src/libs/plainTextChunk.js` L1-94).
- **Inline markup protocol** (`#serializeForTranslation` L4828-5033, with `hasRichText: "true"`
  default `rules.js` L173):
  - Text nodes are HTML-escaped; tabs become numbered placeholders.
  - Tags in `REPLACE` (`ABBR, CODE, DFN, IMG, KBD, OUTPUT, RP, RT, SAMP, SUB, SUP, SVG, TIME, VAR`)
    and "keep" elements are removed from the text and replaced by numbered placeholders
    `{{1}}`, `{{2}}`, ... (delimiter configurable: `{{ }}`, `{ }`, `[ ]`, `[[ ]]`,
    `api.js` L53); the original outerHTML is stored in a local map.
  - Tags in `WARP` (`A, B, BDO, BDI, BIG, CITE, DEL, EM, FONT, I, INS, MARK, Q, RUBY, S, SMALL,
    SPAN, STRONG, U`) are kept as paired pseudo-tags with only a number: compact `<i1>...</i1>`
    or attribute `<i i=1>...</i>` (tag letter configurable `i,a,b,x,span`, `api.js` L54-55);
    the real tag name + attributes stay local (`TAG_n`). Links keep their source element for
    click forwarding.
  - Restore (`#restoreFromTranslation` L5036-5110): regex-normalise pseudo-tags to
    `<span data-kiss-restore="n">`, parse with DOMParser, rebuild real elements from the map,
    then regex-replace `{{n}}` placeholders. Falls back to raw text on parse error.
    Regexes built in `src/libs/placeholderConfig.js` L13-43.
  - Requests whose text is only placeholders are not sent (L3734-3753, L4136-4145).
  - Per-vendor placeholder presets: Tencent/Volcengine `{ }`, Volcengine tag `a` attribute
    format, Google2/BuiltinAI `[ ]` (`presets.js` L54-102).
- The text sent per item is this HTML-ish string; `textFormat: "html"` for page translation
  (`translator.js` L5201), which also makes parsers keep tags instead of decoding entities
  (`trans.js` L293-294).

## 3. Batching (several paragraphs per LLM request)

- Queue: `BatchQueue` (`src/libs/batchQueue.js` L12-210). Each paragraph is a task; a batch is
  cut when `count >= batchSize` (20) or adding the next text would exceed `batchLength` (10000
  chars, measured as `payload.length`) (L82-95). Timer `batchInterval` 400ms; flush immediately
  when the queue reaches `batchSize` (L191-195). Up to `batchConcurrency` batches in flight
  (default 10; forced to 1 when `useContext` is on, `apis/index.js` L821-828). Queues are keyed
  by `apiSlug_from_to_format_stream|batch_promptSig_concurrency` (L829). Per-caller abort; a
  batch's fetch is aborted only when every task in it is cancelled (L48-62).
- Wire protocols (`trans.js` `encodePromptSegments` L226-234), ids are 0-based integers:
  - **json** (default): `JSON.stringify([{id:0,text:"..."}, ...])`
  - **xml**: `<root>\n  <t id="0">...</t>\n</root>` (text not XML-escaped in the native path; it
    is already HTML-escaped by the serializer)
  - **line**: `0 | text` per line, internal newlines -> `<br>`
- Default protocol: native LLM services resolve `batchPromptSlug` "batch-translation-json" ->
  protocol `json` (`src/config/prompt.js` L90, L191-199, L1431-1453).
- Parsing (`src/libs/aiResponseParser.js`): strip ``` fences; per declared protocol try that
  parser first, then XML, JSON, XML, LINE (`parseCompleteTranslationSegments` L406-453). JSON
  accepts `[{id,text}]`, `{translations:[...]}`, single object, `text` or `translation` field,
  `sourceLanguage` or `src` (L24-90); salvages JSON from fenced blocks or balanced spans, scoring
  candidates by how many expected ids they cover (L140-312). XML regex `<(t|item|seg) id=N>`
  (L324-350). LINE regex `^(\d+)\s*\|\s*(.*)` (L364-393). If a protocol was declared and nothing
  parses -> `[]` (no fake ids); only legacy undeclared prompts fall back to "line i = id i"
  (`trans.js` L308-322).
- Count mismatch recovery:
  - `alignBatchTranslations` (`trans.js` L334-380): keep only integer ids in `[0, n)`, first
    occurrence wins, drop out-of-range/duplicates; no positional guessing.
  - Missing ids -> those tasks reject with `"No response for item at index i"`
    (`batchQueue.js` L132-138, L144-154); each failed paragraph shows a retry button.
  - Stream mode: missing ids after the stream ends -> throw -> one full non-stream re-request
    (`trans.js` L1438-1450, L1260-1281).
  - No automatic bisection or per-item re-request.
  - LocalAI parser throws on any incomplete batch (`responses.js` L125-142).
- External SDK path is stricter: string ids, XML-escaped, exact envelope, every id exactly once,
  else `INVALID_RESPONSE`/`INCOMPLETE_RESPONSE` (`src/providers/sdk/segments.js` L45-111,
  `translation.js` L121-224, `translationAdapter.js` L99-119).

## 4. Rate limiting, queue, concurrency, retries

- Global singleton `TaskPool` (`src/libs/pool.js` L12-214): max concurrent requests
  `fetchLimit` 10, minimum gap between request starts `fetchInterval` 100ms (L45-77),
  `maxRetry` 2 with fixed `retryInterval` 1000ms, retried tasks go to the head of the queue
  (L101-126). Abort is never retried (L102-104). Pool parameters update to the last caller's
  values (`getFetchPool` L227-237) — i.e. one pool shared by all services.
- Retries apply to any thrown non-abort error from the HTTP call, including 4xx (e.g. 401) —
  no status classification, no exponential backoff, no `Retry-After` handling (code search for
  `Retry-After` hits only YouTube/plugin-directory code).
- Parse failures happen after the pool returns, so they are not retried (`trans.js`
  L1189-1226).
- Defaults: `DEFAULT_FETCH_LIMIT 10`, `DEFAULT_FETCH_INTERVAL 100`, `DEFAULT_BATCH_INTERVAL 400`,
  `DEFAULT_BATCH_SIZE 20`, `DEFAULT_BATCH_LENGTH 10000`, `DEFAULT_BATCH_CONCURRENCY 10`,
  `DEFAULT_HTTP_TIMEOUT 120 s` (`apiConstants.js` L3-10). DeepLFree preset `fetchLimit: 1`.
- Hover/hold "area" mode additionally caps in-flight requests (`#acquireHoldRequestSlot`,
  `translator.js` L2424-2443).

## 5. Default LLM prompt templates (verbatim, GPL-3.0)

Placeholders (`apiConstants.js` L13-27): `{{url}} {{from}} {{to}} {{fromLang}} {{toLang}}
{{text}} {{tone}} {{title}} {{description}} {{summary}} {{context}} {{key}} {{model}}
{{glossary}} {{segments}}`.

Rendering rule (`trans.js` `renderPrompt` L165-224): a placeholder alone on its line expands to
a block (or disappears if empty); inline it becomes the bare value.
Blocks: `Title: <t>`, `Description: <d>`, `Summary: <s>`, `Context: <c>`,
glossary `Reference the following translations:\n<src> translates to <tgt>` (empty target ->
source kept), tone `Note that the translation style must strictly conform to [<tone>].`
Inline glossary value is a `- src: tgt` list. `{{to}}` is the language English name.

### 5.1 Default batch (slug `batch-translation-json`, used by native LLM presets)
`src/config/api.js` L122-128 + L136-137:
```
system:
Act as a professional machine translation engine. Output a raw JSON array strictly. No Markdown fences, no conversational filler.
{{title}}
{{description}}
{{summary}}
{{context}}
{{glossary}}
{{tone}}

user:
Translate the text field of each object in the JSON array below into {{to}}. Keep the id unchanged and output a raw JSON array. Output ONLY the translated JSON result without any additional explanation:
{{segments}}
```

### 5.2 Batch XML / LINE (slugs `batch-translation-xml`, `batch-translation-line`)
L109-120, L130-134:
```
system (xml):
Act as a professional machine translation engine. Output raw XML format only (<root><t id="0">...</t></root>). No Markdown fences, no conversational filler.
{{title}}
{{description}}
{{summary}}
{{context}}
{{glossary}}
{{tone}}
user (xml):
Translate the text within each <t id="..."> tag below into {{to}}. Maintain the exact <t id="..."> tag structure and id attributes. Preserve all internal HTML-like tags. Output ONLY the translated XML result without any additional explanation:
{{segments}}

system (line):
Act as a professional machine translation engine. Output raw text lines in "ID | Text" format strictly. No Markdown fences, no conversational filler.
{{context}}
{{glossary}}
{{tone}}
user (line):
Translate each numbered line below into {{to}}. Maintain the exact "{id} | {translation}" format for each line. Preserve all HTML-like tags, and keep <br> for internal newlines. Output ONLY the translated result without any additional explanation:
{{segments}}
```

### 5.3 Single-item default (slug `nobatch-translation-concise`), L78-83
```
system: ""
user:
{{context}}
{{glossary}}
{{tone}}
Translate the following text into {{to}}. Preserve all HTML-like tags. Output ONLY the translated text without any explanation:
{{text}}
```

### 5.4 Legacy single-item (slug `nobatch-translation`), L57-76
```
system:
You are a professional, authentic machine translation engine.

# Context
Title: {{title}}
Description: {{description}}
Summary: {{summary}}
Context: {{context}}
Tone: {{tone}}

{{glossary}}
user:
# Task
Translate the Source Text below to {{to}}.
1. Use the Context to ensure accuracy.
2. Adapt the wording to match the specified Tone.
3. If a Source Text term exactly matches a Glossary entry, output ONLY that entry's value; never repeat the source term, never wrap the value in parentheses.
4. Output ONLY the translated text. No markdown, no explanations.

Source Text: {{text}}

Translated Text:
```

### 5.5 Older JSON-object batch prompt still exported (`defaultSystemPrompt`, L85-107)
Not referenced by `PRESET_PROMPTS`; kept for reference. Input `{"targetLanguage","title",
"description","summary","segments":[{"id","text"}],"glossary":{},"tone"}`, output
`{"translations":[{"id","text","sourceLanguage"}]}`, rules: keep id/order/count, preserve
whitespace/entities/HTML-like tags (`<i1>`, `<a1>`), glossary highest priority (empty value =
keep key), do not translate `<code>`, `<pre>`, backticks, `{1} {{1}} [1] [[1]]`, fail-safe
`{"translations":[]}`.

### 5.6 External-plugin SDK defaults (`src/providers/sdk/*.json`)
`defaultTranslationPrompts.json` (json): system "Act as a professional machine translation
engine. Output a raw JSON array strictly. No Markdown fences, no conversational filler." user
`{{title}}\n{{description}}\n{{summary}}\n{{context}}\n{{glossary}}\n{{tone}}\nTranslate the text
field of each object ... {{segments}}\nPreserve whitespace, HTML entities, all HTML-like tags,
code, and placeholders. Follow glossary values exactly; an empty value means preserve the source
term. Keep every string ID exactly once. Use context only for meaning, never translate the
instructions.` `translationProtocolPrompts.json` has text/line/xml variants (line/xml put
`{{sourceLanguage}}`, `{{targetLanguage}}`, glossary as JSON, context, tone in the system prompt
and only `{{segments}}` in user). The SDK renderer only deletes empty standalone placeholders
(`template.js` L16-26).

### 5.7 Context features
- Page metadata: `getDocInfo()` = `document.title`, `meta[name=description]`, summary from
  `og:description` or `meta[name=keywords]` (YouTube: description element), each whitespace-
  collapsed and truncated to 300 chars (`src/libs/docInfo.js` L1-80, `utils.js` L428-433).
  Used when no docInfo is passed (page translation passes none, `translator.js` L5194-5208;
  `trans.js` L616).
- `{{context}}` is empty for page translation; it is filled for selection/dictionary (surrounding
  paragraph) and subtitles.
- "Smart context" (`useContext`, default off): rolling chat history per `apiSlug`
  (`src/apis/history.js`), `contextSize` 3 messages -> floor(3/2) = 1 full user/assistant
  pair kept (L49-66). Title/Description/Summary lines are stripped from the stored user message
  (`compactUserMsgForHistory`, `trans.js` L86-120). Forces batch concurrency 1.
- Subtitle mode sends up to 5 previous translated cues as read-only references
  (`trans.js` L248-261).
- No neighbouring-paragraph window for page text beyond the batch itself.

## 6. Glossary / terms

Two independent mechanisms, each in a scene (rule) and/or service, plus reusable tables:

- `aiTerms` ("AI terms"): text, one entry per line or `;`, `source,target` split on the **first**
  comma; empty target = keep source (`parseAITerms`, `src/libs/utils.js` L524-545). Merged into
  a `glossary` object and injected into the prompt via `{{glossary}}` (block form
  `Reference the following translations:\nX translates to Y`, `trans.js` L125-135, L181-196).
  Scene terms override service terms per key (`api.js` L414 comment; `terminology.js` L118-163,
  first source wins).
- `terms` ("normal terms"): `pattern,replacement` split on the **last** comma, lines or `;`;
  pattern is a regex by default; tables can choose `auto` (whole-word for Latin), `substring`,
  `regex` (`src/libs/terminology.js` L4-5, L72-115). Applied locally before sending: in page
  mode each match becomes a `{{n}}` placeholder that restores to
  `<i class="kiss-translator-term" style="font-weight: bold;">value</i>` (`translator.js`
  L4882-4895; default `termsStyle` `rules.js` L151); in API mode tokens `__KISS_TERM_n__` are
  substituted and restored after translation (`terminology.js` L197-228; `apis/index.js`
  L653-673).
- Terminology tables: JSON file `{formatVersion: 1, table: {id, name, description, terms,
  aiTerms, normalMatchMode}}` (`terminology.js` L7-53); referenced from scenes/services by
  `termsList` ids. Terminology sync is opt-in (`src/libs/syncScope.js` L9-16).
- Glossary participates in the cache signature (section 7).

## 7. Cache

- Store: browser CacheStorage, cache name `KISS-Translator_cache` (`${APP_NAME}_cache`,
  `src/config/storage.js` L39). POST requests are turned into a GET key by appending the body to
  the URL path (`src/libs/cache.js` L53-63); translation results use a synthetic URL
  `https://kiss-translator/translate?<query>` (`src/config/url.js` L9).
- Key (`apis/index.js` L761-773): `apiSlug, text (the serialised source), fromLang, toLang,
  textFormat, translateVariants, version (major.minor of the extension), promptSig,
  newlinePolicy (if text has newlines), ctx (first 50 chars of docInfo.summary, when passed)`.
- `promptSig` = first 16 hex of SHA-256 over `scope (batch|nobatch|plain|qwen-mt) + system/user
  templates + protocol + tone (if template uses {{tone}}) + aiTerms + terminologySignature +
  sorted glossary` with salt `prompt-cache-default-pair-v5` (L86-223). Model, temperature and
  URL are not in the key for network LLMs (only LocalAI adds model/device/etc.).
- Value: `{trText, isSame, srLang, srCode}` (L926-928). Written with header
  `Cache-Control: max-age=604800` (`DEFAULT_CACHE_TIMEOUT` 7 days, `storage.js` L40;
  `cache.js` L94-115). The read path (`getHttpCache` L72-85) does not check age.
- Cache read is skipped for `cacheMode` other than "default"; connection test disables cache
  and pool (`QuickTranslationTest.js` L75-83). User can clear all (`tryClearCaches`
  L24-35).

## 8. Bilingual display and translation-only

- Insertion (`#translateNodeGroup`, `translator.js` L4065-4460): a
  `<kiss-translator class="kiss-translator-wrapper notranslate">` holding an inner element
  (`transTag`, default `font`, `rules.js` L16) with `lang=toLang` and a style class, inserted
  after the last source node (`transOrder: "original-first"`, default) or before the first
  (`"translation-first"`) (L4206-4219). If the source text is longer than `newlineLength` (20
  chars, `setting.js` L46) a `<br>` separates source and translation, otherwise a space
  (L4180-4204). Loading spinner until the result arrives.
- Translation-only: rule `transOnly` ("false" default, `rules.js` L158). When "true" the
  separator is hidden and the source nodes are moved into a backup template
  (`#removeOriginal`); toggling back restores them (`#toggleTranslationOnly` L5651-5677).
  `transOnlyRevert` + `transOnlyRevertDelay` 0.5s show the original on hover (`rules.js`
  L99-101, L159-160).
- Styles (`src/config/styles.js` L6-43, CSS in `src/libs/style.js`): none (default), underline,
  dotted, dashed (+bold), wavy (+bold), dashed box (+bold), marker, gradient marker, fuzzy
  (blurred until hover), highlight, blockquote (left border), gradient text, blink, glow,
  colorful; plus user custom CSS (`DEFAULT_CUSTOM_STYLES`). `wrapOriginal` +
  `originalTextStyle` can style the source too. Extra inline CSS via `textExtStyle`.
- Same-language results (`isSame`) remove the wrapper instead of showing a duplicate
  (L4361-4368).

## 9. Key settings UI and connection test

- Form: `src/views/Options/Apis.js` — fields `apiName`, `url`, `key` (SensitiveTextField,
  multi-line for multi-key; help text when the type supports several keys, L732, L991-1010),
  `region` (Azure), `folderId` (Yandex), `modelListUrl` + model autocomplete fetched from it
  (L1054-1080), `tone`, `temperature`, `maxTokens`, thinking mode/effort, `useBatchFetch`,
  `useStream`, `streamRenderMode`, `useContext`/`contextSize`, prompt selectors (translation,
  subtitle, dictionary, vision), `batchInterval/Size/Length/Concurrency`,
  `fetchLimit/Interval`, trigger mode (`transAllnow`), `rootMargin`, placeholder/placetag/
  format, `aiTerms`, `customHeader`, `customBody` (L910-1628); actions reset/copy/delete.
- Key masking: `SensitiveTextField` shows up to 24 bullets per line when not focused, read-only
  until focused (`SensitiveTextField.js` L9-36).
- Model list request: Anthropic uses `x-api-key` + `anthropic-version`; Gemini native uses
  `?key=` style; others `Authorization: Bearer`; a `{{key}}` placeholder in the URL suppresses
  the header (`src/libs/modelList.js` L7-30, L185-240). Response accepts `data[]` or
  `models[]` (L80-143).
- Connection test ("quick translation test", `QuickTranslationTest.js` L31-120): translates
  "The quick brown fox jumps over the lazy dog." from `en` to the UI language (or zh-CN),
  `useCache:false`, `usePool:false`; success toast shows source and result; failure shows the
  JSON error pretty-printed.
- Storage: keys live inside the settings object (`transApis[].key`) in extension storage; the
  `setting` dataset is part of the default sync set (`syncScope.js` L16), with optional sync
  encryption (`sync.js` L35, L342-425). No key stripping before sync was found in `sync.js`
  (not exhaustively verified).

## 10. Token or cost estimation

None. No token counter, cost estimate or usage display in the translation path. Code search for
`prompt_tokens` returns only test fixtures; `estimateTokens`, `usage.total_tokens`, `tiktoken`
return nothing. The external SDK's `parseChatResponse` passes `usage` through
(`src/providers/sdk/openai.js` L87-92) but nothing in the native path displays it. Only proxies
for size: `batchLength` (chars) and `maxTokens` (20480 default).

## Takeaways for Tandem (my analysis, not from the source)

- Reuse: JSON-array batch protocol with integer ids + tolerant parser that never invents ids;
  id-based alignment; retry button per paragraph; stream-then-non-stream fallback.
- Improve on kiss: classify HTTP errors (no retry on 401/403/400; backoff + `Retry-After` on
  429/5xx); per-service pools instead of one global pool; re-request only missing ids (or bisect)
  rather than leaving holes; include model/temperature in the cache key; enforce cache expiry
  explicitly; add a neighbouring-paragraph context window (fiction needs it more than web pages);
  default tone "Literary" is a better fit than "formal" for AO3.
- Avoid: unofficial endpoints (Edge translatetext, translate_a/single gtx, DeepL jsonrpc,
  Google2 embedded key); keys in a synced settings blob (Tandem uses Keychain/Keystore).
- AO3 relevance: kiss sets Gemini generateContent `safetySettings` to `BLOCK_NONE` for four
  categories; explicit fan fiction will hit provider safety filters, so Tandem needs explicit
  handling of blocked/empty responses per provider.
