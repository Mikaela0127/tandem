// Finds the sentence in which the author of a work asks that it not be translated, or that no AI be
// used with it. Before anything of such a work is sent, the reader is asked once, with the author's own
// words (useChapterTranslation.jsx, wholeWork/). No storage and no React Native here.
//
// A question where the author has asked for nothing is worse than a wish that is missed. So only a plain
// request or refusal counts, never a mention: "translated from", "no translation needed", "No AI was used".
// What speaks of a translation that exists, or for the author of the original, does not count either. The text
// of the work is never searched, and quoted passages are left out: they are dialogue, or somebody else's.

import { plainText } from './batch';

export interface AuthorWords {
  page?: string | null; // a chapter as fetchChapter.js or a download has it
  summary?: string | null; // of the work, as stored: text or HTML
  tags?: readonly string[] | null;
}

/** The author's sentence, shortened if it is long, or null. A sentence of the notes says more than a tag. */
export function authorWish({ page, summary, tags }: AuthorWords): string | null {
  const lines = [...linesOf(page, true), ...linesOf(summary, false)];
  for (const tag of tags ?? []) if (typeof tag === 'string') lines.push(tag);
  for (const line of lines) {
    const words = wishIn(line);
    if (words) return words;
  }
  return null;
}

// --- The author's lines --------------------------------------------------------------------------------

const TAG = /<(\/?)([a-z][a-z0-9]*)([^>]*)>/gi;
const NO_END = new Set(['br', 'col', 'hr', 'img', 'wbr']);
const INLINE = /^(?:a|abbr|acronym|b|bdi|bdo|big|cite|code|del|dfn|em|font|i|img|ins|kbd|mark|q|rp|rt|ruby|s|samp|small|span|strike|strong|sub|sup|time|tt|u|var|wbr)$/;

type Place = 'page' | 'module' | 'words' | 'text';

// AO3 puts what the author says about a work into `blockquote.userstuff` in a `.notes.module` or
// `.summary.module` (app/views/works/_work_header_notes and others). Any other .userstuff is the text, where
// an author can build something that looks the same.
function placeIn(place: Place, tag: string, attributes: string): Place {
  if (place === 'words' || place === 'text') return place;
  const classes = /\sclass="([^"]*)"/i.exec(attributes)?.[1].split(/\s+/) ?? [];
  const isOwn = classes.includes('userstuff');
  if (place === 'module') return isOwn && tag === 'blockquote' ? 'words' : place;
  if (isOwn) return 'text';
  return classes.includes('module') && (classes.includes('notes') || classes.includes('summary')) ? 'module' : place;
}

// A tag ends at the next ">": serializeHtml.js, which wrote the page, escapes those in text and attributes.
function linesOf(html: string | null | undefined, isPage: boolean): string[] {
  if (!html || (isPage && !/(?:notes|summary) module/.test(html))) return [];
  const source = html.slice(Math.max(0, html.indexOf('<body>')));
  const outside: Place = isPage ? 'page' : 'words';
  const open: { tag: string; place: Place }[] = [];
  const lines: string[] = [];
  let place: Place = outside;
  let line = '';
  let last = 0;
  const end = () => {
    lines.push(plainText(line));
    line = '';
  };
  for (const m of source.matchAll(TAG)) {
    const at = m.index ?? 0;
    if (place === 'words') line += source.slice(last, at);
    last = at + m[0].length;
    const tag = m[2].toLowerCase();
    if (line && !INLINE.test(tag)) end();
    if (m[1]) {
      const own = open.map(e => e.tag).lastIndexOf(tag);
      if (own >= 0) open.length = own;
      place = open[open.length - 1]?.place ?? outside;
    } else if (!NO_END.has(tag)) {
      place = placeIn(place, tag, m[3]);
      open.push({ tag, place });
    }
  }
  if (place === 'words') line += source.slice(last);
  if (line) end();
  return lines;
}

// --- Sentences -----------------------------------------------------------------------------------------

const MAX_SHOWN = 200;
// Left out of the search, where they would hide a word, and of the words on show: an open sign for the direction
// of text would turn the app's own sentence around.
const INVISIBLE = /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
// Left out of the search only: they hold an emoji together, and the letters of some scripts apart.
const JOINERS = /[\u200c\u200d\ufe0e\ufe0f]/g;
// An emoji of more than one character: a flag, or signs with a colour, a style, or others joined to them.
const EMOJI =
  /(?:\ud83c[\udde6-\uddff]){2}|(?:[\ud800-\udbff][\udc00-\udfff]|[#*\d\u00a9\u00ae\u203c\u2049\u2122\u2139\u2190-\u2bff\u3030\u303d\u3297\u3299])(?:[\ufe0e\ufe0f\u20e3]|\ud83c[\udffb-\udfff]|\udb40[\udc20-\udc7f]|\u200d(?:[\ud800-\udbff][\udc00-\udfff]|[\u2190-\u2bff]))*/g;
const QUOTED = /"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»|「[^」]*」|『[^』]*』|《[^》]*》|‘(?:[^’]|’(?=\w))*’/g;
// In place of what was quoted: no word, no space, and none of the marks a sentence ends with.
const GONE = '\ufffc';

// As the rules below are written: small letters without accents, one kind of quotes, dashes and spaces. Each
// character stays one, so that a place found here is the same place in the line that is searched.
const fold = (text: string) =>
  text
    .replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\u00c0-\u024f]/g, c => c.normalize('NFD')[0])
    .replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .toLowerCase()
    .replace(/ё/g, 'е')
    // \w knows neither, and upTo passes over nothing else. One sign for one: the places stay right. With an o,
    // "œuvre" would be "ouvre", a verb.
    .replace(/œ/g, 'e')
    .replace(/ß/g, 's');

// From the first sign of a row only: tried at each of them, a row before a letter would take time by the square of its length.
const SENTENCE_END = /(?<![.!?。…])[.!?。…]+['")\]]*(?=[\s\u0080-\uffff]|$)|。/g;
// "A.I.", "e.g."
const SHORT_FORM = /(?:^|[^a-z])(?:[a-z]|e\.g|i\.e|etc|vs)$/;
// "No reposts. No translations.": only together do they say it.
const ONE_OF_A_ROW = /^[^\w]*(?:please )?(?:no|not|nor|never|do not|don'?t)\b/;

function sentencesOf(text: string): [number, number][] {
  const list: [number, number][] = [];
  let from = 0;
  const add = (to: number) => {
    const before = list[list.length - 1];
    const joins =
      before && to - before[0] <= MAX_SHOWN && [before[0], from].every(at => ONE_OF_A_ROW.test(text.slice(at, at + 40)));
    if (joins) before[1] = to;
    else if (to > from) list.push([from, to]);
    from = text[to] === ' ' ? to + 1 : to;
  };
  for (const m of text.matchAll(SENTENCE_END)) {
    const at = m.index ?? 0;
    if (m[0] !== '.' || !SHORT_FORM.test(text.slice(Math.max(from, at - 5), at))) add(at + m[0].length);
  }
  add(text.length);
  return list;
}

function wishIn(raw: string): string | null {
  const written = raw.normalize('NFC').replace(INVISIBLE, '');
  const line = written.replace(JOINERS, '').replace(/\s+/g, ' ');
  if (!SUBJECT.test(fold(line))) return null;
  const own = line.replace(QUOTED, quoted => GONE.repeat(quoted.length));
  const text = fold(own);
  for (const [from, to] of sentencesOf(text)) {
    const sentence = text.slice(from, to);
    const said = own.slice(from, to);
    const at = IN_SENTENCE.test(sentence) && askIn(withoutNames(said, sentence), said);
    if (at) {
      const words = written.replace(/\s+/g, ' ');
      const [start, end, wish, wishEnd] = placesIn(words, [from, to, from + at[0], from + at[0] + at[1]]);
      return shorten(words.slice(start, end), [wish - start, wishEnd - wish]);
    }
  }
  return null;
}

// Where these places of the line that was searched are in the words that still have their joiners. Two spaces
// with nothing but joiners between them are one there.
function placesIn(words: string, places: number[]): number[] {
  if (words.search(JOINERS) < 0) return places;
  const at: number[] = [];
  let last = '';
  for (let i = 0; i < words.length; i++) {
    const c = words[i];
    if (c === '\u200c' || c === '\u200d' || c === '\ufe0e' || c === '\ufe0f' || (c === ' ' && last === ' ')) continue;
    at.push(i);
    last = c;
  }
  at.push(words.length);
  return places.map(place => at[place]);
}

// The words around the wish, cut between words, never inside an emoji.
function shorten(sentence: string, [from, length]: [number, number]): string {
  const start = sentence.length - sentence.trimStart().length;
  const end = sentence.trimEnd().length;
  if (end - start <= MAX_SHOWN) return sentence.slice(start, end);
  let a = Math.max(start, Math.min(from - Math.max(20, Math.floor((MAX_SHOWN - length) / 2)), end - MAX_SHOWN));
  let b = Math.min(end, a + MAX_SHOWN);
  const space = sentence.indexOf(' ', a);
  if (a > start && space >= 0 && space < Math.min(from, a + 20)) a = space;
  if (b < end) {
    const last = sentence.lastIndexOf(' ', b);
    if (last > Math.max(from + length, b - 20)) b = last;
  }
  for (const m of sentence.matchAll(EMOJI)) {
    const first = m.index ?? 0;
    const next = first + m[0].length;
    if (first < a && a < next) a = next;
    if (first < b && b < next) b = first;
  }
  return `${a > start ? '…' : ''}${sentence.slice(a, b).trim()}${b < end ? '…' : ''}`;
}

// --- What counts ---------------------------------------------------------------------------------------

interface Rule {
  ask: RegExp;
  plain?: boolean; // a long dash is no hyphen in a plain word: "Translation of this fic—reposting is not allowed"
  only?: RegExp; // nothing but these may stand in the first group of `ask`
  about?: RegExp; // what the sentence has to speak of besides
  before?: RegExp; // the same, but up to the end of `ask`: "no AI in my stories" is not "do not give my stories to AI"
}
interface Subject {
  rules: Rule[];
  not?: RegExp; // a sentence with this asks for nothing
}

function askIn(sentence: string, own: string): [number, number] | null {
  // "re–posting" and "AI–training" are one word with any dash.
  const dashed = sentence.replace(/(?<!\b(?:re|a\.?i\.?))-/g, (sign, at) => (/[\u2012-\u2015]/.test(own[at]) ? '\u2014' : sign));
  for (const { rules, not } of SUBJECTS) {
    if (not?.test(sentence)) continue;
    for (const { ask, plain, only, about, before } of rules) {
      if (about && !about.test(sentence)) continue;
      const text = plain ? dashed : sentence;
      ask.lastIndex = 0;
      for (let m = ask.exec(text); m; m = ask.exec(text)) {
        const said = !before || before.test(sentence.slice(0, m.index + m[0].length));
        if (said && (!only || !(m[1] ?? '').replace(only, ''))) return [m.index, m[0].length];
        ask.lastIndex = m.index + 1;
      }
    }
  }
  return null;
}

// Nothing is sent to the rules without one of these: what they call a translation or an AI has to be here too.
const SUBJECT =
  /translat|deepl|tradu|перев|ubersetz|翻|译|譯|汉化|漢化|번역|\bais?\b|a\.i|\bi\.?as?\b|\bkis?\b|gpt|llm|deepseek|notebooklm|chat ?bot|intell?igen|language model|machine learning|sprachmodell|人工|模型|知能|[机機]器[学學][习習]|機械学習|인공|챗봇|기계 ?학습|нейро|чатгпт|(?:^|[^а-я])ии(?![а-я])|интеллект|машинн/;
// The same for a sentence: the rules are far slower than this search, and most sentences of a long note have no such
// word. Some rules take an "ai" at the end of a name, too ("OpenAI").
const IN_SENTENCE = new RegExp(`${SUBJECT.source}|ai(?![a-z])`);

const rule = (ask: string, more: Omit<Rule, 'ask'> = {}): Rule => ({ ask: new RegExp(ask, 'g'), ...more });

// "Translation from English, copying prohibited" is about a translation that exists. So between what is refused
// and its refusal stand plain words, or a list with an "and": "translation, copying and sharing prohibited".
const PLAIN = ' ';
// Up to `n` words, none of which turns the sentence round. Words and what stands between them share no
// character, so a long text costs no more than its length. `hyphen` is one that a plain word may hold.
const upTo = (n: number, turns: string, hyphen: string, letters = "\\w'", between = ' ,/&+.;:()|-') => {
  const word = between === PLAIN ? `[${letters}]+(?:${hyphen}[${letters}]+)*` : `[${letters}]+`;
  return `(?:[${between}]+(?!(?:${turns})(?![${letters}]))${word}){0,${n}}`;
};
// The hyphen in "my Spider-Man fics", with one of `own` a few words before it, and the one in "one-shot", "re-post" and the
// like. Any other may be part of a label, as in "Traducción inglés-español no autorizada".
const HYPHENED = 'one(?=-shot)|fan(?=-fic)|third(?=-party)|non?(?=-autori)|ci(?=-des)|re|mini|ре|мини|макси|фан(?=-фик)';
const near = (own: string, letters = "\\w'") => `(?<=(?<![${letters}])(?:${HYPHENED})| (?:${own}) (?:[${letters}-]{1,40} ){0,4}[${letters}-]{1,40})-`;
const withOthers = (what: string, and: string) => `(?:(?:, (?:${what})\\b){0,4},? ?(?:(?:${and}) |[/&+] ?)(?:${what})\\b)?`;

// "Prohibido copiar, traducir o resubir": after a comma a verb counts in the middle of a list, behind one of its own kind.
// "Ich will nicht zu viel verraten, übersetzt und gepostet von mir" goes on with something else there, and so does a noun
// ("No acepto peticiones, traducciones en curso").
const amid = (like: string, word: string, and: string) =>
  `, ?${word}(?<=${like}, ?${word})(?=[,/]| (?:${and}) |[.!)]*$)`;

// English

const EN_TURNS =
  "but|however|though|although|except|unless|if|when|because|before|after|until|ask|feel|free|welcome|fine|okay|ok|can|could|will|is|are|was|were|isn't|aren't|wasn't|weren't|am|has|had|i|i'm|i'll|we|they|he|she|who";
const EN_HYPHEN = near('my|our|this|these');
const en = (n: number, between?: string) => upTo(n, EN_TURNS, EN_HYPHEN, undefined, between);
// Where a request begins. "The jokes do not translate" is none, nor is "some words, like saudade, do not".
const HEAD = "(?:^|[^\\w ',] ?|\\b(?:please|pls|plz|kindly),? )";
// "I write in Spanish and never translate my works" is none either.
const INNER =
  "(?:^|[^\\w '] ?|\\b(?:please|pls|plz|kindly|everyone|people|guys) |(?<!\\b(?:i|we)\\b[^.!?]{0,120})\\b(?:and|but|or|so|also|just|again|then) )";
const DONT = "(?:(?:do not|don'?t|donot)(?:,? (?:ever|even|you dare|under any circumstances),?)?|never)";
const YOU_MAY_NOT =
  "\\byou (?:(?:may|must|shall) not|are not (?:allowed|permitted|authori[sz]ed) to|(?:do not|don'?t) have (?:\\w+ ){0,2}permission to)";
const NOT = "\\b(?:not|never|nor|don'?t|won'?t|can'?t|cannot|no longer|no circumstances (?:do|will|shall))";
const ASKED = '(?:permission|consent|asking|authori[sz]ation|approval|agreement)';
const REUSE =
  '(?:re-?posts?|re-?upload|upload|copy|steal|plagiari[sz]e|share|post|publish|re-?publish|re-?distribute|distribute|reproduce|re-?print|re-?use|use|take|download|save|adapt|remix|podfic|record|convert|edit|modify|alter|change|rewrite|continue|archive|print|bind|sell|scrape|host|claim|cross-?post|screenshot|borrow|feed|put|input|train|summari[sz]e)';
const REUSING =
  '(?:re-?post(?:s|ing)?|re-?upload(?:s|ing)?|uploading|copying|copies|plagiari[sz](?:m|ing)|stealing|sharing|(?:re-?)?distribut(?:ion|ing)|re-?productions?|re-?printing|publishing|podfics?|podficcing|remix(?:es|ing)?|edits|editing|adaptations?|conversions?|scraping|screenshots|downloads|downloading|printing|binding|selling)';
const COPYING = `(?!edit|download|print)${REUSING}`;
const SUCH = '(?:(?:more|further|other|unauthori[sz]ed|machine|ai|google) ){1,2}';
const HEAD_OF_NO = "(?:^|[^\\w '] ?|\\b(?:please|pls|absolutely|strictly|so|and|but) )";
const REFUSED = "(?:(?:not|isn't|aren't) (?:allowed|permitted|authori[sz]ed|okay|ok|welcome|wanted)|prohibited|forbidden|banned)";
const PERMITTED = '(?:allowed|permitted|authori[sz]ed)';
const NOT_TO_BE = `not (?:(?:${PERMITTED} )?to )?be`;
// "No copies or translations yet", "… needed"
const NONE_THERE = '(?![^.!?]{0,40}\\b(?:needed|necessary|required|available|provided|given|included|exists?|yet|so far|i know)\\b)';
// "No translations, thank you", but not "No translation, thanks for reading!" or "… thanks to Google"
const THANKS =
  ',? (?:thanks|thank you)(?=$|[^\\w ]| [^\\w]| (?:and|in advance|a lot|(?:so|very) much|kindly|for (?:your )?(?:understanding|respecting|cooperation|not))\\b)';
const STRICTLY = '(?:(?:is|are) )?(?:(?:also|strictly|expressly|absolutely|explicitly|completely|hereby) )*';
const MY = "\\b(?:my|mine|this|these|their)\\b";
// "This may not be perfectly translated, sorry!"
const HOW_WELL =
  '(?:well|badly|poorly|easily|directly|perfectly|flawlessly|properly|adequately|accurately|correctly|exactly|literally|faithfully|precisely|professionally|expertly|fluently|smoothly|naturally|nicely|beautifully|word[ -]for[ -]word)';
// "Do not translate the Elvish", "… without credit": about a word, or how it is to be done. Not so "… even with credit".
const NOT_ALL =
  `(?! (?:it |this |that )?(?:${HOW_WELL}|freely)\\b)` +
  `(?! (?:this|that|these|those|any|my) (?:words?|phrases?|names?|terms?|titles?|lines?|parts?|bits?|sentences?|jokes?|puns?|lyrics)\\b)` +
  `(?! (?:(?!with|even\\b)\\w+ ){0,4}with(?:out)? (?!or )(?:(?!${ASKED})\\w+ ){0,3}(?:credit|link|tag|mention|telling|letting)(?!.*\\b${ASKED}))`;
const WORK =
  '(?:works?|fics?|fanfics?|fan ?fictions?|stor(?:y|ies)|writings?|texts?|content|series|chapters?|fanworks?|creations?|stuff)';
const MY_WORK = `\\b(?:my|this|these|our|their|any of the) (?:\\w+ ){0,2}${WORK}\\b`;
const THE_WORK = `(?:(?:my|our|the|any)(?: of my)? (?:\\w+ ){0,2}${WORK}|mine|this|these|it|them|any of (?:my|this|these|it)|(?:fan)?fics?|works|stories|anything i)`;
const WITHOUT = `(?:unless|(?:without|w/o) (?:my|me|(?:\\w+ ){1,3}me|(?:[\\w']+ ){0,4}${ASKED}))`;
const EVEN_WITH = "(?:with or without|even (?:if|with) (?:[\\w']+ ){0,5}(?:credit|link|tag|mention|ask|permission)\\w*)";
// After "translate": the work, or nothing of its own. "You may not translate his curses" is part of a story.
const ALL = `(?=$|[^\\w ]| [^\\w]| (?:${THE_WORK}|${WITHOUT}|or|and|nor|into|anywhere|elsewhere|here|either|please|thanks?|at all|${EVEN_WITH}|(?:for|on|to|in|via|using|with|through) (?:any|other|another|your|ai|google|machine|deepl|chat ?gpt))\\b)`;
// "You cannot translate this feeling" is no refusal, nor is "None of the runes can be translated". So with "cannot" the work
// has to be named, or what else is not to be done with it, and nothing may follow that says how or into what.
const YOU_CANNOT = "(?<!\\b(?:if|when) )\\byou (?:can ?not|can't)";
const AND = '(?:,? (?:and/or|or|and|nor) | ?[,/&+] ?)';
const LEAVE = `(?:without|w/o) (?:[\\w']+ ){0,4}${ASKED}`;
const MINE = `(?:my|our) (?:\\w+ ){0,2}${WORK}`;
const THIS_ONE = '(?:this|these) (?:works?|fics?|fanfics?|fan ?fictions?|stor(?:y|ies)|series)';
// "The title of my fic can't be translated", "It's a shame that my works can't be translated"
const NOT_OF = '(?<!\\b(?:of|in|into|from|for|to|with|on|by|about|behind|(?:sad|shame|pity|says?)(?: that)?) )';
const PUBLISH = '(?:re-?post|(?:re-?)?(?:upload|publish|distribute)|plagiari[sz]e|podfic)';
const PUBLISHED = '(?:re-?posted|(?:re-?)?(?:uploaded|published|distributed)|plagiari[sz]ed|copied|stolen|shared|used)';
const NO_MORE = `${NOT_ALL}(?=$|[^\\w ']| [^\\w]| (?:or|nor|and ${PUBLISH}|anywhere|elsewhere|at all|please|unless|${LEAVE}|(?:into|to|in|on|for|by) (?:any|other|another))\\b)`;
const TRANSLATOR =
  '(?:google translate|deepl|machine translat\\w+|(?:auto |online )?translators?|translation (?:apps?|software|tools?|sites?|programs?|engines?))';
// What is not to go through one of these: "this Latin", "this fic's Irish" and "these lines" are phrases of the story.
const NOT_THROUGH_ONE = `(?:any of )?(?!\\w+ \\w+ texts?\\b)${MY_WORK}(?!')`;
// "This may not be translated in the best way."
const NOT_HOW = '(?! (?:the|an?)\\b(?! (?:\\w+ ){0,2}languages?\\b))';
const WANT_NOT = "\\b(?:i|we) (?:\\w+ )?(?:do not|don'?t) want";
const RULES_OF_OTHERS =
  '\\boriginal (?:author|writer|creator|poster|artist|work|fic|story)|\\b(?:rules?|guidelines|participants?|submissions?|entries)\\b(?=.*\\b(?:no|not|don\'?t|never)\\b)';

// "AI art", "AI comments", "AI supporters": not about what is done with the work.
const AI_MADE =
  '(?!(?:[- ](?:generated|written|made|assisted))?[- ](?:comments?|art|artworks?|images?|pictures?|covers?|reviews?|slop|fics?|stories|writing|works|characters?|au|trolls?|detect(?:ors?|ion)|checkers?|bros?|users?|fans?|lovers?|hate(?:rs?)?|bashing|supporters?|enthusiasts?|apologists?|artists?|authors?|writers?)\\b)';
const AI = `(?<![\\w'])(?:(?:any|an?|your|generative|gen) ){0,4}(?:ais?|a\\.i\\.?|artificial intelligences?|chat ?gpt|gpt|llms?|(?:large )?language models?|machine learning|chat ?bots?|c(?:haracter)?\\.ai|notebooklm|deepseek)(?![\\w']|-(?:chan|kun|san|sama))${AI_MADE}`;
// "Do not use AI to comment on my works" is about what somebody makes with it.
const NOT_TO_MAKE =
  '(?! (?:to|for) (?:writ|mak|creat|generat|draw|comment|leav|repl|(?:fan ?)?art\\b|covers?\\b|illustrat|images?\\b|pictures?\\b))';
const AI_USE = '(?:training|scraping|scrapers?|learning|data ?mining|mining|datasets?)';
// "Conan must keep Ai away from this case": with a small i it can be a name. It counts as an AI beside what is done with
// one, where the sentence speaks of leave or of the author's works, and in the scripts that write such a name otherwise.
const NAME = /(?<![\w'])Ai(?![\w'])/g;
const SURELY_AI = new RegExp(
  `\\b(?:us(?:ed?|ing|age)(?: (?:this|these|it)(?: ${WORK})?)?(?: (?:of|for|by|in|with|on))?|any|an|your|other|(?<!run )into|through) ai\\b|\\bai[- ]${AI_USE}\\b|train|scrap|generat|\\bfe?ed|upload|translat|consent|permission` +
    `|(?<!\\bin )\\b(?:my|our) (?:\\w+ ){0,2}${WORK}\\b|[\\u0400-\\u04ff\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af]`,
);
const withoutNames = (own: string, sentence: string) =>
  own.search(NAME) < 0 || SURELY_AI.test(sentence) ? sentence : fold(own.replace(NAME, 'xx'));
// "Works written with AI" is about how they were made, "to bash AI" about what is thought of it.
const TO_AI = `(?<!\\b(?:written|made|created|generated|produced|drawn|done|hat(?:e|ing)) )(?:to|into|in|through|for|with|by|on|onto|via|using|as|train|training|teach|teaching) (?:(?!the |bash|mock|attack|defend|critici|hate|hating|insult|sham|slander|harass)\\w+ ){0,3}?${AI}`;
const USED =
  '(?:us(?:ed?|ing|age)|fe?ed(?:ing)?|put(?:ting)?|(?:re-?)?upload(?:ed|ing)?|enter(?:ed|ing)?|input(?:t?ed|t?ing)?|insert(?:ed|ing)?|run(?:ning)?|scrap(?:ed?|ing)|submit(?:ted|ting)?|cop(?:y|ied|ying)|past(?:ed?|ing)|shar(?:ed?|ing)|giv(?:en?|ing)|train(?:ed|ing)?|learn(?:ing)?|process(?:ed|ing)?|steal(?:ing)?|stolen|tak(?:en?|ing)|translat(?:ed?|ing)|includ(?:ed?|ing)|re-?post(?:ed|ing)?)';
const CONSENT =
  "(?:consent|agree(?! with)|allow|permit|authori[sz]e|approve(?: of)?|want|(?:give|grant)(?: \\w+){0,4} (?:permission|consent|authori[sz]ation|rights?))";
const FEEDING = '(?:feeding|putting|uploading|using|inputting|entering|running|scraping|training|sharing|giving)';
const AND_OTHERS = withOthers(`(?:any |the )?(?:${REUSING}|${FEEDING}|${AI_USE}|translat(?:ions?|ing))`, 'and|or|nor');
const IS_REFUSED = ` ${STRICTLY}${REFUSED}\\b(?! by| to be)`;
// "A world where translation is forbidden"
const NOT_WHERE = '(?<!\\bwhere (?:\\w+ )?)';

const ENGLISH: Subject[] = [
  {
    not: new RegExp(
      `${RULES_OF_OTHERS}|\\bfeel free to|\\b(?:welcome|free) to (?:\\w+ ){0,3}translate|\\byou (?:may|can|could) (?!not)(?:\\w+ )?translate` +
        '|(?<!\\bno [\\w/ ]{0,30})\\btranslations?(?: (?:and|or) \\w+)?(?: (?:is|are))?(?: (?!not)\\w+)? (?:welcome|fine|okay|ok|allowed)\\b' +
        '|\\b(?:(?:this|my|the|our|these|his|her|their)(?: (?!or|and|nor)\\w+)?|(?:re-?)?post(?:s|ing)?|share|sharing|upload(?:ing)?|authori[sz]ed) (?:of )?(?:fan ?)?translations?\\b(?! of (?:my|this|these|any))' +
        `|\\b${REUSING} (?:of )?(?:any |such )?translations?\\b(?! of (?:my|these|any))` +
        '|\\btranslated from\\b|\\bnot (?:like (?:i|we)|true)\\b|(?<!\\bi )\\b(?:said|says|begs|begged|warns|warned)\\b',
    ),
    rules: [
      rule(`${HEAD}${DONT} (?:google |machine )?translate\\b${NOT_ALL}${ALL}`),
      rule(`${INNER}${DONT} (?:google |machine )?translate${NOT_ALL} (?:${THE_WORK}|${WITHOUT})\\b`),
      rule(`${INNER}${DONT} ${REUSE}\\b${en(14)}[ ,/&+-]+(?<!google )translate\\b${NOT_ALL}`),
      rule(`(?:^|[^\\w '] ?)no (?:(?:machine|ai|google|further|other) )?translat(?:ions?|ing)${NONE_THERE}(?=(?:,? please|${THANKS}|,? ${EVEN_WITH}| of any kind(?=$|[^\\w ,]|,? (?:please|thanks?|or|nor|without|(?:(?:is|are) )?${PERMITTED})\\b)| (?:(?:is|are) )?(?:allowed|permitted|authori[sz]ed)| ${LEAVE}| of my| of (?:this|these) (?:works?|fics?|stor)| whatsoever| at all|(?: or| and| nor|,|/| &) ?(?:no )?${REUSING})\\b)`),
      rule(`${HEAD_OF_NO}no ${COPYING}\\b${en(8)}[ ,/&+.-]+(?:or|nor|no) translat(?:ions?|ing|e)\\b${NOT_ALL}${NONE_THERE}(?!:| (?:software|was|were|has|have|(?:is|are)(?! ${PERMITTED})|of (?!my|this|these|any|it))\\b)`),
      rule(`${HEAD_OF_NO}no ${COPYING}\\b${en(8)}[ ,/&+-]+translat(?:ions?|ing|e)\\b${NOT_ALL}${NONE_THERE}(?=$|[^\\w :-]| [^\\w:-]| (?:and|or|nor|without|of (?:my|this|these)|please|thanks?|allowed|permitted|at all|whatsoever|anywhere|elsewhere|to|into|on)\\b)`),
      rule("(?:^|[^\\w '] ?)no unauthori[sz]ed translat(?:ions?|ing)\\b"),
      rule(`\\bplease,? no (?:(?:\\w+(?:,|/| or| and) ?){0,2}\\w+(?:/| or| and) ?)?translat(?:ions?|ing)\\b${NOT_ALL}(?! (?:requests?|questions?|corrections?|complaints?|offers?|comments?|errors?|mistakes?|advice|tips?|notes?|suggestions?|critiques?|criticism|nitpick\\w*|help|is|are|was|were|in (?:the |my |your )?(?:comments?|reviews?))\\b)`),
      // "Please no more translation jokes" and "Please no hate, Google translation!" speak of something else.
      rule(`\\bplease,? no (?:(?:\\w+(?:,|/| or| and) ?){0,2}\\w+(?:/| or| and) ?)?${SUCH}translat(?:ions?|ing)\\b(?: (?:of )?(?:any of )?(?:${MY_WORK}|this(?: one)?|these|it|mine)\\b)?${NO_MORE}`),
      // After a comma it can be the next clause: "Please no spoilers, translations are at the end."
      rule(`\\bplease,? no (?:\\w+(?:,|/| or| and) ?){1,3}translat(?:ions?|ing)\\b${NOT_ALL}(?=$|[^\\w :-]| [^\\w:-]| (?:or|nor|and ${COPYING}|please|at all|whatsoever|${LEAVE})\\b)`),
      rule(`${NOT_WHERE}\\btranslat(?:ions?|ing)\\b(?! (?:of )?the (?!work|story|fic|text))${AND_OTHERS}${en(10, PLAIN)}${IS_REFUSED}`, { plain: true }),
      rule(`\\btranslating (?:my|these|any)\\b${en(12)}${IS_REFUSED}`),
      rule(`(?:(?:^|[^\\w '] ?|${MY_WORK} |\\b(?:fics?|works|stor(?:y|ies)|this|mine) )(?:(?:may|must|shall|is|are) )?${NOT_TO_BE}|${MY_WORK} (?:should not|shouldn't) be)\\b${en(12)}[ ,/&+-]+(?<!\\b${HOW_WELL}[ -])translated(?=$|[^\\w ]| (?:or|and|nor|without|into|to|in${NOT_HOW}|by|for|on|anywhere|elsewhere|at all)\\b)`),
      rule(`${NOT_OF}\\b${MINE} (?:can ?not|can't) be\\b${en(12)}[ ,/&+-]+(?<!\\b(?:${HOW_WELL}|fully|really|truly)[ -])translated${NO_MORE}`),
      rule(`${NOT_OF}\\b${THIS_ONE} (?:can ?not|can't) be (?:\\w+${AND}){0,3}(?:${PUBLISHED}${AND}(?:\\w+${AND}){0,3}translated|translated(?:${AND}(?:\\w+${AND}){0,3}${PUBLISHED}| ${LEAVE}))\\b`),
      rule(`\\b(?:none|no (?:parts?|portions?)) of (?:${MINE}|${THIS_ONE})\\b${en(4)} (?:may|can|shall|should|must|(?:is|are) to) (?:\\w+ )?be\\b${en(12)}[ ,/&+-]+(?<!\\b${HOW_WELL}[ -])translated${NO_MORE}`),
      rule(`\\b(?:can ?not|can't|should not|shouldn't) be ${REUSE}(?:e?d|ed)?\\b${en(10)}[ ,/&+-]+translated\\b`),
      rule(`${NOT}(?: \\w+){0,4} (?:consent|agree(?! with)|allow(?! (?:me|us)\\b)|permit|authori[sz]e|approve(?: of)?|(?:give|grant)(?: \\w+){0,4} (?:permission|consent|authori[sz]ation|rights?))\\b${en(24)}[ ,/&+-]+translat(?:ed|ions?|ing|e)\\b`, {
        about: new RegExp(`${MY_WORK}|\\b(?:author|writer|creator)\\b(?! who\\b)|(?:^|[^\\w '] ?|\\b(?:i|we) (?:\\w+ )?)(?:do not|don'?t|will not|won'?t|cannot|can'?t|never|no longer)\\b`),
      }),
      rule(`${YOU_MAY_NOT}\\b${en(10)}[ ,/&+-]+translate\\b${NOT_ALL}${ALL}`),
      rule(`${YOU_CANNOT} (?:\\w+${AND}){0,5}translate(?:${AND}\\w+){0,5} (?:${LEAVE}|(?:any of )?(?:${MINE}|${THIS_ONE})${NO_MORE})`),
      rule(`${YOU_CANNOT} (?:\\w+${AND}){0,3}(?:${PUBLISH}${AND}(?:\\w+${AND}){0,3}translate|translate${AND}(?:\\w+${AND}){0,3}${PUBLISH})(?: (?:this|it|them))?${NO_MORE}`),
      rule(`${YOU_CANNOT} (?:\\w+${AND}){0,3}(?:${PUBLISH}|copy|steal|take|share|use) (?:any of )?(?:${MINE}|${THIS_ONE})${en(8)}${AND}translate(?: (?:this|it|them))?${NO_MORE}`),
      rule(`\\b(?:permission|consent) (?:is |has )?not (?:been )?(?:granted|given)\\b${en(8)}[ ,/&+-]+translat(?:e|ions?|ing)\\b`),
      rule(`\\bunder no circumstances\\b${en(12)}[ ,/&+-]+translat(?:ed?|ing)\\b`),
      rule(`\\b(?:i would|i'd)(?: \\w+){1,3} (?:you|people|readers|others|everyone) (?:did not|didn't|do not|don't|would not|not)\\b${en(4)}[ ,/&+-]+translate\\b${NOT_ALL}${ALL}`),
      rule(`${WANT_NOT} (?:my|this|these|any of my)\\b${en(12)}(?:(?<=\\b(?:this|these|be|being|get|or|and|nor|${WORK}))[ ,/&+-]+|[,/&+-] ?)translated\\b`),
      rule(`${WANT_NOT} (?:any ?(?:one|body)|people|others|you)\\b${en(12)}[ ,/&+-]+translat(?:e|ing)\\b${NOT_ALL}${ALL}`),
      rule(`${WANT_NOT} (?:any\\b${en(4)}[ ,/&+-]+)?translations?\\b(?= of (?:my|this|these)\\b|$|[^\\w ]| (?:or|and|nor|without|at all|please)\\b)`),
      rule(`\\b(?:i|we) (?:(?:hereby|also|do|therefore|strictly|explicitly|expressly|absolutely|completely|specifically) ){0,2}(?:forbid|prohibit|refuse(?! to)|object to|disallow)\\b${en(16)}[ ,/&+-]+translat(?:ions?|ing|ed|e)\\b`),
      rule(`\\b(?:please|kindly) (?:(?!never|not)\\w+ )?(?:refrain from|abstain from|stop|avoid)\\b${en(10)}[ ,/&+-]+translating\\b${NOT_ALL}${ALL}`),
      rule(`\\bask(?: that)? (?:you|people|everyone|readers|all)\\b(?: to)?(?: please)? (?:do not|don'?t|not|never)\\b${en(10)}[ ,/&+-]+translate\\b${NOT_ALL}${ALL}`),
      rule(`${INNER}${DONT} (?:put|run|throw|feed|read|paste) (?:${NOT_THROUGH_ONE}|(?:it|(?:any of )?(?:this|these))(?= (?:through|into|in|to|with)\\b))${en(8)} ${TRANSLATOR}\\b`),
      rule(`${INNER}${DONT} use (?:\\w+ )?${TRANSLATOR} (?:on|for|with|to read) ${NOT_THROUGH_ONE}`),
    ],
  },
  {
    not: new RegExp(RULES_OF_OTHERS),
    rules: [
      rule(`(?:${INNER}${DONT}|${YOU_MAY_NOT}) (?:${REUSE}|enter|insert|submit|give(?! in\\b)|paste|plug|run|send|add|expose|subject|process|hand|throw|dump|translate|store|make|turn)(?= (?:${THE_WORK}|any (?:part|portion)s? of|to|in|into|through|for|or|and|nor|anything|everything)\\b|[,/&])${en(16)}[ ,/&+-]+${TO_AI}`),
      rule(`(?:${INNER}${DONT}|${YOU_MAY_NOT}) use ${AI}${NOT_TO_MAKE}(?:[ ,/]+[\\w'-]+){0,8}? (?:on|with|for|to|\\w+e?|or|and) (?:(?:any|parts?|all) of )?(?:my|this|these) (?:\\w+ )?(?:works?|fics?|fanfics?|fan ?fictions?|stor(?:y|ies)|writings?|texts?|chapters?|series|content)\\b`),
      rule(`${YOU_CANNOT} (?:\\w+${AND}){0,4}(?:${REUSE}|enter|insert|submit|give|paste|run|send|process|translate) (?:any of )?${MINE}\\b${en(10)}[ ,/&+-]+${TO_AI}`),
      rule(`${YOU_CANNOT} use ${AI}${NOT_TO_MAKE} (?:on|with|for|to \\w+) (?:any of )?${MINE}\\b`),
      rule(`${INNER}${DONT} (?:train|teach) ${AI} (?:\\w+ ){0,3}(?:on|with|using|from|off) (?:any of )?(?:my|this|these)\\b`),
      rule(`${NOT}(?: \\w+){0,4} ${CONSENT}\\b${en(16)}[ ,/&+-]+${USED}\\b${en(16)} ${TO_AI}`, { about: new RegExp(MY_WORK) }),
      rule(`${NOT}(?: \\w+){0,4} ${CONSENT}(?: \\w+){0,2} ${AI}(?! to be (?!trained\\b|used (?:on|with|for) (?:any of )?(?:my|this|these)\\b))${en(4)}[ ,/&+-]+${USED}\\b${en(8)}[ ,/&+-]+${MY_WORK}`),
      rule(`${NOT}(?: \\w+){0,4} ${CONSENT}\\b${en(10)}[ ,/&+-]+${AI}[- ]${AI_USE}\\b`),
      rule(`${NOT}(?: \\w+){0,4} ${CONSENT}(?: \\w+){0,3} (?:use|usage|forms?|kinds?) of ${AI}${NOT_TO_MAKE}${en(6)} (?:on|with|for|to \\w+) (?:any of )?${MY_WORK}`),
      rule(`${NOT}(?: \\w+){0,4} ${CONSENT}(?: \\w+){0,3} (?:any ?one|any ?body|people|others|readers|you)(?: to)? us(?:e|ing) ${AI}${NOT_TO_MAKE}${en(6)} (?:on|with|for|to \\w+) (?:any of )?(?!their\\b)${MY_WORK}`),
      rule(`\\b(?:author|writer|creator) (?:\\w+ )?(?:does not|doesn'?t) (?:consent to|allow|permit|give (?:\\w+ )?(?:permission|consent) (?:for|to)) (?:(?:this|it) (?:to be|being) )?(?:\\w+ ){0,3}${AI}`),
      rule(`\\b(?:i|we) (?:(?:hereby|also|do|therefore|strictly|explicitly|expressly|absolutely|completely|specifically) ){0,2}(?:forbid|prohibit|refuse(?! to)|object to|opt out of|disallow)\\b${en(20)}[ ,/&+-]+${AI}`, { before: new RegExp(MY) }),
      rule(`\\b(?:i|we) (?:\\w+ )?(?:forbid|prohibit|disallow)\\b${en(6)} ${AI} (?:from|to)\\b${en(6)} ${MY_WORK}`),
      rule(`(?:\\b|\\bcan)${NOT_TO_BE} (?:\\w+ )?${USED}\\b${en(20)} ${TO_AI}`, { about: new RegExp(MY_WORK) }),
      rule(`\\b(?:none|no (?:parts?|portions?)) of (?:my|this|these|the)\\b${en(6)} (?:may|can|shall|should|must|(?:is|are) to) (?:\\w+ )?be\\b${en(16)} ${TO_AI}`),
      rule(`(?:^|[^\\w '] ?|\\b(?:please|pls|absolutely|strictly|and|or) )no (?:\\w+[ ,/]+){0,4}?${AI}[- ]${AI_USE}\\b(?! (?:data|was|were|has|have|is|could|can|will|would|arc|montage|used|involved|needed)\\b)`),
      rule(`(?:^|[^\\w '] ?|\\b(?:please|pls|absolutely|strictly|and|or) )no ${FEEDING}\\b${en(12)}[ ,/&+-]+${AI}`, { before: new RegExp(MY) }),
      rule(`(?:^|[^\\w '] ?|\\b(?:is|are) )not (?:to be used )?(?:for|to train|for training|for use (?:in|by|with))(?: \\w+)? ${AI}`),
      // "In this story AI is forbidden" is about the world of the story.
      rule(`${NOT_WHERE}${AI}(?:[- ]${AI_USE}\\b)?${AND_OTHERS}${en(10, PLAIN)}${IS_REFUSED}(?! in\\b)`, { plain: true, about: new RegExp(`(?<!\\bin )${MY_WORK}|${AI}[- ]${AI_USE}\\b`) }),
      rule(`${AI} (?:(?:may|must|shall|should|can) ?not be|(?:is|are) ${NOT_TO_BE}) (?:trained|used) (?:on|with|for) (?:any of )?(?:my|this|these)\\b`),
      rule(`${NOT} (?:give|grant) ${AI} (?:any )?(?:permission|consent|rights?|access) to\\b${en(6)}[ ,/&+-]+${MY_WORK}`),
      rule(`\\bkeep (?:my|this|these)\\b${en(5)} (?:out of|away from|off) ${AI}`),
      rule(`\\bkeep ${AI} (?:\\w+ )?(?:away from|off|out of|far from) (?:of )?(?:my|this|these)\\b`),
      rule(`\\b(?:refrain from|abstain from|stop|quit) ${FEEDING}\\b${en(12)}[ ,/&+-]+${AI}`, { before: new RegExp(MY) }),
      rule(`\\b(?:refrain from|abstain from|stop|quit) using ${AI} (?:on|with) (?:any of )?${MY_WORK}`),
    ],
  },
];

// Chinese. What stands between the "no" and the verb is made of a few words; anything else there ("催翻译",
// "介意翻译错误") makes it another sentence. Written here in simplified characters only: `zh` lets each of these
// stand for its traditional form too. None may be put into a [class].

const PAIRS =
  '请請谢謝绝絕严嚴许許权權开開个個区區类類识識鉴鑒别別处處称稱监監软軟断斷无無经經译譯机機汉漢转轉载載运運传傳创創编編写寫盗盜袭襲复複业業发發图圖录錄声聲贩販卖賣续續养養喂餵输輸进進丢丟训訓练練学學习習数數据據资資语語这這该該网網将將为為给給来來让讓对對与與并並随隨径徑欢歡赛賽动動征徵总總结結扩擴们們内內说說统統暂暫愿願绘繪获獲于於制製布佈参參准準台臺时時没沒爱愛话話诗詩记記页頁张張词詞舍捨贴貼贝貝窃竊';
const zh = (pattern: string) =>
  pattern.replace(/[\u4e00-\u9fff]/g, c => {
    const at = PAIRS.indexOf(c);
    return at >= 0 && at % 2 === 0 ? `[${c}${PAIRS[at + 1]}]` : c;
  });
// "他拒绝翻译这句话" is part of a story, and so is "翻译这封信" (ZH_OBJECT).
const ZH_NO = zh(
  '(?:请勿|切勿|勿|(?<!不|没|没有|未)(?:禁止|严禁|谢绝)|(?<=^|[^\\u3400-\\u9fff]|文|品|篇|作者|本人|我|决|決|律|并|且|也|均|概|皆|都)拒绝|(?<!巴|恨|舍|怪)不得|(?<!可)不可(?!能|思|避|或|爱|不|否|言|说|用)|(?<!他|她|它|我|你|要)不要|不允许|不准|不许|不授权|不接受|不开放|不同意|(?<!特|分|个|区|性|类|识|鉴|鑑|辨)别(?!的|人|处|名|称)|杜绝|(?<!不|自|监|囚|软|拘)禁)',
);
const ZH_LIST = new RegExp(
  zh(
    '未经|无断|任何人?|一切|所有|形式|方式|目的|途径|授权|允许|许可|同意|擅自|私自|随意|自行|将|把|给|为|被|使用|用于|用作|用来|用|拿去|拿|去|来|进行|以及|以|和|与|或者|或|及|跟|并|且|也|等|利用|提供|让|对|行为|本人|本文|本篇|此文|这篇|该文|全文|文章|文字|文本|作品|内容|小说|小説|同人文?|本作品?|文|我们|我|的|地|之|其他|其它|平台|网站|外站|语言|转载|转|搬运|搬|二传|二改|二创|二次|改编|改写|修改|篡改|改|盗用|盗文|抄袭|抄|复制|商用|商业|用途|传播|上传|发布|引用|借鉴|借鑑|截图|录音|配音|有声|出版|印刷|打印|下载|贩卖|融梗|洗稿|续写|仿写|模仿|投喂|喂食|喂|输入|丢|放|进|入|到|至|训练|学习|抓取|爬取|生成|人工|机器|模型|数据集?|资料|ai|翻译|机翻|汉化',
  ) + '|[ 、,/&+·・|()[\\]{}*~.\\-\\ufffc【】]',
  'g',
);
const ZH_ALL = zh('(?:一律|一概|均|都|皆|概|全部|全|统统|暂时?|也)*');
const ZH_STOP = '(?=$|[^\\w:\\u3400-\\u9fff])';
const ZH_TRANSLATE = zh('(?:翻译|机翻|汉化)');
const ZH_AI = zh('(?:生成式)?(?:ai|人工智能|人工智慧|大(?:语言)?模型|chatgpt|gpt|deepseek|机器学习)');
const ZH_AI_USE = zh('(?:训练|学习|投喂|喂养|抓取|爬取|翻译|机翻|续写|改写|仿写|模仿|洗稿|扩写|总结|二创|二改)');
const ZH_OBJECT = zh(
  '(?=$|[^\\w:\\u3400-\\u9fff]|或|和|与|及|以及|并|到|成|至|为|我(?!的(?:话|信|诗|歌|日记))|本|此|这(?!一?(?:封|句|段|页|首|张|行|个词|个字|本))|该|全文|文章|他人|任何|二|转|搬|改|等|行为|的行|用途|数据|模型)',
);

// "禁止未经授权翻译", directly after the refusal. Anywhere else ("未经授权翻译，请勿转载") it is the label of a translation.
const ZH_UNASKED = zh('(?:任何|一切|所有)?(?:未经|未获|未|无)(?:作者|本人|我){0,2}');
// "请勿转发、翻译" is a list, "请勿转发翻译" and "请勿转发，翻译和校对都是我" are about a translation that exists.
const ZH_PASS_ON = zh('(?:转发|转贴|分享|拷贝|盗取|剽窃)');
const ZH_LIST_AFTER_NO = new RegExp(`${ZH_PASS_ON}|${ZH_LIST.source}`, 'g');

const CHINESE: Subject[] = [
  {
    not: new RegExp(
      `${zh('原作|原文|原po|太太|(?<!不|(?:禁止?|勿|绝|不得|不要|不允许|不准|不许|不接受)')}${ZH_UNASKED}${zh(')(?:授权|许可)翻译|欢迎翻译|(?<!不|许)可以?翻译|随意翻译|翻译随意|(?:他|她|它)(?:说|説)')}`,
    ),
    rules: [
      rule(`${ZH_NO}(?:${ZH_UNASKED}${zh('(?:授权|许可|允许|同意)(?!转载翻译)')})?([^。!?;:]{0,30}?)${zh('(?<!我的|我们的?|(?<!文)本|此|这篇|该|拙|原|个人|中文|自己的?|把|将|上传|发布|盗用|使用|复制|抄袭|引用)')}(?<!${ZH_PASS_ON}[ ,]?)${ZH_TRANSLATE}${ZH_OBJECT}`, { only: ZH_LIST_AFTER_NO }),
      rule(`${zh('(?<!不|自|监|囚|软|拘)禁(?:二|机)?(?:译|翻译|翻)')}(?=$|[^\\w\\u3400-\\u9fff]|禁)`),
      rule(`${ZH_TRANSLATE}([^。!?;:]{0,20}?)${ZH_ALL}${ZH_NO}${ZH_STOP}`, { only: ZH_LIST }),
      // Leave to translate can be refused, but "禁止转载，翻译授权图见评论" is the label of a translation.
      rule(`${zh('(?:不接受|不开放|不给|不提供|拒绝|谢绝)')}([^。!?;:,]{0,30}?)${zh('翻译授权')}`, { only: ZH_LIST }),
      rule(`${zh('不(?:希望|想|愿意?)')}[^。!?;]{0,12}被[^。!?;]{0,8}${ZH_TRANSLATE}${ZH_OBJECT}`),
    ],
  },
  {
    not: new RegExp(zh('投稿|参赛|征文|稿件|活动')),
    rules: [
      rule(`${ZH_NO}([^。!?;:]{0,40}?${zh('(?:喂|用于|用作|用来|输入|进|入|到|至|训练|学习)')}[^。!?;:]{0,6}?)${ZH_AI}(?![a-z])${zh('(?!创作|生成|作品|绘|写)')}`, { only: ZH_LIST }),
      rule(`${ZH_NO}([^。!?;:]{0,40}?)${ZH_AI}${zh('(?: |模型|工具|软件|进行|来|去|对|将|把|的|我|本|此|这|篇|文|章|作品){0,8}')}${ZH_AI_USE}${ZH_OBJECT}`, { only: ZH_LIST }),
      rule(`${zh('(?:(?<!不|没|没有|未)(?:禁止|严禁|谢绝)|请勿|(?<!不|自|监|囚|软|拘)禁)')}([^。!?;:]{0,30}?)(?<!用)${ZH_AI}${ZH_STOP}`, { only: ZH_LIST }),
      rule(`${ZH_AI}${zh('(?: |模型)?')}${ZH_AI_USE}([^。!?;:]{0,20}?)${ZH_ALL}${ZH_NO}${ZH_STOP}`, { only: ZH_LIST }),
    ],
  },
];

// Japanese and Korean say it the other way round: first what, then that it is not to be done. In the past it is
// somebody in the story who has refused.

const JA_NO =
  '(?:禁止(?!(?:し|され)た|の(?:国|世界|街|町|村|星|時代)|(?:では|じゃ)(?:ありませ|な)|(?:し|され)(?:ては?(?:い|おり)?)?(?:ませ|な))|厳禁|禁じ(?!た|られた|(?:ては?(?:い|おり)?)?(?:ませ|な))|お断り|遠慮|おやめ|お止め|お控え|不可(?!能|欠|解|思|避)|(?:し|なさら|させ|ませ|せ)ない(?:で|よう)|やめて|ダメ|だめ|ng(?!\\w)|許可(?:し|いたし|致し|して(?:い|おり)?)?(?:ま)?せん|認め(?:て(?:い|おり)?)?ません)';
const JA_LIST =
  /転載|無断|自作発言|複製|複写|転用|転売|使用|利用|二次|再配布|配布|改変|加工|引用|保存|スクショ|スクリーンショット|学習|生成|機械|自動|行為|目的|一切|全て|すべて|固く|堅く|厳に|絶対|含む|その他|他|言語|サイト|による|における|または|又は|もしくは|および|及び|ならびに|並びに|する|こと|して|読み込ませる?|読み込み?|読ませる?|読み取り|入力|要約|朗読|商用|販売|投稿|掲載|公開|アップロード|トレーニング|訓練|モデル|データ|素材|収集|スクレイピング|させる|させ|使う|など|等|翻訳|ai|[のをはもがやとにでへごお・、,/&+|()[\] ]/g;
const JA_AI = '(?:ai|人工知能|chatgpt|機械学習|llm)(?![a-z])';
const JA_AI_USE = '(?:への(?:使用|利用)|学習|入力|読み込|読ませ|翻訳|要約|データ|素材|トレーニング|訓練|収集|スクレイピング)';

const KO_NO =
  '(?:금지(?!된|했|하였|[는가를]? ?아[님니닙]|[는가를]? ?[하되][지진] ?(?:는 ?)?[않안])|금합니다|금함|금해|엄금|불가(?!능|피)|불허|삼가|하지 ?(?:마|말)|(?:허용|허락|허가|원)하지(?! ?않았)|(?:허용|허락)되지|사절|거부(?!했|하였|한|하는|당))';
const KO_LIST =
  /무단으로|무단|전재|재업로드|재배포|배포|복제|복사|불펌|펌|캡처|캡쳐|스크랩|업로드|공유|수정|도용|가공|[12이]차|창작|사용|이용|활용|학습|입력|데이터|훈련|용|모델|생성형|상업적|목적|게시|타|사이트|커뮤니티|행위|일체|모든|모두|전부|절대|엄격히|하는|하시는|하거나|하고|하며|시키|것|기계|자동|및|또는|혹은|그리고|이나|에게|에서|으로|번역|ai|제발|글|작품|소설|팬픽|[이제내본나과와을를은는도의에로등 ,/·&+|()]/g;
const KO_AI = '(?:ai|인공지능|챗 ?gpt|챗봇|chatgpt|기계 ?학습|llm)(?![a-z])';

const JAPANESE_AND_KOREAN: Subject[] = [
  {
    not: /原作者|원작자|원작 ?작가/,
    rules: [
      rule(`(?<!からの|この|その|私の|自分の|本|拙)翻訳(?!無断|を(?:無断|転|複|再|コピ|使|利|引用|保存|配布|公開|投稿|掲載|盗|共有|販売|改変|加工)|の(?:無断|転|複|再|二|コピ|引|使|利)|文|版|者|機|家|作品|元|許可|歓迎|不要|アプリ|ツール|サイト|ソフト|済|が|ミス|力|中|部分|集|権|さ)([^。!?]{0,30}?)${JA_NO}`, { only: JA_LIST }),
      rule(`(?<!(?:^|[^가-힣])(?:이|제|내|본|저의|나의|중복) ?|[어문글] )번역(?!글|소설|작품|[을의]? ?\\(?(?:무단|전재|재배포|복제|사용|이용|업로드|공유|도용|수정|캡처|캡쳐|스크랩|불펌|펌|게시)|본|기(?!계)|문|가|체|물|판|투|작|자|했|됐|된|한 |합|해|하였)([^.!?。]{0,30}?)${KO_NO}`, { only: KO_LIST }),
    ],
  },
  {
    rules: [
      rule(`${JA_AI}(?=[^。!?]{0,30}${JA_AI_USE})([^。!?]{0,30}?)${JA_NO}`, { only: JA_LIST }),
      rule(`${KO_AI}(?=[^.!?。]{0,30}(?:학습|입력|데이터|훈련|번역|넣|먹이|돌리|활용|이용))([^.!?。]{0,30}?)(?:${KO_NO}|(?:시키|넣|먹이|돌리|올리)지 ?(?:마|말))`, { only: KO_LIST }),
    ],
  },
];

// French, Spanish and German, without their accents (see fold).

// "La traduction de mes textes est-elle interdite ?" is a question.
const FR_HYPHEN = `${near('mes|mon|ma|nos|notre|ce(?:s|t|tte)?')}(?!(?:t-)?(?:ils?|elles?)\\b|etre\\b)`;
const fr = (n: number, between?: string) =>
  upTo(n, "mais|sauf|si|car|j'ai|autorisees?|autorise|permise?s?|bienvenues?|ok", FR_HYPHEN, undefined, between);
const FR_HEAD = "(?:^|[^\\w '] ?|\\b(?:merci(?: d'avance)?(?: beaucoup)? de|priere de|veuillez|svp|s'il (?:vous|te) plait|et|ou) )";
const FR_AI = '(?<!\\w)(?:ia|i\\.a\\.?|intelligences? artificielles?|chatgpt)(?!\\w)';
const FR_WORK = '(?:(?:fan|mini)-?)?(?:histoires?|fics?|fictions?|textes?|o?euvres?|(?<!\\bcet? \\w+ )ecrits?|travail|travaux|recits?|chapitres?)';
const FR_MY = new RegExp(`\\b(?:mes|mon|ma|ce(?:s|t|tte)?) (?:\\w+ )?${FR_WORK}\\b`);
const FR_OBJECT = `(?=$|[^\\w ']| (?:(?:mes?|mon|ma|ce(?:s|t|tte)?|la|les?) (?:\\w+ )?${FR_WORK}|l'histoire|ceci|cela|sans|ni|ou|et|svp|merci|s'il)\\b)`;
const FR_NO =
  "(?:n'autorise|n'accepte|ne (?:permets|consens|veux|souhaite)|(?<!ne )(?:refuse(?! d[e'])|m'oppose)|(?<!n')interdis)";
// "Je ne veux pas confier ce travail à une IA" is what the translator does, and "que ce texte ressemble à celui d'une IA"
// what the writer fears.
const FR_NO_AI = `${FR_NO}\\b(?! pas (?:(?!voir\\b)\\w+(?:er|ir|re)\\b(?:[ '](?!(?:mes|mon|ma|ces|cette) )\\w+){0,5}? cet? |que cet? (?:\\w+ ){1,3}(?:ressembl|sembl|sonn|parai|passe pour|ait l'air)))`;
// "Il refuse que ses poèmes soient traduits" is part of a story.
const FR_AUTHOR = /^\W*(?:refuse|n'a|ne )|\b(?:je|j|nous|on|mes|mon|ma|nos|notre|auteure?s?|autrice)\b/;
// "Le roi a interdit …" is part of a story, too.
const FR_FORBIDDEN = '(?<!\\b(?:pas|jamais|plus|a|ont|avait|avaient) )interdite?s?';
// "La traduction du grimoire est interdite" and "Interdit de lire, traduire ou copier le grimoire" are part of a story:
// after "du", "le" and the like the work has to be named.
const FR_NAMED = `(?:\\w+ ){0,3}?(?:${FR_WORK}|contenus?|os|ffs?|one[ -]?shots?|drabbles?|series?)\\b`;
const FR_OF_STORY = `(?! (?:(?:du|des|de (?:la|ce(?:s|t|tte)?|sa|son|ses|leurs?)|d'une?)\\b|de l')(?! ?${FR_NAMED}))`;
const FR_AMID =
  amid('(?:er|ir|re)', 'traduire', 'et|ou|ni|sans') +
  `(?!(?:(?:,| et| ou| ni)(?: de)? \\w+(?:er|ir|re)\\b){1,5} (?:(?:l[ae]s?|ces?|cet(?:te)?|sa|son|ses|leurs?) |l')(?!${FR_NAMED}|tout\\b|qu[ei]?\\b))`;
// "… soient copiés, traduits ou repostés", "… que l'on copie, traduise ou reposte"
const FR_AMID_THOSE = `(?:${amid('\\bsoi(?:en)?t .{0,60}', 'traduite?s?', 'et|ou|ni')}|${amid('\\bque .{0,60}', 'traduise', 'et|ou|ni')})`;

const ES_HYPHEN = near('de (?:mis?|nuestr[ao]s?|est[aeo]s?)');
const es = (n: number, between?: string) =>
  upTo(n, 'pero|salvo|excepto|si|porque|autorizadas?|permitidas?|bienvenidas?', ES_HYPHEN, undefined, between);
const ES_HEAD = "(?:^|[^\\w '] ?|\\b(?:por favor|favor(?: de)?|porfa|pido|ruego|y) )";
const ES_AI = '(?<!\\w)(?:ias?|inteligencias? artificial(?:es)?|chatgpt)(?!\\w)';
const ES_WORK = '(?:(?:fan|mini)[ -]?)?(?:historias?|obras?|fics?|fictions?|textos?|trabajos?|escritos?|relatos?|capitulos?)';
const ES_MY_WORK = `(?:mis?|est[aeo]s?) (?:\\w+ )?${ES_WORK}`;
const ES_MY = new RegExp(`\\b${ES_MY_WORK}\\b|\\bentrena|\\balimenta`);
const ES_OBJECT = `(?=$|[^\\w ']| (?:${ES_MY_WORK}|(?:la|el|l[ao]s|ningun[ao]?)(?: de mis)? (?:\\w+ )?${ES_WORK}|esto|sin|ni|o|y|nada|a otr[oa]s?|por favor|gracias)\\b)`;
// "La ley prohíbe …", "El rey ha prohibido …" and "En este reino se prohíbe …" tell of the world of a story.
const ES_FORBIDDEN = "(?<!\\b(?:(?:no|nunca|jamas|tampoco)(?: \\w+)?|ha|han|habia|habian) )(?:prohib(?:id[oa]s?|o)|(?<=(?:^|[^\\w '] ?|\\b(?:y|tambien) ))se prohiben?)";
// The same. "Esta" counts only after "de": "La traducción está prohibida" has one, too.
const ES_NAMED = `(?:\\w+ ){0,3}?(?:${ES_WORK}|contenidos?|ffs?|one[ -]?shots?|drabbles?|series?)\\b`;
const ES_OF_STORY = `(?! (?:del|de (?:l[ao]s?|es(?:t?[ae]s?|t?os)|sus?|un[ao]?s?)|el|l[ao]s?|es[ae]s?|est?os|estas)\\b(?! ${ES_NAMED}))`;
const ES_AMID =
  amid('[aei]r(?:l[ao]s?)?', 'traducir(?:l[ao]s?)?', 'y|o|u|ni|sin|a otr[oa]s?') +
  `(?!(?:(?:,| y| o| u| ni) \\w+[aei]r(?:l[ao]s?|se)?\\b){1,5} (?:el|l[ao]s?|es[ae]s?|est[aeo]s?|sus?) (?!${ES_NAMED}|que\\b))`;
const ES_AMID_THOSE = `(?:${amid('\\bsean? .{0,60}', 'traducid[ao]s?', 'y|o|u|ni')}|${amid('\\bque .{0,60}', 'traduzcan?', 'y|o|u|ni')})`;
const ES_TRANSLATIONS = `\\btraduccion(?:es)?\\b${ES_OF_STORY}${withOthers('(?:la |las )?(?:adaptacion|copia|reproduccion|publicacion|resubida|distribucion|redistribucion|repost)(?:e?s)?', 'y|o|u|ni')}`;
const ES_NO = 'no (?:les |le )?(?:autorizo|permito|consiento|acepto|quiero que|doy (?:mi )?(?:permiso|autorizacion|consentimiento))';

const DE_HYPHEN = near('(?:mein|unser|dies)\\w*');
// "… nicht hochgeladen werden, außer sie werden übersetzt", but "außer auf AO3" only names a place.
const de = (n: number, between?: string) =>
  upTo(n, 'aber|wenn|sofern|falls|auser(?! (?:auf|hier|de[nm])\\b)|erlaubt|gestattet|willkommen|ok', DE_HYPHEN, undefined, between);
const DE_HEAD = "(?:^|[^\\w '] ?|\\bbitte (?:\\w+ ){0,8}?|\\bund )";
const DE_AI = '(?<!\\w)(?:kis?(?:-\\w+)?|kunstliche[nr]? intelligenz(?:en)?|chatgpt|sprachmodelle?n?)(?!\\w)';
const DE_MY = /\b(?:mein|diese)\w* (?:\w+ )?(?:geschicht|werk|text|fic|fanfi|arbeit|kapitel|stor)/;
const DE_AUTHOR = /^\W*(?:erlaube|gestatte|genehmige|mochte|will|wunsche)\b|\b(?:ich|wir|mein\w*|unser\w*|autor\w*|verfasser\w*)\b/;
const DE_WORK =
  '(?:geschicht|werk|text|inhalt|arbeit|fan[ -]?fi|kapitel|stor(?:y|ies)|\\b(?:fics?|fictions?|ffs?|os|one[ -]?shots?|drabbles?|ficlets?|songfics?|crossovers?|reihe|serie)\\b)';
// "Das Tagebuch darf nicht übersetzt werden" and "Das Übersetzen der Runen ist verboten" are part of a story, too.
const DE_OWN = new RegExp(`(?:^|[^\\w ',] ?|\\b(?:das|dies(?:es?)?) (?:hier )?)(?:darf|durfen)\\b|\\b(?:mein|unser)|${DE_WORK}`);
const DE_OF_STORY = `(?! (?:de[rs]|(?:diese|eine|seine|ihre)[rs]|von)\\b(?! (?:(?!in |im |aus )\\w+ ){0,3}?(?:mein|unser|[\\w-]*${DE_WORK})))`;
const DE_REFUSED = '(?:nicht (?:erlaubt|gestattet|erwunscht|gewunscht)|(?<!\\b(?:nicht|nie|keineswegs) )(?:verboten|untersagt|unerwunscht))';
const deAmid = (like: string) => `${amid(`${like}(?:t|en)`, 'ubersetzt', 'und|oder')}(?=.*\\b(?:werden|wird)\\b)`;

const FRENCH: Subject[] = [
  {
    not: /\b(?:cette|ces|ma|mes|notre|nos|sa|ses|la presente|de la)(?: (?!et|ou|ni)\w+)? traductions?(?! de (?:mes|cette|ce|mon|ma|toute))|\b(?:copie|reproduction|publication|diffusion|distribution|utilisation)s? des traductions\b(?! de (?:mes|ce|mon|ma))|\bauteure? originale?\b|\bj'ai (?:choisi|decide|prefere)|\btraduite? (?:de|du)\b|\b(?:copi|(?:re)?post|(?:re)?publi|partag|utilis|vol|diffus)er (?:la|les|une) traductions?\b|\bque (?:la|les) traductions? soi|\b(?:traduire|doi(?:t|vent) \w+) (?:et|ou) ne pas traduire cet? |\b(?:monde|pays|ville|royaume|planete|univers|epoque) ou\b/,
    rules: [
      rule(`${FR_HEAD}ne (?:pas|jamais|surtout pas)(?:(?: (?:\\w+er|reproduire|(?:re)?prendre|(?:re)?vendre|transcrire|convertir)\\b(?: (?:mes|ce(?:s|t|tte)?|mon|ma|les?|la) \\w+)?)?(?: ni| et| ou|,|/)(?: de)?(?: ne pas)?){0,5} traduire${FR_OBJECT}`),
      rule(`\\bne (?:l[ae]s? )?traduisez (?:pas|jamais)${FR_OBJECT}`),
      rule(`\\btraductions?\\b${FR_OF_STORY}${withOthers('(?:la |les |toute )?(?:reproduction|(?:re)?publication|copie|adaptation|diffusion|distribution|utilisation|modification|(?:re-?)?post)s?', 'et|ou|ni')}${fr(8, PLAIN)} (?:${FR_FORBIDDEN}|non autorisees?|pas autorisees?|prohibees?)\\b(?! aux | a etre)`, { plain: true }),
      rule('\\bpas de (?:\\w+(?:,| ni| ou| et)(?: de)? ){0,3}traductions?(?=,? (?:sans|svp|s\'il|merci|ni)\\b)'),
      rule(`\\b${FR_NO}\\b${fr(10)}(?:[ /]tradu(?:ctions?|ites?|its?|isiez|ise)\\b|${FR_AMID_THOSE})`, { about: FR_AUTHOR }),
      rule(`\\bne donne (?:pas|aucune)\\b${fr(5)}[ '](?:autorisation|permission|accord)\\b${fr(5)}(?:[ '/]tradu(?:ire|ctions?)\\b|${FR_AMID})`, { about: FR_AUTHOR }),
      rule(`\\bn'autorise personne a\\b${fr(6)}(?:[ /]traduire\\b|${FR_AMID})`, { about: FR_AUTHOR }),
      // "Hermione apprend qu'il est interdit de traduire ce texte" is part of a story.
      rule(`\\b(?:${FR_FORBIDDEN}|interdiction(?: formelle| stricte| absolue)?|defense) de\\b${fr(6)}(?:[ /]traduire(?! cet? )${FR_OBJECT}|${FR_AMID})`),
    ],
  },
  {
    rules: [
      rule(`${FR_HEAD}ne (?:pas|jamais|surtout pas) (?:utiliser|donner|nourrir|alimenter|mettre|entrer|soumettre|copier|partager|entrainer|reposter)\\b${fr(14)}[ '][^ ]{0,2}${FR_AI}`, { before: FR_MY }),
      rule(`\\b(?:ne (?:donnez|mettez|copiez|partagez|soumettez)|n'(?:utilisez|entrez)(?! \\w+ (?:dans|les commentaires)\\b)) (?:pas|jamais)\\b${fr(14)}[ '][^ ]{0,2}${FR_AI}`, { before: FR_MY }),
      rule(`${FR_HEAD}ne (?:pas|jamais|surtout pas) (?:utiliser|nourrir|alimenter|entrainer) [^ ]{0,4} ?${FR_AI} (?:sur|avec|pour (?:traduire|resumer|continuer|lire|analyser)) `, { about: FR_MY }),
      rule(`\\b${FR_NO_AI}${fr(18)}[ '][^ ]{0,2}${FR_AI}`, { before: FR_MY }),
      rule(`\\b${FR_NO_AI}${fr(8)}[ '][^ ]{0,2}${FR_AI}${fr(6)} (?:utilis|entrain|nourr|aliment|exploit|copi|analys|appren)\\w*${fr(3)} (?:mes|mon|ma|ce(?:s|t|tte)?) (?:\\w+ )?${FR_WORK}\\b`),
      rule(`\\b(?:entrain\\w+|apprentissage|alimenter|nourrir)\\b${fr(8)}[ '][^ ]{0,2}${FR_AI}${fr(4)} (?:${FR_FORBIDDEN}|non autorisee?s?|prohibee?s?)\\b`),
      rule(`\\b(?:${FR_FORBIDDEN}|interdiction)\\b${fr(10)} (?:entrain\\w+|alimenter|nourrir)\\b${fr(4)}[ '][^ ]{0,2}${FR_AI}`),
    ],
  },
];

const SPANISH: Subject[] = [
  {
    not: /\b(?:estas?|mis?|nuestras?|la presente|una) traduccion(?:es)?\b|\btraduccion(?:es)? (?:autorizada|permitida|bienvenida)s?\b|\bautora? original\b|\btraducid[oa] del?\b|\bdecidi\b|\b(?:copi|rob|sub|resub|public|publiqu|repost|us|compart|distribu)\w{1,4} (?:la|las|una) traduccion(?:es)?\b|\b(?:copia|reproduccion|uso|venta|publicacion|distribucion|difusion)(?: \w+){0,3} de (?:la|las|una) traduccion(?:es)?\b|\bque las? traduccion(?:es)? se|\b(?:mundo|pais|ciudad|reino|planeta|universo|epoca) (?:donde|en (?:el|la) que)\b/,
    rules: [
      rule(`${ES_HEAD}no(?:(?: \\w+[aei]r(?:l[ao]s?)?\\b(?: (?:mis?|esta?s?|l[ao]s?|el) \\w+)?)?(?:,| y| ni| o|/)(?: no)?){0,6} traducir(?:l[ao]s?)?${ES_OBJECT}`),
      rule(`\\bno (?:l[ao]s? )?tradu(?:zcan?|zcais|zcas)${ES_OBJECT}`),
      rule(`\\bno se (?:permiten?|aceptan?|autorizan?|admiten?)\\b${es(6)}(?:[ /]traduc(?:ciones|cion|ir)\\b${ES_OF_STORY}|${ES_AMID})`),
      rule(`\\bno estan? (?:permitid[ao]s?|autorizad[ao]s?|permitido)\\b${es(6)}(?:[ /]traduc(?:ciones|cion|ir)\\b${ES_OF_STORY}|${ES_AMID})`),
      rule(`${ES_TRANSLATIONS}${es(6, PLAIN)} (?:no (?:permitidas?|autorizadas?)|${ES_FORBIDDEN})\\b`, { plain: true }),
      rule(`${ES_TRANSLATIONS}(?= (?:\\w+ ){1,5}?${ES_MY_WORK}\\b)${es(6, PLAIN)} no estan? (?:permitidas?|autorizadas?)\\b(?! por (?!mi|favor))`, { plain: true }),
      // "En Hogwarts la traducción no está permitida" is part of a story, "La traducción no está autorizada" a translator's note.
      rule(`(?<!\\b(?:en|durante|bajo) (?:\\w+,? ){1,4}(?:las? )?)${ES_TRANSLATIONS}${es(6, PLAIN)} (?<!\\b(?:aun|todavia) )no (?:esta permitida|esta autorizada(?= sin\\b)|estan (?:permitidas|autorizadas))(?=$|[^\\w ]| (?:sin|ni|y|o|salvo|excepto|a menos|aunque|bajo|fuera|gracias|por (?:favor|mi|ahora|el momento)|en (?:ningun[ao]?|otr[ao]s?|cualquier|wattpad))\\b)`, { plain: true }),
      rule(`\\b${ES_FORBIDDEN}\\b${es(8)}(?:[ /](?:traduccion(?:es)?\\b${ES_OF_STORY}|traducir${ES_OBJECT})|${ES_AMID})`),
      rule(`\\b${ES_NO}\\b${es(12)}(?:[ /]tradu(?:cciones|ccion|zcan?|cir|cidas?|cidos?)\\b|${ES_AMID}|${ES_AMID_THOSE})`),
    ],
  },
  {
    rules: [
      // "No uses a Peter para entrenar a tu IA" is said to somebody in a story: "uses" needs the work beside it.
      rule(`${ES_HEAD}no (?:usar|utilizar|usen|utilicen|(?:uses|utilices)(?= (?:\\w+ ){0,3}?${ES_MY_WORK}\\b)|subir|suban|meter|metan|poner|pongan|alimentar|alimenten|dar|den|copiar|introducir|entrenar)\\b${es(14)} ${ES_AI}`, { before: ES_MY }),
      rule(`${ES_HEAD}no (?:usar|utilizar|use[ns]|utilice[ns]|alimentar|alimenten|entrenar|entrenen) (?:a )?(?:las? |una )?${ES_AI} (?:con|en|para (?:traducir|resumir|continuar|leer)) ${ES_MY_WORK}\\b`),
      rule(`\\b${ES_FORBIDDEN}\\b${es(14)} ${ES_AI}`, { before: ES_MY }),
      rule(`\\b${ES_NO}\\b${es(18)} ${ES_AI}`, { before: ES_MY }),
      rule(`\\b${ES_NO}\\b${es(6)} ${ES_AI}${es(4)} (?:us|utili|entren|aliment|aprend|explot|copi|analiz|analic)\\w*${es(3)} ${ES_MY_WORK}\\b`),
    ],
  },
];

const GERMAN: Subject[] = [
  {
    not: /\b(?:diese[rs]?|meine[rs]?|der|unsere[rs]?) ubersetzung(?:en)?\b(?! (?:meiner|dieser|von)\b)|\boriginalautor|\baus dem \w+(?: ins \w+)? ubersetzt|(?<!keine )\bubersetzung(?:en)? (?:(?:ist|sind) )?(?:erlaubt|willkommen|gestattet)\b|\blasst sich\b/,
    rules: [
      rule(`${DE_HEAD}nicht(?: ohne (?:\\w+ ){0,3}(?:erlaubnis|genehmigung|zustimmung))?(?:(?: \\w+)? \\w+en(?:,| und| oder|/)){0,6} ubersetzen\\b`),
      rule(`\\bbitte (?:\\w+ ){0,3}?ubersetz(?:t|e|en sie)\\b${de(6)} nicht\\b`),
      // "Bitte keine Kritik, Übersetzung: Anna" goes on with the next thing after the comma.
      rule('\\bbitte keine (?:\\w+(?:,| und| oder|/) ?(?:keine )?){0,4}(?:ubersetzungen|(?<!, )ubersetzung)(?=$|[^\\w :-]| [^\\w:-]| (?:oder|und keine)\\b)'),
      rule('(?:^|[^\\w \'] ?|\\bbitte )keine (?:\\w+(?:,| und| oder|/) ?(?:keine )?){0,4}ubersetzung(?:en)?(?= (?:ohne|erlaubt|gestattet|bitte|meiner)\\b|, bitte)'),
      rule(`\\bubersetz(?:ung|ungen|en)\\b${DE_OF_STORY}${withOthers('(?:das |die )?(?:kopieren|kopien?|\\w*verbreit\\w*|hochladen|repost\\w*|vervielfaltig\\w*|veroffentlich\\w*)', 'und|oder')}${de(8, PLAIN)} ${DE_REFUSED}\\b`, { plain: true }),
      rule(`\\b(?:erlaube|gestatte|genehmige|mochte|will|wunsche)\\b${de(3)} keine\\b${de(4)} ubersetzung(?:en)?\\b`, { about: DE_AUTHOR }),
      rule(`\\b(?:erlaube|gestatte|genehmige|mochte|will|wunsche)\\b${de(3)} nicht\\b${de(10)}(?:[ /]ubersetzt\\b|${deAmid('\\bdass .{0,80}')})`, { about: DE_AUTHOR }),
      rule(`\\b(?:durfen|darf)\\b${de(6)} nicht\\b${de(8)}(?:[ /]ubersetzt\\b|${deAmid('')})`, { about: DE_OWN }),
    ],
  },
  {
    rules: [
      rule(`${DE_HEAD}nicht\\b${de(8)} (?:fur|in|zum|zur|mit|an|durch)\\b${de(5)}[ -]${DE_AI}`, { about: /verwend|nutz|train|eingeb|einspeis|futter|hochlad|\bgeben|kopier/ }),
      rule(`\\b(?:durfen|darf|mochte|will|erlaube|gestatte)\\b${de(8)} (?:nicht|keine)\\b${de(14)} ${DE_AI}`, { before: DE_MY }),
      rule(`\\b(?:mochte|will|erlaube|gestatte)\\b${de(3)} nicht\\b${de(6)} ${DE_AI}${de(8)} (?:ge)?(?:train|futter|verwend|nutz|lern|liest|les)\\w*`, { about: DE_MY }),
      rule(`${DE_AI}${de(8)} ${DE_REFUSED}\\b`, { about: new RegExp(`train|futter|(?<!\\bin )${DE_MY.source}`) }),
    ],
  },
];

// Russian. \b and \w know no Cyrillic.

const RU_LETTERS = 'а-яa-z0-9';
// "какой-либо", "по-прежнему". Never both ways for one hyphen, or a row of them would take forever.
const RU_HYPHEN = `(?:-(?=(?:либо|прежнему)(?![а-я]))|(?!-(?:либо|прежнему)(?![а-я]))${near('(?:мо|наш|эт|данн)[а-я]+', RU_LETTERS)})`;
const ru = (n: number, more = '', between?: string) =>
  upTo(n, `но|а|если|можно|разрешен[аоы]?|копировани[еяю]|публикаци[яию]|размещени[еяю]${more}`, RU_HYPHEN, RU_LETTERS, between);
const RU_HEAD = '(?:^|[^а-яa-z0-9 ,] ?|, |(?<![а-я])(?:пожалуйста|просьба|прошу|и|но) )';
const RU_OBJECT =
  '(?=$|[^а-я ]| [^а-я]| (?:и|или|без|в|на (?:друг|иностр|англ|русск|сво|чуж)[а-я]*|мо[а-я]+|эт[а-я]+|данн[а-я]+|работ[а-я]*|фик[а-я]*|фанфик[а-я]*|текст[а-я]*|истори[а-я]*|произведени[а-я]*|нигде|никуда|пожалуйста|спасибо)(?![а-я]))';
const RU_AI =
  '(?<![а-яa-z])(?:ии|ai|нейросет(?:ь|и|ей|ям|ями|ях|ью)|нейронк[а-я]+|искусственн[а-я]+ интеллект[а-я]*|машинн[а-я]+ обучени[а-я]+|chatgpt|чат ?-?gpt|чатгпт)(?![а-яa-z])';
const RU_MY = /обуч|скарм|корм|загруж|(?<![а-я])мо(?:и|й|ю|я|е|их|его|ей|ими)(?![а-я])|текст|(?<!на )работ/;
const RU_NO = '(?:(?<!не )(?:запрещаю|запрещен[оыа]?|запрещается|запрещаются|против)|не разреша(?:ю|ется)|не даю (?:разрешения|согласия)(?: на)?)';
// "Запрещаю копировать, переводить и озвучивать можно", and "Запрещено читать, переводить и копировать свитки"
const RU_AMID =
  amid('(?:ть|ти|чь)', '(?:переводить|перевести)', 'и|или|без') +
  '(?![^,.!?]*можно)(?!(?:(?:,| и| или) [а-я]+(?:ть|ти|чь)(?![а-я])){1,5} (?!(?:[а-я]{1,3}|(?:где|куда|как|мо|наш|сво|эт|данн|люб|вс|част|глав|работ|фик|фанфик|текст|истори|произведени|материал|контент|полност|цел|чуж|друг|нейро)[а-я]*)(?![а-я]))[а-я])';

const RU_REFUSED =
  '(?:(?:строго|категорически) )?(?:(?<!не )(?:запрещен[ыао]?|запрещается)|не разрешен[ыао]?|не разрешается|не допускается)(?![а-я])';

const RUSSIAN: Subject[] = [
  {
    not: /(?<![а-я])(?:этот|мой|данный|наш) перевод|разрешени[ея] на перевод (?:получен|есть|дан)|оригинальн[а-я]+ автор|автор[а-я]* оригинала|(?<![а-я])(?:мир|стран|город|планет|королевств)[а-я]*,? где(?![а-я])/,
    rules: [
      rule(`${RU_HEAD}не(?:(?: [а-я]+(?:ть|ти|те)(?![а-я])(?: (?:и|или) [а-я]+(?:ть|ти|те)(?![а-я]))?)?(?:,| и| или|/)(?: не)?){0,5} (?:переводить|переводите|переведите)${RU_OBJECT}`),
      rule(`(?<![а-я])(?:перевод|переводы)(?![а-я])(?! (?:денег|часов|времени|стрелок))(?:(?: ?[/&+] ?| (?:и|или) )(?:копировани|публикаци|размещени|распространени|перепечатк|использовани|репост)[а-я]*){0,3}${ru(10, '', PLAIN)} ${RU_REFUSED}(?! [а-я]+ть(?![а-я]))`, { plain: true }),
      rule(`(?<![а-я])переводить(?![а-я])${ru(10)} ${RU_REFUSED}`),
      rule(`(?<![а-я])${RU_NO}(?![а-я])${ru(10)}(?:[ /](?:переводить|перевести)${RU_OBJECT}|${RU_AMID})`),
      rule(`(?<![а-я])${RU_NO}(?![а-я])${ru(6, '|[а-я]+(?:ть|ти|чь)(?:ся)?')} (?:перевод|переводы|переводов)(?![а-я])`),
    ],
  },
  {
    rules: [
      rule(`${RU_HEAD}не (?:(?:использовать|используйте)(?! (?:ии|ai|нейро))|скармливать|скармливайте|загружать|загружайте|кормить|кормите|отдавать|отдавайте|давать|вводить|обучать|обучайте|копировать)(?![а-я])${ru(12)} ${RU_AI}`),
      rule(`(?<![а-я])${RU_NO}(?![а-я])${ru(14)} ${RU_AI}`, { before: RU_MY }),
      rule(`${RU_AI}${ru(8)} (?:запрещен[ыао]?|запрещается|не разрешается)(?![а-я])`, { about: RU_MY }),
    ],
  },
];

const SUBJECTS: Subject[] = [...ENGLISH, ...CHINESE, ...JAPANESE_AND_KOREAN, ...FRENCH, ...SPANISH, ...GERMAN, ...RUSSIAN];
