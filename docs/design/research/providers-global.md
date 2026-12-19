# Provider research v2 for Tandem (global OpenAI-compatible providers)

Read 2026-12-19 from official vendor documentation only. Supersedes
`research-providers-global.md` (v1). Prices are USD per 1M tokens, standard
(non-batch) tier: input / cached input / output. "n/d" = the vendor documents no
such price. Raw pages saved under
(local research scratch, not kept)
(most vendors serve Markdown when `.md` is appended to a doc URL; Google AI Studio
and DeepSeek pages were extracted from HTML with a helper in
`.../scratchpad/providers-global-tools/gem.py`).

Model picks below are chosen from documentation facts only (price, context, ability
to switch reasoning off, vendor's own positioning). No vendor documents literary
English-to-Chinese quality, and nothing here was quality-tested. Treat every pick as
a default to be evaluated with real AO3 text.

## 1. Summary table

| Provider | Base URL | Chat path | Auth | Models list | Pick | in / cached / out | Context (max out) | Reasoning off? |
|---|---|---|---|---|---|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `/chat/completions` | `Authorization: Bearer` | `GET /v1/models` | `gpt-6-luna` | 0.10 / 0.01 / 0.50 (+0.125 cache write) | 1,050,000; max input 922,000 (128,000) | Yes: `reasoning_effort: "none"` (default `medium`) |
| Gemini (OpenAI compat, beta) | `https://generativelanguage.googleapis.com/v1beta/openai/` | `chat/completions` | `Authorization: Bearer <GEMINI_API_KEY>` | `GET .../openai/models`, `.../models/{id}` | `gemini-3.1-flash-lite` (alt `gemini-3.5-flash-lite`) | 0.25 / 0.025 / 1.50 (3.5 FL: 0.30 / 0.03 / 2.50) | 1,048,576 (65,536) | No for Gemini 3/4; default is already `minimal` on both Flash-Lite models |
| xAI | `https://api.grok.com/v1` | `/chat/completions` (documented as legacy/deprecated) | `Authorization: Bearer` | `GET /v1/models`, `GET /v1/language-models` | `grok-4.3` | 1.25 / 0.20 / 2.50 (prompt < 200k) | 1,000,000 | Yes, only on grok-4.3: `reasoning_effort: "none"` (default `low`) |
| Mistral | `https://api.mistral.ai/v1` | `/chat/completions` | `Authorization: Bearer` | `GET /v1/models` | `mistral-small-2603` (Mistral Small 4, GA) | 0.15 / n/d / 0.60 | 256K | Yes: `reasoning_effort: "none"` |
| Groq | `https://api.groq.com/openai/v1` | `/chat/completions` | `Authorization: Bearer` | `GET /openai/v1/models` | `openai/gpt-oss-120b` | 0.33 / 0.17 / 0.71 | 131,072 (65,536) | No (minimum `low`); hide trace with `reasoning_format: "hidden"` |
| Together AI | `https://api.together.ai/v1` | `/chat/completions` | `Authorization: Bearer` | `GET /v1/models` | `MiniMaxAI/MiniMax-M3.1-Flash` | 0.15 / 0.015 / 0.60 | 1,048,576 | Yes per Together: `reasoning={"enabled": false}` |
| OpenRouter | `https://openrouter.ai/api/v1` | `/chat/completions` | `Authorization: Bearer` | `GET /api/v1/models` | pass-through, e.g. `google/gemini-3.1-flash-lite` | vendor price, no markup (5.5% fee on card credit purchases) | per model | `reasoning: {"effort": "none"}` or `{"enabled": false}` unless model is `mandatory` |
| Cerebras | `https://api.cerebras.ai/v1` | `/chat/completions` | `Authorization: Bearer` | `GET /v1/models` | `gpt-oss-120b` (alt `qwen-3.8-27b`) | 0.35 / billed as input / 0.75 (qwen: 0.99 / - / 1.49) | 131k paid, 65k free (40k paid) | gpt-oss: no (min `low`); qwen-3.8-27b: yes (`none`) |
| DeepSeek | `https://api.deepseek.com` | `/chat/completions` | `Authorization: Bearer` | `GET /models` | `deepseek-flash` (V4.1-Flash-1214) | peak 0.30 / 0.006 / 1.20; off-peak 0.15 / 0.003 / 0.60 | 1M (384K; default 8K non-thinking) | Yes: `thinking: {"type": "disabled"}` or `reasoning_effort: "none"`; thinking is ON by default |
| Ollama (local) | `http://localhost:11434/v1/` | `/chat/completions` | key required by SDKs but ignored | `GET /v1/models` | user-pulled | free | default 4k below 24 GiB VRAM | `reasoning_effort: "none"` for boolean-thinking models; not for GPT-OSS |
| Ollama Cloud | `https://ollama.com/v1` | `/chat/completions` | `Authorization: Bearer <OLLAMA_API_KEY>` | `GET /v1/models` (cloud IDs also at `https://ollama.com/api/tags`) | cloud model | plan-based (pricing page not read) | model maximum by default | as above |
| LM Studio | `http://localhost:1234/v1` (port as in docs examples) | `/chat/completions` | off by default; optional API token, `Authorization: Bearer` (LM Studio 0.4.0+) | `GET /v1/models` | user-loaded | free | user-set | `reasoning_effort` not in its chat-completions parameter list |

## 2. Items v1 could not verify, now resolved

| v1 gap | Result | Source |
|---|---|---|
| OpenAI context windows | gpt-6-luna: 1,050,000 context, 922,000 max input, 128,000 max output. gpt-5.4-nano: 400,000 / 272,000 / 128,000 | developers.openai.com/api/docs/models/gpt-6-luna, /models/gpt-5.4-nano |
| OpenAI models-list endpoint | `GET /models` (`https://api.openai.com/v1/models`, Bearer) | developers.openai.com/api/reference/resources/models/methods/list |
| Whether gpt-6-luna accepts Chat Completions | Yes: `v1/chat/completions` "Supported" | gpt-6-luna model page |
| Gemini context windows | 3.5 Flash-Lite, 3.1 Flash-Lite, 2.5 Flash-Lite: input 1,048,576, output 65,536 | ai.google.dev/gemini-api/docs/models/<id> (redirects to aistudio.google.com/docs/models/<id>) |
| Gemini exact IDs | `gemini-3.5-flash-lite` (stable, July 2026), `gemini-3.1-flash-lite` (stable, May 2026), `gemini-3.8-flash`, `gemini-helium`, `gemini-4-hydrogen` | pricing + model pages |
| Gemini native vs compat | Compat is still beta. Compat page itself recommends calling the Gemini API directly if you are not already on OpenAI libraries. Native-only features reach compat through `extra_body` (`cached_content`, `thinking_config`); `safety_settings` via `extra_body` is listed for the Images endpoint only. Not a blocker: adjustable safety filters default to Off on Gemini 2.5+ (child-safety protections always on). Native auth uses `x-goog-api-key`. | aistudio.google.com/docs/openai, /docs/safety-settings |
| xAI chat-completions path | `POST /v1/chat/completions` on `https://api.grok.com`. xAI labels it the legacy predecessor of the Responses API, deprecated, "strictly worse performance" than Responses | docs.grok.com/developers/rest-api-reference/inference/chat-completions.md, .../legacy/chat-completions.md |
| api.x.ai host | Current docs name only `https://api.grok.com` for inference (management stays on `management-api.x.ai`). `api.x.ai` appears nowhere in the pages read. Observation, not documentation: an unauthenticated `GET https://api.x.ai/v1/models` and `GET https://api.grok.com/v1/models` both returned HTTP 401 on 2026-12-19, so both hosts are live. Use api.grok.com. | docs.grok.com/developers/rest-api-reference/inference.md, docs.grok.com/llms.txt |
| xAI models endpoint | `GET /v1/models`, `GET /v1/models/{id}`, `GET /v1/language-models` | docs.grok.com/developers/rest-api-reference/inference/models.md |
| xAI max_tokens naming | `max_tokens` deprecated; `max_completion_tokens` counts visible output only, default 128,000 | chat-completions.md |
| Mistral host, auth | `https://api.mistral.ai/v1/chat/completions`, `Authorization: Bearer` | docs.mistral.ai/api/endpoint/chat (Markdown at docs.mistral.ai/llms/api/endpoint/chat/llms.txt) |
| Mistral context windows | Mistral 5 Flash / Nano: 1M, 256K max output. Mistral Small 4: 256K. Mistral Large 4: 1M. Ministral 3 (3B/8B/14B): 256K | docs.mistral.ai/models/<id> |
| Mistral aliases | Small 4: `mistral-small-2603`, `mistral-small-latest`. 5 Nano: `mistral-5-nano`, `mistral-5-0-nano`. 5 Flash: `mistral-5-flash`, `mistral-5-0-flash`. Large 4: `mistral-large-4`, `mistral-large-4-0`, `mistral-large-latest` | model pages |
| Cerebras prices | gpt-oss-120b 0.35 / 0.75; qwen-3.8-27b 0.99 / 1.49; inkling-2-small (limited preview) 0.19 / 1.50. Cached input is billed at the standard input rate (no discount, no surcharge) | inference-docs.cerebras.ai/models/*.md, /capabilities/prompt-caching.md |
| Cerebras models path | `GET https://api.cerebras.ai/v1/models`, Bearer | inference-docs.cerebras.ai/api-reference/models/list-models.md |
| Together context windows | DeepSeek V4.1 Flash 1214: 1,000,000; GLM-5.3 Flash: 1,048,575; MiniMax M3.1 Flash: 1,048,576; Qwen3.5 9B: 262,144; Kimi K3.1 Pro: 1,048,576 | docs.together.ai/docs/serverless/models.md |
| Together exact model IDs | e.g. `deepseek-ai/DeepSeek-V4.1-Flash-1214`, `zai-org/GLM-5.3-Flash`, `MiniMaxAI/MiniMax-M3.1-Flash`, `Qwen/Qwen3.5-9B` | same |
| DeepSeek models endpoint | `GET /models` (returns context window, output limit, supported efforts) | api-docs.deepseek.com/api/list-models |
| DeepSeek JSON mode | `response_format: {"type": "json_object"}`; prompt must contain "json" plus an example; non-JSON output is replaced with spaces, so content can be blank with `finish_reason: stop` | api-docs.deepseek.com/guides/json_mode |
| DeepSeek max_tokens naming | `max_tokens` (1 to 393,216). Default 8K non-thinking, 64K thinking (128K at `max` effort). `max_completion_tokens` not documented | api-docs.deepseek.com/api/create-chat-completion |
| DeepSeek context caching | On by default for all users ("Context Caching on Disk"); cache hits billed at the cache-hit price | api-docs.deepseek.com/guides/kv_cache |
| deepseek-chat / deepseek-reasoner | Change log entry dated 2026-04-24 announced both legacy names would be discontinued on 2026-07-24. The current API reference lists only `deepseek-flash` and `deepseek-v4-pro` as model values. Legacy `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are still accepted and served by V4.1-Flash-1214 at Flash price | api-docs.deepseek.com/updates, /quick_start/pricing |
| LM Studio auth | Off by default. Optional API tokens (LM Studio 0.4.0+) toggled in Developer > Server Settings; sent as `Authorization: Bearer` | lmstudio.ai/docs/developer/core/authentication.md |
| LM Studio port | Docs examples use 1234; `lms server start --port` "uses the last used port" when omitted. Docs never call 1234 the default explicitly | lmstudio.ai/llms.txt (CLI reference), /docs/developer/openai-compat/chat-completions.md |
| Groq models list / cached prices | `GET https://api.groq.com/openai/v1/models`. Cached input: gpt-oss-120b 0.17, gpt-oss-20b 0.09; caching is automatic, 50% discount, 2-hour expiry | console.groq.com/docs/models.md, /docs/model/openai/gpt-oss-*.md, /docs/prompt-caching.md |

## 3. Corrections to v1

- OpenAI `gpt-5.4-nano` is Deprecated, shutdown 2027-04-01, replacement `gpt-6-luna`.
  `gpt-4o-mini` and `gpt-4.1-mini` shut down 2027-01-14, also replaced by `gpt-6-luna`.
  Do not offer any of them as defaults.
- OpenAI: GPT-5.6 and later (gpt-6-luna included) bill cache writes at 1.25x input
  for the default 30-minute lifetime. In the default implicit mode a breakpoint is
  placed at the end of the latest user message, so every request whose prefix is at
  least 1,024 tokens writes cache at 1.25x even if never reused. Chat Completions
  accepts `prompt_cache_options: {"mode": "explicit"}`; with no explicit breakpoints
  the request "does not use prompt caching". Put a `prompt_cache_breakpoint` only at
  the end of a stable system/developer prompt if it is at least 1,024 tokens.
- Gemini 2.5 Flash-Lite is now restricted to users who have used the 2.5 models
  before; Google directs new projects to Gemini Hydrogen or 3.5 Flash-Lite. Not a
  default for new readers.
- Gemini `temperature`, `top_p`, `top_k` are deprecated on Gemini 3.5 Flash, 3.5
  Flash-Lite, 3.6, 3.7, 3.8 Flash and all Gemini 4 models. In-range values are silently
  ignored (documented for the Interactions API); `top_k` or out-of-range values return
  400; future models may 400 on any custom value. Do not send them.
- Gemini free tier: the pricing page marks free-tier content as "Used to improve our
  products: Yes"; paid tier: No. This conflicts with the project's position that
  nothing trains on works. The app should tell readers that a free-tier Gemini key
  lets Google use the text, or recommend a paid key.
- xAI Chat Completions is deprecated in favour of the Responses API. It still works
  and is documented. `grok-4.3` is the only Grok model that accepts `"none"`.
- Mistral: "Mistral 5 Flash/Nano" are Public Preview, released 2026-12-17, not GA.
  Mistral's reasoning guide does not cover them yet.
- Groq does publish cached-input prices for GPT-OSS (v1 said n/v).
- Together: GPT-OSS no longer appears in the serverless model table, although the
  compat page still says `reasoning_effort` "works on GPT-OSS". The reasoning page
  documents `reasoning_effort` for GLM-5.3 (`low/medium/high/max`) and the
  `reasoning={"enabled": ...}` toggle for hybrid models.
- Cerebras: v1's "inkling-2-small evaluation until 2027-01-13" is not on the current
  pages; they only say "limited preview". Treat as unverified.
- DeepSeek: v1 said `/v1` is optional. Current pages show only
  `https://api.deepseek.com/chat/completions`; the `/v1` alias is not mentioned.
  Unverified. DeepSeek also serves an Anthropic-format base URL
  `https://api.deepseek.com/anthropic`, so it can use Tandem's Anthropic adapter too.
- DeepSeek thinking mode is enabled by default, and `temperature` has no effect in
  thinking mode (silently ignored). A translation request must disable thinking
  explicitly.

## 4. Per-provider detail

### 4.1 OpenAI
- Sources: developers.openai.com/api/docs/pricing (redirect target of
  platform.openai.com/docs/pricing), /api/docs/models/gpt-6-luna,
  /api/reference/resources/models/methods/list,
  /api/reference/resources/chat/subresources/completions/methods/create,
  /api/docs/guides/reasoning, /api/docs/guides/latest-model/gpt-6-astra,
  /api/docs/guides/prompt-caching, /api/docs/deprecations.
- Pick `gpt-6-luna` ("most efficient model for focused, high-volume tasks"):
  0.10 / 0.01 / 0.50; cache write 0.125. Above 272K input tokens: 2x input and cache,
  1.5x output for the whole request. Batch and Flex 50% of Standard. Quality step-up:
  `gpt-6.1-terra` 1.00 / 0.05 / 5.00 (OpenAI positions Terra for "visual reasoning and
  writing").
- Reasoning: `reasoning_effort` supports `none`, `low`, `medium` (default), `high`,
  `xhigh`, `max` on gpt-6-luna. Use `"none"` for translation.
- Temperature: "When reasoning effort is not `none`, remove `temperature`, `top_p`,
  and `top_logprobs`" (and `logprobs` for Chat Completions). So temperature is usable
  only together with `reasoning_effort: "none"`.
- Other: `max_tokens` deprecated, use `max_completion_tokens` (includes reasoning
  tokens). On current reasoning models `developer` messages replace `system`.

### 4.2 Gemini (OpenAI compatibility)
- Sources: aistudio.google.com/docs/openai, /docs/pricing, /docs/models/<id>,
  /docs/thinking, /docs/whats-new-gemini-3.6, /docs/caching, /docs/safety-settings
  (all reached via ai.google.dev/gemini-api/docs/... redirects).
- Pick `gemini-3.1-flash-lite`: 0.25 / 0.025 / 1.50 (text), context cache storage
  1.00 per 1M tokens per hour for explicit caching. Google describes both Flash-Lite
  models as optimized for "translation". Newer `gemini-3.5-flash-lite`: 0.30 / 0.03 /
  2.50. Translation output is roughly as long as input, so 3.1's lower output price
  matters. Output price includes thinking tokens.
- Context 1,048,576 in / 65,536 out for both.
- Thinking: both Flash-Lite models default to `minimal` ("near-off"); levels minimal,
  low, medium, high. Reasoning cannot be turned off on Gemini 3 or 4 (`"none"` only on
  2.5). The compat mapping table lists 3.1 Flash-Lite (`minimal` maps to `minimal`) but
  not 3.5 Flash-Lite. Simplest: omit `reasoning_effort`. Never combine it with
  `thinking_level`/`thinking_budget` in `extra_body`.
- Temperature: deprecated on 3.5 Flash-Lite (see section 3); not listed as deprecated
  for 3.1 Flash-Lite.
- Implicit caching is on by default for 2.5+ models.

### 4.3 xAI (Grok)
- Sources: docs.grok.com (redirect target of docs.x.ai): /developers/models.md,
  /developers/models/grok-4.3.md, /developers/rest-api-reference/inference.md,
  /developers/rest-api-reference/inference/chat-completions.md,
  /developers/rest-api-reference/inference/models.md,
  /developers/model-capabilities/text/reasoning.md,
  /developers/model-capabilities/text/best-practices.md,
  /developers/migration/may-15-retirement.md.
- Pick `grok-4.3`: 1.25 / 0.20 / 2.50 below 200k prompt tokens (2.50 / 0.40 / 5.00 at
  or above, for all tokens). 1M context. Batch 20% off. It is the cheapest Grok text
  model, but 4-12x the input price of the other picks.
- Reasoning: default `low`; `"none"` turns it off (grok-4.3 only; other Grok models
  return 400 on `none`). Inconsistency: the grok-4.3 page lists efforts
  none/low/medium/high/xhigh, the reasoning page table lists none/low/medium.
- Temperature: accepted 0-2 but sampled at most at 1 (higher values are capped);
  default top_p 0.95. xAI recommends temperature 0.7 and top_p 0.95 and warns quality
  drops with other values. `presence_penalty`/`frequency_penalty` return 400 on Chat
  Completions; `stop` returns 400 on reasoning models.
- Retired slugs (grok-3, grok-4-fast-*, grok-4-1-fast-*) silently redirect to
  grok-4.3 at grok-4.3 prices since 2026-05-15.

### 4.4 Mistral
- Sources: docs.mistral.ai/inference/pricing, /api/endpoint/chat,
  /api/endpoint/models, /inference/conversations/reasoning, /models/<id>,
  /resources/release-notes/2026-12-17-mistral-5-nano-and-flash-public-preview
  (Markdown via docs.mistral.ai/llms/...).
- Pick `mistral-small-2603` (Mistral Small 4, GA, Apache 2.0): 0.15 / n/d / 0.60,
  256K context. `reasoning_effort: "none"` gives minimal thinking and a plain-string
  `message.content`.
- Cheaper but preview: `mistral-5-nano` 0.105 / 0.0125 / 0.30 and `mistral-5-flash`
  0.21 / 0.025 / 0.60, 1M context, 256K output, output modalities "Text, Reasoning".
  Mistral documents no reasoning control for them yet. OpenRouter's catalog (not
  Mistral docs) marks both as reasoning `mandatory` with efforts max/high/low.
- `mistral-large-4` (0.70 / 0.07 / 2.10, 1M) always reasons: low/medium/high only,
  default high.
- Parser note: with reasoning on, `message.content` is a list of chunks (thinking +
  text), not a string; GLM models hosted by Mistral always return chunk lists.
- Parameters: `max_tokens`; `temperature` recommended 0.0-0.7, default varies by
  model (read from `/models`); `response_format` json_object needs an explicit JSON
  instruction.

### 4.5 Groq
- Sources: console.groq.com/docs/models.md, /docs/model/openai/gpt-oss-120b.md,
  /docs/model/openai/gpt-oss-20b.md, /docs/reasoning.md, /docs/prompt-caching.md,
  /docs/openai.md.
- Pick `openai/gpt-oss-120b`: 0.33 / 0.17 / 0.71, 131,072 context, 65,536 max output.
  Cheaper `openai/gpt-oss-20b`: 0.17 / 0.09 / 0.36. Llama 3.1 8B and 3.3 70B are
  "Contact Sales". Preview `qwen/qwen3.8-27b`: 0.80 / - / 4.00, 131,072 context, 16,384
  max output, supports `reasoning_effort: "none"`.
- Reasoning: GPT-OSS accepts only low/medium/high, so it cannot be turned off; use
  `low`. `reasoning_format: "hidden"` returns only the final answer
  (`include_reasoning` is the alternative; the two are mutually exclusive).
- Parameter table on the reasoning page: `max_completion_tokens` default 1024, which
  is too small for a chapter; always set it. Temperature default 0.6, recommended
  0.5-0.7; `temperature: 0` is converted to 1e-8.
- 400 on `logprobs`, `logit_bias`, `top_logprobs`, `messages[].name`; `n` must be 1.

### 4.6 Together AI
- Sources: docs.together.ai/docs/inference/openai-compatibility.md,
  /docs/serverless/models.md, /docs/inference/chat/reasoning.md,
  /docs/glm-5.3-quickstart.md.
- Pick `MiniMaxAI/MiniMax-M3.1-Flash`: 0.15 / 0.015 / 0.60, 1,048,576 context. Together
  lists it as "Hybrid (on by default)"; disable with `reasoning={"enabled": false}`
  (or `chat_template_kwargs`). Conflict: OpenRouter's catalog marks this model's
  reasoning as mandatory; test that "enabled": false really suppresses it on Together.
- Alternatives: `deepseek-ai/DeepSeek-V4.1-Flash-1214` 0.24 / 0.0048 / 0.96, 1M
  (Together does not document a reasoning toggle for it); `zai-org/GLM-5.3-Flash`
  0.15 / 0.03 / 0.50, 1,048,575 (thinking "cannot be disabled entirely on GLM-5.3";
  `reasoning_effort: "low"` is the closest; whether this applies to Flash is not
  stated); `Qwen/Qwen3.5-9B` 0.17 / - / 0.25, 262,144, hybrid.
- Reasoning text comes back in `reasoning` or `reasoning_content` depending on model.
  `https://us-api.together.ai/v1` costs 1.25x.
- Together recommends temperature 1.0 / top_p 0.95 for GLM-5.3; invalid effort strings
  are accepted silently.

### 4.7 OpenRouter
- Sources: openrouter.ai/docs/api_reference/overview.md,
  /docs/api/api-reference/models/list-all-models-and-their-properties.md,
  /docs/guides/best-practices/reasoning-tokens.md,
  /docs/guides/routing/provider-selection.md, /docs/guides/privacy/data-collection.md,
  /docs/guides/overview/auth/byok.md, /docs/faq.md.
- Optional headers only: `HTTP-Referer`, `X-OpenRouter-Title` (`X-Title` accepted).
- Models API returns per-token USD prices as strings (`prompt`, `completion`,
  `input_cache_read`, `input_cache_write`, `internal_reasoning`) plus a `reasoning`
  object (`supported_efforts`, `default_effort`, `default_enabled`, `mandatory`).
  When `mandatory` is true, do not send `effort: "none"`.
- Reasoning control: unified `reasoning: {effort | max_tokens | enabled | exclude}`;
  effort values max/xhigh/high/medium/low/minimal/none. If reasoning consumes the whole
  `max_tokens`, the response has `finish_reason: "length"` and empty content, still
  billed.
- Fees: no inference markup; 5.5% (min 0.80) on card credit purchases, 5% on crypto.
  BYOK: free up to a list-price allowance (25,000 per month on Pay-as-you-go), then 5%.
- Privacy: `provider.data_collection` defaults to `"allow"` (providers that "may train"
  on data are allowed). Send `"provider": {"data_collection": "deny"}` or `zdr: true`
  to match Tandem's stance. OpenRouter itself stores prompts only on opt-in; CSAM
  screening applies to all traffic.
- Catalog snapshot (live `GET /api/v1/models`, 2026-12-19, not documentation):
  `google/gemini-3.1-flash-lite` 0.25 / 0.025 / 1.50, efforts include `none` (which
  contradicts Google's statement that Gemini 3 reasoning cannot be off);
  `deepseek/deepseek-v4.1-flash-1214` 0.034 / 0.0165 / 0.60, effort `none` supported;
  `openai/gpt-6-luna` 0.10 / 0.01 / 0.50. Top-level catalog prices can sit below the
  vendor's own list price (a `discount` field exists); per-provider prices vary.

### 4.8 Cerebras
- Sources: inference-docs.cerebras.ai/resources/openai.md, /models/overview.md,
  /models/openai-oss.md, /models/qwen-3.8-27b.md, /models/inkling-2-small.md,
  /capabilities/reasoning.md, /capabilities/prompt-caching.md,
  /api-reference/models/list-models.md, /support/deprecation.md.
- Cheapest GA: `gpt-oss-120b` 0.35 / 0.75; context 65k free, 131k paid; 32k/40k max
  output. Reasoning always on (low/medium/high, default medium; `none` not supported).
- No-reasoning alternative: `qwen-3.8-27b` 0.99 / 1.49; 64K free / 128K paid; 32K/40K
  output; `reasoning_effort: "none"` disables (default `high` maps to Qwen's xhigh).
- Preview: `inkling-2-small` 0.19 / 1.50, 64K free / 262K paid, `none` supported.
- Caching: automatic, no discount (billed at standard input rate), ZDR-compliant.
- `n` must be 1; external image URLs unsupported. Temperature handling not stated on
  the pages read.

### 4.9 DeepSeek
- Sources: api-docs.deepseek.com/, /quick_start/pricing, /api/list-models,
  /api/create-chat-completion, /guides/thinking_mode, /guides/json_mode,
  /guides/kv_cache, /updates.
- Pick `deepseek-flash` (DeepSeek-V4.1-Flash-1214): peak 0.30 miss / 0.006 hit / 1.20
  out; off-peak half (0.15 / 0.003 / 0.60). Peak = 01:00-04:00 and 06:00-10:00 UTC,
  Monday-Friday, excluding Chinese public holidays. 1M context, 384K max output.
  `deepseek-v4-pro`: peak 1.32 / 0.044 / 3.96.
- Thinking: on by default (effort high). Disable with `thinking: {"type": "disabled"}`
  (OpenAI SDK: inside `extra_body`) or `reasoning_effort: "none"`; `thinking` wins
  when both are sent. Efforts: none/low/high/max (minimal maps to low, medium/xhigh
  to high).
- Temperature 0-2, default 1, no effect in thinking mode. On `deepseek-flash`, `top_p`
  is fixed at 1.0 in non-thinking mode.

### 4.10 Ollama and LM Studio
- Ollama sources: docs.ollama.com/api/openai-compatibility.md, /context-length.md,
  /faq.md, /cloud/usage.md.
  - Local server binds 127.0.0.1:11434 by default. A phone reaching a desktop needs
    `OLLAMA_HOST=0.0.0.0` on the desktop.
  - Default context by VRAM: under 24 GiB 4k, 24-48 GiB 32k, 48 GiB+ 256k. 4k is too
    small for a chapter; the OpenAI API cannot set it, so readers must raise it in the
    app slider, `OLLAMA_CONTEXT_LENGTH`, or a Modelfile `num_ctx`.
  - `reasoning_effort` / `reasoning.effort` supported; `"none"` sends think=false for
    boolean-thinking models; GPT-OSS maps `none` to `low`. `max_completion_tokens`
    beats `max_tokens` and both include reasoning tokens. `temperature` supported.
  - Cloud: `https://ollama.com/v1` with `OLLAMA_API_KEY`; usage and balance APIs exist;
    plans at ollama.com/pricing (not read).
- LM Studio sources: lmstudio.ai/docs/developer/openai-compat.md,
  /docs/developer/openai-compat/chat-completions.md,
  /docs/developer/core/authentication.md, /docs/developer/core/server.md, /llms.txt.
  - Endpoints `/v1/models`, `/v1/chat/completions`, `/v1/responses`, `/v1/completions`,
    `/v1/embeddings`. Can serve on localhost or the local network.
  - Chat-completions supported parameters: model, top_p, top_k, messages, temperature,
    max_tokens, stream, stop, presence_penalty, frequency_penalty, logit_bias,
    repeat_penalty, seed. No `reasoning_effort`.

## 5. Implementation notes for Tandem's OpenAI-compatible adapter

1. Per-provider reasoning switch, not one global field: `reasoning_effort: "none"`
   (OpenAI luna, xAI grok-4.3, Mistral Small 4, Cerebras qwen/inkling, Groq qwen,
   DeepSeek), `thinking: {"type": "disabled"}` (DeepSeek), `reasoning: {"enabled":
   false}` (Together hybrids), `reasoning: {"effort": "none"}` (OpenRouter), omit
   (Gemini Flash-Lite, already minimal), `low` floor (GPT-OSS anywhere, Mistral Large 4,
   GLM-5.3).
2. Send `temperature` only where documented as effective: OpenAI only with effort
   `none`; never on Gemini 3.5+/4; xAI caps at 1; DeepSeek ignores it while thinking.
3. Always set an explicit output cap (`max_completion_tokens` or `max_tokens` per
   provider): Groq defaults to 1024, DeepSeek to 8K non-thinking.
4. Accept reasoning text in `reasoning`, `reasoning_content`, or `<think>` tags, and
   Mistral's chunk-list `content`; strip it before rendering.
5. Privacy defaults: OpenRouter `data_collection: "deny"`; warn about Gemini free tier.
6. OpenAI gpt-5.6+: set `prompt_cache_options.mode: "explicit"` to avoid 1.25x cache
   writes on unique chapter text.

## 6. Still unverified

- Literary English-to-Chinese quality of any model: no vendor documents it.
- Whether `https://api.deepseek.com/v1/chat/completions` still works.
- How to minimise reasoning on Mistral 5 Nano/Flash per Mistral docs.
- Whether Together's `reasoning={"enabled": false}` works on MiniMax M3.1 Flash and
  DeepSeek V4.1 Flash 1214 (OpenRouter metadata conflicts for MiniMax).
- Whether GLM-5.3 Flash (as opposed to GLM-5.3) can disable thinking on Together.
- How Gemini's OpenAI-compat layer treats a sent `temperature` on 3.5 Flash-Lite
  (ignore vs 400); documented only for the Interactions API.
- Cerebras temperature behaviour on reasoning models.
- Ollama Cloud per-token or plan prices; Inkling 2 Small preview end date.
- Whether api.x.ai will keep working (no doc mentions it; live 401 only).
- Mistral cached-input price for Small 4 (Mistral lists none; OpenRouter shows 0.015).
