# Provider research for AO3 reader (read 2026-12-19, official docs only)

Prices are USD per 1M tokens (input / cached input / output). "n/v" = not verified from an official page. Fetches were summarized by the fetch tool; the session hit a usage limit before the last round of checks, so gaps are listed explicitly.

| # | Provider | Base URL | Chat path | Auth | Models list | Candidate model(s) | Price in / cached / out | Context |
|---|---|---|---|---|---|---|---|---|
| 1 | OpenAI | https://api.openai.com/v1 | /chat/completions | Authorization: Bearer KEY | /v1/models (not on the page read; n/v) | gpt-6-luna | 0.10 / 0.01 / 0.50 | n/v |
| | | | | | | gpt-5.4-nano | 0.20 / 0.02 / 1.25 | n/v |
| | | | | | | gpt-6.1-terra (quality) | 1.00 / 0.05 / 5.00 | n/v |
| 2 | Gemini (OpenAI-compat) | https://generativelanguage.googleapis.com/v1beta/openai/ | chat/completions | Authorization: Bearer GEMINI_KEY | GET /models, /models/{id} | Gemini 3.5 Flash-Lite | 0.30 / 0.03 / 2.50 | n/v |
| | | | | | | Gemini 3.1 Flash-Lite | 0.25 / 0.025 / 1.50 | n/v |
| | | | | | | Gemini 3.8 Flash | 0.75 / 0.075 / 3.75 (through 2026; 1.50/0.15/7.50 from 2027) | n/v |
| 3 | xAI | https://api.grok.com/v1 per Responses doc examples (api.x.ai not confirmed) | chat completions path n/v (Responses: POST /v1/responses) | Authorization: Bearer XAI_API_KEY | n/v | grok-4.3 | 1.25 / 0.20 / 2.50 (<200k prompt) | 1M |
| | | | | | | grok-4.20-0309-non-reasoning | 1.25 / 0.20 / 2.50 | 1M |
| 4 | Mistral | https://api.mistral.ai (host not shown on pages read; n/v) | /v1/chat/completions | Bearer (n/v on page) | GET /v1/models (inferred from index) | Mistral 5 Flash | 0.21 / 0.025 / 0.60 | n/v |
| | | | | | | Mistral 5 Nano | 0.105 / 0.0125 / 0.30 | n/v |
| | | | | | | Mistral Large 4 | 0.70 / 0.07 / 2.10 | n/v |
| 5 | Groq | https://api.groq.com/openai/v1 | /chat/completions | Bearer GROQ_API_KEY | /models (n/v on page) | openai/gpt-oss-120b | 0.33 / n/v / 0.71 | 131,072 (max out 65,536) |
| | | | | | | openai/gpt-oss-20b | 0.17 / n/v / 0.36 | 131,072 |
| 6 | Together AI | https://api.together.ai/v1 | /chat/completions | Bearer TOGETHER_API_KEY | GET /v1/models | DeepSeek V4.1 Flash 1214 | 0.24 / 0.0048 / 0.96 | n/v |
| | | | | | | GLM-5.3-Flash | 0.15 / 0.03 / 0.50 | n/v |
| | | | | | | Kimi K3.1 Pro | 2.00 / 0.20 / 10.00 | n/v |
| 7 | OpenRouter | https://openrouter.ai/api/v1 | /chat/completions | Bearer OPENROUTER_API_KEY | GET /api/v1/models | any (price per model) | varies | varies |
| 8 | Cerebras | https://api.cerebras.ai/v1 | /chat/completions | Bearer CEREBRAS_API_KEY | OpenAI SDK model listing works; path not documented on page | qwen-3.8-27b; gpt-oss-120b; inkling-2-small (preview, evaluation until 2027-01-13) | n/v (pricing page tables did not load) | 128K / 131K / 262K (paid) |
| 9 | DeepSeek | https://api.deepseek.com | /chat/completions (so /v1 optional) | Bearer DEEPSEEK_API_KEY | not documented on pages read | deepseek-flash (V4.1-Flash-1214) | peak 0.30 hit-miss / 0.006 hit / 1.20 out; off-peak 0.15 / 0.003 / 0.60 | 1M, max out 384K |
| | | | | | | deepseek-v4-pro | peak 1.32 / 0.044 / 3.96; off-peak 0.66 / 0.022 / 1.98 | 1M |
| 10a | Ollama | http://localhost:11434/v1/ (cloud: https://ollama.com/v1) | /chat/completions | local: any placeholder key, ignored; cloud: Bearer OLLAMA_API_KEY | GET /v1/models | user-pulled | free | set via Modelfile num_ctx |
| 10b | LM Studio | http://localhost:1234/v1 (examples assume port 1234) | /chat/completions | page silent; examples send no key | GET /v1/models | user-loaded | free | n/a |

## Per-provider notes

### 1. OpenAI
- Pricing page: https://developers.openai.com/api/docs/pricing (redirected from platform.openai.com/docs/pricing). Standard tier, read 2026-12-19. Also listed: gpt-5.4-mini 0.75/0.075/4.50, gpt-4.1-mini 0.40/0.10/1.60, gpt-4o-mini 0.15/0.075/0.60, gpt-6.2-sol 2.00/0.10/10.00, gpt-5.4 2.50/0.25/15.00. Flagships above 272K input tokens cost more.
- API reference: https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
- Non-standard: `max_tokens` is deprecated and incompatible with reasoning models; use `max_completion_tokens` (counts visible plus reasoning tokens). On current reasoning models `developer` replaces `system`. `reasoning_effort` default `medium`, values none/minimal/low/medium/high/xhigh/max, not all supported per model. `response_format` json_object needs the word JSON in the prompt; json_schema is preferred.
- Not verified: context windows; whether the "luna" models accept Chat Completions (I did not reach the model page); models list endpoint on an official page.

### 2. Gemini
- https://aistudio.google.com/docs/openai (redirected from ai.google.dev/gemini-api/docs/openai); pricing https://aistudio.google.com/docs/pricing (read 2026-12-19; only the first 100k of 123k characters read).
- Also listed: Gemini 3 Flash Preview 0.50/0.05/3.00; Gemini 2.5 Flash-Lite 0.10/0.01/0.40; 3.1 Pro Preview 2.00/0.20/12.00 (<=200k prompt). Flash prices rise on 2027-01-01.
- System role supported. `reasoning_effort` supported with model-specific limits; thinking cannot be turned off on Gemini 3 or 4; do not combine with thinking_level or thinking_budget. Gemini-only features go through `extra_body`. The OpenAI compat layer is labelled beta. Gemini thinking tokens bill as output.
- Native API difference: the compat page says native features (thinking_config, cached_content, grounding) need `extra_body`; I did not read the native generateContent docs, so I cannot say how much more the native API offers for our use. Not verified.
- Not verified: context windows (the pricing page does not list them), exact current model IDs.

### 3. xAI
- Models/pricing: https://docs.grok.com/docs/models (redirected from docs.x.ai/docs/models). API ref: https://docs.grok.com/docs/api-reference (documents only the Responses API; base URL `https://api.grok.com/v1` in its examples).
- Other rows: grok-4.7/4.6 2.00/0.50/6.00 (500k); grok-4.5 2.00/0.30/6.00. Prompts >=200k bill all tokens at 2x.
- system/user/assistant roles can be mixed in any order. logprobs ignored on grok-4.20+.
- Not verified: the chat completions path and whether api.x.ai still works (training knowledge says https://api.x.ai/v1/chat/completions, but that is not from a page I read); models list endpoint; max_tokens naming; the grok-4.3 prices came from the models page, a fast-to-check cheap pick.

### 4. Mistral
- Pricing: https://docs.mistral.ai/inference/pricing (read 2026-12-19). Models: https://docs.mistral.ai/getting-started/models/models_overview/. API index: https://docs.mistral.ai/api and https://docs.mistral.ai/api/endpoint/chat.
- The pricing and model pages also list third-party models (GLM, DeepSeek V4.1 Flash 1017 at 0.30/0.007/1.20). Others: Mistral Small 4 0.15/-/0.60, Ministral 3 8B 0.15/-/0.15, Magistral Small 0.50/-/1.50. Batch -50%; cached input up to 90% off.
- `max_tokens` (not max_completion_tokens); response_format text/json_object/json_schema; json_object requires a JSON instruction in a message; `role: system` supported.
- Not verified: the base host (api.mistral.ai is from memory), auth header, context windows (only GLM 5.3 Flash, DeepSeek and GLM 5.3 at 1M, moderation at 128k are stated), alias names.

### 5. Groq
- https://console.groq.com/docs/openai ; https://console.groq.com/docs/models (read 2026-12-19).
- 400 errors on logprobs, logit_bias, top_logprobs, messages[].name; `n` must be 1; temperature 0 becomes 1e-8. Llama 3.1 8B and Llama 3.3 70B are "Contact Sales" in the production list. No official claim of translation quality.
- Not verified: models list endpoint, cached input prices, preview models, whether those lists were complete.

### 6. Together AI
- https://docs.together.ai/docs/openai-api-compatibility ; https://www.together.ai/pricing (read 2026-12-19; the Llama table was empty).
- Model IDs are `<org>/<name>`. `reasoning_effort` only on GPT-OSS. Reasoning text arrives in `reasoning` or `reasoning_content`. Usage cached/reasoning token fields vary by model. US-only endpoint https://us-api.together.ai/v1 costs 1.25x. Others: Qwen3.5 9B 0.17/-/0.25, Kimi K3 3.00/0.30/15.00, GLM-5.3 1.26/0.234/3.96.
- Not verified: context windows, exact API model IDs for the priced models.

### 7. OpenRouter
- https://openrouter.ai/docs/api-reference/overview (read 2026-12-19).
- `HTTP-Referer` optional (site ranking); `X-OpenRouter-Title` optional, `X-Title` also accepted; `X-OpenRouter-Categories` optional. So no required extra headers. Model IDs are `vendor/model`. Finish reasons normalized; native value in `native_finish_reason`.
- Not verified: per-model prices (they vary; `/api/v1/models` returns them); BYOK/fees.

### 8. Cerebras
- https://inference-docs.cerebras.ai/resources/openai ; https://inference-docs.cerebras.ai/models/overview ; https://www.cerebras.ai/pricing (tables did not render).
- Only `n: 1`. For gpt-oss-120b, system and developer roles both act at developer level, and tools plus response_format cannot be combined. Reasoning-effort support differs per model. Use `extra_body` for `reasoning_format` / `clear_thinking` with the OpenAI SDK. External image URLs unsupported.
- Not verified: all prices; models list path; paid context for qwen-3.8-27b 128K and gpt-oss-120b 131K came from the catalog (free tier 64K/65K).

### 9. DeepSeek
- https://api-docs.deepseek.com/ ; https://api-docs.deepseek.com/quick_start/pricing (read 2026-12-19).
- Current names: `deepseek-flash` and `deepseek-v4-pro`. Legacy `deepseek-v4-flash` still accepted (served by Flash at Flash price). `deepseek-chat` / `deepseek-reasoner` are not mentioned on either page, so their status is unverified. Peak hours 01:00-04:00 and 06:00-10:00 UTC Mon-Fri (excluding Chinese holidays); off-peak is half price. Cache hit price listed separately.
- Thinking mode: `thinking: {"type":"enabled"}` plus `reasoning_effort`; in the Python SDK pass `thinking` through `extra_body`.
- Not verified: models list endpoint, JSON mode, max_tokens naming, whether context caching is automatic.

### 10. Ollama and LM Studio
- Ollama: https://docs.ollama.com/api/openai-compatibility . Chat supports streaming, JSON mode, vision, tools; no logprobs, tool_choice, logit_bias, n. `max_completion_tokens` takes precedence over `max_tokens`. Default context is small; set `num_ctx` via a Modelfile. `/v1/models` exists.
- LM Studio: https://lmstudio.ai/docs/developer/openai-compat . Examples use port 1234 and `/v1`; endpoints /v1/models, /v1/chat/completions, /v1/responses, /v1/embeddings, /v1/completions. Not verified: whether an API key is needed (the Authentication page was not read), and whether 1234 is the default or just the example.

## Could not verify (summary)
OpenAI context windows and models-list page; Gemini context windows and native API comparison; xAI chat-completions path, api.x.ai host and models endpoint; Mistral host, auth, context windows; Cerebras prices; Together context windows; DeepSeek models endpoint, JSON mode, deepseek-chat/reasoner status; LM Studio auth.
