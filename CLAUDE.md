# AO3 bilingual reader

A free, open-source AO3 reader for iOS and Android with built-in bilingual AI
translation, using the reader's own key for any mainstream AI provider. It started on
2026-12-19 as a hard fork of [CO3](https://github.com/tbvns/CO3) (React Native,
GPL-3.0) at its release V0.1.0-RC1. The reasoning, competitor scan and plan are in
`docs/idea/IDEA.md` and `docs/idea/plan.html`; it graduated from the idea incubator at
`~/Documents/Claude/startup/ideas/ao3-reader/`.

The public name is not chosen yet. Until it is, the project is called "AO3 reader" in
docs, and the repository has no remote of its own.

## Rules

- **License and credit.** The code stays GPL-3.0. Keep CO3's copyright notices and
  credit CO3 in the README. CO3's name and logo are not under the GPL (see the upstream
  README, "Logo and name usage"): replace both before any public release.
- **Upstream.** The `upstream` remote is CO3, with push disabled. Never push to it and
  never open PRs or issues there: CO3's `CONTRIBUTING.md` bans agentic PRs and
  AI-generated issues. Upstream fixes are merged in by hand.
- **AO3 / OTW rules for unofficial apps.** Label the app as unofficial, use no AO3 or
  OTW logos, and keep it free: no paid tiers, no ads.
- **API keys.** Readers bring their own keys. Store them only in the iOS Keychain or
  Android Keystore (`react-native-keychain` is already a dependency); never log them,
  never send them anywhere but the provider the reader chose. The project runs no
  server. Agents never read or handle real keys; testing with a real key is done by
  the user.
- **Translations stay on the device.** Never publish, share or upload translated text;
  nothing trains on works. AO3's fan community is widely hostile to AI, and this is the
  stated position.
- **Storage.** The working copy lives outside iCloud, so `node_modules`, `ios/Pods` and
  build output use their plain names. Where it lives on this machine is in the
  gitignored `CLAUDE.local.md` (paths stay out of the public repository).
- **Signing and publishing.** Android release APKs follow "Android APK Signing" in
  `~/.claude/CLAUDE.md`. Every push to a public remote gets the disclosure check and
  the Gemini review from `~/.claude/CLAUDE.md`; changes to key storage are high-risk.
- **Language.** Everything written to files is English. The app UI ships Simplified
  Chinese, Traditional Chinese and English.

## State

`STATE.md` holds where the work stands and the next step.
