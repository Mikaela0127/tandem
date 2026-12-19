# Free allowances of classic machine-translation APIs (reader brings own key)

Researched 2026-12-19 from official vendor pages only. Raw pages are saved under
`raw/<vendor>/` next to this file. "UNVERIFIED" means no official page fetched in this
session confirmed it. Search-engine snippets are labelled as such and are weaker than a
fetched page.

## Summary table

| Vendor | Free text allowance | Resets? | zh-Hans | zh-Hant | Sign-up blockers | Data on free tier |
|---|---|---|---|---|---|---|
| Microsoft Translator F0 | 2M chars/month; also 2M chars/hour cap | Monthly, "always free" | zh-Hans | zh-Hant (+ yue, lzh) | Phone + non-prepaid credit/debit card (HK: credit only) + MS or GitHub account | Not stored ("no trace") |
| DeepL API Free / "Developer" | 1,000,000 chars **in total**, not reset (support article, via search snippet); older wording 500,000/month | One-time (per current support text) | ZH-HANS | ZH-HANT | Payment data collected even for free plan | May be stored perpetually; free services used for training |
| Google Cloud Translation (NMT) | 500,000 chars/month as a $10 monthly credit | Monthly, no rollover | zh-CN / zh / zh-Hans | zh-TW / zh-Hant / zh-HK | Billing account with card; HK and TW listed, mainland China not listed | Held in memory only, not used for training |
| Tencent Cloud TMT (China site) | **None for text** (only 10 image-translation calls) | n/a | zh | zh-TW | Real-name verification | UNVERIFIED |
| Alibaba Cloud MT | 1M chars/month (general edition; professional edition also 1M) | Monthly (1st, 00:00), no rollover | zh | zh-tw (+ yue) | Real-name verification required before using services (China site) | UNVERIFIED |
| Volcano Engine MT | 2M chars/month | Monthly | zh | zh-Hant, zh-Hant-hk, zh-Hant-tw | Real-name + activation application signed with a salesperson | UNVERIFIED |
| Baidu Fanyi | 50k/month (Standard); 1M/month (Advanced, personal ID verification); 2M/month (Premium, enterprise verification) | Monthly | zh | cht (UNVERIFIED from official doc) | Identity verification for the useful tiers | UNVERIFIED |
| Youdao AI | One-time trial credit (50 RMB, about 1M chars at 48 RMB/M) | One-time | zh-CHS | zh-CHT | Phone/NetEase account; part of the credit needs real-name | UNVERIFIED |
| NiuTrans | 200,000 chars **per day** (100 credits), same-day only | Daily | zh | cht (+ yue) | Phone number must be bound to see the API key | Kept on server 3 months |
| Caiyun Xiaoyi | 1M chars one-time, valid one month | One-time | zh | zh-Hant | UNVERIFIED | UNVERIFIED |

## Microsoft Translator (Azure AI Translator), F0 tier

- **Free allowance**: "F0 - Free ... 2 million characters of any combination of standard
  translation and custom translation training free per month".
  https://azure.microsoft.com/en-us/pricing/details/cognitive-services/translator/
  Listed among "Always" free services: "Azure Translator in Foundry Tools 2 million
  characters free tier". https://azure.microsoft.com/en-us/free/free-account-faq/
- **Rate limits**: F0 = 2 million characters per hour, sliding window, "no faster than
  roughly 33,300 characters per minute". Each request max 50,000 characters, 1,000 array
  elements. https://learn.microsoft.com/en-us/azure/ai-services/translator/service-limits
- **Sign-up**: "All you need is a phone number, a credit card or a debit card
  (non-prepaid), and a Microsoft account or a GitHub account. Only credit cards are
  accepted in Hong Kong and Brazil." Card and phone are used for identity verification; a
  temporary $1 hold may appear. https://azure.microsoft.com/en-us/free/free-account-faq/
- **Account trap**: an "Azure free account" must move to pay-as-you-go within 30 days or
  after the $200 credit is used, otherwise "your account and services will be disabled".
  Always-free amounts (including Translator F0) continue on pay-as-you-go. So a reader who
  wants F0 long-term ends up with a pay-as-you-go subscription with a card on file
  (F0 itself is free; what happens on overrun of an F0 resource is throttling, not
  billing, per the per-tier limits page — exact F0 over-quota behaviour UNVERIFIED).
  Same FAQ URL.
- **Countries**: the commercial availability list on the same FAQ page includes China,
  Hong Kong, Macao and Taiwan; free offers exclude the sovereign "Azure China" cloud.
  Azure China (21Vianet) has its own endpoint `api.translator.azure.cn`
  (https://docs.azure.cn/en-us/ai-services/translator/reference/v3-0-reference).
  Whether the global endpoint is reachable from mainland China, and whether a mainland
  billing address can sign up for global Azure in practice: UNVERIFIED.
- **Endpoint/auth**: `POST https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hant`,
  headers `Ocp-Apim-Subscription-Key: <key>` and `Ocp-Apim-Subscription-Region: <region>`
  (region optional for a global resource).
  https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/reference
- **Chinese**: `zh-Hans` (Chinese Simplified), `zh-Hant` (Chinese Traditional), plus
  `yue` (Cantonese Traditional) and `lzh` (Literary).
  https://learn.microsoft.com/en-us/azure/ai-services/translator/language-support
- **Data**: "Translator doesn't persist customer data submitted for translation: Text
  translation processes customer data at REST and doesn't store customer data."
  https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/translator/data-privacy-security
- **Moderation**: only an optional `profanityAction` parameter (`NoAction` default,
  `Marked`, `Deleted`). No content blocking documented.
  https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/translate
- **Fit**: best privacy and largest recurring free allowance among classic MT, both
  Chinese scripts, no content filter. Cost: Azure portal setup (subscription, resource,
  region, key) is heavy for non-technical readers, and a card is mandatory.

## DeepL API Free (now named "DeepL API Developer" in the terms)

- **Free allowance**: the current Terms define "1.13 'DeepL API Developer' refers to the
  API provided by DeepL free of charge". https://www.deepl.com/en/pro-license
  DeepL's support article (Cloudflare blocked a direct fetch; text seen only as a search
  snippet) says the Developer plan allows "up to 1,000,000 characters in total. Once this
  limit is reached, it is not reset and you will need to upgrade to DeepL API Growth."
  https://support.deepl.com/hc/en-us/articles/360021200939-DeepL-API-Free
  Older wording of the same article: 500,000 characters per month. Treat the
  **one-time 1M** as current but UNVERIFIED by direct fetch.
  Free-plan file limits still mention 500,000 characters per document:
  https://developers.deepl.com/docs/resources/usage-limits
- **Sign-up**: "your payment data is collected in order to prevent improper use of API
  Free" (passed to Stripe). https://www.deepl.com/en/privacy (section 13).
  Country availability for the free API: UNVERIFIED (support country list blocked).
- **Endpoint/auth**: `https://api-free.deepl.com` for the free plan, header
  `Authorization: DeepL-Auth-Key <key>`. https://developers.deepl.com/llms.txt
- **Chinese**: target `ZH-HANS` and `ZH-HANT` (Traditional added for text translation;
  document translation initially not supported for Traditional).
  https://developers.deepl.com/.well-known/search?q=ZH-HANT (search over official docs,
  saved as raw/deepl/search-zhhant.md)
- **Data**: Terms 3.3.2: "DeepL API Developer reserves the right to perpetually store any
  Content or Processed Content." https://www.deepl.com/en/pro-license
  Privacy policy section 3 (free services): content is processed "for a limited period of
  time to train and improve our neural networks". Paid API: not stored, not used for
  training. https://www.deepl.com/en/privacy
  Terms 8.3.11: free API users must not process personal data.
- **Moderation**: none documented. UNVERIFIED.
- **Fit**: **conflicts with the project stance** (storage and training on the free tier),
  and the free quota is now one-time. Not a default; at most a paid option.

## Google Cloud Translation (Basic v2 / Advanced v3, NMT)

- **Free allowance**: "First 500,000 characters per month Free (applied as $10 credit
  every month)". "The credit is up to $10, based on your usage and does not roll over",
  shared by Basic and Advanced. https://cloud.google.com/translate/pricing
- **Quotas**: characters per day unlimited by default; 6,000,000 characters per minute
  per project. https://cloud.google.com/translate/quotas
- **Sign-up**: "You must enable billing to use Cloud Translation."
  https://cloud.google.com/translate/docs/setup . Free Trial sign-up needs "a credit card
  or other payment method"; some countries also need bank verification.
  https://cloud.google.com/free/docs/free-cloud-features
- **Countries**: billing currency table lists Hong Kong (HKD) and Taiwan (TWD); mainland
  China is not listed. https://docs.cloud.google.com/billing/docs/resources/currency
  Reachability from mainland China: Google endpoints are generally blocked there
  (UNVERIFIED from an official page).
- **Endpoint/auth**: `POST https://translation.googleapis.com/language/translate/v2`,
  `key=<API key>` query parameter (or OAuth).
  https://cloud.google.com/translate/docs/reference/rest/v2/translate
- **Chinese**: v2 target `zh-CN` (or `zh`) and `zh-TW`; v3 lists zh-Hans, zh-Hant, zh-HK,
  zh-TW, zh-CN. https://cloud.google.com/translate/docs/languages
- **Data**: "text is held briefly in-memory"; "Google does not use the content you send to
  train and improve our Google Translation features." https://cloud.google.com/translate/data-usage
- **Moderation**: none documented for NMT. UNVERIFIED.
- **Fit**: good privacy and a recurring 500k/month, but billing account plus card, GCP
  console setup, and no mainland China access.

## Tencent Cloud TMT

- **Free allowance (China site)**: billing overview, last updated 2026-10-22: free quota
  column for 文本翻译 is "无"; the only free quota is 10 end-to-end image translations.
  Post-paid is off by default, so service stops when packs run out. Text packs from
  550 RMB / 10M chars; post-paid 58 RMB/M.
  https://cloud.tencent.com/document/product/551/35017
  (Search-engine snippets still quote the old 5M chars/month; the fetched page does not.)
- **International site**: TMT billing doc (updated 2026-09-16) lists US$10 per million
  characters, daily settlement, postpaid only, and no free tier.
  https://www.tencentcloud.com/document/product/1161/50082 . A search snippet of the
  product page claimed 1M free per month; the fetched product page shows no free tier.
  Treat any free tier as UNVERIFIED/absent.
- **API status**: Tencent's official Python SDK removed the `TextTranslate` models from
  `tmt/v20180321` in release 3.1.129 (2026-07-07); the Go SDK master also has no
  `TextTranslate`. Whether the API itself is retired: UNVERIFIED.
  https://github.com/TencentCloud/tencentcloud-sdk-python (commit history of
  `tencentcloud/tmt/v20180321/models.py`)
- **Chinese** (from the last SDK version that had it): target `zh` and `zh-TW` from `en`;
  under 6,000 characters per request.
  https://raw.githubusercontent.com/TencentCloud/tencentcloud-sdk-python/fb1fe44b66c2df30013f2344336a362b964fe25a/tencentcloud/tmt/v20180321/models.py
- **Sign-up**: real-name verification; personal documents must match the account's
  registration region (search snippet of an official doc). UNVERIFIED in detail.
- **Data / moderation**: UNVERIFIED.
- **Fit**: no free text quota any more. Drop.

## Alibaba Cloud Machine Translation

- **Free allowance**: "主账号每月免费额度一百万字符（子账号共享主账号的每月免费额度），超出免费额度后按
  50 元/百万字符计费". https://help.aliyun.com/zh/machine-translation/product-overview/pricing-of-machine-translation-general-purpose-edition
  Resets on the 1st at 00:00, no rollover; "免费调用额度仅适用客户试用场景"; after the free
  quota, usage falls to resource packs, then **automatic pay-as-you-go**; billed hourly,
  service stops immediately on arrears. https://help.aliyun.com/document_detail/457279.html
- **International site**: "Both editions include 1,000,000 characters free per month";
  pay-as-you-go $33 per million.
  https://www.alibabacloud.com/help/en/machine-translation/product-overview/billing-overview
- **Limits**: TranslateGeneral 50 QPS per account (shared with RAM users); under 5,000
  characters per request (search snippet of
  https://help.aliyun.com/zh/machine-translation/developer-reference/limits-for-apis-of-previous-version).
- **Sign-up**: China site: "购买阿里云产品或服务前，必须先完成实名认证。没有实名认证，您将无法购买、续费或使用大部分云服务";
  personal verification via Alipay or face scan. https://help.aliyun.com/document_detail/37184.html
  International site sign-up requirements: UNVERIFIED.
- **Endpoint/auth**: RPC `Action=TranslateGeneral&FormatType=text&Scene=general&SourceLanguage=en&TargetLanguage=zh`,
  AccessKey RPC signature. https://help.aliyun.com/zh/machine-translation/developer-reference/api-reference-machine-translation-universal-version-call-guide
  Region endpoint hostname (e.g. `mt.cn-hangzhou.aliyuncs.com`): UNVERIFIED.
- **Chinese**: `zh`, `zh-tw` (中文繁体), `yue`.
  https://help.aliyun.com/zh/machine-translation/support/supported-languages-and-codes
- **Data / moderation**: UNVERIFIED.
- **Fit**: real recurring 1M/month, but the overage silently bills the reader's account,
  and the China site requires mainland-style real-name verification.

## Volcano Engine (ByteDance) Machine Translation

- **Free allowance**: "文本翻译 日结，每月前2百万字符免费 ... (2，+∞)，人民币：49元 百万字符"; post-paid
  only, daily settlement. https://www.volcengine.com/docs/4640/68515 (updated 2026-02-11)
- **Sign-up**: "请完成 登录 - 实名认证 - 进入控制台 - 机器翻译 - 开通申请，由销售人员进行签约后，在控制台同意相关用户协议后即可开通使用".
  Activation goes through a salesperson. Same URL.
- **Endpoint/auth**: Host `translate.volcengineapi.com`, `Action=TranslateText&Version=2020-06-01`,
  Region `cn-north-1`, Service `translate`, Volcano HMAC signature (AK/SK); `TextList` up
  to 16 items, total under 5,000 characters. https://www.volcengine.com/docs/4640/65067
- **Chinese**: `zh`, `zh-Hant`, `zh-Hant-hk`, `zh-Hant-tw`. https://www.volcengine.com/docs/4640/35107
- **Data / moderation / overseas sign-up**: UNVERIFIED (later pages served a bot
  challenge; not bypassed).
- **Fit**: generous quota and the best Traditional-variant coverage, but a sales-signed
  contract and real-name make it unrealistic for individual readers.

## Baidu Fanyi open platform (fanyi-api.baidu.com)

- **Free allowance** (strings in the platform's own front-end bundle served from
  `fanyi-cdn.cdn.bcebos.com`, the official site's code; the rendered page needs JS):
  - 标准版: 5万字符/月 free, QPS 1, 28 common languages.
  - 高级版 (个人认证后可用): 100万字符/月 free, QPS 10.
  - 尊享版 (企业认证后可用): 200万字符/月 free, QPS 100, 200+ languages.
  - Overage 49 元/百万字符 for all tiers; tier can be switched once per month.
  https://fanyi-api.baidu.com/product/11 ("完成身份认证，最高每月享200万免费字符量");
  bundle saved as raw/baidu/client.chunk.decoded.txt.
- There is a "权益调整公告" (https://fanyi-api.baidu.com/doc/7) that could not be read
  without JS. Recent changes: UNVERIFIED.
- **Endpoint/auth/Chinese codes**: `https://fanyi-api.baidu.com/api/trans/vip/translate`,
  `sign = MD5(appid+q+salt+secret)`, Traditional code `cht`: UNVERIFIED from an official
  page (only third-party sources).
- **Data / moderation / overseas sign-up**: UNVERIFIED.
- **Fit**: the useful tier needs personal identity verification (Chinese ID assumed,
  UNVERIFIED for HK/TW/overseas documents). Low QPS on the open tier.

## Youdao AI (NetEase)

- **Free allowance**: one-time trial money. API doc: "平台向每个账户赠送50元的体验金".
  https://ai.youdao.com/DOCSIRMA/html/trans/api/wbfy/index.html . Price centre:
  10 RMB on sign-up, +40 RMB after real-name verification, +50 RMB after adding a support
  WeChat. https://ai.youdao.com/price-center.s . Text price 48 RMB/M chars for common
  pairs (so 50 RMB is about 1M chars once). After the credit, charges come from the
  account balance. https://ai.youdao.com/DOCSIRMA/html/trans/price/wbfy/index.html
- **Limits**: 5,000 chars per request; 1,000,000 queries/hour; 1,200,000 chars/hour.
  API doc URL above.
- **Endpoint/auth**: `https://openapi.youdao.com/api`, form POST with `appKey`, `salt`,
  `curtime`, `signType=v3`, `sign = sha256(appKey + input + salt + curtime + appSecret)`.
- **Chinese**: `zh-CHS`, `zh-CHT`, `yue`.
- **Sign-up**: phone SMS or NetEase email login (price-centre page). Overseas phone
  support: UNVERIFIED.
- **Data / moderation**: UNVERIFIED.
- **Fit**: one-time credit only; not a lasting free default.

## NiuTrans (小牛翻译)

- **Free allowance**: "注册账号即可获得：每日免费20万字符（100积分）". https://niutrans.com/
  Credits: 1 credit = 2,000 characters; "每日赠送积分仅当日有效，到期后清空，不叠加"; free credits
  are consumed first. New-user extras: 1M free characters to claim, 500 credits for
  completing the profile, 200 via the WeChat official account; 5M chars after enterprise
  verification. (Official site bundle: raw/niutrans/site-app.decoded.txt and
  raw/niutrans/cloud-app.decoded.txt.)
- **Limits**: "支持QPS数量：免费用户为5，付费用户为50"; request length 5,000 chars.
- **Sign-up**: phone, email, or WeChat scan. "注册时手机号填写处没有我所在的国家/地区 ... 表明通讯运营商短信列表暂不支持该地".
  The API key is shown only after a phone number is bound.
- **Endpoint/auth**: host `api.niutrans.com`, `apikey` parameter. Exact path: UNVERIFIED.
- **Chinese**: `zh`, `cht` (中文繁体), `yue`.
- **Data**: "一般情况下翻译内容会在服务器端保留3个月 ... 3个月后数据将被永久清除"; disclosed to
  authorities under the service agreement's data clause.
- **Moderation**: the API error list includes "内容过滤异常" (content filtering error), so a
  content filter exists; what it blocks: UNVERIFIED.
- **Fit**: the only recurring daily free quota here and simple key auth, but 3-month
  server retention, a content filter (likely to hit explicit fiction), and a phone
  requirement. Possible fallback, not a privacy-first default.

## Caiyun Xiaoyi (彩云小译)

- **Free allowance**: "新用户注册会获得 100 万字的免费翻译额度,有效期一个月；如果您使用超过 100 万字，我们会按照 39 元 / 100 万字的费率收费".
  https://docs.caiyunapp.com/lingocloud-api/
- **Endpoint/auth**: `POST https://api.interpreter.caiyunai.com/v1/translator`, header
  `X-Authorization: token <token>`, body `{"source": [...], "trans_type": "en2zh-Hant", ...}`.
  The docs also publish a shared test token; never ship or rely on it.
- **Chinese**: `en2zh` and `en2zh-Hant`.
- **Sign-up / data / moderation / overseas**: UNVERIFIED.
- **Fit**: one-time, expires after a month. Not a lasting default.

## Cross-cutting findings

- **Traditional Chinese output**: all ten support it (Tencent only via the possibly
  retired TextTranslate; Baidu's `cht` unverified from an official page).
- **Sign-up from Taiwan / Hong Kong / overseas**: realistic for Microsoft and Google
  (card required); DeepL unverified. All mainland vendors' China sites require real-name
  verification (confirmed for Alibaba and Volcano, partly for Tencent and Baidu), which
  usually means mainland ID or Alipay; Alibaba and Tencent international sites exist but
  their free MT quotas are 1M/month (Alibaba) and none (Tencent).
- **Mainland China readers**: Google is out. Microsoft global endpoint reachability is
  UNVERIFIED. Chinese vendors work but require real-name and may filter content.
- **Bill shock**: Alibaba and Volcano switch to post-paid automatically after the free
  quota; Baidu bills 49 RMB/M. Tencent's post-paid is off by default. Microsoft F0 and
  NiuTrans free credits do not bill.
- **Explicit fiction**: no vendor here documents blocking of sexual content except the
  NiuTrans "content filtering" error code; mainland vendors' behaviour under PRC rules is
  UNVERIFIED and should be tested by the user with their own key.
