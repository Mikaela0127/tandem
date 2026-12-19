# Free tiers of international LLM APIs (reader's own key) — research notes

Date of research: 2026-12-19. Sources are official vendor docs, pricing pages, terms, and
(where marked) official vendor forums. Raw pages saved under
`(local research scratch, not kept)/<vendor>/`. Anything not found in an
official source is marked **UNVERIFIED**.

Context for judging fit: Tandem (AO3 reader, RN 0.85) translates English fan fiction into zh-Hans
and zh-Hant paragraph by paragraph. Readers are in mainland China, Taiwan, Hong Kong and elsewhere.
Many works are explicit. Project stance: translations stay on the device; nothing may train on the
works.

Rough workload yardstick (my estimate, not vendor data): one 5,000-word chapter is about 7k input
tokens and 9-10k output tokens of Chinese. Paragraph-by-paragraph is roughly 40-60 requests per
chapter, so request-per-day caps bite long before token caps unless the app batches several
paragraphs per request.

---

## Summary table

| Service | Ongoing free allowance (resets?) | Card needed for free use | Trains on free-tier content | Mainland CN / HK / TW |
|---|---|---|---|---|
| Google Gemini API (free tier) | Free tokens on several Flash/Flash-Lite/Gemma models; per-model RPM/RPD shown only in AI Studio dashboard; RPD resets midnight Pacific | No (some projects need QR mobile-device verification) | **Yes**, and human reviewers may read it (outside EEA/CH/UK) | CN: not available; HK: not available; TW: available |
| Groq (Free plan) | Per model, per org: 10 RPM, 100 RPD, 8K TPM, 200K TPD (gpt-oss-120b, gpt-oss-20b, qwen3.8-27b) | No (card only to upgrade to Developer) | No (contract forbids it) | No official list; UNVERIFIED |
| Cerebras | **No permanent free tier.** One-time $5 credit, expires after 30 days | **Yes** (payment method required for the credit) | UNVERIFIED | UNVERIFIED |
| OpenRouter `:free` models | 20 RPM; 50 req/day (1,000/day after $10 lifetime credit purchase); resets 00:00 UTC | No for 50/day | OpenRouter itself: no (opt-in only). Individual free providers may log/train; controlled by account privacy toggles | No official list; Alipay accepted for CN/HK/TW billing; network reachability UNVERIFIED |
| Mistral | **No free API.** Free mode includes no API usage (requests fail with HTTP 402) | Prepaid credits or Pro/Team plan | n/a | n/a |
| GitHub Models | **Retired 2026-07-30** (API, playground, BYOK all gone) | n/a | n/a | n/a |
| Cloudflare Workers AI | 10,000 Neurons/day, resets 00:00 UTC; text-generation 300 RPM | No for Workers Free (some large models need paid plan) | **No** (zero data retention + no training commitment) | UNVERIFIED |
| NVIDIA build.nvidia.com (API Catalog) | Trial credits: 1,000 at sign-up, up to 5,000 total (forum staff, 2024); ~40 RPM (forum); trial only, "not in production" | No (UNVERIFIED) | **Yes** — trial terms allow using User Content and Generated Content to improve NVIDIA models | UNVERIFIED |
| Hugging Face Inference Providers | **None for free users** (PRO gets $2/month) | Credits purchase or PRO | HF router: no storage, no training | UNVERIFIED |

---

## 1. Google Gemini API — free tier

**Free models (text) and price on free tier** — pricing page
(https://ai.google.dev/gemini-api/docs/pricing, raw: `gemini/pricing.md`):
- Free of charge input/output on the free tier: `gemini-helium`, `gemini-4-hydrogen`,
  `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite` ("optimized for ... translation"),
  `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`, Gemma 4.
- Not on free tier: `gemini-4-neon` (and Carbon), Google Search grounding.
- Every free-tier row: "Used to improve our products: Yes"; paid: "No".

**Rate limits** — https://ai.google.dev/gemini-api/docs/rate-limits (raw: `gemini/rate-limits.md`):
- Limits are per project, not per API key. RPD resets at midnight Pacific.
- The doc publishes free-tier numbers only for special models (Live, Transcribe, etc.). For the
  text models above it says to "View your active rate limits in AI Studio". **Free-tier RPM/RPD for
  the text models are not published — UNVERIFIED.**
- Forum user report (not official): free-tier 429 "limit 500" RPD on gemini-3.5-flash-lite
  (https://discuss.ai.google.dev/t/free-tier-daily-quota-not-reset-at-midnight-pacific-on-2-nov-2026-429-limit-500-after-one-request-gemini-3-5-flash-lite/197849).
  Forum threads also record past unannounced cuts (250 → 20 RPD)
  (https://discuss.ai.google.dev/t/gemini-rate-limit-20-rpd/111274).
- "Rate limits are more restricted for experimental and preview models."

**Sign-up** — https://ai.google.dev/gemini-api/docs/verification (raw: `gemini/verification.md`):
- Google account; free tier needs no billing. Some free-tier projects/accounts require mobile
  device verification by scanning a QR code with a phone ("without sharing a phone number").
  Unverified projects get `403 FREE_TIER_VERIFICATION_REQUIRED`.
- Terms (https://ai.google.dev/gemini-api/terms, raw: `gemini/terms.txt`): must be 18+; must not be
  used in an app "likely to be accessed by individuals under the age of 18"; "for professional or
  business purposes, not for consumer use"; only Paid Services may be used when "making API Clients
  available to users in the European Economic Area, Switzerland, or the United Kingdom".

**Regions** — https://ai.google.dev/gemini-api/docs/available-regions (raw: `gemini/regions.txt`):
- Taiwan is listed. **China and Hong Kong are not listed** (not available). Macau not listed.

**Endpoint / auth**:
- Native: `https://generativelanguage.googleapis.com/v1beta/...`, header `x-goog-api-key`
  (safety-settings doc REST example).
- OpenAI-compatible: base URL `https://generativelanguage.googleapis.com/v1beta/openai/`
  (https://ai.google.dev/gemini-api/docs/openai).

**Data use on free tier** — terms, "Unpaid Services":
- Google "uses the content you submit ... and any generated responses to provide, improve, and
  develop Google products and services and machine learning technologies".
- "human reviewers may read, annotate, and process your API input and output" (disconnected from
  account first). "Do not submit sensitive, confidential, or personal information."
- In EEA/CH/UK, paid-service data terms apply even to unpaid quota.
- Paid tier: not used to improve products; logged for a limited period for abuse detection.
- **Conflicts directly with the project stance that nothing may train on the works.**

**Moderation** — https://ai.google.dev/gemini-api/docs/safety-settings (raw: `gemini/safety.md`):
- Adjustable filters incl. `sexually_explicit`; default threshold is **Off** for Gemini 2.5 and
  later. Blocked content returns HTTP 400 (`safety`, `prohibited_content`, ...). Core harms (child
  safety) always blocked. "Applications that use less restrictive safety settings may be subject to
  review."
- Generative AI Prohibited Use Policy
  (https://policies.google.com/terms/generative-ai/use-policy, raw: `gemini/policy/use-policy.txt`)
  bans "Sexually explicit content -- for example, content created for the purpose of pornography or
  sexual gratification", with possible exceptions for "artistic considerations". Translating
  explicit fan fiction is a grey zone.

**Chinese**: no official per-language matrix found for text models — zh-Hans/zh-Hant quality
UNVERIFIED (general-purpose multilingual LLM; target script must be prompted).

**Fit concerns**: trains + human review on free tier; not reachable for CN/HK readers; "not for
consumer use"; per-project quota undisclosed and historically cut without notice.

---

## 2. Groq — Free plan

**Rate limits** — https://console.groq.com/docs/rate-limits (raw: `groq/rate-limits.html`, the
"Free Plan Limits" tab; the `.md` export drops the tab label):

| Model | RPM | RPD | TPM | TPD |
|---|---|---|---|---|
| openai/gpt-oss-120b | 10 | 100 | 8K | 200K |
| openai/gpt-oss-20b | 10 | 100 | 8K | 200K |
| qwen/qwen3.8-27b | 10 | 100 | 8K | 200K |

- Developer plan (paid) for comparison: 1K RPM, 500K RPD, 250K TPM for the same models.
- "Rate limits apply at the organization level." Cached tokens do not count.
- Llama 3.1 8B / 3.3 70B now "Enterprise / Contact sales" only
  (https://console.groq.com/docs/models, raw: `groq/models.md`).

**Sign-up / billing** — https://console.groq.com/docs/billing-faqs (raw: `groq/billing-faqs.md`):
- Card (or US bank / SEPA) needed only to upgrade to Developer. Free plan: no card.
- Sign-up method (email / Google / GitHub, phone?) — UNVERIFIED.
- Services agreement (https://console.groq.com/docs/legal/services-agreement): 18+; "not for
  consumer use"; export-control compliance.
- AUP (https://console.groq.com/docs/legal/ai-policy): forbids "registering multiple accounts or
  orchestrating usage between multiple organizations" to exceed limits; forbids "sexually explicit
  content that is illegal" (legal explicit content is not listed as prohibited).

**Regions**: no official country list found. A community forum post reports 403 from Chinese IPs
(https://community.groq.com/t/api-key-403-forbidden-china/1168) — not official. CN/HK/TW
availability **UNVERIFIED**.

**Endpoint / auth**: OpenAI-compatible `https://api.groq.com/openai/v1`, Bearer API key
(https://console.groq.com/docs/openai).

**Data use** — https://console.groq.com/docs/your-data (raw: `groq/your-data.md`) and services
agreement §4:
- "By default, Groq does not retain customer data for inference requests." May log up to 30 days
  for reliability/abuse; opt out via Zero Data Retention toggle in Data Controls.
- "Groq is not permitted to use Inputs or Outputs for training or fine-tuning any AI Model Services
  or other models, unless explicitly granted permission."
- Data stored in US (GCP).

**Moderation**: no provider-side content filter documented for chat completions; model-level
refusals depend on the model (gpt-oss has its own safety training) — UNVERIFIED in practice.

**Chinese**: Qwen 3.8 27B is an Alibaba model; zh-Hans/zh-Hant quality UNVERIFIED from vendor docs.

**Fit**: no card, no training, ZDR available. But 100 requests/day/model is about two chapters
paragraph-by-paragraph; needs batching. China reachability doubtful.

---

## 3. Cerebras

- https://inference-docs.cerebras.ai/support/rate-limits (raw: `cerebras/rate-limits.md`), FAQ:
  "Is there a permanently free tier? No. The Free Trial is time- and credit-bounded: $5 in credits
  that expire 30 days after they're granted."
- https://www.cerebras.ai/pricing (raw: `cerebras/pricing.html`): "Add a valid payment method to
  receive a one-time $5 promotional credit ... expires 30 days after activation."
- https://inference-docs.cerebras.ai/console/account-billing (raw: `cerebras/account-billing.md`):
  credits "after adding a verified payment method".
- Free-trial limits: gpt-oss-120b 5 RPM / 1M TPD; qwen-3.8-27b 300 RPM; inkling-2-small 15 RPM /
  1M TPD. Developer tier is "not intended for production use".
- Data use, moderation, regions: UNVERIFIED (not researched further since it fails the
  free/no-card criterion).
- **Fit: unsuitable as a free default** (card required, one-time, expires).

---

## 4. OpenRouter — `:free` models

**Limits** — https://openrouter.ai/docs/api_reference/limits (raw:
`openrouter/api_reference_limits.md`) and FAQ (https://openrouter.ai/docs/faq):
- `:free` models: 20 RPM; **50 requests/day** if under $10 credits ever purchased; **1,000/day**
  after at least $10 purchased (one-time, lifetime). Daily counter is per UTC day.
- `openrouter/free` router picks a random available free model and falls back only to free models
  (https://openrouter.ai/docs/guides/routing/routers/free-router). Listing a `:free` model in a
  `models` fallback array with paid models can incur charges
  (https://openrouter.ai/docs/guides/routing/model-variants/free).
- FAQ: free models "are usually not suitable for production use".

**Current free models** (public `GET https://openrouter.ai/api/v1/models`, 2026-12-19, raw:
`openrouter/models.json`): z-ai/glm-5.3:free, google/gemma-4-31b-it:free,
google/gemma-4-26b-a4b-it:free, nvidia/nemotron-3* :free (several), prime-intellect/intellect-4:free,
liquid/lfm-3-1.7b:free, others; plus `openrouter/free`. The gemma-4 free endpoint's provider is
"Google AI Studio" (raw: `openrouter/ep_google_gemma-4-31b-it_free.json`) — Google's unpaid-service
data terms then plausibly apply (UNVERIFIED how OpenRouter's agreement with Google handles it).
Free list "changes frequently".

**Sign-up / payment**: free use needs no card (50/day). Payment methods: cards, Alipay (for billing
country US, China, Hong Kong, Japan, Singapore, Taiwan), USDC (FAQ). Terms 18+
(https://openrouter.ai/terms, Last Updated 2026-08-31).

**OAuth PKCE** — https://openrouter.ai/docs/guides/overview/auth/oauth: "Let users bring their own
OpenRouter API key"; app sends user to `https://openrouter.ai/auth?callback_url=...&code_challenge=
...&code_challenge_method=S256`, then exchanges code at `https://openrouter.ai/api/v1/auth/keys`.
Optional `limit` prefills a credit cap. This is the lowest-friction onboarding of all candidates
for a mobile app (no copy-paste of a key).

**Endpoint / auth**: OpenAI-compatible `https://openrouter.ai/api/v1/chat/completions`, Bearer key.

**Data use** — https://openrouter.ai/docs/guides/privacy/data-collection and
https://openrouter.ai/docs/guides/privacy/provider-logging:
- OpenRouter does not store prompts unless the user opts in (logging, or "OpenRouter Use of
  Inputs/Outputs" for a 1% discount; both off by default). CSAM screening in flight on all traffic.
- Providers have their own policies; account setting controls whether routing to providers that
  "may train on your data" is allowed, "separate settings for paid and free models". Providers that
  log/train are not routed to unless the toggle is on (FAQ). Per-request `provider.zdr: true` or
  `data_collection: "deny"` restricts routing.
- Practical consequence: with training disallowed, some free endpoints may become unavailable
  (which ones — UNVERIFIED; the public endpoints API returned `data_policy: null`).

**Moderation**: OpenRouter "may ... screen, remove, edit, or block any Inputs" it judges
objectionable (terms §6.7); CSAM screening. User-configurable guardrails exist. Model-level
moderation varies by provider — UNVERIFIED.

**Regions**: no official unsupported-country list found; CN/HK/TW reachability UNVERIFIED (Alipay
support for CN/HK/TW billing suggests these users are served).

**Fit**: best onboarding (OAuth), no card, but 50 req/day is ~1 chapter unbatched; free model set
is volatile; training settings must be set on the reader's account, not by the app.

---

## 5. Mistral — "Experiment" free API plan

- https://docs.mistral.ai/admin/billing-usage/usage-limits (raw:
  `mistral/admin_billing-usage_usage-limits.txt`): "**Free mode** includes a monthly allowance for
  trying Vibe and Studio, but **no API usage** ... Model requests made with these keys ... fail with
  HTTP status `402` (code `2314`)" until pay-as-you-go with prepaid credits or Pro/Team.
- https://docs.mistral.ai/admin/billing-usage/subscriptions: plans are Free mode, Pro, Team,
  Enterprise; "Free mode includes only Vibe usage."
- The "Experiment" free API tier (announced 2024-09-17 per release notes index) no longer appears
  in current docs.
- **Fit: no free API; unsuitable.**

---

## 6. GitHub Models

- https://docs.github.com/en/github-models (raw: `github/prototyping.md`): "As of July 30, 2026,
  GitHub Models has been fully retired. The playground, model catalog, inference API, and bring your
  own key (BYOK) are no longer available to any customer."
- **Fit: gone.**

---

## 7. Cloudflare Workers AI

**Allowance** — https://developers.cloudflare.com/workers-ai/platform/pricing/ (raw:
`cloudflare/workers-ai_platform_pricing.md`):
- "10,000 Neurons per day at no charge" on both Workers Free and Workers Paid; resets 00:00 UTC.
  Over that requires Workers Paid at $0.011 / 1,000 Neurons.
- Some models require a paid billing method: kimi-k2.6/k2.7-code, glm-5.2/5.3/5.3-flash,
  deepseek-v4*, inkling-2-small.
- Example free-usable model costs (neurons per M tokens, in / out): gemma-4-26b-a4b-it 9,091 /
  27,273; qwen3-30b-a3b-fp8 4,625 / 30,475; gpt-oss-120b 31,818 / 68,182; gpt-oss-20b 18,182 /
  27,273; llama-3.3-70b-fp8-fast 26,668 / 204,805; mistral-small-3.1-24b 31,876 / 50,488.
  My estimate: one chapter (7k in / 10k out) on gemma-4-26b ≈ 340 neurons → ~29 chapters/day;
  on gpt-oss-120b ≈ 900 neurons → ~11 chapters/day.

**Rate limits** — https://developers.cloudflare.com/workers-ai/platform/limits/: text generation
300 RPM (paid-only models 20 RPM).

**Sign-up**: Cloudflare account; "By default, users have access to the Workers Free plan"
(https://developers.cloudflare.com/workers/platform/pricing/). Card not needed for Workers Free —
not stated explicitly; UNVERIFIED. Phone/ID requirements UNVERIFIED.

**Endpoint / auth**: REST `https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/@cf/...`
or OpenAI-compatible `https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1/chat/completions`
(https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/), header
`Authorization: Bearer {API_TOKEN}`. The reader must supply **two** values (account ID + an API
token with Workers AI permission) — more setup friction than a single key.

**Data use** — https://developers.cloudflare.com/workers-ai/platform/data-usage/ (dateModified
2026-10-16): "Zero data retention" for standard inference; "**No training**: Cloudflare does not use
Customer Content processed by Workers AI to train AI models." Operational metadata only.

**Moderation**: no Workers AI content filter documented; models carry their own licenses / AUPs
(data-usage page). Behaviour on explicit text UNVERIFIED.

**Regions**: CN/HK/TW reachability of `api.cloudflare.com` UNVERIFIED.

**Chinese**: Qwen3 and Gemma 4 available; zh-Hans/zh-Hant quality UNVERIFIED from vendor docs.

**Fit**: best match to the "nothing trains on works" stance among free options, generous daily
reset allowance; main cost is setup friction (account ID + scoped token) and smaller models.

---

## 8. NVIDIA build.nvidia.com (NVIDIA API Catalog / NIM trial)

- Quickstart https://docs.api.nvidia.com/nim/docs/api-quickstart (raw: `nvidia/docs-api.md`): API
  key via "Get API Key" on a model page; email sign-up joins the NVIDIA Developer Program.
- Credits: NVIDIA Community Manager (official forum, 2024-09-16): "trial experience of NVIDIA NIM
  limited to 5000 free API credits. Upon sign-up, users are granted 1000 API credits"; more via
  business email / 90-day AI Enterprise license
  (https://forums.developer.nvidia.com/t/api-credits-for-build-nvidia-com/306633). Current figures
  not in docs — partly UNVERIFIED as of 2026-12.
- Rate limit: NVIDIA forum moderator (2026-04-29): free-tier limit "dependent on model, use-case and
  the amount of current overall traffic"; no increase on that tier
  (https://forums.developer.nvidia.com/t/api-rate-limit-increase-is-not-granted-by-requesting-it-here/368420).
  40 RPM is a widely reported user figure, not an official one.
- NVIDIA API Trial Terms of Service
  (https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf,
  raw: `nvidia/api-trial-terms.pdf`): §1.2 access "for limited trial purposes only and without use of
  the API Service or Generated Content in production"; §3.3 NVIDIA collects "(iv) User Content and
  Generated Content to improve NVIDIA products and services, including AI models"; §2.3 says it will
  not store or use content after each session except as stated (internally inconsistent with §3.3 —
  treat as "may train").
- Endpoint: OpenAI-compatible `https://integrate.api.nvidia.com/v1` — seen only in forum thread
  titles; not confirmed in the fetched docs (UNVERIFIED).
- Card: UNVERIFIED (email sign-up described, no card mentioned). Regions: UNVERIFIED.
- **Fit: unsuitable** (trial-only, not for production, may train on content, finite credits).

---

## 9. Hugging Face Inference Providers

- https://huggingface.co/docs/inference-providers/pricing (raw:
  `hf/inference-providers_pricing.md`): Monthly credits — Free users: **None** ("can use Inference
  Providers by purchasing credits, or by upgrading to PRO"); PRO: $2.00/month.
- Endpoint: `https://router.huggingface.co/v1` (OpenAI-compatible), `Authorization: Bearer $HF_TOKEN`.
- Data: "Hugging Face does not store any user data for training purposes. We do not store the
  request body or response"; logs up to 30 days without user data
  (https://huggingface.co/docs/inference-providers/security). Downstream providers have their own
  policies.
- **Fit: no free allowance for free accounts; unsuitable as a free default.**

---

## Cross-cutting observations

1. Only four candidates still give an ongoing, resetting free allowance without a card: Gemini
   free tier, Groq Free plan, OpenRouter `:free`, and Cloudflare Workers AI. Cerebras, Mistral, GitHub Models, NVIDIA and Hugging Face no longer do.
2. Of those, Gemini free tier is the most capable but explicitly trains on prompts/outputs with
   human review — incompatible with the stated stance — and is unavailable in mainland China and
   Hong Kong.
3. Groq and Cloudflare contractually do not train; OpenRouter does not, but the free providers it
   routes to may unless the reader's account forbids it.
4. All "terms" documents require users to be 18+; Gemini and Groq call their APIs "not for consumer
   use". Each reader holding their own developer account is the intended BYOK model, but this is a
   residual terms risk worth noting in the app's setup text.
5. Request-per-day caps (Groq 100, OpenRouter 50) make batching several paragraphs per request
   effectively mandatory.
6. No vendor documents zh-Hans vs zh-Hant quality separately; this needs hands-on evaluation by
   the user with their own keys.
7. Mainland China reachability is only confirmed (negatively) for Gemini. For the rest it is
   UNVERIFIED and should be tested from a mainland network before recommending them to mainland
   readers; this topic's providers are likely a poor default for mainland readers regardless.
