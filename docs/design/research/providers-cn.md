# Chinese OpenAI-compatible LLM vendors for Tandem (all read 2026-12-19, official docs only)

Scope: Chat Completions endpoints that Tandem's "OpenAI-compatible" adapter could call for
literary English-to-Chinese translation. Every fact below comes from the vendor's own
documentation, read on 2026-12-19. Prices are per 1M tokens, in the currency stated
(CNY = RMB yuan, USD). "n/d" = not documented on the pages read. Raw copies are under
(local research scratch, not kept) and `.../scratchpad/raw/`
(kimi-*, zai-*, bm-*, volc-*); citations below give the original URLs.

## 1. Endpoints

| Vendor | Region | Base URL | Chat path | Auth header | Models list |
|---|---|---|---|---|---|
| Alibaba Model Studio (Qwen) | China (Beijing) | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` (new, recommended); legacy `https://dashscope.aliyuncs.com/compatible-mode/v1` "remains usable" | `/chat/completions` | `Authorization: Bearer $DASHSCOPE_API_KEY` | Native, not OpenAI-style: `GET https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/models` |
| | Singapore (intl) | `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`; legacy `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `/chat/completions` | same | `GET https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api/v1/models` |
| | Other regions | Virginia `{WorkspaceId}.us-east-1.maas…`, Tokyo `{WorkspaceId}.ap-northeast-1.maas…`, Hong Kong `{WorkspaceId}.cn-hongkong.maas…` (legacy `cn-hongkong.dashscope.aliyuncs.com`) | same | same | list-models page also gives eu-central-1 and `dashscope-us.aliyuncs.com` |
| Moonshot Kimi | China | `https://api.moonshot.cn/v1` | `/chat/completions` | `Authorization: Bearer $MOONSHOT_API_KEY` | `GET /v1/models` |
| | International | `https://api.moonshot.ai/v1` | `/chat/completions` | same | `GET https://api.moonshot.ai/v1/models` |
| Zhipu GLM (BigModel) | China | `https://open.bigmodel.cn/api/paas/v4/` | `/chat/completions` | `Authorization: Bearer <key>` (n/d on the compat page beyond SDK usage; OpenAPI server `https://open.bigmodel.cn/api/`) | n/d |
| Z.ai | International | `https://api.z.ai/api/paas/v4` | `/chat/completions` | `Authorization: Bearer ZAI_API_KEY` | n/d |
| ByteDance Doubao (Volcano Engine Ark) | China (cn-beijing) | `https://ark.cn-beijing.volces.com/api/v3` | `/chat/completions` | `Authorization: Bearer $ARK_API_KEY` | No data-plane list endpoint documented; public web catalog `https://ark.volcengine.com/models.json` |
| BytePlus ModelArk | International (ap-southeast, Johor) | `https://ark.ap-southeast.bytepluses.com/api/v3` | `/chat/completions` | `Authorization: Bearer $ARK_API_KEY` | n/d |
| MiniMax | China | `https://api.minimax.cn/v1` (current CN docs) | `/chat/completions` | Bearer (OpenAPI `bearerAuth`) | `GET /v1/models` (CN docs list "获取模型列表") |
| | International | `https://api.minimax.io/v1`; optional US hosting `https://api-us.minimax.io/v1` (M4 models, pay-as-you-go only) | `/v1/chat/completions` | Bearer | `GET https://api.minimax.io/v1/models` |
| SiliconFlow | China | `https://api.siliconflow.cn/v1` | `/chat/completions` | `Authorization: Bearer <API key>` | `GET https://api.siliconflow.cn/v1/models?sub_type=chat` |
| | International | `https://api.siliconflow.com/v1` | `/chat/completions` | Bearer | `GET https://api.siliconflow.com/v1/models` |
| ModelScope API-Inference | China | `https://api-inference.modelscope.cn/v1/` | `/chat/completions` (OpenAI SDK) | ModelScope Access Token as the OpenAI `api_key` (so `Authorization: Bearer <token>`) | n/d (models are found on the website by the API-Inference badge) |
| | International | `https://api-inference.modelscope.ai/v1/` | same | same | n/d |

## 2. Candidate models for literary EN to ZH

"Thinking" column: can it be turned off for translation, and how.

| Vendor / region | Model ID | Input | Cached input | Output | Cur. | Context | Thinking |
|---|---|---|---|---|---|---|---|
| Qwen, Beijing | `qwen3.7-plus` (Alibaba's stated default choice) | 2 (limited-time 20% off), 0-256K tier; 6 for 256K-1M | n/d in table; implicit cache hit "typically 20%" of input, explicit 10% | 8 (thinking and non-thinking same), 24 above 256K | CNY | 1M | Hybrid, on by default; `enable_thinking: false` |
| Qwen, Beijing | `qwen3.8-flash` (Alibaba's "cost first") | 0.8 | see above (~20%) | 2.7 | CNY | 1M | Hybrid, on by default; `enable_thinking: false` |
| Qwen, Beijing | `qwen-mt-flash` / `qwen-mt-plus` (dedicated MT) | 0.7 / 1.8 | n/d | 1.95 / 5.4 | CNY | 16k | none (not a thinking model) |
| Qwen, Singapore (scope "International") | `qwen3.7-plus` | 0.4 (limited-time 20% off), ≤256K | ~20% (implicit) | 1.6 | USD | 1M | as above |
| Qwen, Singapore | `qwen3.8-flash` | 0.15 ("Global" scope 0.113) | ~20% (implicit) | 0.47 (Global 0.382) | USD | 1M | as above |
| Qwen, Singapore | `qwen-mt-flash` / `qwen-mt-plus` | 0.16 / 2.46 | n/d | 0.49 / 7.37 | USD | 16k | none |
| Kimi .ai | `kimi-k3.1-pro` | 2.00 | 0.20 (5m write 2.00, 1h write 4.00) | 10.00 | USD | 1,048,576 | Always on; only `reasoning_effort` low/high/max (default max) |
| Kimi .cn | `kimi-k3.1-pro` | 13.00 | 1.30 (5m write 13.00, 1h write 26.00) | 68.00 | CNY | 1,048,576 | same |
| Kimi .ai / .cn | `kimi-k3` | 3.00 / 20.00 | 0.30 / 2.00 | 15.00 / 100.00 | USD / CNY | 1,048,576 | same |
| Zhipu BigModel | `glm-5.3-flash` | 0.8 | 0.23 | 2.8 | CNY | 1M (max out 128K) | Forced on; `reasoning_effort` low/high/max |
| Zhipu BigModel | `glm-4.7-flashx` | 0.5 | 0.1 | 3 | CNY | 200K | `thinking.type: "disabled"` (GLM-4.7 series) |
| Zhipu BigModel | `glm-5.2` | 8 | 2 | 28 | CNY | 1M | `thinking.type: "disabled"` or `reasoning_effort: none/minimal` |
| Z.ai | `glm-5.3-flash` | 0.15 | 0.03 | 0.50 | USD | 1M (BigModel figure) | Forced on |
| Z.ai | `glm-4.7-flashx` | 0.07 | 0.01 | 0.4 | USD | 200K (BigModel figure) | disable allowed |
| Z.ai | `glm-5.2` | 1.4 | 0.26 | 4.4 | USD | 1M | disable allowed |
| Volcano Ark | `doubao-seed-2-1-lite-260915` | 0.80 | 0.16 | 2.70 | CNY | 1024K (max out 256K) | `thinking.type: "disabled"` or `reasoning_effort: "minimal"` |
| Volcano Ark | `doubao-seed-2-0-mini-260428` (LTS) | 0.20 (≤32K), 0.40 (32-128K), 0.80 (128-256K) | 0.04 / 0.08 / 0.16 | 2.00 / 4.00 / 8.00 | CNY | 256K (max in 224K) | `thinking.type: "disabled"` |
| Volcano Ark | `doubao-seed-2-2-turbo-261215` | 3.00 | 0.15 | 15.00 | CNY | 1024K | `thinking.type: "disabled"` |
| BytePlus ModelArk | `seed-2-0-lite-260428` (LTS) | 0.25 (≤128K) / 0.50 | 0.05 / 0.10 | 2.00 / 4.00 | USD | 256K | `thinking.type: "disabled"` |
| BytePlus ModelArk | `seed-2-0-mini-260428` (LTS) | 0.10 / 0.20 | 0.02 / 0.04 | 0.40 / 0.80 | USD | 256K | same |
| BytePlus ModelArk | `dola-seed-2-1-turbo-260628` | 0.50 | 0.10 | 2.50 | USD | 256K | same |
| MiniMax intl / CN | `MiniMax-M3` (listed as "Legacy", permanent 50% off, ≤512K input) | 0.30 / 2.10 | 0.06 / 0.42 | 1.20 / 8.40 | USD / CNY | 1M | Toggleable: `thinking.type: "disabled"` or `reasoning_effort: "none"`; ON by default in Chat Completions |
| MiniMax intl / CN | `MiniMax-M3.1-Flash` | 0.15 / 1.00 | 0.015 / 0.10 | 0.60 / 4.00 | USD / CNY | 1M | Always on (`adaptive`); effort low..max, default max |
| MiniMax intl / CN | `DeepSeek-Flash` (third-party, DeepSeek-V4.1-Flash-1214) | peak 0.30 / 2.00; off-peak 0.15 / 1.00 | 0.006 / 0.04 peak | 1.20 / 8.00 peak | USD / CNY | 1M | Toggleable, default on (`reasoning_effort: none` disables) |
| SiliconFlow .cn | `deepseek-ai/DeepSeek-V4.1-Flash` | 2.00 (00-02h, 08-24h); 1.00 (02-08h) | 0.04 / 0.02 | 8.00 / 4.00 | CNY | n/d on .cn page | toggle n/d for this model (`enable_thinking` "applies to most reasoning models") |
| SiliconFlow .cn | `zai-org/GLM-5.3-Flash` | 0.80 | 0.23 | 2.80 | CNY | n/d | upstream forces thinking |
| SiliconFlow .cn | `tencent/Hunyuan-MT-7B` | free | - | free | CNY | n/d | n/a (MT model) |
| SiliconFlow .com | DeepSeek-V4.1-Flash | 0.15 | 0.003 | 0.6 | USD | 1049K | as above |
| SiliconFlow .com | GLM-5.3-Flash | 0.15 | 0.03 | 0.5 | USD | 1049K | forced (upstream) |
| SiliconFlow .com | Qwen3.8-27B | 0.425 | 0.085 | 2.55 | USD | 262K | n/d |
| ModelScope | any model with the API-Inference badge, e.g. `Qwen/Qwen3.5-35B-A3B` (doc example) | free; billed in "Magicube" credits per call: ~0.5 light / 1 standard / 2 flagship | - | - | - | per model | per model page |

## 3. Per-vendor notes and quirks

### Alibaba Model Studio / DashScope (Qwen)
- Sources: compat https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope (Last Updated Dec 17, 2026) and CN https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope ; pricing https://www.alibabacloud.com/help/en/model-studio/model-pricing and https://help.aliyun.com/zh/model-studio/model-pricing ; thinking https://www.alibabacloud.com/help/en/model-studio/deep-thinking ; models https://www.alibabacloud.com/help/en/model-studio/text-generation-model ; cache https://www.alibabacloud.com/help/en/model-studio/context-cache ; Qwen-MT https://www.alibabacloud.com/help/en/model-studio/machine-translation ; list models https://help.aliyun.com/en/model-studio/list-models .
- Workspace-specific domains (`{WorkspaceId}.<region>.maas.aliyuncs.com`) are recommended for Beijing, Singapore and Hong Kong; the old `dashscope*.aliyuncs.com` domains "remain usable". The app therefore needs either a Workspace ID field or the legacy URL. The English page's base-URL list shows Beijing as `ap-southeast-1` (a doc error); the Chinese page and the migration note both say `cn-beijing`.
- API keys are bound to a region. A key from another region gets HTTP 401 `invalid_api_key`, which looks like a bad key. Tandem should tell users this.
- Messages: roles system/user/assistant; "only messages[0] supports the system role", user/assistant should alternate, and the last message must be `user`.
- `max_tokens` (not max_completion_tokens). Temperature range [0, 2).
- Thinking: Qwen3.5 and later (qwen3.7-plus, qwen3.8-flash, qwen4-max) are hybrid with thinking ON by default. Send `enable_thinking: false` (extra_body in the Python SDK; top-level JSON field in raw HTTP and in the Node SDK). Older `qwen-plus` / `qwen-flash` default to off. Third-party models on Model Studio use the same switch, but glm-5.4 rejects `enable_thinking: false` with `invalid_parameter_error`.
- Cache: implicit cache is automatic and cannot be turned off. A hit is "typically 20%" of the input price; explicit cache hits are typically 10%, and creating an explicit cache costs 125%. Minimum 1,024 tokens. The price tables exclude cache prices.
- Free quota: 1M tokens, valid for 90 days, Singapore only on the intl site and Beijing only on the CN site.
- Qwen-MT (`qwen-mt-plus|flash|lite`): pass `translation_options: {source_lang, target_lang}` (extra_body), single-turn only, **no system message**, 16k context, 92 languages including Traditional Chinese. Alibaba recommends qwen-mt-flash for general use. This fits a "classic MT" style adapter better than a chat prompt with bilingual instructions.
- Pricing tables show two "Service Deployment Scope" values, International and Global; Global is cheaper (qwen3.8-flash $0.113/$0.382 vs $0.15/$0.47). What "Global" means for data location was not on the pages read.

### Moonshot Kimi
- Sources: https://platform.kimi.ai/docs/api/overview.md , https://platform.kimi.com/docs/api/overview.md , https://platform.kimi.ai/docs/api/models-overview.md , https://platform.kimi.ai/docs/models.md , https://platform.kimi.ai/docs/api/chat.md , https://platform.kimi.ai/docs/api/list-models.md , https://platform.kimi.ai/docs/pricing/chat (USD) and https://platform.kimi.com/docs/pricing/chat (CNY), https://platform.kimi.ai/docs/guide/kimi-k3-1-pro-quickstart.md .
- Current models: K3 series only (`kimi-k3.1-pro`, `kimi-k3.1-pro-highspeed` at 2x price, `kimi-k3`). `kimi-k2.6`, which could turn thinking off, is closed to accounts registered after Nov 1 and is expected to be retired in late December 2026. Do not ship it as a default.
- **K3 always thinks.** It accepts no `thinking` parameter, only top-level `reasoning_effort` low/high/max (default max). Use `low` for translation. `reasoning_content` tokens are billed.
- Fixed parameters: `temperature` 1.0, `top_p` 0.95, `n` 1, presence/frequency penalty 0. "Passing any other value returns an error", so the adapter must omit them for Kimi.
- `max_tokens` is deprecated; use `max_completion_tokens` (K3.1 Pro default 131072, max 1048576).
- System role supported. Caching is automatic with a 5m TTL (1h via `prompt_cache_options.ttl`). K3.1 Pro unlocks after a top-up of at least $1. The API is separate from Kimi membership and Kimi Code. Non-streaming requests time out after 900 s, but the tokens are still billed, so use `stream: true`.
- An Anthropic Messages endpoint also exists: `https://api.moonshot.ai/anthropic` (and `.cn`).

### Zhipu BigModel (open.bigmodel.cn) and Z.ai
- Sources: BigModel https://docs.bigmodel.cn/cn/guide/develop/openai/introduction.md , https://docs.bigmodel.cn/cn/guide/start/pricing.md , https://docs.bigmodel.cn/cn/guide/start/model-overview.md , https://docs.bigmodel.cn/api-reference/模型-api/对话补全.md . Z.ai: https://docs.z.ai/api-reference/introduction.md , https://docs.z.ai/guides/overview/pricing.md , https://docs.z.ai/guides/capabilities/thinking-mode.md , https://docs.z.ai/api-reference/llm/chat-completion.md .
- Thinking is on by default for GLM-4.7 and later. GLM-5.4, GLM-5.3 and GLM-5.3-Flash force thinking and cannot turn it off; tune them with `reasoning_effort` low/high/max (default max). GLM-5.2: `thinking: {"type": "disabled"}`, or `reasoning_effort` none/minimal to skip thinking. GLM-5.2, 5.1, 5, 4.6 "decide automatically" when thinking is enabled; GLM-4.7 thinks whenever it is enabled.
- `clear_thinking` defaults to false from GLM-5.4 on (preserved thinking). For stateless per-paragraph translation calls this does not matter.
- `max_tokens`: up to 131072 (128K). Temperature range [0.0, 1.0] (default 1.0) is narrower than OpenAI's, so clamp it. top_p [0.01, 1.0].
- Z.ai optional header `Accept-Language: en-US,en`. The GLM Coding Plan uses a different endpoint, and since Oct 16, 2026 its keys are managed separately from standard API keys. A Coding Plan key will not work on `/api/paas/v4` billing.
- BigModel prices are tiered by input length for some models (GLM-5.1, GLM-5, GLM-4.7). GLM-4.7-Flash is free (200K context); Z.ai's pricing page lists it as Free, but it is missing from Z.ai's chat-completion model enum.
- Z.ai also sells a "General-Purpose Translation" agent at $3/MTok through a separate Agent API, not chat completions.

### ByteDance Doubao: Volcano Engine Ark (China) and BytePlus ModelArk (international)
- Volcano sources: Chat API https://www.volcengine.com/docs/82379/1494384 (also https://ark.volcengine.com/region:cn-beijing/docs/chat-api); pricing https://www.volcengine.com/docs/82379/1544106 ; model list https://www.volcengine.com/docs/82379/1330310 (https://ark.volcengine.com/region:cn-beijing/docs/model-list); online inference (endpoint vs model ID) https://www.volcengine.com/docs/82379/1099522 and https://ark.volcengine.com/region:cn-beijing/docs/online-inference-standard.md ; base URL and auth https://ark.volcengine.com/region:cn-beijing/docs/base-url-and-authentication.md ; deep thinking https://ark.volcengine.com/region:cn-beijing/docs/deep-thinking.md ; Seed-Translation https://ark.volcengine.com/models/doubao-seed-translation.md .
- BytePlus sources: https://ai.byteplus.com/ark/region:ap-southeast-1/docs/base-url-and-authentication.md , https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-list.md , https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing.md , https://ai.byteplus.com/ark/region:ap-southeast-1/docs/deep-thinking.md , https://ai.byteplus.com/ark/region:ap-southeast-1/docs/online-inference-standard.md , https://docs.byteplus.com/en/docs/ModelArk/1330626 (OpenAI SDK compatibility).
- **Model ID vs Endpoint ID**: a "preset inference endpoint" is called directly by Model ID (e.g. `doubao-seed-2-1-lite-260915`) with no setup. A "custom inference endpoint" (created in the console, needed for LoRA models or per-app management) is called only by its Endpoint ID, which goes in the same `model` field. With Access Key auth, `model` must be an Endpoint ID. Tandem's model field must therefore accept free text, not only a picker.
- Model activation: models must be activated in the console before use (BytePlus quick start; Volcano 开通模型服务).
- Thinking is ON by default for all Seed models listed; `thinking: {"type": "disabled"}` works on doubao-seed-2-x, deepseek-v4-x and glm-5-2. glm-5-4 and glm-5-3-flash on Ark always think. `reasoning_effort: "minimal"` also turns thinking off on several Seed models (doubao-seed-2-1-lite maps `none` to `minimal`).
- **`max_tokens` defaults to 4096** and, for most models, limits only the answer (excluding chain of thought). For doubao-seed-2-2-turbo and the deepseek-v4-1-flash models it covers answer plus CoT, with larger defaults. `max_completion_tokens` [1, 65536] covers answer plus CoT and cannot be combined with `max_tokens`. For long chapters, Tandem should send `max_tokens` explicitly.
- `frequency_penalty` / `presence_penalty` are not supported on Doubao-Seed-2.0 and later. Kimi-K3.1-Pro on Ark fixes them at 0.
- System messages are supported. Optional header `X-Client-Request-Id` (BytePlus).
- Volcano also offers "低优" (Flex) online inference at about 50% of the price; BytePlus has a Flex tier too (seed-2-0-mini $0.05/$0.02/$0.20). Batch is separate.
- International model names differ: `dola-seed-2-1-turbo-260628`, `seed-2-0-lite-260428`, `seed-2-0-mini-260428` on BytePlus vs `doubao-seed-*` on Volcano.
- `doubao-seed-translation` (¥1.2 in / ¥3.6 out, 4K context, max input 1K, 28 languages including zh-Hant) is called through the **Responses API** with `translation_options {source_language, target_language}` and is not a Chat Completions fit.
- DeepSeek-V4.1-Flash peak hours on Ark/BytePlus: UTC+8 weekdays 09:00-12:00 and 14:00-18:00.

### MiniMax
- Sources: intl https://platform.minimax.io/docs/api-reference/text-openai-api.md , https://platform.minimax.io/docs/api-reference/text-chat-openai.md , https://platform.minimax.io/docs/guides/text-models-matrix.md , https://platform.minimax.io/docs/faq/models.md , https://platform.minimax.io/docs/pricing/overview.md , https://platform.minimax.io/docs/api-reference/models/openai/list-models.md , https://platform.minimax.io/docs/guides/quickstart-preparation.md ; CN https://platform.minimaxi.com/docs/api-reference/text-openai-api.md , https://platform.minimaxi.com/docs/pricing/overview.md , https://platform.minimaxi.com/docs/guides/quickstart-preparation.md .
- The CN docs (still hosted on platform.minimaxi.com) now give `https://api.minimax.cn/v1`, and the console links point to platform.minimax.cn.
- Current models: MiniMax-M4 ($0.80/$0.05/$3.10; ¥5/¥0.30/¥20), M4-Highspeed (2x), M3.1-Flash, legacy M3, third-party DeepSeek-Flash. M2.5/M2.7 were retired on Nov 18, 2026.
- M4, M4-Highspeed and M3.1-Flash always think (`adaptive` only, default effort max); `temperature`/`top_p` are "Not supported" (fixed 1 / 0.95). M3 can be toggled; in Chat Completions it thinks when `thinking` is omitted, so send `thinking: {"type": "disabled"}` or `reasoning_effort: "none"`.
- `max_tokens` is deprecated; use `max_completion_tokens` (thinking tokens count toward it). System role supported. Reasoning comes back in `reasoning_content`.
- US hosting (`api-us.minimax.io`): decrypted and inferred in the US, Zero Data Retention by default, 1.5x price, M4 models only.
- Priority tier via `service_tier: "priority"` costs 1.5x (M3).

### SiliconFlow
- Sources: CN chat API https://docs.siliconflow.cn/docs/api/chat-completions-post , CN models https://docs.siliconflow.cn/docs/api/models-get , CN reasoning https://docs.siliconflow.cn/docs/userguide/capabilities/reasoning , CN pricing https://www.siliconflow.cn/pricing ; intl chat API https://docs.siliconflow.com/en/api-reference/chat-completions/chat-completions.md , models https://docs.siliconflow.com/en/api-reference/models/get-model-list.md , reasoning https://docs.siliconflow.com/en/userguide/capabilities/reasoning.md , pricing https://www.siliconflow.com/pricing .
- Model IDs are namespaced (`deepseek-ai/DeepSeek-V4.1-Flash`, `zai-org/GLM-5.3-Flash`, `Qwen/Qwen3.8-27B`). Some carry a `Pro/` prefix, e.g. `Pro/moonshotai/Kimi-K2.6`.
- Thinking switches: `enable_thinking` (bool) "applies to most reasoning models"; `thinking_budget` 128-32768; `reasoning_effort` high/max only for Pro/deepseek-ai/DeepSeek-V4, deepseek-ai/DeepSeek-V4-Flash and Pro/zai-org/GLM-5.2 (low/medium map to high). The intl docs' list of `enable_thinking` models is outdated (Qwen3, DeepSeek-V3.x), so per-model behaviour for the current models is unverified.
- `max_tokens` excludes chain of thought. Reserve about 10k tokens below the context window. Optional headers: `X-Trace-Id`, `traceparent`.
- The CN pricing page renders only some rows ("展开更多 28 个模型" is collapsed). The CN DeepSeek-V4.1-Flash time bands are as printed (00-02 and 08-24 at the higher price, 02-08 at the lower), which differs from DeepSeek's own peak schedule.
- The intl site gives new users $1 in free credits (FAQ on the pricing page).

### ModelScope API-Inference
- Sources: https://www.modelscope.cn/docs/model-service/API-Inference/intro.md , https://www.modelscope.cn/docs/model-service/API-Inference/limits.md , https://www.modelscope.ai/docs/model-service/API-Inference/intro.md , https://www.modelscope.ai/docs/model-service/API-Inference/limits.md .
- Free and "non-commercial, non-profit". Each call costs Magicube credits (about 0.5 / 1 / 2 per call by model tier). Not for production or SLA use. Concurrency is dynamically limited, with single-concurrency use as the stated goal.
- **Requires a bound Alibaba Cloud account with real-name verification**, on both the .cn and .ai sites. That is a barrier for overseas readers.
- Model IDs are ModelScope repo IDs; available models rotate over time. The model page's sample code is authoritative, "especially for reasoning models". There is also an Anthropic-compatible base `https://api-inference.modelscope.cn` (beta).
- Useful as a zero-cost "try it" option. Do not make it a default, and do not hard-code model IDs.

## 4. Implications for Tandem's OpenAI-compatible adapter

1. Per-vendor request shaping is unavoidable:
   - thinking-off field: `enable_thinking: false` (Qwen, SiliconFlow) vs `thinking: {type: "disabled"}` (Zhipu, Ark, MiniMax M3) vs none possible (Kimi K3, GLM-5.3/5.4, MiniMax M4/M3.1-Flash: send the lowest `reasoning_effort` instead);
   - length field: `max_tokens` (Qwen, Zhipu, Ark, SiliconFlow) vs `max_completion_tokens` (Kimi, MiniMax);
   - sampling: omit `temperature`/`top_p` for Kimi K3 (errors) and MiniMax M4/M3.1 (unsupported); clamp temperature to ≤1.0 for Zhipu.
2. Parse `reasoning_content` and never show it as translation output. Budget output tokens for forced-thinking models.
3. Free-text model and base-URL fields are needed for Ark Endpoint IDs, DashScope Workspace IDs and ModelScope repo IDs.
4. Region-bound keys (DashScope) and separate plan keys (Z.ai Coding Plan, Kimi Code, MiniMax M Plan) cause 401s that look like bad keys. Error messages should hint at this.
5. A cheap default with thinking off, per region: Doubao `doubao-seed-2-1-lite-260915` or `doubao-seed-2-0-mini-260428` (CN), BytePlus `seed-2-0-mini-260428` / `seed-2-0-lite-260428` (intl), Qwen `qwen3.8-flash` with `enable_thinking: false`, Zhipu `glm-4.7-flashx`. Translation quality was not evaluated here.

## 5. Not verified

- Whether "Global" vs "International" deployment scope on Alibaba changes where data is processed.
- An OpenAI-style `GET /compatible-mode/v1/models` on DashScope (only the native `/api/v1/models` is documented).
- A models-list endpoint for Zhipu BigModel / Z.ai, Volcano Ark (data plane), BytePlus and ModelScope.
- Context windows for SiliconFlow .cn models (the .cn pricing page does not show them) and the full .cn price list (collapsed rows).
- Whether SiliconFlow's `enable_thinking: false` works on DeepSeek-V4.1-Flash and other current models.
- Whether `api.minimaxi.com` still serves CN traffic (the current docs show only `api.minimax.cn`).
- Whether Moonshot .cn and .ai keys work across hosts (assume not).
- Cached-input prices for Qwen-MT and the exact cache-hit price per Qwen model (only "typically 20%/10%" rules).
- Translation quality of any model for literary fiction; no official claims were used.
- The format of Ark Endpoint IDs (not shown on the pages read).
