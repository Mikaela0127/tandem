# Sources for `main/translation/presets/providers.json`

Checked on 2026-12-20 against the vendors' own documentation while writing the step 1
presets (design sections 4.1-4.4). Each line says which preset fields the page backs.
Values not re-read on 2026-12-20 keep their 2026-12-19 `read` date and come from the
design doc and the research notes in this folder; they are listed under "Not re-read".

## Cloudflare Workers AI (`cloudflare`)

- https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/ (2026-12-20):
  base URL `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1`, path
  `/chat/completions`, `Authorization: Bearer <api_token>`.
- https://developers.cloudflare.com/workers-ai/platform/pricing/ (2026-12-20): 10,000
  neurons a day free, "All limits reset daily at 00:00 UTC", USD 0.011 per 1,000 neurons;
  `@cf/zai-org/glm-4.7-flash` USD 0.060 / 0.400 per 1M tokens (5,500 / 36,400 neurons);
  `@cf/google/gemma-4-26b-a4b-it` USD 0.100 / 0.300 (9,091 / 27,273 neurons), the only
  Gemma 4 model listed.
- https://developers.cloudflare.com/workers-ai/platform/errors/ (2026-12-20): error codes
  3036 (429, daily free allocation used up -> `quota`), 3040 (429, out of capacity ->
  `overloaded`), 5035 (403, model needs Workers Paid -> `payment`), 3023 (403, account
  blocked -> `auth`), 5007 / 3042 (no such model / invalid model id -> `not_found`), 5028
  (410, model deprecated -> `not_found`), 3006 (413), 3007 (408).
- https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/ and
  https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/ (2026-12-20):
  model ids, context 131,072 and 256,000, both reasoning models with no documented off
  switch (hence `reasoning: "forced"`), `max_completion_tokens` (`max_tokens` deprecated).
- https://developers.cloudflare.com/workers-ai/get-started/rest-api/ (2026-12-20):
  `keyUrl` `https://dash.cloudflare.com/?to=/:account/ai/workers-ai` ("Use REST API" ->
  "Create a Workers AI API Token"; account id on the same page).
- Not verified: the error body shape on the OpenAI-compatible path (the preset matches
  both `errors[].code` and the "daily free allocation" text).

## Groq (`groq`)

- https://console.groq.com/docs/models (2026-12-20): `openai/gpt-oss-120b` (production,
  131,072 context, USD 0.33 / 0.71), `qwen/qwen3.8-27b` (preview, 131,072 context,
  USD 0.80 / 4.00).
- https://console.groq.com/docs/rate-limits (2026-12-20): both models 10 RPM, 100 RPD,
  8K TPM, 200K TPD (the page calls the table "base limits"); 429 with `retry-after` in
  seconds; `x-ratelimit-*-requests` headers refer to requests per day.
- https://console.groq.com/docs/errors (2026-12-20): 498 "Flex Tier Capacity Exceeded"
  -> `overloaded`; error body `{error: {message, type}}`.
- https://console.groq.com/docs/reasoning (2026-12-20): gpt-oss takes `reasoning_effort`
  low/medium/high and `include_reasoning`; Qwen 3.8 27B takes `reasoning_effort: "none"`.
- https://console.groq.com/docs/quickstart (2026-12-20): key page `/keys` on
  console.groq.com -> `keyUrl` `https://console.groq.com/keys`.
- Not verified from Groq's own pages: the 429 message wording that tells a daily limit
  ("on requests per day (RPD)", "tokens per day (TPD)") from a per-minute one. It is
  quoted in user reports (for example the Vapi support thread of a Groq 429). The
  `quota` signals match the words "requests per day" / "tokens per day". No `free`
  block: Groq does not document when the daily window resets.
- https://meta.discourse.org/t/402334/4 (user report, read 2026-12-20): real free-plan
  bodies for `openai/gpt-oss-120b`, `{error: {message, type: "tokens", code:
  "rate_limit_exceeded"}}`: a 429 "on tokens per day (TPD)" and a 413 "Request too large
  ... on tokens per minute (TPM): Limit 8000, Requested 8102, please reduce your message
  size". Both end with "Need more tokens? Upgrade to Dev Tier today at
  https://console.groq.com/settings/billing". The word "billing" would make the default
  status mapping (http.ts) report `payment`, so the preset maps 429
  `rate_limit_exceeded` (after the two per-day signals) and "per minute" to
  `rate_limit`, and every 413 to `context_length` (one request is larger than the
  per-minute token limit: waiting does not help, smaller batches do). The report
  suggests the requested count includes the max output tokens (inference, not stated).
- `freeModelsOnly` is not set: the listed prices are the Developer (paid) plan's, and a
  reader with a Developer key is billed. A notice says the models are free on the Free
  plan.

## Microsoft Translator (`microsoft`)

- https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/translate (2026-12-20):
  `POST /translate?api-version=3.0`, `textType=html`, body `[{"Text": ...}]`,
  `X-metered-usage` header, response in input order.
- https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/status-response-codes (2026-12-20):
  error body `{"error": {"code": 403001, "message": ...}}`; 403001 free quota exceeded
  (`quota`), 401000 / 401015 / 403000 (`auth`), 429000-429002 (`rate_limit`), 400050 /
  400077 (`bad_request`). 408001 is left to the status mapping (408 -> `timeout`).
- https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/reference (2026-12-20):
  `Ocp-Apim-Subscription-Region` optional for a global resource.
- https://learn.microsoft.com/en-us/azure/ai-services/translator/region-support (2026-12-20):
  `api-nam`, `api-apc`, `api-eur` geography hosts (`altBaseUrls`).
- https://learn.microsoft.com/en-us/azure/ai-services/translator/service-limits (2026-12-20):
  1,000 elements and 50,000 characters per request; F0 2M characters per hour, to be
  spread evenly (about 33,300 a minute). The preset keeps 10,000 characters per batch
  and 10 requests a minute so a chapter does not trip the sliding window.
- https://learn.microsoft.com/en-us/azure/ai-services/translator/how-to/create-translator-resource (2026-12-20):
  `keyUrl` `https://portal.azure.com/#create/Microsoft.CognitiveServicesTextTranslation`;
  free tier does not expire, one per subscription.
- https://azure.microsoft.com/en-us/pricing/details/translator/ (2026-12-20): F0 "2
  million characters ... free per month". The S1 price showed only a placeholder; USD 10
  per 1M characters is from `providers-mt.md` (2026-12-19).

## Zhipu BigModel (`zhipu`)

- https://docs.bigmodel.cn/cn/guide/develop/openai/introduction (2026-12-20): base URL
  `https://open.bigmodel.cn/api/paas/v4/`, `keyUrl`
  `https://bigmodel.cn/usercenter/proj-mgmt/apikeys`. The page says `do_sample=False`
  does not apply to OpenAI SDK calls; the adapter posts raw JSON to the native endpoint,
  where the design (4.2) keeps `do_sample: false`. To be confirmed with a real key.
- https://docs.bigmodel.cn/cn/guide/start/pricing.md (2026-12-20): GLM-4.7-Flash 200K,
  input and output free; GLM-4.7-FlashX 200K, CNY 0.5 input, 3 output, 0.1 cache hit.
- https://docs.bigmodel.cn/cn/faq/api-code (2026-12-20): body `{"error": {"code",
  "message"}}`; 1113 (429, arrears -> `payment`), 1211 (model missing), 1261 (prompt too
  long), 1301 (unsafe content -> `content_filter`), 1302 (rate limit), 1305 (model busy),
  1308 / 1310 (usage cap until a stated reset -> `quota`).
- Not verified: the per-account concurrency for the free model; the thinking-off switch
  (`thinking: {type: "disabled"}`) is from `providers-cn.md`, the model page only shows
  `enabled`.

## NiuTrans (`niutrans`)

The documentation page is a JavaScript app; its text was read from the site's own
bundles (`https://niutrans.com/js/app.1797388058392.js` and
`https://niutrans.com/js/chunk-2d22c6d0.1797388058392.js`, the trans_text page), on
2026-12-20.

- https://niutrans.com/documents/contents/trans_text: `http(s)://api.niutrans.com/NiuTransServer/translation`,
  GET or POST; parameters `from`, `to`, `apikey`, `src_text` (plus `dictNo`,
  `memoryNo`); Content-Type `application/json` or `application/x-www-form-urlencoded`;
  success `{from, to, tgt_text}`, failure `{error_code, error_msg, from, to,
  src_text}`; "支持QPS数量：免费用户为5，付费用户为50"; "支持请求长度：5000"; billing by
  characters, 1 credit = 2,000 characters.
- Error codes on the same page: 10000 input empty, 10001 QPS exceeded, 10003 request too
  long, 10005 not UTF-8, 13001 "字符流量不足或者没有访问权限", 13002 "apikey" empty,
  13003 "内容过滤异常" (content filtering), 13005 same source and target, 13007 language
  not supported, 13008 timeout, 14001-14004 server-side processing failures, 000000 bad
  parameters, 000001 multipart refused.
- Language list in the bundle: `zh` = Chinese (Simplified), `cht` = Chinese (Traditional).
- FAQ in the bundle: several texts in one request are separated by `\n` and come back as
  separate translations; translations are kept on the server for 3 months; daily free
  credits are valid only on the day given; the API service is switched on in the console
  page `/cloud/api/list` and needs a bound phone number (`keyUrl`).
- https://niutrans.com/ (2026-12-20): "注册账号即可获得：每日免费20万字符（100积分）".
- Not verified: the HTTP status of an error reply (the adapter handles errors in 200 and
  non-2xx bodies); whether a wrong key also returns 13001 ("or no access permission"),
  which the adapter reports as `quota`; which time zone ends the free "day" (so the
  preset has no `free` block: `FreeAllowance.resets` cannot express it, and the quota
  state waits for the reader to resume). The design's "2,000 characters per request and
  3 requests a second" disagrees with the docs read here (5,000 and QPS 5); the preset
  follows the docs, with margin (4,000 characters, 2 requests a second).
- Request size: the 5,000 limit does not say characters or bytes. The adapter caps every
  request at 4,500 UTF-8 bytes and splits a longer batch into several requests, and an
  over-long paragraph at sentence ends (then between words); the translated pieces are
  joined back without a separator. A single segment longer than `batchChars` reaches the
  adapter as its own batch (batch.ts `makeBatches`), so this cannot be left to the batch
  size.
- 13003 names no line, so `batchSegments` is 10 (as for the LLM presets) and a filtered
  request with several segments leaves them out of the result, for the caller to retry
  in smaller batches (6.2 step 4); only a one-segment batch comes back `filtered`.
- 13001 ("not enough credit or no access permission"): `quota` during translation, but
  the setup check (`test()`) reports it as `auth`, since a key whose text translation
  service is not switched on is the likelier cause there. A notice names both causes.

## DeepSeek (`deepseek`)

- https://api-docs.deepseek.com/ (2026-12-20): base URL `https://api.deepseek.com`, model
  `deepseek-flash`, `keyUrl` `https://platform.deepseek.com/api_keys`.
- https://api-docs.deepseek.com/guides/thinking_mode (2026-12-20): thinking on by default;
  off with `{"thinking": {"type": "disabled"}}`; no `temperature` in thinking mode.
- https://api-docs.deepseek.com/quick_start/pricing (2026-12-20): USD 0.006 / 0.30 / 1.20
  peak (cache hit / miss / output), half off-peak; peak 01:00-04:00 and 06:00-10:00 UTC
  on weekdays; 1M context.
- https://api-docs.deepseek.com/quick_start/error_codes (2026-12-20): 402 Insufficient
  Balance (`payment`), 429 rate limit, 503 overloaded.
- Not verified on 2026-12-20: `usage.prompt_cache_hit_tokens` (from the design, 5.2).

## Qwen, Alibaba Model Studio (`qwen`)

- https://help.aliyun.com/zh/model-studio/get-api-key (2026-12-20): Beijing key page
  `https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key` (`keyUrl`; the
  draft's URL without `/model` was wrong); Beijing base URL
  `https://dashscope.aliyuncs.com/compatible-mode/v1`; keys are per region.
- https://www.alibabacloud.com/help/en/model-studio/base-url (via search, 2026-12-20): the
  `dashscope-intl` Singapore domain still works; per-workspace domains are recommended.
- https://help.aliyun.com/zh/model-studio/error-code (2026-12-20): `DataInspectionFailed`
  / `data_inspection_failed` (content safety), `Arrearage` (overdue account),
  `AllocationQuota.FreeTierOnly` (403, free tier used up with "free tier only" on), 429
  `Throttling`, `Throttling.RateQuota`, `Throttling.AllocationQuota` /
  `insufficient_quota` (token rate per minute, a rate limit, not billing).
- Not verified on 2026-12-20: model prices and `enable_thinking: false` (from
  `providers-cn.md`; the compatibility page's parameter table does not list it).

## OpenAI (`openai`)

- https://developers.openai.com/api/docs/guides/error-codes (2026-12-20): `keyUrl`
  `https://platform.openai.com/settings/organization/api-keys`; 429 codes
  `credit_balance_exhausted`, `organization_spend_limit_exceeded`,
  `project_spend_limit_exceeded`, `api_key_spend_limit_exceeded`,
  `organization_usage_limit_exceeded` (`payment`); `insufficient_quota` appears as
  `error.type`, which the signal also matches.
- Not re-read: model `gpt-6-luna`, prices, `reasoning_effort: "none"`, `store`,
  `prompt_cache_options` (design 4.2, 2026-12-19).

## Claude (`claude`)

- https://platform.claude.com/docs/en/get-api-key (2026-12-20): `keyUrl`
  `https://platform.claude.com/keys/api-keys`.
- https://platform.claude.com/docs/en/get-started (2026-12-20): `https://api.anthropic.com`,
  `x-api-key`, `anthropic-version: 2026-10-21`.
- Model ids from the bundled `claude-api` skill (`shared/models.md`): `claude-haiku-5-5`,
  `claude-sonnet-5-5`, both 1M context. Prices and thinking settings from design 5.3.

## Gemini (`gemini`)

- https://aistudio.google.com/docs/openai (2026-12-20, redirected from ai.google.dev):
  base URL `https://generativelanguage.googleapis.com/v1beta/openai/`, Bearer key,
  `reasoning_effort` minimal/low/medium/high for Gemini 3.1 Flash-Lite ("Reasoning cannot
  be turned off for Gemini 3 or Gemini 4 models"), `/models` works.
- https://aistudio.google.com/docs/troubleshooting (2026-12-20): `keyUrl`
  `https://aistudio.google.com/apikeys`.
- https://aistudio.google.com/docs/api-errors (2026-12-20): `{error: {code, message}}`
  with snake_case codes: `safety`, `prohibited_content`, `content_blocked`
  (`content_filter`), 402 `payment_required`, 400 `failed_precondition` (billing,
  `payment`), 429 `quota_exceeded` (daily quota, `quota`), 429 `rate_limit_exceeded`.
- Not verified: whether the OpenAI-compatibility path returns these snake_case codes or
  the older `[{error: {code: 400, status}}]` array; the preset also matches by text.
- Google's usual 429 message ("You exceeded your current quota, please check your plan
  and billing details") contains "billing", so the preset maps 429
  `rate_limit_exceeded` and 429 `RESOURCE_EXHAUSTED` to `rate_limit` explicitly (after
  the `quota_exceeded` signals). Not verified: how a daily limit looks in the older
  `RESOURCE_EXHAUSTED` form; it is treated as a rate limit, so the scheduler stops after
  five pauses instead of entering the quota state.
  Model and price from design 4.2.

## DeepL (`deepl`)

- https://developers.deepl.com/docs/getting-started/auth (2026-12-20): `keyUrl`
  `https://www.deepl.com/your-account/keys`; `:fx` keys use `api-free.deepl.com`;
  `Authorization: DeepL-Auth-Key <key>`.
- Status codes 456 / 413 / 429 / 529 and the free plan's storage terms from
  `providers-mt.md` (2026-12-19). No `free` block: the Developer plan's 1M characters do
  not reset, which `FreeAllowance` cannot express; the notice says so.

## Custom (`custom`)

No vendor; empty `baseUrl` filled from the reader's configuration, `keyUrl` null.

## Changes after the cross-module review (2026-12-20)

- DeepSeek: moderation signal `{content_filter, status 400, contains "Content Exists
  Risk"}`. The body text is the one widely reported by users, not checked against
  DeepSeek's docs; confirm with a real key. Without it a moderation block mapped to
  `bad_request` and stopped the whole queue.
- NiuTrans: `batchChars` 3000 (was 4000). The adapter caps a request at 4,500 UTF-8
  bytes, and curly quotes, dashes and ellipses are 3 bytes each, so a 4,000-character
  batch often became two requests in one scheduler job (the first re-sent and
  re-billed when the second failed).
