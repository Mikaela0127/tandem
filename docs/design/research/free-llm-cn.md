# Free LLM APIs from Chinese providers: research notes (2026-12-19)

Scope: free model tiers or new-account free allowances that a mobile app could call with
the reader's own key, for EN -> zh-Hans / zh-Hant fan-fiction translation, paragraph by
paragraph. Sources are official docs, pricing pages, terms and official GitHub repos only.
Raw pages are saved under `raw/<vendor>/` next to this file. Anything not confirmed on an
official page is marked **UNVERIFIED**.

## Cross-cutting findings (read first)

1. **Explicit text is blocked by every mainland-China platform checked.** Each mainland
   platform runs mandatory input/output moderation that blocks sexual ("涉黄 / 色情")
   content, and each forbids it in its terms. Zhipu returns error `1301` or
   `finish_reason: "sensitive"`; Alibaba returns `DataInspectionFailed`; SiliconFlow
   audits prompts and outputs automatically; ModelScope, Z.ai, SiliconFlow and Tencent
   terms ban pornographic content. Many AO3 works will fail mid-chapter on all of them.
   This is the single biggest problem for this app, and no free tier avoids it.
2. **Several of the old "free forever" models are gone in late 2026:**
   - Tencent `hunyuan-lite`: the old Hunyuan platform has moved to TokenHub, and TokenHub
     "will no longer support" hunyuan-lite / hunyuan-translation-lite.
   - Baidu ERNIE Speed / Lite: no longer in Qianfan's model list or price list (both
     updated 2026-12-14/18); the V1 endpoint was retired 2026-08-31; Baidu says versions
     before ERNIE-5.1 "will be retired one after another".
   - DeepSeek and Moonshot have no free tier (Moonshot's RMB 15 voucher needs a top-up
     first).
3. **A mainland identity is the norm.** SiliconFlow (CN) and ModelScope need real-name
   verification (Alipay face recognition or an Alibaba Cloud real-name account). Tencent
   Cloud real-name accepts mainland ID plus HK/Macau/TW travel permits only. iFlytek
   states its open platform serves mainland China only, excluding HK, Macau and TW.
   Readers in Taiwan, Hong Kong or overseas without mainland documents can realistically
   use only Zhipu BigModel (real-name optional, but phone sign-up) or Z.ai (international).
4. **Free-tier rate limits are per account, so with the reader's own key every reader has
   their own quota.** The relevant limits are concurrency and RPM per account, not shared
   app-wide limits.

## Summary table

| Candidate | Free allowance | Resets? | Real-name / sign-up | Explicit text | Fit |
|---|---|---|---|---|---|
| Zhipu BigModel GLM-4.7-Flash / GLM-4-Flash-250414 | Free per token, no published token cap | Ongoing (no expiry stated) | Phone + SMS; real-name not required for API | Blocked (1301) | Best mainland free default for non-explicit works |
| Z.ai (intl) GLM-4.7-Flash / GLM-4.5-Flash | Free per token | Ongoing | UNVERIFIED | Banned by terms | Best option outside mainland for non-explicit works |
| SiliconFlow CN Hunyuan-MT-7B, Qwen3-8B, Qwen2.5-7B, GLM-4-9B-0414 | Free; RPM 1000, TPM 50k-80k | Ongoing | Real-name (Alipay face) required | Audited and banned | Good translation model, mainland-only in practice |
| ModelScope API-Inference | 250 魔粒/day ≈ 500 light / 250 standard / 125 flagship calls | Daily | Alibaba Cloud account + real-name | Banned by terms | Usable, but non-commercial, "single concurrency", no SLA |
| Alibaba Model Studio | ~1M tokens per model, one-time, 90 days | No | CN: real-name; Intl (Singapore): account info | Blocked (DataInspectionFailed) | Trial only |
| Tencent TokenHub | 1M tokens per language model, one-time, 1 year | No | Tencent Cloud real-name (mainland/HK/MO/TW permits) | Moderation optional (LLM-WAF), base-model policy UNVERIFIED | Trial only; hunyuan-lite gone |
| Volcano Ark | Per-model free quota (amount not stated on page) | No | Register; real-name to continue after quota | UNVERIFIED | Trial only; data-sharing reward plan to avoid |
| iFlytek Spark Lite | "Free to use"; quota UNVERIFIED | UNVERIFIED | Phone + SMS; mainland only | UNVERIFIED | Weak model, 8K in / 4K out, mainland only |
| Baidu Qianfan ERNIE Speed/Lite | Not offered any more | - | Real-name; RMB 20 voucher, 1 month | - | Not viable |
| DeepSeek | None documented | - | - | - | Not free |
| Moonshot (Kimi) | RMB 15 voucher only after first top-up | - | Mainland platform | - | Not free |

---

## 1. Zhipu BigModel (bigmodel.cn), mainland platform

**Free models** (pricing page, "免费" for both input and output):
- Text: `GLM-4.7-Flash` (200K context, 128K max output), `GLM-4-Flash-250414` (128K),
  `GLM-Z1-Flash` (128K, reasoning).
- Vision (not needed): `GLM-4.6V-Flash`, `GLM-4V-Flash`, `GLM-4.1V-Thinking-Flash`.
- Source: https://docs.bigmodel.cn/cn/guide/start/pricing.md ;
  https://docs.bigmodel.cn/cn/guide/models/free/glm-4.7-flash.md
- No token cap or expiry date is published for the free models. The pricing table simply
  lists them as "免费". **UNVERIFIED** whether a daily token cap exists.

**Rate limits:** concurrency-based (in-flight requests) per account and per model; the
level depends on the user-rights tier (V0-V3, earned by cash spending; gift balance does
not count). The actual per-model numbers are shown only in the console
(bigmodel.cn/usercenter/proj-mgmt/rate-limits), not in the docs. Error `1302` = account
rate limit; `1305` = platform overloaded (peak-hour throttling).
- https://docs.bigmodel.cn/cn/api/rate-limit.md ;
  https://docs.bigmodel.cn/cn/guide/platform/equity-explain.md
- **UNVERIFIED:** the exact concurrency for a V0 account on GLM-4.7-Flash.

**Sign-up:** phone number + SMS code (or WeChat login). Real-name verification is "not
mandatory" for API calls (recommended); it is needed for Batch API. Real-name accepts mainland ID,
HK/Macau and TW permits, residence permits, and foreign passports.
- https://docs.bigmodel.cn/cn/terms/privacy-policy.md (registration, real-name documents) ;
  https://docs.bigmodel.cn/cn/faq/authentication-issues.md
- **UNVERIFIED:** whether non-+86 phone numbers can register. Network reachability from
  TW/HK is not stated (the platform is a mainland service).

**API:** OpenAI-compatible. `base_url = https://open.bigmodel.cn/api/paas/v4/`, header
`Authorization: Bearer <API key>`. https://docs.bigmodel.cn/cn/guide/develop/openai/introduction.md

**Chinese:** general LLM; zh-Hans native, zh-Hant through prompting. No separate zh-Hant
guarantee is documented.

**Data use:** "without your separate consent, in principle will not use your data for
model training or optimization"; data stored in mainland China; minimum necessary
retention, with legal-retention exceptions. https://docs.bigmodel.cn/cn/terms/privacy-policy.md

**Moderation:** built-in input/output moderation that blocks "涉黄" (sexual), violence/
terror and more. Synchronous call: error `1301` with `contentFilter` role/level. Streaming:
generation stops with `finish_reason: "sensitive"`, and the developer is told to delete
already-shown content. The platform can ban end users if you send `user_id`.
https://docs.bigmodel.cn/cn/guide/platform/securityaudit.md
-> **Explicit works will fail.** Mid-stream cut-offs mean a paragraph can be half
translated and then retracted.

## 1b. Z.ai (international Zhipu, operated from Singapore)

- Free: `GLM-4.7-Flash`, `GLM-4.5-Flash` (and `GLM-4.6V-Flash`). Prices in USD; "Free" for
  input/cached/output. https://docs.z.ai/guides/overview/pricing.md
- Rate limits: the docs page (https://docs.z.ai/api-reference/rate-limit) did not return
  Markdown; **UNVERIFIED**.
- Data: under the API Data Processing Addendum, Z.ai "will not use such data to train
  models except as necessary to prevent abuse, maintain safety..."; API data is retained
  only as needed to provide the service, prevent abuse, and meet legal duties, then
  deleted; processed in Singapore. Consumer (chat app) users are treated differently
  (training allowed with opt-out). https://docs.z.ai/legal-agreement/privacy-policy.md
- Terms ban "content that is sexually explicit, suggestive" and "obscene, pornographic,
  violent" content. https://docs.z.ai/legal-agreement/terms-of-use.md
- Sign-up requirements: **UNVERIFIED**.
- Endpoint: the docs reference `https://api.z.ai/...` (OpenAI-compatible); exact path
  **UNVERIFIED** (not fetched as Markdown).

## 2. SiliconFlow (硅基流动), siliconflow.cn

**Free models** (official pricing page JSON, ¥0 input and output; checked 2026-12-19):
- `tencent/Hunyuan-MT-7B`: L0 RPM 1000, TPM 80,000. A dedicated translation model.
- `Qwen/Qwen3-8B`, `Qwen/Qwen2.5-7B-Instruct`, `THUDM/GLM-4-9B-0414`,
  `THUDM/GLM-Z1-9B-0414`, `deepseek-ai/DeepSeek-R1-0528-Qwen3-8B`: RPM 1000, TPM 50,000.
- `Qwen/Qwen3.5-4B`: RPM 1000, TPM 80,000.
- The page JSON also prices `zai-org/GLM-5.3-Flash` and `XingChenAGI/Xing4.1-Preview` at 0,
  but the rendered table shows ¥0.80/¥2.80 and ¥0.30/¥1.20. **Conflicting; treat as paid.**
- Source: https://www.siliconflow.cn/pricing (raw HTML saved).
- Rate-limit doc: free models have fixed limits, unaffected by tiers; some models have
  moved to "dynamic rate limiting" (limits change with load). "实名认证后使用全部的免费模型"
  (all free models are available after real-name verification).
  https://docs.siliconflow.cn/docs/userguide/faqs/rate-limit-and-upgradation
- International site (siliconflow.com): the pricing page lists no free models, only "$1
  in free credits". https://www.siliconflow.com/pricing ;
  https://docs.siliconflow.com/en/userguide/rate-limits/rate-limit-and-upgradation.md

**Sign-up:** mainland phone recommended (virtual-carrier numbers blocked; "use common
mainland carriers"); Google/GitHub login removed from the CN site. Real-name is required
"before ordering or using any product/service": personal real-name = name + ID type and
number, verified by Alipay face recognition.
- https://docs.siliconflow.cn/docs/userguide/faqs/misc_use ;
  https://docs.siliconflow.cn/docs/legals/privacy-policy (updated 2026-12-16)
- **UNVERIFIED:** whether HK/TW permits work with the Alipay face check. In practice this
  makes it mainland-only.

**API:** OpenAI-compatible, `https://api.siliconflow.cn/v1`, Bearer key; limits are per
account, not per key. https://docs.siliconflow.cn/docs/userguide/quickstart

**Chinese:** Hunyuan-MT-7B officially lists `zh` and `zh-Hant` (繁体中文) and `yue`
(Cantonese) among 33 languages; prompt template for ZH<=>XX is
"把下面的文本翻译成<target_language>，不要额外解释。".
https://github.com/Tencent-Hunyuan/Hunyuan-MT (README). Qwen3: "100+ languages and
dialects" with translation. https://github.com/QwenLM/Qwen3

**Data use:** API inputs/outputs are processed only for the inference and not stored long
term; "we will never use your business data for pre-training, fine-tuning or other model
training"; optional "enhanced diagnostics" keeps data up to 30 days. Prompts and outputs
pass automated safety audit to block illegal content (not used for training).
https://docs.siliconflow.cn/docs/legals/privacy-policy

**Moderation:** terms forbid "淫秽、色情" content, and interaction data must not include "nudity or other
sexually suggestive content"; prompts and outputs are automatically audited.
https://docs.siliconflow.cn/docs/legals/terms-of-service (updated 2026-05-22)

## 3. ModelScope API-Inference (魔搭), modelscope.cn

- Free, but billed in **魔粒** points: 200/day on login + 50/day after binding an Alibaba
  Cloud account (both "short-term", valid 24 h), plus one-time long-term bonuses (e.g. 50
  for a verified email, valid 90 days). API cost: light model ~0.5, standard ~1, flagship
  ~2 points per call. So about 500 / 250 / 125 calls per day.
  https://www.modelscope.cn/docs/magicube/intro.md ;
  https://www.modelscope.cn/docs/model-service/API-Inference/limits.md
- Requirements: ModelScope account bound to an Alibaba Cloud account, and that cloud
  account must have completed real-name verification. A verified email is needed to use
  points. Same rule on the international site modelscope.ai.
  https://modelscope.ai/docs/model-service/API-Inference/limits.md
- Concurrency: dynamic, "aimed at guaranteeing normal single-concurrency use". The
  service is "non-commercial, non-profit"; "do not use it for online tasks requiring high
  concurrency and SLA"; old models are removed as new ones arrive.
- API: OpenAI-compatible, `https://api-inference.modelscope.cn/v1/`, ModelScope Access
  Token as Bearer key. https://www.modelscope.cn/docs/model-service/API-Inference/intro.md
- Content: the user agreement bans "淫秽、色情信息" and grants ModelScope a broad licence over
  user content (which includes generated text) for hosting, storage, etc.
  https://www.modelscope.cn/docs/agreements/terms.md . Training on API-Inference
  prompts: **UNVERIFIED**.
- Fit: per-call pricing suits paragraph-by-paragraph translation poorly (a long chapter =
  hundreds of calls); single concurrency is slow. The "non-commercial" positioning fits a
  free app.

## 4. Tencent Hunyuan, now TokenHub (cloud.tencent.com product 1823)

- The old Hunyuan / DeepSeek platform has moved to **TokenHub**; it adds no new models and
  stops new purchases. TokenHub **does not support** `hunyuan-lite`,
  `hunyuan-translation`, `hunyuan-translation-lite`, `hunyuan-turbos-latest`, etc.
  https://cloud.tencent.com/document/product/1823/131382 (updated 2026-08-05)
- Free: each main account gets a one-time new-user pack: **1M tokens per language model,
  valid 1 year**; the campaign runs until 2026-12-31 and may be extended or changed. When
  the pack is used up the service stops unless postpaid billing is turned on.
  https://cloud.tencent.com/document/product/1823/130053 (updated 2026-12-07)
- Translation models now paid: `hy-mt3-lite` ¥0.3 in / ¥1.2 out per M tokens;
  `hy-mt3-pro`/`-plus` ¥0.5 / ¥2. https://cloud.tencent.com/document/product/1823/130055
- API: OpenAI-compatible `https://tokenhub.tencentmaas.com/v1` (Bearer key).
  https://cloud.tencent.com/document/product/1823/131382
- Rate limits: per-model default max TPM shown in the console; quota increase rules.
  https://cloud.tencent.com/document/product/1823/136028 . Default numbers **UNVERIFIED**.
- Sign-up: a Tencent Cloud account must complete real-name verification "to buy and use
  cloud products". Personal real-name supports mainland ID, HK/Macau travel permits, TW
  travel permit; other international IDs must use the international site.
  https://cloud.tencent.com/document/product/378/3629
- Moderation: optional LLM-WAF "large-model security" (paid, Guangzhou only) detects
  porn/political content. Whether the base platform or models filter explicit text by
  default: **UNVERIFIED**. https://cloud.tencent.com/document/product/1823/134506
- Data use on TokenHub: **UNVERIFIED** (terms/privacy pages did not render).

## 5. Baidu Qianfan, ERNIE Speed / Lite

- ERNIE Speed and ERNIE Lite appear on the current billing page only as **fine-tuning
  base models**; they are absent from the inference price list (updated 2026-12-18) and
  from the model list (updated 2026-12-14).
  https://cloud.baidu.com/doc/qianfan/s/wmh4sv6ya ;
  https://cloud.baidu.com/doc/qianfan/s/rmh4stp0j
- The V1 API (`aip.baidubce.com/.../wenxinworkshop/chat/ernie_speed` etc.) was retired on
  2026-08-31; "versions before ERNIE-5.1 will be retired one after another".
  https://cloud.baidu.com/doc/qianfan/s/rmse4vxp8
- New users get a RMB 20 voucher after real-name verification, valid 1 month.
  https://cloud.baidu.com/doc/qianfan/index.html
- OpenAI-compatible base URL `https://qianfan.baidubce.com/v2`.
  https://cloud.baidu.com/doc/qianfan/s/Hmh4suq26
- Verdict: **no current free model**; not viable as a free default.

## 6. iFlytek Spark Lite (讯飞星火)

- Spark Lite "supports free use" (official HTTP doc). Max input 8K, max output 4K
  (`max_tokens` 1-4096). Model name `lite`.
  https://www.xfyun.cn/doc/spark/HTTP%E8%B0%83%E7%94%A8%E6%96%87%E6%A1%A3.html
- Quota / QPS: not stated on official pages fetched; third-party pages claim "unlimited
  tokens, QPS 2". **UNVERIFIED.** Error codes include daily limit (11201), per-second
  limit (11202), concurrency limit (11203).
- API: OpenAI-compatible `https://spark-api-open.xf-yun.com/v1/`, header
  `Authorization: Bearer <APIPassword>` (one APIPassword per model version).
- Region: the open platform privacy policy says the service is "only for mainland China
  (excluding Hong Kong, Macau and Taiwan)"; data stored in mainland. Sign-up: phone + SMS;
  real-name for some products. It may use de-identified data for algorithm training (the
  example given is voice data). https://www.xfyun.cn/doc/policy/privacy.html (dated
  2022-10-09).
- Moderation for explicit text: **UNVERIFIED** (mainland legal requirements make filtering
  near-certain).
- Fit: weak, short context; mainland only.

## 7. DeepSeek

- No free tier documented. A "granted balance" exists in the deduction rules, but no
  new-user amount is stated. Prices are per token with peak/off-peak rates; model name
  `deepseek-flash`.
  https://api-docs.deepseek.com/quick_start/pricing ;
  https://api-docs.deepseek.com/quick_start/rate_limit (user_id isolation, concurrency).
- Verdict: paid only (cheap), not a free default.

## 8. Alibaba Model Studio (百炼 / DashScope)

- CN (Beijing region only): new-user free quota, typically **1M tokens per model**,
  independent per model and snapshot, **valid 90 days**, one-time; real-name verification
  is required, and re-registering under the same real-name identity gets nothing new.
  "Free quota only" switch returns HTTP 403 `AllocationQuota.FreeTierOnly` when used up.
  https://help.aliyun.com/zh/model-studio/new-free-quota
- International (Singapore region only): same 1M-per-model, 90-day quota; account
  information must be completed first. Payment method requirement: **UNVERIFIED**.
  https://www.alibabacloud.com/help/en/model-studio/new-free-quota
- Endpoints: `dashscope.aliyuncs.com` (CN) and `dashscope-intl.aliyuncs.com` (intl),
  OpenAI-compatible mode (`/compatible-mode/v1`).
  https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope
- Rate limits: per account + model, generous (RPM/TPM tables, dynamic TPM tiers).
  https://www.alibabacloud.com/help/en/model-studio/rate-limit
- Moderation: `DataInspectionFailed` "Input or output data may contain inappropriate
  content", blocked by 绿网 (Green Net) moderation; allowlist only via a support ticket.
  https://help.aliyun.com/zh/model-studio/error-code
- Data (intl): inference prompts/responses retained up to 30 days by default; ZDR for
  enterprise. https://www.alibabacloud.com/help/en/model-studio/data-retention-policy .
  No training on customer data without separate consent: per FAQ, cited via search;
  **UNVERIFIED by direct fetch**.
- Verdict: a 90-day trial, not a lasting free default.

## 9. Volcano Engine Ark (火山方舟)

- New users get a free inference quota per model (shared across the main account, shared
  with fine-tuned derivatives). The amount is not stated on the page ("一定额度"); the
  example uses 500 (k tokens). When exhausted, calls fail; continuing requires real-name
  and enabling the paid service. A "安心体验" mode stops at the free quota.
  https://www.volcengine.com/docs/82379/1399514 (updated 2026-12-10)
- A separate **"协作奖励计划" (collaboration reward plan)** grants extra free tokens. The
  official page was behind a bot challenge and was not read; third-party sources say it
  is about 500k tokens/day/model in exchange for data sharing. **UNVERIFIED**, but if it
  involves data authorization it conflicts with "nothing trains on the works". Do not
  recommend it.
- Moderation and data use: **UNVERIFIED** (pages behind the bot challenge).
- Verdict: trial only.

## 10. Moonshot (Kimi)

- Rate tiers by cumulative top-up: Tier0 (¥0): concurrency 1, RPM 3, TPM 500,000,
  TPD 1,500,000. https://platform.moonshot.cn/docs/pricing/limits
- The RMB 15 voucher (China platform) is granted only after the first top-up, valid 3
  months. https://www.kimi.com/en/help/kimi-api/api-free-trial
- Verdict: not free.

---

## Implications for the app's default "free" recommendation

- For **non-explicit works in mainland China**: Zhipu `glm-4.7-flash` (no real-name
  needed, OpenAI-compatible, large context) is the easiest free default; SiliconFlow
  `tencent/Hunyuan-MT-7B` is the best dedicated free translator with explicit zh-Hant
  support, but needs real-name plus Alipay face verification.
- For **Taiwan / Hong Kong / overseas**: Z.ai `glm-4.7-flash` / `glm-4.5-flash` is the
  only free Chinese-provider model here without a mainland identity (sign-up details
  UNVERIFIED).
- For **explicit works**: no Chinese provider is usable; the app must handle `1301` /
  `finish_reason: sensitive` / `DataInspectionFailed` gracefully (keep the English
  paragraph, mark it "not translated: blocked by provider") and point readers to a
  non-Chinese provider.
- Every free tier here is a per-account quota, so bring-your-own-key spreads load
  naturally. ModelScope's single concurrency and per-call pricing, and Zhipu's
  concurrency cap, mean the app should translate sequentially or with low concurrency and
  back off on 429 / 1302 / 1305.
