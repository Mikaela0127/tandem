// Which sentences of an author are taken for "please do not translate this" or "do not use AI with this".
// Precision comes first: a question for a work whose author asks for nothing is worse than a missed one.
import { authorWish } from '../../main/translation/authorWishes';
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
    '翻译/转载禁止',
    '请不要拿我的文去喂AI',
    '請勿將作品提供給AI學習',
    '禁止利用AI对本文进行二创',
    '任何人不得将本文用于AI训练',
    '不希望我的文被翻译',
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
  ],
  Korean: [
    '무단 번역 및 재배포 금지',
    '번역하지 말아 주세요.',
    '무단 전재, 번역을 금합니다.',
    '번역을 허용하지 않습니다.',
    '번역은 불가합니다.',
    'AI 학습 금지',
    '생성형 AI 학습 이용을 금지합니다.',
    '이 글을 AI에 학습시키지 마세요.',
    'AI에 입력하지 마세요.',
    '무단으로 번역하거나 재배포하지 마세요',
    'AI 학습에 사용하지 마세요',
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
    'Prohibido usar esta obra para entrenar inteligencia artificial.',
    'No autorizo que mis fics se usen con IA.',
    'No está permitida la traducción de esta obra.',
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
  ],
  German: [
    'Bitte nicht übersetzen.',
    'Übersetzungen sind nicht erlaubt.',
    'Keine Übersetzungen ohne meine Erlaubnis.',
    'Bitte nicht kopieren, übersetzen oder woanders hochladen.',
    'Das Übersetzen meiner Geschichten ist verboten.',
    'Ich möchte nicht, dass meine Geschichten übersetzt werden.',
    'Meine Geschichten dürfen nicht zum Training von KI verwendet werden.',
    'Nicht für KI-Training verwenden.',
    'Bitte nicht in eine KI eingeben.',
    'Meine Texte dürfen nicht übersetzt werden.',
    'KI-Training untersagt.',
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
    'Not translated from English',
    "Don't Translate My Heart",
    'Never translate for free',
    'Never let your ex translate your vows.',
    'Translation of the tablets is forbidden by the Order.',
    'The book is cursed; it must not be translated.',
    'Love cannot be translated.',
    'Geralt does not allow Jaskier to translate the ballad.',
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
  ],
  Chinese: [
    '欢迎翻译。',
    '授权翻译，请勿转载。',
    '翻译已获授权，请勿二次转载。',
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
  ],
  German: [
    'Aus dem Englischen übersetzt.',
    'Übersetzung mit Erlaubnis der Autorin.',
    'Das lässt sich nicht übersetzen.',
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

  test('in the author’s own spelling', () => {
    expect(authorWish({ tags: ['ＤＯ　ＮＯＴ　ＴＲＡＮＳＬＡＴＥ'] })).toBe('ＤＯ ＮＯＴ ＴＲＡＮＳＬＡＴＥ');
    expect(authorWish({ tags: ['Traduccio\u0301n prohibida'] })).toBe('Traducción prohibida');
  });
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
