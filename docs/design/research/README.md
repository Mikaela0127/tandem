# Research notes behind `../translation.md`

Written on 2026-12-19 while designing translation. Each note was checked by a second
reader against its sources. Where a note mentions a "scratchpad", it means a local
working folder that was not kept; the pinned commits and URLs in each note are the
durable references.

| File | What it covers |
|---|---|
| `immersive.md` | Immersive Translate's AO3 handling: display, batching, the AO3 "expert" prompt, caching, settings. Proprietary product: everything is paraphrased. |
| `kiss.md` | kiss-translator (GPL-3.0) at `6dd7ef79`: batching protocol, parser, queue, prompts (verbatim excerpts), cache, display. |
| `frog.md` | Read Frog (GPL-3.0) at `47d84a38`: queue and retry policy, batch format, prompts and glossary block (verbatim excerpts), cache, display. |
| `ao3-chinese.md` | ao3-chinese userscript (GPL-3.0) at `0f7795d6`: glossary file format, community glossary index, pipeline. |
| `providers-global.md` | OpenAI, Gemini, xAI, Mistral, Groq, Together, OpenRouter, Cerebras, DeepSeek, Ollama, LM Studio: endpoints, models, prices, reasoning switches. Supersedes `providers-global-v1.md`, which is kept for its per-vendor detail. |
| `providers-cn.md` | Qwen (Alibaba Model Studio), Kimi, Zhipu GLM / Z.ai, Doubao (Volcano Ark / BytePlus), MiniMax, SiliconFlow, ModelScope. |
| `providers-mt.md` | DeepL, Google Cloud Translation v2, Microsoft Translator v3.0. |
| `on-device.md` | Apple Translation framework, Google ML Kit on-device translation, and on-device LLMs ruled out. |
| `free-mt.md` | Free allowances of machine translation APIs: Microsoft, DeepL, Google, and Chinese vendors (Tencent, Alibaba, Volcano, Baidu, Youdao, NiuTrans, Caiyun). |
| `free-llm-cn.md` | Free LLM APIs from Chinese providers (Zhipu, Z.ai, SiliconFlow, ModelScope, Tencent, Baidu, iFlytek) and new-user trial credits. |
| `free-llm-intl.md` | Free tiers of international LLM APIs (Gemini, Groq, Cloudflare Workers AI, OpenRouter, Cerebras, Mistral, GitHub Models, NVIDIA, Hugging Face). |

Prices and model ids go stale quickly. Re-read the vendor page before implementing a
preset, and update the preset's `read` date.
