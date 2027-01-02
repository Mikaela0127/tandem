# Privacy

Tandem is a free, open-source, unofficial reader for Archive of Our Own (AO3). It runs
no server and has no accounts of its own. Its developers receive nothing from the app:
there are no analytics, no crash reports, no advertising and no tracking.

This page describes what the app keeps on your device, what it sends, and to whom. It
describes the code in this repository; if the two ever disagree, the code is what
runs, and the page is a bug.

## What stays on your device

| What | Where |
|---|---|
| Your library with the category of each work, reading history and positions, kudos history, statistics, the details of works you open, work update checks, your glossaries, and a few settings: the theme, incognito mode, how works are listed, and the size and the font of the text | A SQLite database in the app's private storage (`library.db`) |
| Chapters you download, and the font file you chose for the text | Files in the app's private storage |
| Translated paragraphs, AO3 tags, titles, summaries, chapter titles and comments, usage records (provider, model, characters and tokens of each request, its time, and the work and chapter it was for) and whole-work translation jobs | A second SQLite database (`translations.db`) |
| Most app and reader settings, the list of your categories, search presets and your last search, word replacer rules, translation settings (the provider, its address, the model, any extra headers and your extra instructions; never the key), the last 500 chapters whose translation you stopped or declined (work, chapter and language), the works whose translation you have turned on, the chapters that wait to be downloaded or could not be (work and chapter, and when and why it failed), the complete works of which a check of your library did not find all chapters (how many there were, and how often and when it looked), the works you translate although their author asks for no translation or no use of AI, and the sentence with such a request that a chapter you opened, downloaded or translated has shown, for up to 300 other works | The app's key-value store (AsyncStorage) |
| AO3 tags a provider declined to translate, with that provider, model and a hash of your instructions, kept 30 days so they are not sent again | The app's key-value store (AsyncStorage); part of a backup |
| The numbers of up to 1,000 works that AO3 shows to logged-in readers only, so that the app asks for them with your session at once, and of up to 1,000 works that are not revealed yet, so that it does not ask for them with your session at every check | The app's key-value store (AsyncStorage); part of a backup |
| Whether your AO3 account hides creators' styles, warnings or additional tags, so that downloads and the library check leave them out too; the check keeps the warnings and tags of your own works, which it knows by your stored user name | The app's key-value store (AsyncStorage); part of a backup |
| That AO3 checks its visitors for bots, with the time until which the app goes by that (a day at most), and the version of AO3's terms of service that was accepted on a page of AO3 in the app | The app's key-value store (AsyncStorage); part of a backup |
| The keys of your translation providers | The iOS Keychain or the Android Keystore, for this device only; on iOS they are not synced through iCloud Keychain. On a Mac, the item "Tandem" in the login keychain: it is not synced either, and macOS gives it to no other app without asking you |
| Your AO3 login: the session, your user name and about when AO3 last showed you a page as logged in, and your password only if you ask the app to remember it (then protected by your device's biometrics or passcode) | The iOS Keychain or the Android Keystore; on a Mac, the same item in the login keychain |
| AO3's session cookies | The system cookie store used by the app's requests |
| Pictures the app has shown, and the AO3 pages you open while AO3 checks its visitors for bots | The app's cache folder. On iOS and on a Mac those pages hold the session cookie too, so the app deletes them when you leave it (on a Mac, when you hide, minimize or quit it), or at the latest when it next starts |

Backups:

- Android: the app opts out of Android's cloud backup.
- iOS: both databases are kept in a folder that is excluded from iCloud backups. Other
  app files, such as downloaded chapters, can be part of your device backup like
  those of any other app.
- Mac: Time Machine backs up the library database (`library.db`) and the app's other
  files, such as downloaded chapters. It leaves out the translations (`translations.db`)
  and the key-value store with most of your settings.
- **Create backup** (More > Data and storage) makes a zip file. On Android it is saved
  in the Download folder; on Android 10 and older you choose the place in the system's
  save dialog, and the app deletes its own temporary copy afterwards. On iOS it is a
  temporary file handed to the share sheet (Save to Files, AirDrop and so on) and
  deleted when the sheet closes. On a Mac you choose the place in a save panel, and the
  app deletes its temporary file afterwards. It holds your library database
  (with your glossaries and the settings in it), your downloaded chapters and what the
  key-value store holds, except the translation settings (provider, address, model, extra
  headers, instructions), the list of chapters whose translation you stopped, the mark of a
  logout that is not finished and the app's translation install marker. It never contains
  provider keys, your AO3 login, any translation or the font file. Importing a backup
  keeps this device's translation settings. What happens to the file after that is up to
  you.

Logs: the app never writes chapter text, translations, keys or pages of AO3 to the
device's system log, and its diagnostic messages leave out addresses, searches, titles
and names. The log stays on the device unless you share it, for example in a bug report
or by connecting the device to a computer for debugging.

## What leaves your device, and where it goes

**AO3.** Browsing, searching, reading, downloading, logging in, kudos, bookmarks,
comments and the library update check (which can also run in the background on
Android) are requests to `archiveofourown.org`, as in a web browser. When you
are logged in they carry your AO3 session. Checks for new chapters, and chapters fetched
to download or translate them, go out without it where they can: with it, AO3 would list
the work in your history there as if you had just opened it. They carry the session only
if AO3 does not show everyone the work, or not all of it, if the author has put a chapter
before the first one or taken one away, if the chapter to download was the only one of a
work that has more by now, to make sure when a work seems to be complete, while AO3 checks
its visitors for bots, and, on iOS and on a Mac, when AO3 leads on to another page, as it
does from a deleted chapter, or does not send the page of a chapter in time (then only the
list of chapters is asked for, which does not count in your history).
With the last chapter of a work the app also asks for the page of its series with your
session: only there does AO3 name the parts that are for logged-in readers. That page does
not count in your history. AO3's own privacy policy applies. Images and other media in a
work, and images in comments and profiles, load from wherever they are hosted.

**The translation provider you choose.** When you translate with an account provider
(for example Cloudflare, Groq, Microsoft, OpenAI, Anthropic, DeepSeek or a custom
address you entered), the app sends, directly from your device to that provider:

- the text being translated: the chapter's paragraphs, including the chapter title and
  the summary and notes shown with it, or, with "Translate tags" on, the AO3 tags on a
  work's details and in search suggestions;
- with "Translate search results" on: the titles (and summaries, if you choose) of the
  works in search results and other lists, and the title, summary and chapter titles of
  a work whose page you open. "Translate this screen" in a work's menu sends the same
  for that work alone;
- a comment, when you tap "Translate this comment" under it: its text, without the
  commenter's name;
- with a chapter's text, a little context: the work's title, rating and relationship tags,
  and up to two paragraphs that come before that text, with their translations;
- the glossary entries that occur in that text, and the extra instructions and extra
  headers you entered for that provider;
- your key for that provider, which is sent only to the address it was saved with.

The provider receives this under its own terms and privacy policy, which differ: some
keep text for a while, and some free plans use it for training. Setup shows the notes
on data use that the project found for many providers; the provider's own policy is
what counts. Your AO3 login and cookies are never sent to a provider, and nothing is
sent anywhere else. Like any internet service, AO3
and the provider see your IP address.

**Redirects.** If a provider, or a custom address you entered, redirects a translation
request to a different address (another scheme, host or port), the app does not follow
it: the request, your key and the text go nowhere else, and the translation fails with
an error. Redirects within the same address are followed.

**On-device translation ("On this phone", "On this Mac").** The text is translated on your
device and is not sent to any provider.

- Android uses Google ML Kit. The language model (about 30 MB) is downloaded from
  Google once. ML Kit also sends Google usage information about the feature, such as
  device and app information and the size of the models; according to Google's
  documentation this does not include the text being translated. Its translations are
  marked "Translated by Google", as Google's terms require.
- iOS and the Mac use Apple's Translation framework. The system manages the language
  downloads, which are shared with other apps, and Apple's privacy policy covers the
  framework. The "High fidelity" option uses Apple Intelligence on devices that have it.

**Shared glossaries.** When you import a glossary from a link, browse the community
glossary index or check an imported glossary for updates, the app downloads it from
`raw.githubusercontent.com` or `cdn.jsdelivr.net`. Nothing is uploaded.

**Links.** Links in a chapter to a work or a person on AO3 open in the app, like any
other page of AO3 that you open there (see AO3 above). Other links you open, such as a
provider's key page or the project's pages, open in the system's in-app browser or in
your default browser, and on a Mac always in the latter, under that site's own policies.

**Notifications** are created on the device; the app uses no push service.

## Translations are never uploaded or shared

Translations stay in `translations.db` on your device. Tandem never uploads, publishes,
syncs or shares them, never puts them in backups, and nothing trains on them. You can
copy one paragraph for your own use with a long press (on a Mac, with the second mouse
button), as with the original text.

## Deleting your data

- **Translations:** More > Translation > Stored translations deletes the translations
  of one work or all of them. Deleting all of them includes AO3 tags, titles, summaries
  and comments, and the list of tags that a provider declined. Usage records are kept
  until the app's data is deleted. The list of chapters whose translation you stopped is
  kept too; a chapter leaves it when you go on translating it. So is what the app
  remembers of authors who ask for no translation or no use of AI, and of your answers.
  The works whose translation is turned on are kept too, until you turn it off.
- **Provider keys:** removing a provider configuration deletes its key.
- **Glossaries:** each glossary's screen has **Delete the glossary**.
- **AO3 login:** logging out (More > Account) deletes the session, the cookies, the
  saved user name and password, and the time stored with them. When the page Account finds
  that AO3 has ended the session, the app itself deletes the session, the cookies and that
  time. It also does so when AO3 answers as it does to somebody who is not logged in, and
  has shown no page as logged in for two weeks. The user name and a remembered
  password then stay until you log in again and log out. The lists of works that
  AO3 shows to logged-in readers only, and of works that are not revealed yet, stay; they
  hold nothing but their numbers, and the next login empties the second one. The note
  whether that account hides creators' styles, warnings or additional tags stays, too.
- **Reading history:** **Clear** on the History page empties that list only. Your reading
  positions and the statistics stay. For works that are in neither your library nor your
  kudos history, **Clear unused cache** (More > Data and storage) then removes those too.
- **Downloads and stored works:** More > Data and storage deletes all downloads and
  clears stored works that are in neither your library nor your reading or kudos history.
  The names of their tags stay in the database, without the works they were on.
- **Everything:** delete the app, or on Android clear its storage in the system's app
  settings. This removes both databases, the settings, the downloads, the font file and
  ML Kit's language models. On a Mac it removes none of this; see below.
  - On iOS, the system can keep Keychain items after an app is deleted. Tandem deletes
    leftover provider keys the first time it starts after a reinstall. To remove a
    saved AO3 login, log out before deleting the app. If AO3 has ended the session, log in
    once more first: the user name and a remembered password are still there.
  - On Android, backups and works you saved as files (EPUB, PDF and so on) are ordinary
    files outside the app; delete them like any other file. On iOS the app keeps no backup
    file of its own: a backup is wherever you saved or sent it from the share sheet.
  - On a Mac, moving the app to the Trash leaves its data. Quit Tandem, then delete the
    folder `~/Library/Containers/io.github.mikaela0127.tandem` in the Finder and, in the
    Keychain Access app, the item "Tandem" in the login keychain, which holds your provider
    keys and AO3 login. Backups are wherever you saved them.
  - Apple's translation languages belong to the system; remove them in the iOS Settings app,
    or on a Mac in System Settings > General > Language & Region > Translation Languages.

## Questions

Open an issue in this project's repository. Tandem's developers cannot see your data,
so they cannot look it up or delete it for you; the steps above are the only copies.
