English | [简体中文](README.zh-Hans.md)

# Tandem

> ⭐ **If you find Tandem useful, please give it a star.** It helps other readers find it.

Tandem is a free, open-source reader for [Archive of Our Own](https://archiveofourown.org)
(AO3) on Android, iOS and the Mac, with bilingual translation into Simplified or Traditional
Chinese. You translate with your own key for a provider you choose, or on the device
itself with no account at all.

> **Unofficial.** Tandem is not affiliated with or endorsed by AO3 or the Organization
> for Transformative Works.

Tandem is a hard fork of [CO3](https://github.com/tbvns/CO3) ("Client of our own") by
tbvns, licensed under GPL-3.0. It is free: no paid tiers and no ads.

## Features

**Reading AO3**, as in CO3:

- Browse and search AO3, with advanced search and saved search presets.
- A library with your own categories, reading history with date filters, and
  statistics on the tags and authors you read.
- Update checks for saved works, with notifications.
- Downloads for offline reading, and backups of your library.
- AO3 login for kudos, bookmarks and Marked for Later.
- Themes that can follow the system's light or dark mode, including true black for AMOLED
  screens, custom fonts and a word replacer.
- Reading tools beside the text: backgrounds, brightness (not on a Mac), font, size, spacing and
  margins; tap the sides to move a screen; on a touchscreen, swipe to change the chapter and size
  the text with two fingers.
- Controls labelled for screen readers.
- A layout of its own on tablets and a Mac: a sidebar, works in columns, chapters and
  comments beside the text, keyboard shortcuts, and windows of any size.

**Bilingual translation:**

- Read with the translation under each paragraph, the translation alone, or the
  original; the reader keeps your place when you switch.
- Providers, free ones first:
  - **On this phone** (or **this Mac**), free and with no account: Apple's translation on
    iOS 18 or later and on the Mac, Google ML Kit on Android.
  - **Free with an account**: Cloudflare Workers AI, Groq, the free tier of Microsoft
    Translator; then Zhipu GLM and NiuTrans, which filter explicit content.
  - **Paid**: OpenAI, Claude, Gemini, DeepL, DeepSeek, Qwen, or any OpenAI-compatible
    service at an address you enter.
  - Setup marks the providers that filter explicit content, and notes what the
    project found about their data use.
- **Glossaries** for a work, a fandom or everything, so names and terms come out the
  same every time. Import community glossaries in the
  [ao3-chinese](https://github.com/V-Lipset/ao3-chinese) format, or add a name from the
  paragraph you are reading.
- **Whole-work translation** while the app is open, with pause and resume.
- **AO3 tag translation** on a work's details, off until you turn it on.
- **Search result translation**: titles, and summaries if you choose, of works in
  search results and other lists, with a provider you pick (free or paid). Off until
  you turn it on. A work's own page, chapter titles included, follows the same setting
  or its menu, and any comment can be translated with a tap.
- **Cost estimates** before a long chapter or a whole work, usage and estimated cost by
  month, the share of a free allowance a job needs, and an optional monthly budget.
- Translations are kept on the device, so a paragraph is paid for once; paragraphs
  translated before a glossary change can be updated.

The interface is in English, French, Simplified Chinese, Traditional Chinese, Japanese
and Korean. Works are translated into Simplified or Traditional Chinese whatever the
interface language.

## On a Mac

The Mac app is the iPad version in a window of its own, with a menu bar, Tandem's menus on the
second mouse button, and the Mac's panels to open and save files. It needs a Mac with Apple
silicon and macOS 26 or later.

Tandem is not in Apple's paid developer program. macOS therefore cannot check who made the app,
and does not open it until you allow it yourself:

1. Download `Tandem-<version>-mac.zip` from the
   [releases](https://github.com/Mikaela0127/tandem/releases), open it, and move Tandem to
   your Applications folder.
2. Open Tandem. macOS says that Apple could not verify it. Click **Done**.
3. In **System Settings > Privacy & Security**, scroll down to the line about Tandem and
   click **Open Anyway**. The button is there for about an hour after step 2. Confirm, and
   enter your Mac's password.

Allow only a file that you downloaded from this project's releases. Apple describes these
steps in [Safely open apps on your Mac](https://support.apple.com/en-us/102445).

- **Updating:** quit Tandem, replace it in the Applications folder and allow the new version in
  the same way. Your library and settings stay. If you saved a provider key or an AO3 login,
  macOS asks once whether the new version may use what is stored in "Tandem" in your keychain.
  Enter your Mac's password and click **Allow**. If you click **Deny**, Tandem still opens, but
  it cannot use what is stored there until you allow it. It asks again the next time you start it,
  or when you save or delete a key or a login.
- **Backups:** Time Machine keeps your library, but not the translations or most of your
  settings. You can also make a backup in Tandem: More > Data and storage.
- **New chapters:** Tandem looks for them when you press the button on the Update page. On a Mac
  it does not look by itself yet.

## Privacy

Tandem runs no server and collects nothing: no analytics, no crash reports, no tracking.
Provider keys stay in the iOS Keychain, the Mac's login keychain or the Android
Keystore, and are sent only to the provider they belong to. The text you translate goes
from your device straight to the provider you chose, under that provider's terms; a
provider's redirect to another address is not followed. On-device translation sends no
text, though Google's ML Kit on Android reports usage information (not the text) to
Google. See [PRIVACY.md](PRIVACY.md) for what is stored, what is sent and how to delete
it.

## Translation and AI

Many AO3 writers do not want their work put through AI, and some do not want it
translated at all. Tandem is a personal reading aid:

- Translations stay on your device. Tandem never publishes, uploads, syncs or shares
  translated text, and it does not export translated chapters.
- Setup recommends free options that do not train on the text, and its notes say
  where a provider or plan does.
- Respect what authors ask. If an author asks readers not to translate their work, or
  not to use AI with it, do not translate it. Do not repost translations.

## Building from source

You need Node.js 22 (22.13 or later) or 24 (24.3 or later), as React Native 0.85 and
the tests require (the tests use Node's built-in SQLite), and the React Native
toolchain: the Android SDK and a JDK for Android, and a Mac with Xcode and CocoaPods for
iOS and the Mac app. The app supports Android 7.0 and iOS 15.1 or later, and macOS 26 or
later on Apple silicon.

```sh
npm install

# Android: start an emulator or connect a device, then
npx react-native run-android

# iOS: install the pods, then build the CO3 workspace (scheme CO3) in Xcode, or
cd ios && bundle install && bundle exec pod install && cd ..
xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug \
  -sdk iphonesimulator build

# Mac: install the pods as for iOS, then build the app and its zip file
scripts/build-mac-app.sh

# Unit tests
npx jest
```

The app id is `io.github.mikaela0127.tandem` on every platform. Some internal names still
come from CO3: the Xcode workspace and scheme are `CO3`. On-device translation on
iOS needs a real device with iOS 18 or later; the Simulator cannot run it.

## Licence

Tandem is free software under the GNU General Public License, version 3 or (at your
option) any later version. See [LICENSE](LICENSE).

Copyright (C) 2026 Tbvns (CO3)<br>
Copyright (C) 2026 the Tandem contributors (changes since the fork from CO3 V0.1.0-RC1,
December 2026)

This program is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. See the GNU General Public License for more details.

The name "CO3" ("Client Of Our Own") and the CO3 logo are copyright © Tbvns and are not
covered by the GPL. Tandem does not use that name or logo; a few internal identifiers
still say CO3 (see "Building from source").

## Credits

- [CO3](https://github.com/tbvns/CO3) by tbvns and its contributors: the AO3 reader
  Tandem is built on.
- [ao3-chinese](https://github.com/V-Lipset/ao3-chinese) (GPL-3.0): the glossary text
  format, the community glossary index Tandem can import from, and the order in which
  glossaries apply. Tandem's parser was written from the documented format. Each
  imported glossary keeps its maintainer's credit.
- [kiss-translator](https://github.com/fishjar/kiss-translator) and
  [Read Frog](https://github.com/mengxi-ream/read-frog) (both GPL-3.0): the bilingual
  page layout follows these browser translators, and the prompt's terminology rules
  draw on Read Frog's. Immersive Translate's AO3 prompt was a source of ideas only;
  nothing was copied from it.
- [OpenCC](https://github.com/BYVoid/OpenCC), through
  [opencc-js](https://github.com/nk2028/opencc-js) (MIT and Apache-2.0): Traditional
  Chinese conversion.
- Google ML Kit (Android) and Apple's Translation framework (iOS and macOS): on-device
  translation.
- [Twemoji](https://github.com/twitter/twemoji) by Twitter, Inc. and other contributors
  (CC-BY 4.0): the flag images.
- The npm packages in `package.json`, each under its own licence.
