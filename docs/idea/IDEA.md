---
slug: ao3-reader
status: exploring        # exploring | validating | graduated | shelved | killed
created: 2026-12-19
updated: 2026-12-19
graduated_to:            # path of the new project, once graduated
---

# AO3 reader

**One-liner**: A free, open-source AO3 reader for iOS and Android with built-in
bilingual AI translation, using the reader's own key for any mainstream AI provider.

## Problem

AO3 has no official app; the OTW points users to the mobile website. Reading long works
on a phone in a browser means no offline library, weak progress tracking, and (for a
Chinese reader of English works) no built-in translation.

The gap the user picked (2026-12-19): translation inside a native reader app. On
desktop, the ao3-chinese userscript and Immersive Translate already translate AO3 pages
in a browser; no reader app found does it.

## Target user

Chinese-speaking readers of English AO3 works, on iPhone and Android, starting with the
user. Goal set by the user: an open-source project that attracts GitHub stars. A paid
product is ruled out: the OTW allows unofficial apps only if they are free (see below).

## Why now

The user asked; nothing external changed. Unofficial readers have multiplied on iOS in
2024–2026, so the field is crowded rather than empty.

## Existing alternatives

| Alternative | What it does | Why it might not be enough | Source (checked 2026-12-19) |
|---|---|---|---|
| FFS: Unofficial AO3 Reader (iOS/iPadOS, Valeriya Pekar) | Free (optional Patreon); offline downloads; TTS with 8 voices; on-device recommendations; reading logs, highlights; kudos, comments, bookmarks on AO3 | iOS 18+; 23 ratings, 3.8; no translation listed | [App Store](https://apps.apple.com/app/id1600468025) |
| ArchFic: AO3 Unofficial Reader (iOS) | Free, no ads, no purchases; reader with font, size, themes, margins; syncs bookmarks and subscriptions with the AO3 account | No offline or translation details seen | [App Store](https://apps.apple.com/app/id6762523526) |
| Fanficly (iPhone, iPad, Mac) | Free; offline reading; iCloud sync | Details not read | [App Store](https://apps.apple.com/app/id6775897153) |
| Fictivity: AO3 Unofficial (iOS) | Offline TTS, filters, subscription updates; UI in English, Simplified Chinese, Spanish | In-app purchases | [App Store](https://apps.apple.com/app/id6752843735) |
| FanFiction Reader AO3++, Fanfict Reader, InstaFiction (iOS) | Readers with recommendations, TTS, offline, AI chat (AO3++) | Paid tiers: AO3++ $4.99/month or $44.99/year; InstaFiction requires a subscription. Charging conflicts with the OTW's rules | [AO3++](https://apps.apple.com/app/id6479576634), [Fanfict Reader](https://apps.apple.com/app/id6667102594), [InstaFiction](https://apps.apple.com/us/app/-/id6761936650) |
| CO3 (Android, iOS) | Open source (GPL-3.0+), React Native 0.85: library with favourites and categories, reading history with filters, auto-update alerts, statistics, offline downloads, AMOLED theme; no ads or subscriptions | No translation or TTS. Release candidate V0.1.0-RC1 on IzzyOnDroid (2026-09-17); iOS only as unsigned CI builds, untested (the team owns no Apple device). 107 stars, created 2025-07-03, pushed 2026-12-17. Name and logo are not under the GPL. CONTRIBUTING.md bans agentic PRs, naming Claude Code | [IzzyOnDroid](https://apt.izzysoft.de/fdroid/index/apk/com.co3?repo=main), [GitHub](https://github.com/tbvns/CO3) |
| Archive Reader (Android, TheCarpetMerchant) | Unofficial app to browse AO3 more comfortably on mobile; APK from GitHub releases | 86 stars; v1.7.2; release dates not seen | [GitHub](https://github.com/TheCarpetMerchant/archive_reader/) |
| Archive Track Reader (Android, Windows) | Unofficial reader that remembers the exact reading position in each work | Listings only partly readable | [Apptopia](https://apptopia.com/google-play/app/net.wenchy.ao3track.reader/about), [Microsoft Store](https://apps.microsoft.com/detail/9pcd8qr6nrnd?hl=en-US) |
| Immersive Translate (沉浸式翻译), browser extension | Bilingual or translation-only view of AO3 pages, with an AO3 adapter that hides menus, tags and comments; engines include DeepL, OpenAI, DeepSeek | Vendor's own pages only; a browser, not an app library | [AO3 page](https://immersivetranslate.com/zh-Hans/webpage/ao3-website-translator/), [guide](https://immersivetranslate.com/blog/ao3-translation-guide/) |
| ao3-chinese (V-Lipset), userscript | AO3 UI in Chinese plus live content translation with 12 services and a custom one (Google, Microsoft, Anthropic, Cerebras, DeepSeek, Google AI, Groq, ModelScope, OpenAI, SiliconFlow, Together, Zhipu); local and shared online glossaries; work blocking; ebook export | Browser userscript, desktop install documented; not a reader app. GPL-3.0, 445 stars, created 2025-06-26, pushed 2026-12-19. The closest in purpose, and a source of glossaries | [GitHub](https://github.com/V-Lipset/ao3-chinese), [services](https://v-lipset.github.io/docs/support/service) |
| AO3 itself | Mobile website; each work can be downloaded as EPUB, MOBI, PDF, HTML or AZW3 for any ebook reader | No library, sync or translation across works | AO3 work pages (not re-checked) |

**OTW rules for unofficial apps**: in a December 2023 admin post the OTW says it has no
official app and allows unofficial ones only if they are clearly labelled unofficial,
use no OTW logos, and are free; making users pay violates the Terms of Service. A 2020
post warns that giving an app your AO3 login is at your own risk. Sources:
[admin post 27835](https://secure.archiveofourown.org/admin_posts/27835) (from a search
summary; the page itself timed out), [admin post 3390](https://secure.archiveofourown.org/admin_posts/3390).

**Reading of the market**: ready-made readers exist and several are free; translation
inside a reader app is the open gap. Star benchmarks from the GitHub API (2026-12-19):
AO3 reader apps stay small (CO3 107 since 2025-07, Archive Reader 86); AO3 tools for
Chinese readers do better (ao3-chinese 445 in six months; ao3downloader 505); general
bilingual translators are large (kiss-translator 13.8k, Read Frog 10.7k). Sources:
[CO3](https://github.com/tbvns/CO3), [ao3-chinese](https://github.com/V-Lipset/ao3-chinese),
[ao3downloader](https://github.com/nianeyna/ao3downloader),
[kiss-translator](https://github.com/fishjar/kiss-translator),
[Read Frog](https://github.com/mengxi-ream/read-frog).

## Fork or new (recommendation, awaiting the user)

| Option | For | Against |
|---|---|---|
| A. GitHub fork of CO3 | Working React Native app for Android and iOS; library, history, downloads, update alerts | Labelled "forked from"; [forks are not shown in GitHub search by default](https://docs.github.com/en/search-github/searching-on-github/searching-in-forks), so attention and stars go to upstream. The name and logo must change anyway. Upstream bans agentic PRs, so the work cannot flow back |
| B. New repo from scratch | Own identity, full control, no inherited code | Months rebuilding AO3 parsing, library and offline downloads |
| C. New repo seeded from CO3's code (cloned and pushed as a new repository, renamed, GPL-3.0 kept, CO3 credited) | Working app from day one plus its own name and search visibility; the GPL permits it | Upstream fixes merged by hand; inherits CO3's code quality; iOS untested by its authors; stays GPL-3.0 |

**Recommended: C.** Stars follow discoverability and a clear pitch ("AO3 bilingual
reader"), which a standalone repo gets and a fork does not, while seeding from CO3 skips
most of the reader work. Gate before committing to it: CO3 builds and runs on this Mac
for both platforms and its code is workable; if not, fall back to B.

## Translation providers ("all mainstream AI")

Three adapters cover the field:

1. **OpenAI-compatible chat completions**: OpenAI, DeepSeek, Qwen (Alibaba Model
   Studio), Kimi (Moonshot), GLM (Zhipu), Doubao (Volcano Ark), MiniMax, xAI, Mistral,
   Groq, Together, SiliconFlow, OpenRouter, ModelScope, Cerebras, Gemini through its
   OpenAI-compatible endpoint, and local Ollama or LM Studio; plus "custom" (base URL,
   model, key).
2. **Anthropic Messages API** for Claude, native.
3. **Machine translation without an LLM**: DeepL, Google Translate, Microsoft Translator.

Presets ship as one JSON file (name, base URL, default models, price per million
tokens), so adding a provider is a one-file PR. Each endpoint is checked against its
vendor's docs when implemented; the list above is from general knowledge, not
re-checked. Keys stay on the device (iOS Keychain, Android Keystore); the project runs
no server.

## First release features

- Reader inherited from CO3: search, library, history, offline downloads.
- Bilingual view: original and translation paragraph by paragraph, or translation only;
  retranslate one paragraph.
- Translations cached per chapter on the device; whole-work translation in the
  background, with a cost estimate first.
- Glossary per fandom and per work (names, ships, terms) fed into the prompt; import
  ao3-chinese's shared glossaries if the format allows (both GPL-3.0).
- AO3 tags translated; UI in Simplified Chinese, Traditional Chinese and English.
- Later: a character list built by the model (the audiobook "discover" method), and
  read-aloud.

## Plan

0. Graduate to its own project; pick a name (CO3's cannot be reused). Clone CO3, build
   Android and iOS on this Mac, read the code. Gate: both run.
1. Provider layer, key settings, translate one chapter, bilingual view, cache.
2. Glossary, whole-work translation, cost estimate, tag translation.
3. Release: Android APK signed with the shared release key (IzzyOnDroid later); iOS via
   TestFlight or the App Store if the user has a developer account, else unsigned IPA
   builds like CO3; Chinese and English README with a GIF; posts in Chinese fan
   communities.

The repo is public, so every push gets the disclosure check and a Gemini review per
`~/.claude/CLAUDE.md`; key storage counts as high-risk (secrets).

## Edge

The user has shipped an Expo / React Native app for iOS and Android
(`~/Documents/Claude/offline-flight-companion`, Expo 58, RN 0.88), already holds the
Android release key, and has working DeepSeek prompts and cost estimates from the
audiobook attribution tests.

## Smallest test

The user decided to build on 2026-12-19, so the one-week trial of existing readers is
dropped (its question, "what is missing", is answered: translation).

- **Gate 0**: CO3 builds and runs on Android and iOS on this Mac, and its code is
  workable. Fail: switch to option B, or reconsider.
- **Pass**: at least 100 GitHub stars within 60 days of the first public release
  (CO3 has 107 after 17 months).
- **Shelve as a public project if**: under 30 stars after 60 days. It stays as a
  personal app if the user still reads with it.

## Open questions & risks

- Project name.
- iOS distribution: does the user have an Apple Developer account (TestFlight, App
  Store), or unsigned IPA builds only?
- Confirm option C.
- AO3 fan culture is widely hostile to AI, so an "AI translation" app may draw
  criticism from authors. Mitigation: translations stay on the device and are never
  published or shared; nothing trains on or rewrites works; works restricted to
  logged-in users open only with the reader's own login. (Not sourced: the Fanlore page
  refused the fetch.)
- AO3 rate limits and bot protection; parsing breaks when the site changes (inherited
  from CO3).
- Logging in through a third-party app is at the user's own risk (OTW 2020 post);
  credentials stay on the device.
- Mainland China: reaching AO3 needs the reader's own network setup; the app ships no
  mirrors or proxies.
- Whole-work translation spends the reader's money through their key; show the
  estimate first.

## Log

- 2026-12-19 — created from chat: is there an existing AO3 reader, and if not, build
  one. Answer: several exist (iOS mostly; Android open-source ones are young); build
  only for a named gap.
- 2026-12-19 — user: build for iOS and Android, translation as the feature, aim for
  GitHub stars, support all mainstream AI providers; fork or new left to the
  recommendation. Recommended C (new repo seeded from CO3). Awaiting name, iOS account
  and the go-ahead to graduate.
