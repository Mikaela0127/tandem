# Machine translation APIs for Tandem (read 2026-12-19, official sources only)

Scope: DeepL API, Google Cloud Translation (Basic v2 with an API key; Advanced v3 for comparison),
Microsoft Azure AI Translator (v3.0, plus the new 2026-06-06 GA version). Use case: an
on-device React Native reader that sends AO3 chapter paragraphs, with the reader's own key, and
shows each English paragraph followed by its Chinese translation.

Fetched material kept for reference: (local research scratch, not kept)
(DeepL OpenAPI spec, DeepL support articles as JSON, Azure Retail Prices JSON, DeepL docs index).
"n/v" = not verified on an official page.

## Summary table

| Item | DeepL API | Google Cloud Translation Basic (v2) | Microsoft Azure Translator (v3.0) |
|---|---|---|---|
| Endpoint | `POST https://api-free.deepl.com/v2/translate` (Free/`:fx` keys) or `POST https://api.deepl.com/v2/translate` (paid) | `POST https://translation.googleapis.com/language/translate/v2` | `POST https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=zh-Hans` (geo: `api-nam.`, `api-eur.`, `api-apc.`; custom: `https://<name>.cognitiveservices.azure.com/translator/text/v3.0/translate`) |
| Auth | Header `Authorization: DeepL-Auth-Key <key>`; query/body auth deprecated 2026-01-20 (Free returns 403) | API key: `x-goog-api-key` header (preferred, general Google doc) or `?key=` (the only form the v2 reference documents) | `Ocp-Apim-Subscription-Key: <key>`; plus `Ocp-Apim-Subscription-Region: <region>` required for regional and multi-service resources, optional for a Global resource. Alt: `Authorization: Bearer` token from `issueToken` (10 min) or Entra ID |
| Batch request | JSON `{"text":["p1","p2",...],"source_lang":"EN","target_lang":"ZH-HANS"}` | JSON body `{"q":["p1","p2"],"source":"en","target":"zh-CN","format":"text"}` | JSON array `[{"Text":"p1"},{"Text":"p2"}]`, languages in query string |
| Batch response | `{"translations":[{"detected_source_language":"EN","text":"..."}]}`, same order as input | `{"data":{"translations":[{"translatedText":"...","detectedSourceLanguage":"en"}]}}` (detected only when `source` omitted) | `[{"translations":[{"text":"...","to":"zh-Hans"}]}, ...]`, one element per input, same order; `detectedLanguage` only when `from` omitted |
| Max per request | Total request size 128 KiB; headers 16 KiB; no count limit on texts (the old 50-text limit was removed before Q3 2022) | `q` max 128 strings; request max 100K bytes; recommended max 5K characters per request | 1,000 array elements; 50,000 characters total across all target languages; 50,000 per element |
| HTML / tags | `tag_handling=html` (or `xml`); `tag_handling_version` `v2` (default since Oct 2025) or `v1`; exclude with `translate="no"` or `class="notranslate"`; with html, `split_sentences` defaults to `nonewlines`; `ignore_tags`, `non_splitting_tags`, `splitting_tags` for XML | `format=html` (DEFAULT) or `text`; tags are not translated, only text between them | `textType=html` (default `plain`); HTML must be well-formed complete elements; max 100 element levels deep (error 400084); exclude with `class="notranslate"` or `translate="no"` (HTML mode only) |
| Simplified Chinese | target `ZH-HANS` (v3/languages shows `zh-Hans`); `ZH` still accepted for backward compatibility | `zh-CN` or `zh` (NMT); Translation LLM table lists `zh-Hans` | `zh-Hans` |
| Traditional Chinese | target `ZH-HANT` (`zh-Hant`), added Q3 2024 | `zh-TW` (NMT); Translation LLM table lists `zh-Hant` | `zh-Hant` (also `yue` Cantonese (Traditional), `lzh` Literary Chinese) |
| English source | `EN` (source codes are base languages; codes are case-insensitive) | `en` | `en` |
| Glossary | Yes: v3 multilingual glossaries, `glossary_id` or up to 5 `glossary_ids`; also `context` (not billed), `custom_instructions`, style rules | Not in Basic v2. Advanced v3 only (needs OAuth / service account). Note: Basic v2 with an API key CAN call the Translation LLM model (`model=projects/{id}/locations/{loc}/models/general/translation-llm`, official how-to example uses `?key=`) | No glossary resource for text v3. Inline dynamic dictionary `<mstrans:dictionary translation="X">phrase</mstrans:dictionary>` (needs `from`, case-sensitive, proper nouns only); Custom Translator dictionaries (trained) |
| Free tier | New: "API Developer" plan, 1,000,000 characters in total, never resets. Legacy "API Free" 500,000/month, no longer sold | $10 monthly credit = first 500,000 NMT characters/month, shared by Basic and Advanced; billing must be enabled | F0: 2 million characters per month |
| Paid price | Growth plan (monthly: 1M chars included; yearly: 12M), overage at pay-as-you-go rate on the pricing page (n/v); usage limit 50M chars/month. Legacy Pro: base fee + per character, no longer sold | NMT $20 per 1M characters (500K to 1B/month); Translation LLM $10 per 1M input + $10 per 1M output characters | S1 $10 per 1M characters (Azure Retail Prices API, East US, effective 2025-05-01) |
| What is billed | Source characters (Unicode code points), whitespace included; HTML/XML tags NOT billed when `tag_handling` is set; `context` not billed; each target language counts | Every code point including tags and whitespace (`<p>こんにちは</p>` = 12); empty request = 1 character | Every code point including HTML tags and whitespace; surrogate pairs count 2; each target language counts; response header `X-metered-usage` |
| Rate limits | No fixed figure; dynamic. 429/529 = retry with backoff and jitter, honor `Retry-After`; 456 = quota exhausted, do not retry; 413 = request too large | 6,000,000 characters/min per project and per user; v2 300,000 requests/min per project; over quota = 403 | F0 2M characters/hour as a sliding window (about 33,300/min); S1 40M/hour; no limit on concurrent requests; 429 when exceeded |
| CORS / browser | Browser calls rejected with 403 "blocked by CORS policy"; docs say never put a key in client-side or publicly distributed code | Not documented for this endpoint | Not documented |
| Data handling | Developer (free) plan: DeepL "reserves the right to perpetually store" content (terms s.3.3.2) and forbids personal data (s.8.3.11). Paid: temporary storage only | Text "held briefly in-memory"; not used to train | Not stored at rest; not used |

## DeepL API

Sources: https://developers.deepl.com/api-reference/translate ,
https://developers.deepl.com/docs/getting-started/auth ,
https://developers.deepl.com/docs/resources/usage-limits ,
https://developers.deepl.com/docs/best-practices/error-handling.md ,
https://developers.deepl.com/docs/best-practices/cors-requests.md ,
https://developers.deepl.com/docs/xml-and-html-handling/html ,
https://developers.deepl.com/docs/resources/roadmap-and-release-notes ,
https://developers.deepl.com/docs/resources/language-release-process.md ,
https://developers.deepl.com/docs/languages/migrating-from-v2-languages.md ,
https://developers.deepl.com/docs/best-practices/estimating-character-usage.md ,
OpenAPI spec github.com/DeepL/openapi `openapi.yaml` at commit 2b5e50f83888960923bf7c842e75ef2dbf309e96 (MIT),
official Node SDK github.com/DeepLcom/deepl-node at 353acb04a4b27b84364f6e6dcd74e51a2001d6da (MIT),
support articles 360021200939 "DeepL API plans" (updated 2026-12-18) and 360020685720 "Usage count
and billing in DeepL API" (updated 2026-12-09) read through the Zendesk Help Center API,
terms https://www.deepl.com/en/pro-license .

### Hosts and keys
- Free host `https://api-free.deepl.com`, paid host `https://api.deepl.com`. Free keys end in `:fx`.
  The official Node SDK picks the host purely by that suffix (`isFreeAccountAuthKey` returns
  `authKey.endsWith(':fx')`, src/utils.ts line 249; used in src/deeplClient.ts lines 379-385,
  not src/client.ts as an earlier draft said; verified at 353acb04). Tandem should do
  the same rather than ask the user which plan they have.
- Header only: `Authorization: DeepL-Auth-Key <key>`. Changelog 2026-01-20: query-parameter and
  body authentication deprecated; API Free requests using legacy auth return 403; API Pro had an
  intermittent-403 brownout, with full deprecation set for early February 2026.
- Content types: `application/json` or `application/x-www-form-urlencoded`; some parameters
  (`custom_instructions`, `style_id`, `customizations`) are JSON-only.

### Plans (big change in 2026)
- Support article "DeepL API plans" (updated 2026-12-18) lists Developer, Growth, Enterprise,
  and marks both legacy "API Free" and "API Pro" as "can no longer be purchased".
- Developer: free, 1,000,000 characters in total; "will not reset"; then upgrade to Growth.
- Growth: monthly term includes 1M characters (yearly 12M); usage above is billed per character
  at the pay-as-you-go rate shown on the pricing page; usage limit 50 million characters/month;
  texts deleted immediately; next-generation model and additional languages listed as a feature.
- Legacy API Free: 500,000 characters/month. Legacy Pro: monthly base price + per character,
  no free characters, no volume cap.
- The dollar figures for Growth were not readable: the pricing page (https://www.deepl.com/en/pro-api)
  renders prices client-side. A search snippet claimed $26/month (annual) and $27.50 per extra
  1M characters; NOT verified.
- Which host the new Developer and Growth keys use is not stated anywhere I could read.
  Following the SDK (suffix `:fx` -> free host) is the safe rule.

### Translate request
- `text` array; each text translated independently, results in request order. Only UTF-8 plain
  text (HTML only with `tag_handling`). No count limit; the request body must stay under 128 KiB.
- Useful parameters for a bilingual reader:
  - `context` (string): extra surrounding text that steers translation; not translated, not
    billed. Since array elements do not share context, pass the previous/next paragraph here.
  - `tag_handling=html` + `tag_handling_version=v2` to keep `<em>`, `<strong>`, `<a>` etc. from
    AO3 chapter HTML. Tags are kept in the output; tag characters are not billed.
  - `split_sentences`: `0`, `1` (default, splits on punctuation and newlines), `nonewlines`
    (default when `tag_handling=html`).
  - `preserve_formatting` (bool), `formality` (`default|more|less|prefer_more|prefer_less`; for
    Chinese, n/v whether supported), `model_type` (`quality_optimized`,
    `prefer_quality_optimized`, `latency_optimized`), `show_billed_characters`.
  - `glossary_id` or `glossary_ids` (up to 5), `custom_instructions` (up to 10 x 300 chars,
    JSON only), `style_id`, translation memory parameters.
- Response: `translations[]` with `text`, `detected_source_language`, optional
  `billed_characters`, `model_type_used`, `tag_handling_version`. Errors carry `message` (and
  `code`), plus an `X-Trace-ID` header.

### Chinese codes
- Target `ZH-HANS` (Simplified) and `ZH-HANT` (Traditional, added Q3 2024 for text translation).
  `ZH` remains accepted "for backwards compatibility" (language release process page); the page
  implies but does not say that `ZH` behaves as Simplified.
- `/v2/languages` (deprecated) returns upper-case `ZH-HANT`; `/v3/languages` returns `zh-Hant`.
  Codes are accepted case-insensitively everywhere.
- SDK types: source codes include `zh`; target-only codes include `zh-HANS`, `zh-HANT`.

### Glossaries
- v3 multilingual glossaries (`/v3/glossaries`); v2 glossary endpoints are deprecated.
- Limits in the OpenAPI glossary section: 10 MiB per glossary, each term and the name at most
  1024 UTF-8 bytes, 1000 glossaries per account; plan-based glossary count limits return 456.
- Variant targets: changelog 2026-11-03 and the OpenAPI enum allow `zh-Hans` and `zh-Hant`
  dictionary targets; a `zh` dictionary applies to both variants. The "customizations for
  variants" page still says glossaries must use the root code. Conflict; the newer changelog
  and spec are probably right. Test before relying on it.
- Useful for character and ship names, which MT tends to mangle.

### Limits, errors, CORS
- Rate: "no fixed request-per-second figure"; the service adapts to load. Retry 429, 529, 500,
  503, 504 with exponential backoff and jitter; honor `Retry-After`; cap in-flight requests and
  lower the cap while getting 429. Never retry 456 (quota, cost control, key limit, glossary
  count), 400 or 413 (split the payload instead).
- CORS: browser requests fail with 403 "blocked by CORS policy". DeepL says never ship a key in
  client-side or publicly distributed code. In Tandem the key is the reader's own, kept in the
  Keychain/Keystore, which is a different situation from shipping a developer key. Native
  iOS/Android HTTP is not subject to browser CORS (my inference, not a DeepL statement).

### Privacy note (relevant to "nothing trains on works")
- Terms s.3.3.2: for DeepL API Developer, DeepL "reserves the right to perpetually store any
  Content or Processed Content"; s.8.3.11 bans personal data on that plan. Paid plans: only
  temporary storage (s.3.1.2), up to 72 h on error patterns (s.3.1.4). Neither section speaks
  to training. Tandem's provider settings should warn that the free DeepL plan may keep
  chapter text.

## Google Cloud Translation

Sources: https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate ,
https://docs.cloud.google.com/translate/docs/basic/translating-text ,
https://docs.cloud.google.com/translate/quotas ,
https://cloud.google.com/translate/pricing ,
https://docs.cloud.google.com/translate/docs/languages ,
https://docs.cloud.google.com/translate/docs/authentication ,
https://docs.cloud.google.com/docs/authentication/api-keys ,
https://docs.cloud.google.com/docs/authentication/api-keys-use ,
https://docs.cloud.google.com/translate/docs/reference/rest/v3/projects/translateText ,
https://docs.cloud.google.com/translate/docs/advanced/glossary ,
https://docs.cloud.google.com/translate/docs/setup ,
https://docs.cloud.google.com/translate/data-usage .
(cloud.google.com/translate/docs/* now 301-redirects to docs.cloud.google.com.)

### Basic v2 with an API key
- `POST https://translation.googleapis.com/language/translate/v2`. Parameters `q` (repeat or
  array; max 128 strings), `target` (required), `source` (optional; auto-detect otherwise),
  `format` (`html` DEFAULT, or `text`), `model` (`nmt` default; also accepts the full resource
  name `projects/{project}/locations/{location}/models/general/translation-llm`; `base` falls
  back to NMT), `key`.
- The how-to shows a JSON body `{"q": [...], "target": "es", "format": "text"}`.
- Auth: "All methods for the Cloud Translation - Basic API (v2) support API keys". General API key
  guide: send `x-goog-api-key` header (preferred); `key` query parameter only as a fallback
  because it exposes the key in URLs. The v2 reference itself only documents `key`.
- Response: `data.translations[]` with `translatedText`, `detectedSourceLanguage` (only when
  `source` omitted), `model` (only when `model` sent). One element per `q`, same order.
- Languages list: `GET .../language/translate/v2/languages?target=en&model=nmt`.
- Limits: request max 100K bytes, recommended max 5K characters per request; 128 strings.
  Over-size returns `400 INVALID_ARGUMENT`.
- Quotas: 6,000,000 characters/min per project and per user (v2 and v3); v2 300,000
  requests/min per project; characters/day unlimited by default. Exceeding returns 403
  "User Rate Limit Exceeded" / "Daily Limit Exceeded".
- Price: free $10 credit per month = first 500,000 NMT characters, pooled across Basic and
  Advanced, no rollover. Then $20 per 1M characters (500K to 1B/month). Translation LLM:
  $10 per 1M input + $10 per 1M output characters. All characters billed, including HTML tags
  and whitespace; empty request = 1 character. Language detection is not billed separately.
- "You must enable billing to use Cloud Translation" (setup page), so even the free credit
  needs a billing account. This is a real hurdle for readers.
- Chinese: NMT `zh-CN` or `zh` (Simplified), `zh-TW` (Traditional). The Translation LLM table
  lists `zh-Hans` and `zh-Hant`; the page does not say these are aliases of the NMT codes.
- HTML: with `format=html`, tags are kept and only text between them is translated (stated in
  the Advanced section of the how-to).

### API key restrictions for a mobile app
- A Google API key can carry an application restriction: iOS (request must send
  `X-Ios-Bundle-Identifier`), Android (request must send `X-Android-Package` and `X-Android-Cert`,
  the 20-byte SHA-1 of the signing certificate), or HTTP referrer. Only one kind per key.
- Google itself says of the app restrictions: "Bypassing this restriction is straightforward";
  add an API restriction (limit the key to Cloud Translation API) and watch usage.
- Practical: Tandem could always send its bundle id / package name and release-cert SHA-1, so a
  reader who restricts the key to the app still works. The release cert SHA-1 is not recorded
  in ~/.claude/CLAUDE.md (only the SHA-256); `apksigner verify --print-certs` on a signed release
  APK prints it, so no keystore access is needed.

### Advanced v3: not usable with a simple key
- Authentication page: "The Cloud Translation - Advanced API (v3) does not support API keys."
  v3 `translateText` (`POST https://translate.googleapis.com/v3/{parent=projects/*}:translateText`)
  requires OAuth scope `cloud-platform` or `cloud-translation` (service account, ADC, workload
  identity, gcloud user credentials). So v3 features (glossaries, adaptive translation, custom
  models, document translation) are out of reach for a BYOK mobile app without a server or an
  OAuth sign-in flow.
- Exception (verified): the Translation LLM model is NOT v3-only. The Basic how-to section
  "Translation LLM with Cloud Translation - Basic API" posts to
  `https://translation.googleapis.com/language/translate/v2?key=YOUR_API_KEY` with
  `"model": "projects/PROJECT_ID/locations/REGION_NAME/models/general/translation-llm"`. So a
  reader's API key can reach the LLM model (priced $10/1M input + $10/1M output characters,
  900 requests/min per project, 30,000 characters per request). The reader must also supply the
  project ID and a region; supported regions are not listed on that page (n/v). The Translation
  LLM language table lists `zh-Hans`/`zh-Hant`, not `zh-CN`/`zh-TW`; whether the NMT codes are
  accepted for the LLM model is n/v.
- Host note: the v3 REST reference gives `translate.googleapis.com`, while the v3 how-to examples
  use `translation.googleapis.com/v3/projects/...:translateText`. Irrelevant for Tandem (no v3).
- v3 for reference: `contents[]` (recommended total < 30,000 code points; "max length of this
  field is 1024", unit unclear), `mimeType` `text/html` (default) or `text/plain`,
  `sourceLanguageCode`, `targetLanguageCode`, `model`, `glossaryConfig`. v3: 6,000 requests/min
  per project; Translation LLM 900 requests/min; 30K code points max per request.
- Glossaries (v3 only): total terms up to 10,485,760 UTF-8 bytes, each term < 1024 bytes,
  10,000 glossaries per project, input file from Cloud Storage, glossary creation free.

### CORS / data
- No official statement on CORS for `translation.googleapis.com` found.
- Data: text "held briefly in-memory"; Google "does not use the content you send to train".

## Microsoft Azure AI Translator

Sources: https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/translate ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/reference ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/authentication ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/service-limits ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/language-support ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/region-support ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/faq ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/how-to/prevent-translation ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/2026-06-06/rest-api-guide ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/2026-06-06/translate-api ,
https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/how-to/migrate-to-preview ,
https://azure.microsoft.com/en-us/pricing/details/translator/ (prices masked in fetch),
Azure Retail Prices API `https://prices.azure.com/api/retail/prices?$filter=productName eq 'Translator Text' and armRegionName eq 'eastus' and currencyCode eq 'USD'`.
All Learn pages show updated_at 2026-12-16 or 2026-12-17.

### v3.0 translate
- `POST https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=zh-Hans`.
  Repeat `to` for several targets (`to=zh-Hans&to=zh-Hant`), but the 50,000-character limit
  counts every target.
- Query options: `textType` (`plain` default, `html`), `category` (Custom Translator),
  `profanityAction` (`NoAction` default, `Marked`, `Deleted`), `profanityMarker`,
  `includeAlignment`, `includeSentenceLength`, `suggestedFrom`, `fromScript`, `toScript`,
  `allowFallback`. Note for fanfic: leave `profanityAction=NoAction` (default).
- Headers: `Ocp-Apim-Subscription-Key`, `Ocp-Apim-Subscription-Region` (regional and
  multi-service resources: required; Global resource: optional),
  `Content-Type: application/json; charset=UTF-8`, optional `X-ClientTraceId`. Multi-service key:
  region is required and must be the resource's region.
- Body `[{"Text":"..."}, ...]`. Response: array, one object per input in order, each with
  `translations[]` (`text`, `to`, optional `transliteration`, `alignment`, `sentLen`) and
  `detectedLanguage` when `from` is omitted. Response header `X-metered-usage` = characters
  charged.
- Endpoints: global (nearest datacenter, may leave the geography during failures);
  `api-nam.` (East US 2 / West US 2), `api-apc.` (Japan East / Southeast Asia), `api-eur.`
  (France Central / West Europe); Switzerland and VNet-enabled resources must use the custom
  domain `https://<name>.cognitiveservices.azure.com/translator/text/v3.0`.
- Limits: 1,000 elements, 50,000 characters per request (and per element). F0: 2M characters per
  hour, sliding window (~33,300/min); S1 and multi-service: 40M/hour. No concurrency limit.
  Max latency 15 s (standard models). 429 on exceeding. Error codes are 6 digits (HTTP status +
  3 digits).
- Chinese: `zh-Hans`, `zh-Hant` (both support text translation, Custom Translator, auto-detect,
  LLM translation; Dictionary only for `zh-Hans`). Also `yue` (Cantonese Traditional), `lzh`.
- HTML: `textType=html`; must be well-formed, complete elements; max 100 nesting levels; exclude
  with `class="notranslate"` or `translate="no"` (HTML mode only). Markup characters are billed.
- Term control: dynamic dictionary `<mstrans:dictionary translation="X">phrase</mstrans:dictionary>`;
  requires `from`; case-sensitive; recommended only for proper nouns; works in plain and html.
- Pricing: F0 "2 million characters of any combination of standard translation and custom
  translation training free per month". S1 standard translation $10.00 per 1M characters
  (Retail Prices API, eastus, effective 2025-05-01); custom translation $40 per 1M; document
  $15 per 1M. Characters: every code point incl. markup and whitespace, surrogate pairs = 2,
  each target counted, repeats counted; Detect and BreakSentence not counted.
- Data: "doesn't store customer data submitted for translation permanently or at rest".

### New GA version 2026-06-06 (and 2025-10-01-preview)
- Same host, `POST https://api.cognitive.microsofttranslator.com/translate?api-version=2026-06-06`
  (or custom domain `.../translator/text/translate?api-version=2026-06-06`), same key and region
  headers.
- Breaking new shape: `{"inputs":[{"text":"...","language":"en","textType":"html","targets":[{"language":"zh-Hant"}]}]}`
  -> `{"value":[{"translations":[{"language":"zh-Hant","text":"...","sourceCharacters":72}]}]}`.
- Per-target options: `deploymentName` (default `general` = NMT; or an LLM deployment such as
  GPT-5.1/GPT-5.4, which "requires you to have a Foundry resource"), `tone`
  (`formal|informal|neutral`), `gender`, `adaptiveDatasetId`, `referenceTextPairs`,
  `profanityAction`, `allowFallback`. LLM calls bill tokens (`sourceTokensCharged`,
  `targetTokensCharged` headers).
- Detect, BreakSentence and Dictionary are dropped in the new version. No retirement date for
  v3.0 is stated on the migration page.
- For Tandem: v3.0 is the simpler, stable target. The LLM path duplicates what Tandem already
  gets from its LLM adapters and needs an Azure Foundry deployment, so it is not worth a
  separate adapter now.

### CORS
- Not documented. Microsoft calls the key a "secret key"; all samples are server-side.

## Design notes for Tandem's MT adapter (inferences, not vendor statements)

1. Batch paragraphs as array elements, one paragraph per element: DeepL `text[]`, Google `q[]`
   (chunks of at most 128 and about 5K characters), Microsoft `[{Text}]` (at most 1,000 and
   50,000 characters). All three return results in input order, so the bilingual interleave
   maps 1:1.
2. Inline formatting: send paragraph inner HTML with DeepL `tag_handling=html`, Google
   `format=html`, Microsoft `textType=html`. DeepL does not bill tags; Google and Microsoft do.
   For plain text, Google needs `format=text` explicitly because html is its default.
3. Chinese target mapping: Simplified -> DeepL `ZH-HANS`, Google `zh-CN`, Microsoft `zh-Hans`;
   Traditional -> DeepL `ZH-HANT`, Google `zh-TW`, Microsoft `zh-Hant`.
4. Settings fields per provider: DeepL = key only (host from `:fx`); Google = key only
   (v2 only, explain that billing must be enabled and suggest restricting the key to the Cloud
   Translation API; optional advanced fields project ID + region to use the Translation LLM model
   through v2); Microsoft = key + region (blank allowed for Global resources) + optional
   endpoint override for geo or custom domains.
5. Retry policy: retry 429/5xx with backoff and jitter and honor `Retry-After`; stop on DeepL
   456, Google 403 quota, Microsoft 403 (free quota used up) and surface a quota message.
6. React Native's native networking is not a browser, so CORS should not block any of these
   calls on iOS/Android; it would block a web build (DeepL explicitly).
7. Privacy copy: DeepL's free Developer plan allows DeepL to keep text indefinitely; Google and
   Microsoft say they do not keep or train on it.

## Verification pass (2026-12-19, second agent, official sources re-fetched independently)

Raw material from this pass: (local research scratch, not kept)
(DeepL OpenAPI spec re-fetched at 2b5e50f8, DeepL support article 360020685720 JSON, Azure Retail
Prices JSON for East US).

| # | Claim | Verdict | Source re-read |
|---|---|---|---|
| 1 | DeepL hosts `api-free.deepl.com` (Free) / `api.deepl.com` (Pro), header `Authorization: DeepL-Auth-Key <key>`, Free keys end `:fx` | Confirmed | developers.deepl.com/api-reference/translate ; /docs/getting-started/auth |
| 2 | DeepL SDK host pick by `:fx` in src/client.ts lines 381-384 | Corrected: logic is in src/deeplClient.ts lines 379-385 (`isFreeAccountAuthKey` in src/utils.ts line 249); `serverUrl` option overrides | gh api DeepLcom/deepl-node at 353acb04 |
| 3 | DeepL query/body auth deprecated 2026-01-20; Free returns 403 | Confirmed (Pro: brownout then full deprecation early Feb 2026) | roadmap-and-release-notes |
| 4 | DeepL 128 KiB request, 16 KiB headers, no text-count limit | Confirmed | /docs/resources/usage-limits ; OpenAPI `text` description |
| 5 | DeepL `tag_handling` html/xml, `tag_handling_version` v2 default, `split_sentences` defaults to `nonewlines` with html | Confirmed | api-reference/translate |
| 6 | DeepL tags (incl. attributes) and `context` not billed; whitespace billed | Confirmed | support 360020685720 (updated 2026-12-09); estimating-character-usage; OpenAPI `Context` schema |
| 7 | DeepL `ZH-HANS`/`ZH-HANT`; `ZH` kept for backward compatibility | Confirmed; ZH = Simplified only implied, not stated | language-release-process.md |
| 8 | DeepL plans: Developer 1M total, no reset; API Free/Pro "can no longer be purchased"; Growth 1M/month or 12M/year, 50M/month cap | Confirmed | support 360021200939 (updated 2026-12-18), 360020685720 |
| 9 | DeepL terms s.3.3.2 perpetual storage on Developer; s.8.3.11 no personal data | Confirmed; also s.3.3.3 lets DeepL end the free Developer provision at any time | deepl.com/en/pro-license |
| 10 | DeepL: retry 429/529/5xx with backoff, honor Retry-After, never retry 456; CORS 403 in browsers | Confirmed | best-practices/error-handling ; cors-requests |
| 11 | Google v2 `POST translation.googleapis.com/language/translate/v2`, `q` max 128, `format` default `html`, response `data.translations[]` | Confirmed | reference/rest/v2/translate |
| 12 | Google Basic v2 supports API keys; Advanced v3 does not | Confirmed | translate/docs/authentication |
| 13 | v3 LLM features out of reach with an API key | Partly refuted: Translation LLM is callable through Basic v2 with `?key=` (official how-to). Glossaries, adaptive translation and custom models remain v3/OAuth-only | translate/docs/basic/translating-text |
| 14 | Google quotas 6M chars/min project and user; v2 300k req/min; 100K bytes per request; 5K chars recommended; over quota = 403 | Confirmed; characters/day default unlimited | translate/quotas |
| 15 | Google pricing $10 credit = 500K chars/month, then $20/1M; LLM $10+$10 per 1M; tags and whitespace billed; empty request = 1 char | Confirmed; credit does not apply to formatted document translation | cloud.google.com/translate/pricing |
| 16 | Google billing must be enabled | Confirmed ("You must enable billing to use Cloud Translation") | translate/docs/setup |
| 17 | Google NMT `zh-CN`/`zh` and `zh-TW`; LLM table `zh-Hans`/`zh-Hant` | Confirmed | translate/docs/languages |
| 18 | Google key header `x-goog-api-key` preferred; app restriction headers; "Bypassing this restriction is straightforward"; one restriction type per key | Confirmed (general API-key docs; v2 reference itself still only shows `key`) | docs/authentication/api-keys-use ; api-keys |
| 19 | Microsoft v3 URL, `[{"Text":...}]` body, response order, `textType` plain default, `X-metered-usage`, 403 often = free quota used | Confirmed | reference/v3/translate |
| 20 | Microsoft region header required for regional and multi-service, optional for Global; token valid 10 min | Confirmed; VNet-enabled resources must use the custom endpoint and cannot use tokens | reference/authentication |
| 21 | Microsoft 1,000 elements, 50,000 chars across targets; F0 2M chars/hour; S1 40M/hour; no concurrency limit; 100 HTML levels | Confirmed | service-limits (updated 2026-12-17) |
| 22 | Microsoft `zh-Hans`, `zh-Hant` (also `yue`, `lzh`) | Confirmed; Dictionary only for zh-Hans; LLM translation for both | language-support |
| 23 | Microsoft F0 2M chars/month free; S1 $10 per 1M | Confirmed (S1 Characters $10.00/1M, eastus, effective 2025-05-01; custom $40; document $15). Pricing page masks dollar amounts | azure.microsoft.com/pricing/details/translator ; prices.azure.com retail API |
| 24 | Microsoft 2026-06-06 is GA with new `inputs/targets` shape; LLM needs a Foundry resource; no v3.0 retirement date | Confirmed. Migration page: "not backward compatible"; BreakSentence, Detect, Dictionary dropped; 2025-10-01-preview deprecated 90 days after GA; no v3.0 retirement date stated | whats-new (June 2026 entry); how-to/migrate-to-2026-06-06 ; 2026-06-06/translate-api |
| 25 | Microsoft does not store submitted text; Google holds text briefly in memory and does not train on it | Confirmed | translator/faq ; translate/data-usage |

### Things the first pass missed or under-stated

- Google Translation LLM via Basic v2 with an API key (see row 13). This is the one way to get
  Google's higher-quality LLM translation from a BYOK mobile app with no server. It needs the
  reader's project ID and a location in the model path.
- Key validation / "Test key" button: DeepL has `GET /v2/usage` (returns `character_count` and
  `character_limit` for the billing period; cheap, no characters consumed) that can also show
  the reader their remaining quota. Microsoft's `GET /languages?api-version=3.0` needs no
  authentication ("Authentication isn't required"), so it cannot validate a key; a 1-character
  translate call is the only check, and it bills 1 character. Google v2 has
  `GET /language/translate/v2/languages`, which takes the key (n/v whether it is billed).
- Microsoft 403 on translate "often indicates that you used all the free translations" (F0
  exhausted); Google returns 403 "Daily Limit Exceeded"/"User Rate Limit Exceeded" for quota.
  Both are 403s, so Tandem must read the error body, not just the status, to tell "bad key"
  from "quota used up". Microsoft error codes are 6 digits (HTTP status + 3 digits).
- DeepL `context` is the right way to give each paragraph its neighbours (array texts "do not
  share context with each other"), and it is free. DeepL `custom_instructions` (up to 10 x 300
  characters) and `formality` (`prefer_less`/`prefer_more` do not fail on unsupported targets)
  are also available; per-plan availability n/v.
- Microsoft: geography endpoints (`api-nam`, `api-apc`, `api-eur`) keep processing inside that
  geography; the global endpoint can route outside the geography during a datacenter failure.
  Switzerland and VNet-enabled resources need the resource-specific custom endpoint. Microsoft
  advises keeping endpoint and region configurable rather than hard-coded.
- Microsoft 2026-06-06 adds tone (`formal|informal|neutral`) and up to five reference
  translation pairs for adaptive translation, but those need an LLM deployment in a Foundry
  resource; plain NMT in 2026-06-06 only changes the request/response shape.
- Google API key app restriction: if Tandem always sends `X-Ios-Bundle-Identifier` (iOS) or
  `X-Android-Package` + `X-Android-Cert` (Android), readers can restrict their key to Tandem.
  Only one restriction type per key, so a reader using both platforms needs two keys.

### Still unverified after this pass

- DeepL Growth dollar prices (pricing page renders client-side).
- Which host and key suffix new DeepL Developer/Growth keys use (docs describe only Free vs Pro;
  the SDK rule `:fx` -> free host remains the safe default, with a manual host override).
- Whether `ZH-HANT`, formality, glossaries and the next-gen model work on Developer keys
  (query `GET /v3/languages?resource=translate_text` with the key at runtime).
- Google Translation LLM regions, and whether it accepts `zh-CN`/`zh-TW` or only `zh-Hans`/`zh-Hant`.
- Google v2 HTML-entity escaping of `translatedText` when `format=html` (not stated on pages read;
  Tandem should HTML-decode output when it sends HTML, and use `format=text` for plain text).
- CORS behaviour of Google and Microsoft endpoints (undocumented; irrelevant for native iOS/Android
  networking, which is not subject to browser CORS; inference).
