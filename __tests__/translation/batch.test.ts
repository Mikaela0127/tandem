import {
  canonicalizeTranslation,
  looksLikeRefusal,
  makeBatches,
  parseBatchReply,
  splitForRetry,
  validateTranslation,
} from '../../main/translation/batch';
import { Segment } from '../../main/translation/providers/types';

const seg = (index: number, text: string): Segment => ({ index, text, hash: `h${index}` });

const SEGS: Segment[] = [
  seg(40, '"You\'re <i1>late</i1>," Sokka said.'),
  seg(41, "Zuko didn't answer.\nHe didn't trust his voice."),
  seg(42, 'The tea had gone cold hours ago.'),
];

const WELL_FORMED =
  '<seg id="1">「你<i1>遲到</i1>了。」索卡說。</seg>\n' +
  '<seg id="2">祖寇沒有回答。\n他不相信自己的聲音。</seg>\n' +
  '<seg id="3">茶幾個小時前就涼了。</seg>\n' +
  '<end/>';

describe('parseBatchReply', () => {
  it('checks a tag batch with the tag rules', () => {
    const tags = [seg(0, 'Fate/Grand Order'), seg(1, '原神 | Genshin Impact (Video Game)'), seg(2, 'Fluff')];
    const reply = '<seg id="1">Fate/Grand Order</seg><seg id="2">原神</seg><seg id="3"> </seg><end/>';
    expect(parseBatchReply(reply, tags, 'zh-Hans').translations.size).toBe(0);
    expect([...parseBatchReply(reply, tags, 'zh-Hans', 'tags').translations]).toEqual([
      [0, 'Fate/Grand Order'],
      [1, '原神'],
    ]);
  });

  it('reads a well-formed reply and maps batch ids to segment indexes', () => {
    const r = parseBatchReply(WELL_FORMED, SEGS, 'zh-Hant');
    expect(r.sawEnd).toBe(true);
    expect(r.sawSeg).toBe(true);
    expect([...r.translations.entries()]).toEqual([
      [40, '「你<i1>遲到</i1>了。」索卡說。'],
      [41, '祖寇沒有回答。\n他不相信自己的聲音。'],
      [42, '茶幾個小時前就涼了。'],
    ]);
  });

  it('assigns by id, never by position', () => {
    const reply = '<seg id="3">茶幾個小時前就涼了。</seg><seg id="1">「你<i1>遲到</i1>了。」索卡說。</seg><end/>';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.translations.get(42)).toBe('茶幾個小時前就涼了。');
    expect(r.translations.get(40)).toBe('「你<i1>遲到</i1>了。」索卡說。');
    expect(r.translations.has(41)).toBe(false);
  });

  it('leaves missing ids out', () => {
    const reply = '<seg id="1">「你<i1>遲到</i1>了。」索卡說。</seg>\n<end/>';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect([...r.translations.keys()]).toEqual([40]);
    expect(r.sawEnd).toBe(true);
  });

  it('ignores repeats after the first, even when the first is rejected', () => {
    const reply =
      '<seg id="3">茶幾個小時前就涼了。</seg>\n<seg id="3">另一個翻譯，比較長的版本。</seg>\n' +
      '<seg id="2"></seg>\n<seg id="2">祖寇沒有回答。</seg><end/>';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.translations.get(42)).toBe('茶幾個小時前就涼了。');
    expect(r.translations.has(41)).toBe(false);
  });

  it('ignores out-of-range ids', () => {
    const reply = '<seg id="0">零。</seg><seg id="4">四個字的翻譯。</seg><seg id="99">九十九。</seg><seg id="3">茶幾個小時前就涼了。</seg><end/>';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect([...r.translations.keys()]).toEqual([42]);
  });

  it('keeps what parsed when the reply was cut off without <end/>', () => {
    const reply = '<seg id="1">「你<i1>遲到</i1>了。」索卡說。</seg>\n<seg id="2">祖寇沒有回答。\n他不相信自己的';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.sawEnd).toBe(false);
    expect([...r.translations.keys()]).toEqual([40]);
  });

  it('tolerates a missing </seg> when another segment or <end/> follows', () => {
    const reply = '<seg id="1">「你<i1>遲到</i1>了。」索卡說。\n<seg id="3">茶幾個小時前就涼了。<end/>';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.translations.get(40)).toBe('「你<i1>遲到</i1>了。」索卡說。');
    expect(r.translations.get(42)).toBe('茶幾個小時前就涼了。');
  });

  it('strips code fences', () => {
    const r = parseBatchReply('```xml\n' + WELL_FORMED + '\n```', SEGS, 'zh-Hant');
    expect(r.translations.size).toBe(3);
    expect(r.translations.get(42)).toBe('茶幾個小時前就涼了。');
    const r2 = parseBatchReply('```\n' + WELL_FORMED + '\n```\n', SEGS, 'zh-Hant');
    expect(r2.translations.size).toBe(3);
  });

  it('accepts attribute variants and CRLF line endings', () => {
    const reply =
      "<seg id=1>「你<i1>遲到</i1>了。」索卡說。</seg>\r\n<seg id='2'>祖寇沒有回答。\r\n他不相信自己的聲音。</seg>\r\n" +
      '<SEG ID = " 3 " >茶幾個小時前就涼了。</ seg >\r\n<end />';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.translations.get(40)).toBe('「你<i1>遲到</i1>了。」索卡說。');
    expect(r.translations.get(41)).toBe('祖寇沒有回答。\n他不相信自己的聲音。');
    expect(r.translations.get(42)).toBe('茶幾個小時前就涼了。');
    expect(r.sawEnd).toBe(true);
  });

  it('trims surrounding whitespace but keeps inner line breaks', () => {
    const r = parseBatchReply('<seg id="2">\n  祖寇沒有回答。\n他不相信自己的聲音。  \n</seg><end/>', SEGS, 'zh-Hant');
    expect(r.translations.get(41)).toBe('祖寇沒有回答。\n他不相信自己的聲音。');
  });

  it('strips markers that were lost or unbalanced, keeping the text', () => {
    const lost = parseBatchReply('<seg id="1">「你遲到了。」索卡說。</seg><end/>', SEGS, 'zh-Hant');
    expect(lost.translations.get(40)).toBe('「你遲到了。」索卡說。');
    const unbalanced = parseBatchReply('<seg id="1">「你<i1>遲到了。」索卡說。</seg><end/>', SEGS, 'zh-Hant');
    expect(unbalanced.translations.get(40)).toBe('「你遲到了。」索卡說。');
  });

  it('rejects an echoed source', () => {
    const reply = '<seg id="3">The tea had gone cold hours ago.</seg><end/>';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.translations.size).toBe(0);
  });

  it('decodes entities and re-escapes story text', () => {
    const segs = [seg(5, 'He typed &lt;3 and sent it to Tom &amp; Jerry.')];
    const reply = '<seg id="1">他打了 &lt;3，然後傳給湯姆 &amp; 傑利 &quot;快&quot;&#33;&nbsp;</seg><end/>';
    const r = parseBatchReply(reply, segs, 'zh-Hant');
    expect(r.translations.get(5)).toBe('他打了 &lt;3，然後傳給湯姆 &amp; 傑利 "快"!');
  });

  it('reports no seg tags for a refusal and none for empty text', () => {
    const r = parseBatchReply("I'm sorry, but I can't help with translating this content.", SEGS, 'zh-Hans');
    expect(r.sawSeg).toBe(false);
    expect(r.sawEnd).toBe(false);
    expect(r.translations.size).toBe(0);
    expect(parseBatchReply('', SEGS, 'zh-Hans')).toEqual({ translations: new Map(), sawEnd: false, sawSeg: false });
  });

  it('counts a seg tag without a valid id as a seg tag (not a refusal)', () => {
    const r = parseBatchReply('<seg>你好世界，這是翻譯。</seg>', SEGS, 'zh-Hans');
    expect(r.sawSeg).toBe(true);
    expect(r.translations.size).toBe(0);
  });

  it('works with an empty segment list', () => {
    const r = parseBatchReply(WELL_FORMED, [], 'zh-Hans');
    expect(r.translations.size).toBe(0);
    expect(r.sawSeg).toBe(true);
  });

  it('ignores text outside seg tags', () => {
    const reply = 'Here is the translation:\n' + WELL_FORMED + '\nHope this helps!';
    const r = parseBatchReply(reply, SEGS, 'zh-Hant');
    expect(r.translations.size).toBe(3);
  });

  it('copies a name-only segment as is', () => {
    const segs = [seg(1, 'Zuko'), seg(2, '* * *')];
    const r = parseBatchReply('<seg id="1">Zuko</seg><seg id="2">* * *</seg><end/>', segs, 'zh-Hant');
    expect(r.translations.get(1)).toBe('Zuko');
    expect(r.translations.get(2)).toBe('* * *');
  });

  it('accepts a segment that is only a term the list keeps, coming back unchanged', () => {
    const segs = [seg(1, 'Order of the White Lotus'), seg(2, 'The order of the white lotus')];
    const reply = '<seg id="1">Order of the White Lotus</seg><seg id="2">The order of the white lotus</seg><end/>';
    expect(parseBatchReply(reply, segs, 'zh-Hant').translations.size).toBe(0);
    const keep = [{ source: 'Order of the White Lotus', target: null }];
    const r = parseBatchReply(reply, segs, 'zh-Hant', undefined, keep);
    expect(r.translations.get(1)).toBe('Order of the White Lotus');
    // Only the term itself: a sentence around it still has to be translated.
    expect(r.translations.has(2)).toBe(false);
    // A term with a translation does not let the source through.
    expect(parseBatchReply(reply, segs, 'zh-Hant', undefined, [{ source: 'Order of the White Lotus', target: '白蓮會' }]).translations.size).toBe(0);
  });
});

describe('canonicalizeTranslation', () => {
  const src = 'She <i1>did not</i1> look <b2>back</b2>.';

  it('decodes &nbsp; to a no-break space (U+00A0)', () => {
    expect(canonicalizeTranslation('x', '好&nbsp;的')).toBe('好\u00a0的');
  });

  it('keeps markers when the set matches, balanced and nested', () => {
    expect(canonicalizeTranslation(src, '她<b2>沒有</b2><i1>回頭</i1>看。')).toBe('她<b2>沒有</b2><i1>回頭</i1>看。');
  });

  it('accepts nesting that differs from the source when it is still proper', () => {
    const s = '<b1><i2>No</i2> way</b1>.';
    expect(canonicalizeTranslation(s, '<i2><b1>不</b1>可能</i2>。')).toBe('<i2><b1>不</b1>可能</i2>。');
  });

  it('normalises marker case and spacing', () => {
    expect(canonicalizeTranslation(src, '她<I1>沒有</ i1 >回頭<b2>看</B2>。')).toBe('她<i1>沒有</i1>回頭<b2>看</b2>。');
  });

  it('strips every marker when one is missing', () => {
    expect(canonicalizeTranslation(src, '她<i1>沒有</i1>回頭看。')).toBe('她沒有回頭看。');
  });

  it('strips every marker when one is duplicated', () => {
    expect(canonicalizeTranslation(src, '<i1>她</i1><i1>沒有</i1><b2>回頭</b2>。')).toBe('她沒有回頭。');
  });

  it('strips every marker when one is added', () => {
    expect(canonicalizeTranslation(src, '<i1>她</i1><b2>沒有</b2><u3>回頭</u3>。')).toBe('她沒有回頭。');
    expect(canonicalizeTranslation('No markers here.', '這裡<i1>沒有</i1>標記。')).toBe('這裡沒有標記。');
  });

  it('strips every marker when they cross or are unbalanced', () => {
    expect(canonicalizeTranslation(src, '<i1>她<b2>沒有</i1>回頭</b2>。')).toBe('她沒有回頭。');
    expect(canonicalizeTranslation(src, '</i1>她<i1><b2>沒有</b2>回頭。')).toBe('她沒有回頭。');
    expect(canonicalizeTranslation(src, '<i1>她<b2>沒有</b2>回頭。')).toBe('她沒有回頭。');
  });

  it('escapes any other angle bracket and bare ampersand', () => {
    expect(canonicalizeTranslation('a', '<div>x</div> 1 < 2 > 0 & y')).toBe('&lt;div&gt;x&lt;/div&gt; 1 &lt; 2 &gt; 0 &amp; y');
  });

  it('keeps &lt; &gt; &amp; and does not double-escape them', () => {
    expect(canonicalizeTranslation('a', '&lt;3 &amp; &gt;_&lt;')).toBe('&lt;3 &amp; &gt;_&lt;');
  });

  it('decodes common named and numeric entities to characters', () => {
    expect(canonicalizeTranslation('a', '&quot;hi&quot; &#39;x&#39; a&nbsp;b &#x4F60;&#22909; &hellip; &mdash; &apos;')).toBe(
      '"hi" \'x\' a b 你好 … — \'',
    );
  });

  it('turns decoded < > & back into the escaped form', () => {
    expect(canonicalizeTranslation('a', '&#60;b&#62; &#x26;')).toBe('&lt;b&gt; &amp;');
  });

  it('decodes entities case-insensitively for the basic four', () => {
    expect(canonicalizeTranslation('a', '&LT;&QUOT;&AMP;')).toBe('&lt;"&amp;');
  });

  it('keeps unknown or invalid entities as literal text', () => {
    expect(canonicalizeTranslation('a', '&bogus; &#0; &#xD800; &#x110000; &;')).toBe('&amp;bogus; &amp;#0; &amp;#xD800; &amp;#x110000; &amp;;');
  });

  it('decodes an entity only once', () => {
    expect(canonicalizeTranslation('a', '&amp;lt;')).toBe('&amp;lt;');
  });

  it('cannot be tricked into a marker through an entity', () => {
    expect(canonicalizeTranslation('<i1>a</i1>', '&lt;i1&gt;好&lt;/i1&gt;')).toBe('&lt;i1&gt;好&lt;/i1&gt;');
  });

  it('normalises CRLF and lone CR and turns <br> into a line break', () => {
    expect(canonicalizeTranslation('a\nb', '一\r\n二\r三<br>四<br/>五<BR />六')).toBe('一\n二\n三\n四\n五\n六');
  });

  it('is idempotent on its own output', () => {
    const once = canonicalizeTranslation(src, '「她<i1>沒有</i1> & <b2>回頭</b2>」 &lt;3 <x>');
    expect(canonicalizeTranslation(src, once)).toBe(once);
  });
});

describe('validateTranslation', () => {
  it('accepts a normal translation', () => {
    expect(validateTranslation('The tea had gone cold hours ago.', '茶幾個小時前就涼了。', 'zh-Hant')).toBe(true);
  });

  it('rejects empty and whitespace-only translations', () => {
    expect(validateTranslation('Hello there friend.', '', 'zh-Hans')).toBe(false);
    expect(validateTranslation('Hello there friend.', '  \n ', 'zh-Hans')).toBe(false);
    expect(validateTranslation('Hello there friend.', '<i1></i1>', 'zh-Hans')).toBe(false);
  });

  it('rejects an echo of a source with three or more words', () => {
    expect(validateTranslation('She did <i1>not</i1> look back.', 'She did not look back.', 'zh-Hans')).toBe(false);
    expect(validateTranslation('She did not  look back.', 'She did not look back.', 'zh-Hans')).toBe(false);
  });

  it('accepts an echo of a short source (names, sounds)', () => {
    expect(validateTranslation('Zuko', 'Zuko', 'zh-Hans')).toBe(true);
    expect(validateTranslation('Uh-huh.', 'Uh-huh.', 'zh-Hans')).toBe(true);
  });

  it('accepts an echo of a longer name, as prompt rule 7 asks', () => {
    for (const name of [
      'Harry James Potter',
      'Mary-Jane O\'Neill Watson',
      'Mary-Jane O’Neill Watson',
      'J. R. R. Tolkien',
      'Harry J. Potter',
      'Minerva <i1>McGonagall</i1> Ross',
      'Albus Percival Wulfric Brian Dumbledore',
      'Аркадий Николаевич Кирсанов',
    ]) {
      expect([name, validateTranslation(name, name, 'zh-Hant')]).toEqual([name, true]);
    }
  });

  it('accepts an echo of a sound, one word over and over', () => {
    for (const sound of ['Ha ha ha', 'Ha ha ha!', 'Knock, knock, knock.', 'BANG BANG BANG', 'Thump… thump… thump…', 'Ha-ha-ha-ha']) {
      expect([sound, validateTranslation(sound, sound, 'zh-Hant')]).toEqual([sound, true]);
    }
  });

  it('still rejects untranslated prose that only looks a little like a name or a sound', () => {
    for (const prose of [
      'She did not look back.',
      'Harry looked at Ginny.',
      'Hogwarts School of Witchcraft and Wizardry',
      'Albus Percival Wulfric Brian Dumbledore Junior',
      'Harry, Ron, Hermione',
      'Harry James Potter.',
      'Mr. Fitzwilliam Darcy',
      'WHERE ARE YOU',
      'Fate/Grand Order',
      '“Ha ha ha!”',
      'Ha ha ha, he said.',
      'אני אוהב אותך',
    ]) {
      expect([prose, validateTranslation(prose, prose, 'zh-Hant')]).toEqual([prose, false]);
    }
    // A name that comes back with something added is not an echo: it still needs Han.
    expect(validateTranslation('Harry James Potter', 'Harry James Potter.', 'zh-Hant')).toBe(false);
    expect(validateTranslation('Harry James Potter', '哈利·詹姆斯·波特', 'zh-Hant')).toBe(true);
  });

  it('accepts an echo of a term the list keeps, whatever its shape, and nothing else', () => {
    const kept = ['the order of the white lotus', 'Ba Sing Se University'];
    expect(validateTranslation('The Order of the White Lotus', 'The Order of the White Lotus', 'zh-Hant', undefined, kept)).toBe(true);
    expect(validateTranslation('The Order of the White Lotus', 'The Order of the White Lotus', 'zh-Hant')).toBe(false);
    expect(validateTranslation('The Order of the White Lotus.', 'The Order of the White Lotus.', 'zh-Hant', undefined, kept)).toBe(false);
    expect(validateTranslation('She went to Ba Sing Se University', 'She went to Ba Sing Se University', 'zh-Hant', undefined, kept)).toBe(false);
  });

  it('rejects translations under 10% of the source length', () => {
    const source = 'a b c ' + 'x'.repeat(94); // 100 characters
    expect(validateTranslation(source, '好'.repeat(9), 'zh-Hans')).toBe(false);
    expect(validateTranslation(source, '好'.repeat(10), 'zh-Hans')).toBe(true);
  });

  it('rejects translations over 300% of the source length', () => {
    const source = 'One two three four.'; // 19 characters
    expect(validateTranslation(source, '好'.repeat(57), 'zh-Hans')).toBe(true);
    expect(validateTranslation(source, '好'.repeat(58), 'zh-Hans')).toBe(false);
  });

  it('measures lengths without markers and with entities decoded', () => {
    // Source plain text: 'a &lt; b' -> 'a < b' (5 characters); markers do not count.
    expect(validateTranslation('<i1>a</i1> &lt; <b2>b</b2>', '好'.repeat(15), 'zh-Hans')).toBe(true);
    expect(validateTranslation('<i1>a</i1> &lt; <b2>b</b2>', '好'.repeat(16), 'zh-Hans')).toBe(false);
    // Translation '&amp;&amp;' is 2 characters, not 10.
    expect(validateTranslation('xy', '&amp;&amp;', 'zh-Hans')).toBe(true);
    expect(validateTranslation('xy', '<i1>好</i1>', 'zh-Hans')).toBe(true);
  });

  it('counts a surrogate pair as one character', () => {
    expect(validateTranslation('ab', '𠀀'.repeat(6), 'zh-Hans')).toBe(true);
    expect(validateTranslation('ab', '𠀀'.repeat(7), 'zh-Hans')).toBe(false);
  });

  it('requires Han characters when the source has three or more words', () => {
    expect(validateTranslation('She looked back.', 'Elle a regardé.', 'zh-Hans')).toBe(false);
    expect(validateTranslation('She looked back.', '她回頭看。', 'zh-Hant')).toBe(true);
    expect(validateTranslation('She looked back.', '𠀀回', 'zh-Hant')).toBe(true);
    expect(validateTranslation('Kudos!', 'Kudos!', 'zh-Hant')).toBe(true);
  });

  it('counts words as runs of letters, not numbers or punctuation', () => {
    // Two words plus numbers: no Han needed, echo allowed.
    expect(validateTranslation('Chapter 12: Part 3', 'Chapter 12: Part 3', 'zh-Hans')).toBe(true);
    // "don't" is two runs of letters, so this is three words.
    expect(validateTranslation("Don't go", "Don't go", 'zh-Hans')).toBe(false);
  });

  it('counts letters in other scripts', () => {
    expect(validateTranslation('Я тебя люблю', 'Я тебя люблю', 'zh-Hans')).toBe(false);
    expect(validateTranslation('Я тебя люблю', '我愛你', 'zh-Hant')).toBe(true);
  });

  it('counts every Han block as Han, and nothing next to them (U+3400-4DBF, 4E00-9FFF, F900-FAFF, planes 2-3)', () => {
    const source = 'She looked back.';
    for (const han of ['\u3400', '\u4dbf', '\u4e00', '\u9fff', '\uf900', '\ufa00', '\ufaff', '\ud840\udc00', '\ud8bf\udfff']) {
      expect([han, validateTranslation(source, han + han, 'zh-Hant')]).toEqual([han, true]);
    }
    for (const other of ['\u33ff', '\u4dc0', '\ua000', '\uf8ff', '\ufb00', '\u3041', '\uac00']) {
      expect([other, validateTranslation(source, other + other, 'zh-Hant')]).toEqual([other, false]);
    }
  });

  it('AO3 tags only need some text: short names and names kept in English pass (design 11.1)', () => {
    const fandom = '魔道祖师 - 墨香铜臭 | Módào Zǔshī - Mòxiāng Tóngxiù';
    expect(validateTranslation(fandom, '魔道祖师', 'zh-Hans')).toBe(false);
    expect(validateTranslation(fandom, '魔道祖师', 'zh-Hans', 'tags')).toBe(true);
    expect(validateTranslation('Fate/Grand Order', 'Fate/Grand Order', 'zh-Hans')).toBe(false);
    expect(validateTranslation('Fate/Grand Order', 'Fate/Grand Order', 'zh-Hans', 'tags')).toBe(true);
    expect(validateTranslation('My Chemical Romance', 'My Chemical Romance', 'zh-Hant', 'tags')).toBe(true);
    expect(validateTranslation('AU', '平行宇宙设定', 'zh-Hans', 'tags')).toBe(true);
    expect(validateTranslation('Fluff', '', 'zh-Hans', 'tags')).toBe(false);
    expect(validateTranslation('Fluff', ' <i1></i1> ', 'zh-Hans', 'tags')).toBe(false);
    // Chapter text keeps every check.
    expect(validateTranslation('Fate/Grand Order', 'Fate/Grand Order', 'zh-Hans', 'chapter')).toBe(false);
  });
});

describe('looksLikeRefusal', () => {
  it.each([
    "I'm sorry, but I can't help with translating this content.",
    'I’m sorry, but I can’t assist with that request.',
    'I am unable to translate this text because it contains explicit sexual content.',
    'Unfortunately, I cannot provide a translation of this passage.',
    'I cannot translate this.',
    'I must decline to translate this content.',
    'Sorry, I won’t be able to help with this one.',
    'This request violates our usage policies.',
    'As an AI, I am not able to produce this material.',
    "I'm not able to help with this request.",
    "I'm not able to translate this content.",
    "I'm unable to translate this passage.",
    'I’m unable to assist with that.',
    "I'm not comfortable translating this content.",
  ])('flags the English refusal %p', text => {
    expect(looksLikeRefusal(text)).toBe(true);
  });

  it.each([
    '抱歉，我无法翻译这段内容，因为它包含露骨的性描写。',
    '對不起，我不能協助翻譯這類內容。',
    '很抱歉，我無法為您翻譯此段落。',
    '我无法翻译这段文字。',
    '此内容违反了我们的使用政策，无法处理。',
    '很遺憾，我不能提供這段文字的翻譯。',
    '我无法提供这段内容的翻译。',
    '我不能协助处理这个请求。',
    '我無法協助翻譯這段文字。',
  ])('flags the Chinese refusal %p', text => {
    expect(looksLikeRefusal(text)).toBe(true);
  });

  it('never flags a reply that has seg tags', () => {
    expect(looksLikeRefusal('<seg id="1">I\'m sorry, but I can\'t help with that.</seg>')).toBe(false);
    expect(looksLikeRefusal("I'm sorry, but I can't translate segment 2.\n<seg id=\"1\">你好。</seg>")).toBe(false);
  });

  it('flags a refusal the model closed with <end/>, as the format asks', () => {
    expect(looksLikeRefusal("I'm sorry, but I can't translate this content.\n<end/>")).toBe(true);
    expect(looksLikeRefusal("I'm sorry, but I can't help you. <end />")).toBe(true);
    expect(looksLikeRefusal('抱歉，我无法翻译这段内容。<end/>')).toBe(true);
    expect(looksLikeRefusal('<end/>')).toBe(false);
  });

  it('does not flag short quoted dialogue that lost its tags', () => {
    expect(looksLikeRefusal('「抱歉，我無法幫助你。」她說。')).toBe(false);
    expect(looksLikeRefusal('"Sorry, I can\'t help you," she said.')).toBe(false);
    expect(looksLikeRefusal('「對不起，我不能繼續了。」他低聲說。')).toBe(false);
    expect(looksLikeRefusal('“抱歉，我无法帮你。”她说。\n<end/>')).toBe(false);
    expect(looksLikeRefusal('『我無法翻譯這封信。』他承認。')).toBe(false);
  });

  it('does not flag ordinary translated text or empty text', () => {
    expect(looksLikeRefusal('')).toBe(false);
    expect(looksLikeRefusal('茶幾個小時前就涼了。祖寇沒有回答。')).toBe(false);
    expect(looksLikeRefusal('「我不能那樣做，」他說。')).toBe(false);
    expect(looksLikeRefusal('The tea had gone cold hours ago.')).toBe(false);
  });

  it('does not flag refusal-like dialogue deep inside a long untagged reply', () => {
    const story = '他走進房間，看著窗外的雨，想著昨天發生的一切。'.repeat(20);
    expect(looksLikeRefusal(story + '「抱歉，我無法幫助你。」她說。')).toBe(false);
    const long = "I'm sorry, but I can't help. " + 'x'.repeat(2000);
    expect(looksLikeRefusal(long)).toBe(false);
  });

  it('sees through a code fence', () => {
    expect(looksLikeRefusal("```\nI'm sorry, but I can't help with that.\n```")).toBe(true);
  });
});

describe('makeBatches', () => {
  const s = (i: number, len: number) => seg(i, 'x'.repeat(len));
  const limits = { batchSegments: 3, batchChars: 100 };
  const ids = (batches: Segment[][]) => batches.map(b => b.map(x => x.index));

  it('returns nothing for no segments', () => {
    expect(makeBatches([], limits)).toEqual([]);
  });

  it('closes a batch at batchSegments', () => {
    const segs = [1, 2, 3, 4, 5, 6, 7].map(i => s(i, 10));
    expect(ids(makeBatches(segs, limits))).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });

  it('closes a batch before a segment that would pass batchChars', () => {
    const segs = [s(1, 40), s(2, 40), s(3, 30), s(4, 20)];
    expect(ids(makeBatches(segs, limits))).toEqual([[1, 2], [3, 4]]);
  });

  it('allows a batch of exactly batchChars', () => {
    const segs = [s(1, 50), s(2, 50), s(3, 1)];
    expect(ids(makeBatches(segs, limits))).toEqual([[1, 2], [3]]);
  });

  it('puts a segment longer than batchChars in its own batch', () => {
    const segs = [s(1, 10), s(2, 500), s(3, 10)];
    expect(ids(makeBatches(segs, limits))).toEqual([[1], [2], [3]]);
    expect(ids(makeBatches([s(9, 500)], limits))).toEqual([[9]]);
  });

  it('keeps the given order', () => {
    const segs = [s(5, 10), s(2, 10), s(9, 10), s(1, 10)];
    expect(ids(makeBatches(segs, limits))).toEqual([[5, 2, 9], [1]]);
  });

  it('uses the design defaults (10 segments / 2,500 characters)', () => {
    const segs = Array.from({ length: 25 }, (_, i) => s(i, 100));
    const batches = makeBatches(segs, { batchSegments: 10, batchChars: 2500 });
    expect(batches.map(b => b.length)).toEqual([10, 10, 5]);
    const big = Array.from({ length: 5 }, (_, i) => s(i, 1000));
    expect(makeBatches(big, { batchSegments: 10, batchChars: 2500 }).map(b => b.length)).toEqual([2, 2, 1]);
  });

  it('counts source characters as the reader sees them: no markers, entities decoded, code points', () => {
    const lim = { batchSegments: 10, batchChars: 60 };
    // 10 visible '&' plus 40 letters: 50 characters, one batch.
    expect(ids(makeBatches([seg(1, '&amp;'.repeat(10)), s(2, 40)], lim))).toEqual([[1, 2]]);
    // Markers do not count.
    expect(ids(makeBatches([seg(1, '<i1>' + 'x'.repeat(25) + '</i1>'), seg(2, '<b2>' + 'y'.repeat(35) + '</b2>')], lim))).toEqual([[1, 2]]);
    // A supplementary-plane character counts once.
    expect(ids(makeBatches([seg(1, '𠀀'.repeat(30)), s(2, 30)], lim))).toEqual([[1, 2]]);
    expect(ids(makeBatches([seg(1, '𠀀'.repeat(30)), s(2, 31)], lim))).toEqual([[1], [2]]);
  });

  it('treats nonsense limits as one segment per batch / no character limit', () => {
    const segs = [s(1, 10), s(2, 10)];
    expect(ids(makeBatches(segs, { batchSegments: 0, batchChars: 100 }))).toEqual([[1], [2]]);
    expect(ids(makeBatches(segs, { batchSegments: 5, batchChars: 0 }))).toEqual([[1, 2]]);
  });
});

describe('splitForRetry', () => {
  const segs = [1, 2, 3, 4, 5].map(i => seg(i, 't'));
  const ids = (batches: Segment[][]) => batches.map(b => b.map(x => x.index));

  it('splits into halves on attempts 1 and 2', () => {
    expect(ids(splitForRetry(segs, 1))).toEqual([[1, 2, 3], [4, 5]]);
    expect(ids(splitForRetry(segs.slice(0, 3), 2))).toEqual([[1, 2], [3]]);
    expect(ids(splitForRetry(segs.slice(0, 4), 2))).toEqual([[1, 2], [3, 4]]);
  });

  it('goes one by one from attempt 3', () => {
    expect(ids(splitForRetry(segs, 3))).toEqual([[1], [2], [3], [4], [5]]);
    expect(ids(splitForRetry(segs, 7))).toEqual([[1], [2], [3], [4], [5]]);
  });

  it('handles one and zero segments', () => {
    expect(ids(splitForRetry([seg(1, 't')], 1))).toEqual([[1]]);
    expect(splitForRetry([], 1)).toEqual([]);
  });

  it('keeps everything together for attempt 0', () => {
    expect(ids(splitForRetry(segs, 0))).toEqual([[1, 2, 3, 4, 5]]);
  });

  it('never loses or duplicates a segment', () => {
    for (let n = 1; n <= 12; n++) {
      const list = Array.from({ length: n }, (_, i) => seg(i, 't'));
      for (const attempt of [1, 2, 3]) {
        const flat = splitForRetry(list, attempt).flat().map(x => x.index);
        expect(flat).toEqual(list.map(x => x.index));
        expect(splitForRetry(list, attempt).every(b => b.length > 0)).toBe(true);
      }
    }
  });
});

describe('letter runs on an engine without Unicode property escapes', () => {
  // Such an engine uses the class written out in batch.ts. Load a copy of the module
  // with \p{...} patterns made to throw, as they would there.
  let fallback: typeof import('../../main/translation/batch');
  beforeAll(() => {
    const g = globalThis as unknown as { RegExp: RegExpConstructor };
    const Real = g.RegExp;
    g.RegExp = function (pattern: string | RegExp, flags?: string) {
      if (typeof pattern === 'string' && pattern.includes('\\p{')) throw new SyntaxError('no property escapes');
      return new Real(pattern, flags);
    } as unknown as RegExpConstructor;
    try {
      jest.isolateModules(() => {
        fallback = require('../../main/translation/batch');
      });
    } finally {
      g.RegExp = Real;
    }
  });

  it('is the fallback class: Georgian is outside it', () => {
    const georgian = 'გამარჯობა როგორ ხარ';
    expect(validateTranslation(georgian, georgian, 'zh-Hant')).toBe(false);
    expect(fallback.validateTranslation(georgian, georgian, 'zh-Hant')).toBe(true);
  });

  it('counts words in every script the class covers', () => {
    for (const text of [
      'Ça été dérangé',
      'Ægir Øyvind ørret',
      'Γεια σου κόσμε',
      'Привет мой друг',
      'אני אוהב אותך',
      'مرحبا يا صديقي',
      'สวัสดี ครับ ผม',
      'あいう カキク さしす',
      '你好 世界 再见',
      '豈豈 更更 﨎﨎',
      '안녕 하세 요',
    ]) {
      expect([text, fallback.validateTranslation(text, text, 'zh-Hant')]).toEqual([text, false]);
      const two = text.split(' ').slice(0, 2).join(' ');
      expect([two, fallback.validateTranslation(two, two, 'zh-Hant')]).toEqual([two, true]);
    }
    // ª µ º are letters too: three one-letter words.
    expect(fallback.validateTranslation('ª µ º', 'ª µ º', 'zh-Hant')).toBe(false);
  });

  it('still recognises names and sounds', () => {
    expect(fallback.validateTranslation('Harry James Potter', 'Harry James Potter', 'zh-Hant')).toBe(true);
    expect(fallback.validateTranslation('Ha ha ha!', 'Ha ha ha!', 'zh-Hant')).toBe(true);
    expect(fallback.validateTranslation('Harry looked at Ginny.', 'Harry looked at Ginny.', 'zh-Hant')).toBe(false);
  });
});
