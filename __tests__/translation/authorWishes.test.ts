// Which sentences of an author are taken for "please do not translate this" or "do not use AI with this".
// Precision comes first: a question for a work whose author asks for nothing is worse than a missed one.
import { authorWish } from '../../main/translation/authorWishes';
import { toTraditional } from '../../main/translation/opencc';
import { escapeText, sanitizeStoredHtml } from '../../main/web/worksScreen/serializeHtml';

const ASKS: Record<string, string[]> = {
  'English, translation': [
    'Please do not translate this work without my permission.',
    'Do not repost or translate.',
    'DO NOT REPOST, TRANSLATE, OR COPY MY WORKS',
    "Please don't repost/translate my fics anywhere.",
    'Do not copy, translate, or feed my work to AI.',
    'Please do not copy, repost or translate my work to any other site.',
    'Please do not repost my work on any other site or translate it without asking me first.',
    'No translations, please!',
    'No translations allowed',
    'No translation or reposting without permission.',
    'No reposts or translations without permission.',
    'No reposts. No translations. No podfics.',
    'No copying, no translating, no reposting.',
    'Translations are not allowed.',
    'Translations not permitted, sorry!',
    'Reposting and translating my stories is strictly prohibited.',
    'The translation of my works is not allowed.',
    'I do not give permission for my works to be translated or reposted.',
    'You do not have my permission to translate or repost this story.',
    'You may not translate, repost or redistribute this work.',
    'I do not consent to my fanfiction being copied, translated or used in AI.',
    "I don't allow translations of my fics, sorry.",
    'I do not authorize any translations of this story.',
    "I don't want my fics translated.",
    'I do not want my works to be reposted, copied, or translated.',
    "I don't want anyone to translate my stories.",
    "I don't want any translations of my fics.",
    'You are not allowed to translate my works.',
    'Translations, reposts, and podfics are not allowed.',
    'Translation or reposting of this work is strictly prohibited.',
    'Translation into other languages is not allowed.',
    "Translations of my works aren't allowed.",
    'I love your comments, but please do not translate my works.',
    'Absolutely no reposts or translations.',
    'Please do not translate my works, I do not like it.',
    'Permission is not granted to translate or repost this work.',
    "I'd rather you didn't translate my fics.",
    'I would prefer that you not translate my fics.',
    'Under no circumstances may this work be translated or reposted.',
    'Translating my work, reposting it, or feeding it to AI is not allowed.',
    'This work may not be reposted, translated or uploaded elsewhere.',
    'My fics are not to be translated or reposted on any other site.',
    'Not to be reposted or translated.',
    'Don’t translate my work, please.',
    'I ask that you do not translate my work.',
    'Please refrain from translating or reposting my work.',
    'Never repost or translate my fics without asking me first.',
    'Do not translate my fics into other languages.',
    '❌ Do not repost ❌ Do not translate',
    'Comments are love! Please do not translate.',
    'Written for a friend (please do not translate).',
    'Please do not put my fics through Google Translate.',
    'No machine translations of my fics, please.',
    "Please don't use google translate on my fics.",
    'Do not run any of my works through a translator.',
    "Don't put it through Google Translate, please.",
    "Please don't feed this fic to DeepL.",
    'Please, do not translate or repost!',
    "Please, don't translate.",
    'My works are not allowed to be translated or reposted.',
    'My fics should not be translated.',
    'My works may not be translated in any language.',
    'This work may not be translated in a different language.',
    'Do Not Translate',
    'please dont translate or repost',
    'I forbid any translation of my works.',
    'No unauthorised translations.',
    'Please, no translations or reposts without my permission!',
    'Do not under any circumstances translate this work.',
    'Do not translate unless you have my permission.',
    'Do not translate to other languages without my permission.',
    "Translations of this work are prohibited without the author's permission.",
    'Author Does Not Give Permission To Translate',
    'Written for the Winter Fest, please do not repost or translate.',
    "Do not repost my fics on other platforms, and don't translate them.",
    'Please no translations, thanks!',
    'Please no translations, thank you.',
    'Please, no translations, I want to keep my works here.',
    'Please no translations, reposts or podfics.',
    'Please, no translating my fics.',
    'Please no translations :)',
    'My works may not be publicly translated or shared.',
    'This work may not be partially or fully translated.',
    'Do not translate even with credit.',
    'Do not repost or translate my work even with credit.',
    "Please don't repost or translate my work with or without credit.",
    'Do not translate with or without credit.',
    'Do not translate even if you credit me.',
    'You cannot repost or translate my work.',
    "You can't translate my fics without my permission.",
    'You cannot translate or repost this.',
    'You cannot upload my works to other sites or translate them.',
    'You cannot translate without permission.',
    'My works cannot be translated.',
    'This work cannot be translated, reposted or copied.',
    "This fic can't be translated without permission.",
    'No part of this work may be reproduced, translated or distributed without permission.',
    'None of my works may be translated.',
    'No translations, thank you.',
    'No translations of any kind.',
    'No translations w/o permission.',
  ],
  'English, AI': [
    'Do not feed this to AI.',
    "Please don't put my fics into ChatGPT or any other AI.",
    "please don't feed my writing to any ai",
    'I do not consent to this work being used to train AI.',
    'I do not give permission for my fics to be reposted elsewhere or fed to AI.',
    'I do not condone or consent to my writing being used to train AI.',
    'The author does not consent to the use of this work for AI training.',
    'Do not use my work to train AI.',
    'Do not reupload or use my writing for AI purposes.',
    'Do not upload, scrape or input any of my works into an LLM.',
    'No AI training or scraping.',
    'NO AI TRAINING',
    'No feeding my fics to AI.',
    'Not for AI training.',
    'This work may not be used to train generative AI.',
    'My works may not be used with generative AI in any way.',
    'No part of this work may be used to train artificial intelligence.',
    'Do not use AI to translate, summarize or continue my fics.',
    'Please do not use A.I. on my stories.',
    'Use of this story for AI training is strictly prohibited.',
    'Feeding my fics into AI is not allowed.',
    'I explicitly forbid anyone from feeding my fics to A.I. for any reason.',
    'Keep my fics out of your AI.',
    'Keep AI away from my work.',
    'I do not want my work to be used for machine learning.',
    'do not feed to ai',
    'This fic is not to be entered into any generative AI (e.g. ChatGPT, Character.AI).',
    'Translations are welcome, but do not feed this work to AI.',
    'Written for the Winter Exchange! Do not put this into an AI, please.',
    'Do Not Feed To AI',
    'Do not use for AI training',
    'Author Does Not Consent To AI',
    'Author Does Not Give Permission For AI Use',
    'I do not consent to AI scraping.',
    'I do not give permission for AI to scrape, learn from, or use my fics.',
    'Do not feed this work, or any of my works, into any form of generative AI, thank you.',
    "I don't use generative AI in my writing and I don't want my writing used in generative AI.",
    'This story cannot be used to train AI.',
    'AI Scraping Not Allowed',
    'Stop feeding my fics to AI.',
    'AI training, scraping, or any other AI use of my works is prohibited.',
    'Feeding my works to AI, reposting, or translating is not allowed.',
    'AI may not be trained on this work.',
    'I do not give AI permission to scrape my work.',
    'I forbid AI from using my works.',
    'Please stop using AI on my stories.',
    'Under no circumstances do I consent to my work being used by AI.',
    'The use of AI on my works is not allowed.',
    'AI is not allowed to train on my fics.',
    'AI is not welcome on my works.',
    'Do not feed my works to DeepSeek.',
    "Please don't put my fics into NotebookLM.",
    'Do not feed my work to chatbots.',
    'Please do not feed my works to AIs.',
    'You may not feed this work to AI.',
    'You may not copy, repost or feed my work to AI.',
    'You do not have my permission to use my work to train AI.',
    'You are not allowed to put my fics into any AI.',
    'You may not use AI on my works.',
    'My fics are not allowed to be fed to AI.',
    'I do not allow the use of AI on my fics.',
    'I do not allow anyone to use AI on my works.',
    "I don't allow AI to be trained on my works.",
    'Absolutely no AI training or scraping.',
    'AI is not to be used on my works.',
    'Author does not give permission for this to be fed into AI.',
    "Please don't put this in c.ai.",
    'Do not post, translate or remix my works with AI.',
    'Do not use Ai on my works.',
    'Do not put my works into Ai.',
    'Author Does Not Consent To Ai',
    'Keep your Ai away from my works.',
    'Do not give my works to Ai.',
    'I do not give permission for my work to be used by Ai.',
    'Please do not put this fic into Ai.',
    'I do not consent to AI to be used on my works.',
    'You cannot feed my works to AI.',
    "You can't use AI on my fics.",
  ],
  Chinese: [
    '请勿翻译。',
    '禁止转载、翻译、二改。',
    '禁止转载/翻译',
    '未经允许请勿转载或翻译。',
    '謝絕翻譯與轉載。',
    '請勿轉載、翻譯或二次修改本文！',
    '不授权翻译。',
    '本文不接受任何形式的翻译和转载。',
    '请不要翻译我的文章。',
    '禁转禁译',
    '禁二改、禁翻译、禁喂AI',
    '禁止机翻',
    '未经授权，不得翻译成其他语言。',
    '转载、翻译一律禁止。',
    '翻譯請勿！',
    '禁止二传二改，禁止投喂AI。',
    '请勿将本文投喂给AI。',
    '請勿餵AI',
    '勿喂AI',
    '请勿投喂deepseek',
    '不要把我的文喂给ＡＩ',
    '严禁将本人作品用于AI训练。',
    '未经作者书面许可，禁止将本作品用于 AI 模型训练。',
    '本作品内容禁用于AI训练',
    '禁止AI学习',
    '禁止使用AI续写、改写本文。',
    '拒绝投喂AI',
    '不允许任何人用AI翻译、续写我的文',
    '禁止任何形式的转载、搬运、AI训练',
    '本文禁止轉載，禁止AI',
    '勿转载，勿翻译',
    '暂不开放翻译授权',
    '不接受转载、翻译授权。',
    '謝絕翻譯授權',
    '翻译/转载禁止',
    '请不要拿我的文去喂AI',
    '請勿將作品提供給AI學習',
    '本文拒绝翻译。',
    '请不要翻译这篇文。',
    '请勿翻译我写的任何内容。',
    '不要翻译我的fic',
    '禁止利用AI对本文进行二创',
    '任何人不得将本文用于AI训练',
    '不希望我的文被翻译',
    '未经允许不可转载、翻译',
    '翻译不可，转载不可',
    '禁止未经授权翻译。',
    '嚴禁未經授權翻譯與轉載',
    '禁止无授权转载、翻译',
    '禁止任何未经授权翻译',
    '請勿未獲作者授權翻譯',
    '禁止未经许可翻译',
    '请勿将本文翻译转载',
    '请勿把作品翻译成其他语言',
    '請勿抄襲、借鑑、翻譯、轉載',
    '不要把我的小説翻譯成其他語言',
    '请勿投喂Ai',
  ],
  Japanese: [
    '無断転載・無断翻訳禁止',
    '翻訳・転載はご遠慮ください。',
    '無断での翻訳を禁じます。',
    '翻訳しないでください。',
    '転載、翻訳はお断りしております。',
    '無断転載・複製・翻訳を固く禁じます。',
    'AI学習禁止',
    '生成AIへの入力・学習を禁止します。',
    'この作品をAIに学習させないでください。',
    'ＡＩ学習への利用はお断りします。',
    '無断転載・AI学習はご遠慮ください',
    'AIによる要約・翻訳・学習を禁じます。',
    '許可のない翻訳はご遠慮ください',
    '生成AIに読み込ませないでください',
    '翻訳、転載は許可していません',
    'この作品の翻訳を禁止します。',
    '翻訳をお断りしています。',
    '翻訳は禁止しています。',
    'この作品の翻訳は禁じられています。',
    '転載・翻訳・自作発言禁止',
    'Ai学習禁止',
  ],
  Korean: [
    '무단 번역 및 재배포 금지',
    '번역하지 말아 주세요.',
    '무단 전재, 번역을 금합니다.',
    '번역을 허용하지 않습니다.',
    '번역을 거부합니다.',
    '번역은 불가합니다.',
    'AI 학습 금지',
    '생성형 AI 학습 이용을 금지합니다.',
    '이 글을 AI에 학습시키지 마세요.',
    'AI에 입력하지 마세요.',
    '챗봇에 입력하지 마세요.',
    '기계학습 데이터로 사용하지 마세요.',
    '무단으로 번역하거나 재배포하지 마세요',
    'AI 학습에 사용하지 마세요',
    '번역, 재배포 금지',
    '이 글의 번역을 금지합니다.',
    '번역 및 재업로드를 금지합니다',
    'AI 학습용으로 사용하지 말아 주세요',
    'AI에게 제 글을 학습시키지 마세요',
    'Ai 학습 금지',
  ],
  French: [
    'Merci de ne pas traduire cette histoire.',
    'Ne pas reposter ni traduire sans mon autorisation.',
    'Traduction interdite.',
    'Toute reproduction ou traduction est strictement interdite.',
    'Je n’autorise pas la traduction de mes histoires.',
    'Pas de traduction sans mon accord.',
    'Ne traduisez pas mes textes, merci.',
    'Merci de ne pas utiliser mes textes pour entraîner une IA.',
    'Je refuse que mes textes soient utilisés pour entraîner des IA.',
    'Ne pas donner mes textes à une intelligence artificielle.',
    "Je ne donne pas l'autorisation de traduire mes histoires.",
    'Il est interdit de traduire ou de reposter cette histoire.',
    'La traduction de mes histoires est interdite.',
    'Traduction, reproduction et publication interdites.',
    'Je n’autorise pas les IA à utiliser mes textes.',
    'Merci de ne pas nourrir une IA avec mes textes.',
    'Ne donnez pas mes histoires à une IA.',
    'L’auteur n’autorise pas la traduction.',
    'Je n’autorise pas les traductions de mes fics.',
  ],
  Spanish: [
    'Por favor, no traducir ni resubir.',
    'No se permiten traducciones.',
    'Prohibida la traducción o adaptación de esta historia.',
    'Traducción prohibida.',
    'No autorizo traducciones de mis obras.',
    'No traduzcan mis historias sin permiso.',
    'No copiar, no adaptar, no traducir.',
    'No usar mis textos para entrenar IA.',
    'No usar mis textos para entrenar IAs.',
    'Prohibido usar esta obra para entrenar inteligencia artificial.',
    'No autorizo que mis fics se usen con IA.',
    'No está permitida la traducción de esta obra.',
    'Traducciones y adaptaciones prohibidas.',
    'No permito que la IA use mis textos.',
    'Por favor, no alimentar a la IA con mis textos.',
    'No permito que hagan traducciones de mis historias.',
  ],
  Russian: [
    'Пожалуйста, не переводите мои работы.',
    'Перевод запрещён.',
    'Копирование и перевод без разрешения автора запрещены.',
    'Запрещаю переводить и перезаливать.',
    'Перевод на другие языки запрещен.',
    'Просьба не переводить и не выкладывать на других сайтах.',
    'Не использовать для обучения нейросетей.',
    'Запрещаю использовать мои тексты для обучения ИИ.',
    'Не скармливайте мои работы нейросетям.',
    'Не загружайте мои тексты в нейросети.',
    'Не скармливайте мои тексты чатгпт.',
    'Запрещаю любой перевод моих работ.',
    'Перевод и публикация на других сайтах запрещены.',
    'Копировать, переводить, публиковать запрещено.',
    'Запрещаю обучать ИИ на моих текстах.',
    'Я против использования моих работ для обучения нейросетей.',
    'Перевод моих работ запрещён.',
    'Не использовать мои тексты для обучения Ai.',
  ],
  German: [
    'Bitte nicht übersetzen.',
    'Übersetzungen sind nicht erlaubt.',
    'Keine Übersetzungen ohne meine Erlaubnis.',
    'Bitte nicht kopieren, übersetzen oder woanders hochladen.',
    'Das Übersetzen meiner Geschichten ist verboten.',
    'Ich möchte nicht, dass meine Geschichten übersetzt werden.',
    'Die Autorin möchte nicht, dass ihre Texte übersetzt werden.',
    'Meine Geschichten dürfen nicht zum Training von KI verwendet werden.',
    'Nicht für KI-Training verwenden.',
    'Bitte nicht in eine KI eingeben.',
    'Meine Texte dürfen nicht übersetzt werden.',
    'KI-Training untersagt.',
    'Ich erlaube keine Übersetzungen.',
    'Übersetzung oder Weiterverbreitung nicht gestattet.',
    'Ich erlaube keine Nutzung meiner Texte für KI.',
    'Ich erlaube nicht, dass KI mit meinen Texten trainiert wird.',
    'Bitte meine Texte nicht zum Trainieren von KIs verwenden.',
    'KI ist für meine Texte nicht erlaubt.',
    'Keine Übersetzungen meiner Geschichten, bitte.',
  ],
};

const ASKS_NOTHING: Record<string, string[]> = {
  'English, translation': [
    'Translation welcome!',
    'Translations are always welcome, just link back to me.',
    'Translations and podfics are welcome, no need to ask.',
    'Feel free to translate.',
    'Blanket permission to translate, podfic and remix.',
    'You can translate this, just do not repost it.',
    'Please ask before translating.',
    'If you want to translate this, please ask me first.',
    'Do not repost. If you would like to translate, send me a message.',
    'Please do not repost, but translations are fine.',
    'Do not repost without permission; feel free to translate.',
    'Do not translate without credit.',
    'Please do not post translations of my work without linking back.',
    'Translated from the Chinese.',
    'This is a translation of a Russian fic, posted with permission.',
    'Authorised translation. Please do not repost.',
    'Please do not repost this translation.',
    'Reposting this translation is not allowed.',
    'I do not allow reposting of my translations.',
    'The original author does not allow reposts or further translations.',
    'I do not have permission to translate the sequel, sorry.',
    'No translation needed.',
    'No translations needed for the Spanish, it is all explained.',
    'No translation available for the poem.',
    'No translation',
    'There is some Spanish in this one. No translations, sorry!',
    'Translations for the French are at the end.',
    'Translation: No, I do not want to.',
    'Translation in the end notes, do not worry.',
    'Hover for a translation (does not work on phones).',
    'Not beta read, we die like men.',
    'No beta, no translation, we die like men',
    'Do not repost.',
    'Please do not repost my works anywhere.',
    'Do not copy to another site',
    "The jokes don't translate well.",
    'Some words, like saudade, do not translate.',
    "The puns are great in German but don't translate.",
    'This may not be translated perfectly, sorry!',
    'I do not translate fics anymore.',
    'I do not speak Spanish, so blame Google Translate.',
    "I don't trust Google Translate with the Latin.",
    'Do not translate the Elvish, it is a spoiler.',
    "Don't translate word for word, it makes no sense.",
    'I was told not to translate names.',
    '"Do not translate," he says, and she stops.',
    '“Please don’t translate that,” Bucky mutters.',
    '‘Do not translate it,’ she said.',
    'He is told not to translate the letter, and does.',
    'Tony cannot translate the runes. Steve will not either.',
    'Untranslated Russian',
    'Lost in Translation',
    'Bad Translations',
    'Translation available: Русский',
    'I do not own these characters.',
    'Please do not leave rude comments about the translation.',
    'Gift for my translator, who does not want to be named.',
    "Please don't translate without telling me, I would love to link it!",
    'Please do not repost, and ask before you translate.',
    'You may not repost my fics, but you may translate them with credit.',
    'Reposting is not allowed, translating is fine.',
    'I do not object to translations.',
    "I don't mind my works being translated as long as you tell me.",
    'No reposts of translations',
    'Do not repost or edit my translations.',
    'Reposting is not allowed. Translation notes at the end.',
    'Do not repost. This was translated with permission.',
    "I don't own Harry Potter or its translations.",
    'No translations because Bucky does not understand it either.',
    'no AI, no translations, just my own bad English',
    "Please don't use Google Translate for the Irish, it's wrong.",
    "Don't put this Latin into Google Translate, it's wrong on purpose.",
    "Please don't put these sentences in Google Translate, I've added translations below.",
    "Don't run my Spanish through google translate, it's slang.",
    "Don't use Google Translate for this Gaelic, it gets it wrong!",
    "Don't use Google Translate for this fic's Irish, it's wrong.",
    "Don't put this Latin text into Google Translate.",
    'Please do not run these lyrics through a translator, they are made up.',
    'This may not be translated in the best way, sorry!',
    'My fic may not be translated in the best English.',
    'These runes are not allowed to be translated, says the priest.',
    'This should not be translated literally.',
    'Not translated from English',
    "Don't Translate My Heart",
    'Never translate for free',
    'Never let your ex translate your vows.',
    'Translation of the tablets is forbidden by the Order.',
    'The book is cursed; it must not be translated.',
    'Love cannot be translated.',
    'Geralt does not allow Jaskier to translate the ballad.',
    "I don't want this to be a bad translation, so tell me about mistakes.",
    "I don't want my bad translation to put you off.",
    "I don't want this to sound translated.",
    'I do not want you to translate for me.',
    'You are not allowed to translate his curses, Mulder.',
    'Please avoid translating names twice.',
    'In a world where translation is forbidden, Nyota falls in love.',
    "An author who won't allow his novels to be translated falls for a translator.",
    'Viktor is a writer who does not allow translations of his books.',
    'Translation from Chinese, reposting is not allowed.',
    'Translation of a Russian fic, copying prohibited.',
    'No copying of translations.',
    'No reposts - translations encouraged',
    'No reposting, translations with credit only',
    'No reposts, translations: ask first',
    'I usually write in Spanish and never translate my works myself.',
    "I just don't translate my fics anymore.",
    'Please never stop translating my works!',
    'There are no podfics or translations of my works yet.',
    "No podfics or translations so far, but I'd love some!",
    'I know of no reposts or translations of my works.',
    'No edits, no translations, just raw feelings.',
    'I changed my mind: I no longer forbid translations.',
    'I would have preferred not to translate this.',
    "I don't see why I should forbid translations.",
    "It's not like I forbid translations!",
    'The Spanish translation on Wattpad is not authorized, please do not read it.',
    "Reposting is prohibited; translation isn't prohibited.",
    'Do not translate this, the note says.',
    'This may not be perfectly translated, sorry!',
    "English isn't my first language, so this may not be perfectly translated.",
    'The Russian in this fic may not be accurately translated.',
    'My fics may not be very well-translated.',
    'Please no hate, translation is hard!',
    'Please no spoilers, translations are at the end.',
    'Please no hate, translation to English is hard.',
    'Please no hate, translation and beta by me.',
    'Please no translation requests.',
    'Please no reposts or translations without credit.',
    'Do not translate even one word of this Elvish.',
    "Don't translate even if you are curious, it is a spoiler.",
    'Do not translate with credit only.',
    "You can't translate this feeling into words.",
    "You can't translate it into English.",
    "It's a pun you can't translate.",
    'You cannot translate a kiss.',
    'You cannot copy love or translate it.',
    "You can't translate this story without crying.",
    "If you can't translate this story, ask Hermione.",
    "The title of this fic can't be translated into English.",
    "The pun in this chapter can't be translated, sorry!",
    "My story can't be translated into English, the puns would be lost.",
    'None of these texts can be translated.',
    'No part of this work was translated by a machine.',
    'No translation, thanks to Google.',
    'No translation, thank god.',
    'No translation of any kind was used.',
    "It is a sound you can't copy or translate.",
    "This fic can't be translated, I used too many puns.",
    'None of my stories can be translated by Google.',
  ],
  'English, AI': [
    'No AI was used to write this.',
    'No AI was used in the making of this fic.',
    'I do not use AI.',
    'I do not use AI in my writing.',
    'I did not use AI for any part of this.',
    'Written without AI.',
    'No AI',
    'AI-free',
    'Anti-AI',
    'Not AI generated',
    'This was not written by AI.',
    'I would never use AI for my fics.',
    'I do not support AI.',
    'AI Character(s)',
    'Artificial Intelligence',
    'An AI learns to love.',
    'The AI does not consent to being trained again.',
    "Don't feed the AI after midnight.",
    'Do not trust the AI.',
    'She does not want the AI to win.',
    'I do not want an AI to tell me who I love.',
    'AI is forbidden on this ship, and still one wakes up.',
    'AIs are not allowed to love in this story.',
    'You may not share my opinion on AI.',
    'You may not know this, but AI is trained on works like these.',
    'You must not give your heart to an AI, says the law.',
    'You are not allowed to put your hands on the AI.',
    'You are not allowed to use AI to make covers for my fics.',
    'I do not allow the use of AI in my own writing.',
    'I do not allow the use of AI to write comments on my works.',
    "I don't want anyone to use AI to comment on my works.",
    "I don't want to use AI for my fics.",
    "I don't want people using AI for their fics.",
    "I don't want AI to be the villain of my story.",
    'There is absolutely no AI training involved.',
    'Connor is not allowed to be used to train the AI.',
    'You may not submit works written with AI to this collection.',
    'Do not post anything made with AI here.',
    'Please do not submit works created by AI.',
    'No AI comments, please.',
    "Please don't leave comments written by AI.",
    'I do not want AI art in my comments.',
    'Do not put too much faith in AI.',
    'Rules of the exchange: no AI, no translations of old works.',
    'Do not use AI for this exchange.',
    'Do not interact if you use AI',
    'Hoshino Ai/Reader',
    'Do not repost my works on other sites, Ai will find you.',
    'My stories will not be written by AI.',
    'This work has not been edited with AI.',
    'I do not allow AI in my works.',
    "I don't want my writing to look like AI.",
    "I don't want people to think my work is AI.",
    "I don't use AI to write, translate or edit my works.",
    'I refuse to use AI for my writing.',
    'Please do not use AI for comments on my work.',
    'Please do not send me AI fanart of my work.',
    'Do not run my work through AI detectors, they are all wrong.',
    'Do not accuse my work of being AI.',
    'The use of AI is not allowed in this exchange.',
    'No AI training could have prepared JARVIS for this.',
    'The company does not consent to its AI being used for war.',
    'Playmaker does not give Ai permission to use the network.',
    'No AI is allowed to love.',
    'AI is forbidden by the Butlerian Jihad.',
    'Do not enter the AI core.',
    'Never put an AI in charge of a wedding.',
    'In a world where AI training is forbidden, one android learns to paint.',
    'No AI used, reposting my work is not allowed.',
    'I do not use AI and do not feed my works into ChatGPT.',
    'I write everything myself and never use AI on my works.',
    'Not For AI Bros',
    'Stop using AI to write comments on my fics, I can tell.',
    'I forbid any AI in this challenge.',
    'In this story AI is forbidden, and Connor is on the run.',
    'In this fic, AI is banned across the galaxy.',
    'Hal is an AI and is not allowed to lie in this story.',
    'AI supporters are not welcome on my works.',
    'This fic is not for AI lovers.',
    'Please do not use AI for fanart of my fics.',
    "Don't give in to AI, support human writers!",
    'Conan must keep Ai away from this case.',
    'The love letter is not for Ai.',
    'Please do not use this fic to bash Ai.',
    'In my story, Conan must keep Ai away from this case.',
    'You must not run into Ai.',
    "You can't feed this to an AI and get the same result.",
    "You can't compare my writing to AI.",
    'I would never allow AI to be used to write my stories.',
  ],
  Chinese: [
    '欢迎翻译。',
    '授权翻译，请勿转载。',
    '翻译已获授权，请勿二次转载。',
    '禁止转载，翻译授权图见评论。',
    '请勿二改，翻译授权：见文末',
    '禁止轉載，翻譯授權已取得',
    '翻译作品，请勿二传。',
    '翻译随意，但请勿转载。',
    '无授权翻译，侵删。',
    '未授权翻译',
    '请勿转载译文。',
    '请勿转载本翻译。',
    '禁止转载我的翻译。',
    '原作者禁止转载和翻译。',
    '禁止转载，翻译请随意',
    '禁止转载',
    '禁止二改二传',
    '不需要翻译。',
    '翻译渣，请不要介意。',
    '请不要催翻译。',
    '不要介意翻译错误',
    '翻译：小明，请勿转载',
    '没有使用AI。',
    '本文未使用AI创作。',
    '本人不使用AI写作。',
    '拒绝AI',
    '无AI参与',
    '禁止AI创作的作品投稿',
    'AI不允许伤害人类',
    '“请勿翻译这封信。”他说。',
    '「請勿翻譯。」他低聲說。',
    '禁忌之恋',
    '原文禁止翻译，本文已获授权',
    '翻译可，转载不可',
    '翻译随意，转载不可',
    '可翻译，不可转载',
    '不可思议的翻译',
    '翻译不可能完全准确',
    '转载翻译请先询问',
    '他不要翻译，他要真相',
    '可不可以翻译',
    '别的翻译也很好',
    '不得不翻译',
    '情不自禁翻了个身',
    '他不想被翻译嘲笑',
    '从未使用AI',
    '请不要说我用AI',
    '禁止给AI取名字',
    '禁止人类爱上AI',
    '他说别翻译。',
    '请勿上传翻译至其他平台',
    '请勿盗用翻译',
    '我不禁止任何人翻译',
    '从未禁止翻译',
    '从不拒绝翻译',
    '他拒绝翻译这句话。',
    '同声传译员江照拒绝翻译。',
    '她不同意翻译这封信。',
    '无授权翻译，禁止转载',
    '本文为未授权翻译，转载禁止',
    '请勿外传，未经授权翻译',
    '请勿转载，无授权的翻译',
    '请勿转载，未经许可翻译',
    '翻译未授权，转载禁止',
    '请勿把翻译转载到其他平台',
    '禁止将翻译转载至其他平台',
    '請勿將翻譯搬運到其他網站',
    '不要翻譯我的話。',
    '不要翻譯這張紙條。',
    '請勿翻譯我的日記',
    '不要翻譯這一頁。',
    '不要翻譯我的詩。',
    '不要翻譯這個詞。',
    '太喜歡了，捨不得翻譯。',
    '難以鑑別翻譯',
    '他説別翻譯。',
  ],
  Japanese: [
    '翻訳作品です。無断転載禁止。',
    '翻訳の無断転載を禁じます。',
    '作者様から翻訳許可をいただいています。',
    '翻訳歓迎です。',
    '翻訳機を使っています。ご容赦ください。',
    '自動翻訳で読めるようにしています。',
    '無断転載禁止',
    'AIは使用していません。',
    'AI不使用',
    'AIイラストの投稿はご遠慮ください。',
    '翻訳不可能な言葉遊び',
    '翻訳がおかしくても石を投げないでください',
    '翻訳・転載ともに歓迎です',
    'AIとの恋愛禁止',
    '生成AI作品の投稿はお控えください',
    '翻訳禁止の国で恋をした',
    '翻訳無断転載禁止',
    '翻訳を転載しないでください',
    'この翻訳を無断で使用しないでください',
    '英語からの翻訳、転載禁止',
    '翻訳は禁止していません',
    '翻訳禁止ではありません',
    'AI学習が禁止された世界で、アンドロイドは恋をする。',
    '王は呪文の翻訳を禁じた。',
  ],
  Korean: [
    '번역본 무단 전재 금지',
    '번역기를 사용했습니다.',
    '원작자의 허락을 받고 번역했습니다.',
    '번역 환영합니다.',
    '무단 전재 금지',
    'AI를 사용하지 않았습니다.',
    '번역은 환영이지만 재배포는 금지',
    'AI와 사랑에 빠지지 마세요',
    '번역 무단 사용 금지',
    '번역을 재배포하지 마세요',
    '번역의 재배포를 금지합니다',
    '번역 (재배포 금지)',
    '번역을 금지하지 않습니다',
    '번역 금지 아님',
    '이미 번역이 있으니 중복 번역은 하지 마세요',
    '그는 번역을 거부했다.',
    '왕은 주문의 번역을 금지했다.',
    '번역글 무단 전재 금지',
    '영어 번역, 재업로드 금지',
  ],
  French: [
    'Traduction autorisée par l’auteur.',
    'Traduit de l’anglais.',
    'Je ne sais pas traduire ce titre.',
    'J’ai choisi de ne pas traduire les surnoms.',
    'Merci de ne pas reposter cette traduction.',
    'Reproduction de cette traduction interdite.',
    'Ne pas reposter.',
    'Pas d’IA utilisée.',
    'J’ai écrit ceci sans IA.',
    'Traductions bienvenues !',
    'Je ne veux pas traduire la suite.',
    'Ne traduisez pas mes silences',
    'Traduction interdite aux moldus',
    "N'hésitez pas à traduire, mais ne repostez pas.",
    'Dans un monde où la traduction est interdite, deux amants s’écrivent.',
    'Je ne veux pas d’IA dans ma vie, dit Tony.',
    'Traduction de l’anglais, reproduction interdite.',
    'Je n’autorise personne à reposter la traduction.',
    'Je n’autorise pas que la traduction soit repostée.',
    'Traduction du russe / copie interdite',
    'La traduction de mes histoires n’est pas interdite.',
    'Je n’interdis pas la traduction de mes histoires.',
    'Je ne m’oppose pas à la traduction de mes textes.',
    'Je ne veux pas d’IA dans mes textes.',
    'Je refuse d’utiliser l’IA pour écrire mes fics.',
    'Je n’accepte pas les commentaires écrits par une IA sur mes histoires.',
    'L’auteur m’a interdit de traduire le titre.',
    'Sherlock refuse que ses lettres soient traduites.',
    'Le roi n’autorise pas la traduction du grimoire.',
    'Je n’autorise pas la publication de mes traductions.',
    'Je refuse que mes traductions soient repostées.',
    'Je n’autorise pas la copie de ces traductions.',
  ],
  Spanish: [
    'Traducción autorizada.',
    'Esto no es una traducción.',
    'No sé traducir esta frase.',
    'Decidí no traducir los nombres.',
    'Prohibida la copia de esta traducción.',
    'No resubir.',
    'No usé IA para escribir esto.',
    'Traducciones bienvenidas.',
    'No traduzcas mis silencios',
    'Se permiten traducciones, no se permite resubir.',
    'No quiero traducir más.',
    'En un mundo donde la traducción está prohibida, dos amantes se escriben.',
    'Traducción del inglés, prohibida la copia.',
    'Prohibido copiar o resubir la traducción.',
    'Prohibida la reproducción total o parcial de la traducción.',
    'No autorizo que la traducción sea resubida.',
    'La traducción de mis obras no está prohibida.',
    'No prohíbo traducir mis historias.',
    'No acepto comentarios hechos con IA en mis historias.',
    'Prohibido usar IA para comentar en mis historias.',
    'Le han prohibido traducir la carta del rey.',
    'No autorizo que suban la traducción a otro sitio.',
    'Prohibido resubir mis traducciones.',
    'Prohibido copiar estas traducciones.',
    'No autorizo la publicación de mis traducciones en otros sitios.',
  ],
  Russian: [
    'Разрешение на перевод получено.',
    'Перевод разрешён.',
    'Запрещено копирование перевода.',
    'Публикация перевода на других ресурсах запрещена.',
    'Непереводимая игра слов.',
    'Это не переводится на русский.',
    'Не использовала ИИ.',
    'Копирование запрещено.',
    'Перевод с английского. Копирование запрещено.',
    'Не переводите стрелки на меня.',
    'Можно переводить, но нельзя копировать.',
    'Прошу не ругать перевод.',
    'Перевод с английского, перепечатка запрещена.',
    'Запрещено копировать перевод.',
    'Перевод запрещено копировать.',
    'Перевод моих работ не запрещён.',
    'Не запрещаю переводить, но копировать нельзя.',
    'Я не против перевода моих работ.',
    'Я против ИИ в своих текстах.',
    'Переводчице запрещено переводить письмо.',
    'Запрещаю использовать перевод без разрешения.',
    'В мире, где переводы запрещены, двое пишут друг другу.',
  ],
  German: [
    'Aus dem Englischen übersetzt.',
    'Übersetzung aus dem Englischen, Kopieren verboten.',
    'Die Autorin möchte nicht, dass die Übersetzung woanders gepostet wird.',
    'Ich erlaube nicht, die Übersetzung zu kopieren.',
    'Übersetzungen sind nicht verboten.',
    'Es gibt noch keine Übersetzungen meiner Geschichten.',
    'Ich will keine KI in meinen Texten.',
    'Ich möchte keine KI-Kommentare zu meinen Texten.',
    'KI ist bei diesem Wettbewerb nicht erlaubt.',
    'In dieser Geschichte ist KI verboten.',
    'In meiner Geschichte sind KIs verboten, und Connor ist auf der Flucht.',
    'Übersetzung mit Erlaubnis der Autorin.',
    'Das lässt sich nicht übersetzen.',
    'Er will nicht, dass seine Briefe übersetzt werden.',
    'Thor möchte nicht, dass sein Fluch übersetzt wird.',
    'Das Kopieren dieser Übersetzung ist verboten.',
    'Ohne KI geschrieben.',
    'Keine KI verwendet.',
    'Bitte nicht kopieren.',
    'Keine Übersetzung vorhanden.',
    'Übersetzung erlaubt, bitte nicht kopieren.',
    'Bitte nicht wundern, die Übersetzung ist holprig.',
    'Eine KI darf nicht lieben.',
  ],
};

// Wishes that are not found: a rule for them would also take a sentence that asks for nothing. If one of them is found
// one day, it belongs to the first table.
const MISSED = [
  'Please no reposts, translating my fics.',
  'You cannot copy or translate this.',
  'Please do not submit this work to Ai.',
  'Not For Ai',
  'Interdiction de reposter ou traduire mes textes, ces traductions seront signalées.',
];

const rows = (table: Record<string, string[]>) =>
  Object.entries(table).flatMap(([language, texts]) => texts.map(text => [language, text] as const));

// A chapter as AO3 writes it and the app stores it (app/views/works/show, chapters/_chapter).
const module = (kind: string, html: string) =>
  `<div class="${kind} module"><h3 class="heading">Notes:</h3><blockquote class="userstuff">${html}</blockquote></div>`;
const chapterPage = ({ head = '', text = '<p>Once upon a time.</p>', end = '' }) =>
  `<!DOCTYPE html><html><head><title>Chapter</title><style>.notes.module > p { color: red }</style></head><body>${sanitizeStoredHtml(
    `<div id="workskin"><div class="preface group"><h2 class="title heading">Title</h2>${head}</div>` +
      `<div id="chapters" role="article"><h3 class="landmark heading">Work Text:</h3><div class="userstuff">${text}</div></div>` +
      `<div class="afterword preface group">${end}</div></div>`,
  )}</body></html>`;

describe('a sentence of the author', () => {
  test('there are enough of both kinds', () => {
    expect(rows(ASKS).length).toBeGreaterThan(60);
    expect(rows(ASKS_NOTHING).length).toBeGreaterThan(60);
  });

  test.each(rows(ASKS))('asks (%s): %s', (_, text) => {
    const shown = authorWish({ tags: ['Fluff', text] });
    expect(shown).not.toBeNull();
    expect(text).toContain(shown);
    expect(authorWish({ page: chapterPage({ head: module('notes', `<p>${escapeText(text)}</p>`) }) })).toBe(shown);
  });

  test.each(rows(ASKS_NOTHING))('asks for nothing (%s): %s', (_, text) => {
    expect(authorWish({ tags: ['Fluff', text] })).toBeNull();
    expect(authorWish({ summary: `<p>${escapeText(text)}</p>` })).toBeNull();
    expect(authorWish({ page: chapterPage({ end: module('end notes', `<p>Thanks for reading!<br>${escapeText(text)}</p>`) }) })).toBeNull();
  });

  test('in traditional Chinese as in simplified', () => {
    const other = ({ Chinese }: Record<string, string[]>, asks: boolean) =>
      Chinese.map(toTraditional).filter(text => (authorWish({ tags: [text] }) !== null) !== asks);
    expect(other(ASKS, true)).toEqual([]);
    expect(other(ASKS_NOTHING, false)).toEqual([]);
  });

  test.each(MISSED)('is missed: %s', text => {
    expect(authorWish({ tags: ['Fluff', text] })).toBeNull();
  });
});

describe('where it is looked for', () => {
  const wish = '<p>Please do <em>not</em> <strong>translate</strong> this work.</p>';
  const words = 'Please do not translate this work.';

  test.each([
    ['the notes before the text', { head: module('notes', wish) }],
    ['the summary on the first page', { head: module('summary', wish) }],
    ['the notes after the text', { end: module('end notes', wish) }],
  ])('%s', (_, parts) => {
    expect(authorWish({ page: chapterPage(parts) })).toBe(words);
  });

  test('a chapter as it is stored, without the page around it', () => {
    expect(authorWish({ page: `<div id="workskin">${module('notes', wish)}</div>` })).toBe(words);
  });

  test('never the text, whatever the author has built in it', () => {
    expect(authorWish({ page: chapterPage({ text: wish }) })).toBeNull();
    expect(authorWish({ page: chapterPage({ text: `<p>A letter:</p>${module('notes', wish)}` }) })).toBeNull();
    expect(authorWish({ page: chapterPage({ text: `<blockquote class="userstuff">${wish}</blockquote>` }) })).toBeNull();
  });

  test('not what AO3 itself writes beside the notes', () => {
    const page = chapterPage({
      head: '<div class="notes module"><h3 class="heading">Do not translate</h3><ul class="associations"><li>Do not translate</li></ul></div>',
    });
    expect(authorWish({ page })).toBeNull();
  });

  test('the summary and the tags of the stored work', () => {
    expect(authorWish({ summary: wish })).toBe(words);
    expect(authorWish({ summary: 'Do not translate &amp; do not repost.' })).toBe('Do not translate & do not repost.');
    expect(authorWish({ tags: ['Angst', 'Do Not Translate'] })).toBe('Do Not Translate');
  });

  test('a sentence comes before a tag', () => {
    expect(authorWish({ page: chapterPage({ head: module('notes', wish) }), summary: '<p>No translations allowed</p>', tags: ['Do Not Translate'] })).toBe(words);
    expect(authorWish({ page: chapterPage({}), summary: '<p>No translations allowed</p>', tags: ['Do Not Translate'] })).toBe('No translations allowed');
  });

  test('nothing to look at', () => {
    expect(authorWish({})).toBeNull();
    expect(authorWish({ tags: undefined, summary: null, page: null })).toBeNull();
    expect(authorWish({ tags: [null, 7, ''] as any, summary: '', page: '' })).toBeNull();
  });
});

describe('the words that are shown', () => {
  test('not a line about somebody called Ai before them', () => {
    expect(authorWish({ summary: 'Conan must keep Ai away from this case. Please do not feed my fics to Ai.' })).toBe('Please do not feed my fics to Ai.');
  });

  test('only the sentence, not the notes around it', () => {
    const notes =
      '<p>Hi everyone! It has been a while. Please do not repost or translate my works! Next update on Friday.</p><p>See you!</p>';
    expect(authorWish({ page: chapterPage({ head: module('notes', notes) }) })).toBe('Please do not repost or translate my works!');
  });

  test('of one without an end, the part around the wish', () => {
    const long = `${'so many things happened this week and '.repeat(12)}please do not translate my works ${'and also thank you all for reading '.repeat(12)}`;
    const shown = authorWish({ summary: long })!;
    expect(shown).toContain('please do not translate my works');
    expect(shown.length).toBeLessThanOrEqual(202);
    expect(shown).toMatch(/^…\S.*\S…$/);
  });

  test('never half an emoji', () => {
    const shown = authorWish({ summary: `${'💖'.repeat(150)} please do not translate ${'💖'.repeat(150)}` })!;
    expect(shown).toContain('please do not translate');
    expect(shown).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
  });

  // A woman with a laptop, a family of four skin tones, a rainbow flag, a red heart, a heart as text, a key,
  // two exclamation marks, a flag.
  const EMOJI = [
    '\u{1f469}\u200d\u{1f4bb}',
    '\u{1f468}\u{1f3fb}\u200d\u{1f469}\u{1f3fc}\u200d\u{1f467}\u{1f3fd}\u200d\u{1f466}\u{1f3fe}',
    '\u{1f3f3}\ufe0f\u200d\u{1f308}',
    '\u2764\ufe0f',
    '\u2764\ufe0e',
    '1\ufe0f\u20e3',
    '\u203c\ufe0f',
    '\u{1f1eb}\u{1f1f7}',
  ];

  test.each(EMOJI)('with its emoji as the author wrote them: %s', emoji => {
    const words = `${emoji} Please ${emoji} do not translate my works ${emoji}`;
    expect(authorWish({ tags: [words] })).toBe(words);
    expect(authorWish({ summary: `<p>${emoji}${emoji} Hello ${emoji}! ${words}. Bye ${emoji}</p>` })).toBe(`${words}.`);
  });

  test.each(EMOJI)('cut before or after an emoji, never in it: %s', emoji => {
    const whole = new RegExp(`^…(?:${emoji})+x* please do not translate my works x*(?:${emoji})+…$`);
    for (let n = 0; n < 24; n++) {
      const x = 'x'.repeat(n);
      const shown = authorWish({ summary: `${emoji.repeat(150)}${x} please do not translate my works ${x}${emoji.repeat(150)}` })!;
      expect(shown).toMatch(whole);
      expect(shown.length).toBeLessThanOrEqual(202);
    }
  });

  test('with the joiners of a script that needs them, wherever they stand', () => {
    expect(authorWish({ tags: ['\u200dDo not trans\u200dlate \u200c my works (\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645)'] })).toBe(
      'Do not trans\u200dlate \u200c my works (\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645)',
    );
  });

  test('without what cannot be seen or would turn the sentence of the app around', () => {
    expect(authorWish({ tags: ['\u202eDo\u200e not\u200f \u2060trans\u00adla\u200bte\ufeff \u202athis\u202c \u2764\ufe0f'] })).toBe('Do not translate this \u2764\ufe0f');
    for (const sign of ['\u061c', '\u2066', '\u2067', '\u2068', '\u2069'])
      expect(authorWish({ tags: [`${sign}Do not trans${sign}late${sign} this \u2764\ufe0f${sign}`] })).toBe('Do not translate this \u2764\ufe0f');
  });

  test('in the author’s own spelling', () => {
    expect(authorWish({ tags: ['ＤＯ　ＮＯＴ　ＴＲＡＮＳＬＡＴＥ'] })).toBe('ＤＯ ＮＯＴ ＴＲＡＮＳＬＡＴＥ');
    expect(authorWish({ tags: ['Traduccio\u0301n prohibida'] })).toBe('Traducción prohibida');
  });
});

// Notes of 5,000 characters, the most that AO3 takes, with one such sentence cost 28 ms in Hermes on a Mac when every
// sentence went through the rules, and 2 ms since.
test('only a sentence that speaks of a translation or an AI goes through the rules', () => {
  const other = 'Thank you all for the kudos and comments.';
  const exec = jest.spyOn(RegExp.prototype, 'exec');
  try {
    expect(authorWish({ summary: `I did not use AI. ${other}` })).toBeNull();
    expect(exec.mock.calls.filter(([text]) => text === other.toLowerCase()).length).toBeLessThan(5);
  } finally {
    exec.mockRestore();
  }
});

test('no sentence is passed over that a rule would take', () => {
  expect(authorWish({ summary: '翻訳は自分でしました。OpenAI学習禁止。' })).toBe('OpenAI学習禁止。');
  expect(authorWish({ summary: '翻译是我自己做的。禁止机器學习。' })).toBe('禁止机器學习。');
});

test('no text holds the reader up', () => {
  const pieces = ['do not ', 'please ', 'ai ', 'translate ', 'no ', '禁止', '翻译、', '和', '翻訳・', '번역 ', 'не ', 'nicht ', 'ne pas ', '"', '‘', '<b>', '. ', 'my work '];
  const started = Date.now();
  for (const piece of pieces) {
    authorWish({ summary: piece.repeat(5000) });
    authorWish({ summary: `do not repost ${piece.repeat(5000)}` });
    authorWish({ page: `<body><div class="notes module"><blockquote class="userstuff">${piece.repeat(5000)}</blockquote></div></body>` });
  }
  for (let i = 0; i < pieces.length; i++) authorWish({ summary: `${pieces[i]}${pieces[(i * 7 + 3) % pieces.length]}${pieces[(i * 5 + 1) % pieces.length]}`.repeat(3000) });
  expect(Date.now() - started).toBeLessThan(8000);
});
