import {
  escapeStyleText,
  isSafeUrl,
  serializeElement,
} from '../main/web/worksScreen/serializeHtml';

const { DOMParser } = require('react-native-html-parser');

function serialize(inner) {
  const doc = new DOMParser().parseFromString(
    `<html><body><div id="workskin">${inner}</div></body></html>`,
    'text/html',
  );
  return serializeElement(doc.getElementById('workskin'));
}

const wrap = inner => `<div id="workskin">${inner}</div>`;

describe('serializeElement', () => {
  test('escapes text that the parser decoded', () => {
    expect(serialize('<p>Tom &amp; Jerry &lt;script&gt;alert(1)&lt;/script&gt;</p>')).toBe(
      wrap('<p>Tom &amp; Jerry &lt;script&gt;alert(1)&lt;/script&gt;</p>'),
    );
  });

  test('escapes attribute values', () => {
    expect(serialize('<p title="a &quot;b&quot; &lt;i&gt;">x</p>')).toBe(
      wrap('<p title="a &quot;b&quot; &lt;i&gt;">x</p>'),
    );
  });

  test('writes void elements without a closing tag', () => {
    expect(serialize('<p>one<br>two<br/>three<hr><img src="a.png" alt="a"></p>')).toBe(
      wrap('<p>one<br>two<br>three<hr><img src="a.png" alt="a"></p>'),
    );
  });

  test('keeps AO3 structure and work-skin classes', () => {
    expect(
      serialize(
        '<div class="notes module"><h3 class="heading">Notes:</h3><blockquote class="userstuff"><p class="skin-x" id="n1">hi</p></blockquote></div><details open=""><summary>s</summary>t</details>',
      ),
    ).toBe(
      wrap(
        '<div class="notes module"><h3 class="heading">Notes:</h3><blockquote class="userstuff"><p class="skin-x" id="n1">hi</p></blockquote></div><details open=""><summary>s</summary>t</details>',
      ),
    );
  });

  test('drops style, script and other active elements with their content', () => {
    expect(
      serialize(
        '<style>p{}</style><p onclick="x()" style="color:red">a<script>bad()</script></p><embed src="x"><meta http-equiv="refresh" content="0;url=https://e.example"><link rel="stylesheet" href="https://e.example/a.css"><textarea><style>&lt;/textarea&gt;&lt;script&gt;x&lt;/script&gt;</style></textarea><svg><style>&lt;script&gt;x&lt;/script&gt;</style><a><set attributeName="href" to="javascript:alert(1)"/></a></svg>',
      ),
    ).toBe(wrap('<p>a</p>'));
  });

  test('unwraps unknown elements but keeps their text', () => {
    expect(serialize('<p><font color="red">red</font> <marquee>m</marquee></p>')).toBe(
      wrap('<p>red m</p>'),
    );
  });

  test('refuses unsafe URL schemes', () => {
    expect(
      serialize(
        '<a href=" javascript:bad()">1</a><a href="java&#x09;script:bad()">2</a><a href="&#106;avascript:bad()">3</a><a href="data:text/html,x">4</a><img src="data:image/svg+xml,x"><a href="/works/1">5</a><a href="https://e.example">6</a><a href="mailto:a@b.c">7</a>',
      ),
    ).toBe(
      wrap(
        '<a>1</a><a>2</a><a>3</a><a>4</a><img><a href="/works/1">5</a><a href="https://e.example">6</a><a href="mailto:a@b.c">7</a>',
      ),
    );
  });

  test('turns media embeds into links and drops unsafe ones', () => {
    const link = url =>
      `<span class="embedded-media"><a href="${url}">${url}</a></span>`;
    expect(
      serialize(
        '<p><iframe SRC="https://www.youtube.com/embed/x"></iframe></p><iframe src="//player.vimeo.com/v/1"></iframe><iframe src="javascript:x"></iframe><iframe src="https://"></iframe><audio controls><source src="https://a.example/p.mp3"></audio><video src="https://a.example/v.mp4"></video>',
      ),
    ).toBe(
      wrap(
        `<p>${link('https://www.youtube.com/embed/x')}</p>${link('https://player.vimeo.com/v/1')}${link('https://a.example/p.mp3')}${link('https://a.example/v.mp4')}`,
      ),
    );
  });

  test('keeps direction and highlight elements', () => {
    expect(serialize('<p><bdo dir="rtl">x</bdo><mark>y</mark>a<wbr>b</p>')).toBe(
      wrap('<p><bdo dir="rtl">x</bdo><mark>y</mark>a<wbr>b</p>'),
    );
  });

  test('keeps name on links only, where it cannot shadow document built-ins', () => {
    expect(
      serialize('<a name="fn1">1</a><img name="addEventListener" src="https://e.example/1.png"><p name="body">x</p>'),
    ).toBe(wrap('<a name="fn1">1</a><img src="https://e.example/1.png"><p>x</p>'));
  });

  test('drops ids, names and classes in the reader scripts\' tdm- namespace', () => {
    expect(
      serialize(
        '<span id="tdm-tr-attr" class="landmark">a</span><div id="TDM-tr-style">b</div><a name="tdm-x">c</a><p class="tdm-tr x Tdm-st">d</p><p class="tdm-tr">e</p><p id="tdmx" class="xtdm-y">f</p>',
      ),
    ).toBe(
      wrap('<span class="landmark">a</span><div>b</div><a>c</a><p class="x">d</p><p>e</p><p id="tdmx" class="xtdm-y">f</p>'),
    );
  });

  test('keeps non-breaking spaces and other decoded characters as text', () => {
    expect(serialize('<p>caf&eacute;&nbsp;&#8212;</p>')).toBe(wrap('<p>café —</p>'));
  });
});

// What the CSS of the text settings cannot see by itself (reader/typeCss.js).
describe('the marks for the text settings', () => {
  const { sanitizeStoredHtml } = require('../main/web/worksScreen/serializeHtml');
  // That of each paragraph, null for none. The same when a stored chapter is read.
  const marks = (html, name) => {
    const once = serialize(html);
    expect(sanitizeStoredHtml(once)).toBe(once);
    return Array.from(once.matchAll(/<p([^>]*)>/g), ([, attributes]) => new RegExp(` ${name}="([^"]*)"`).exec(attributes)?.[1] ?? null);
  };
  const flush = html => marks(html, 'data-tdm-flush');

  describe('no indent of the first line', () => {
    test.each([
      '***', '* * *', '⁂', '~', '~*~', '---', '—', '– – –', '———————', 'ーーー', '───', '_____', '=====', '#', '•', '◆◇◆', '※', '♥♥♥', '🌸🌸🌸', '＊　＊　＊',
      '&lt;&gt;&lt;&gt;', '. * .', 'xXx', 'x x x', 'oOo', '-x-', '~o~', '\u200b***\u200b', '<strong>*</strong> <em>*</em> *',
    ])('for a divider: %s', text => {
      expect(flush(`<p>${text}</p>`)).toEqual(['']);
    });

    test.each([
      // Said, or a silence.
      '……', '...', '. . .', '——……', '・・・', '。。。', '?', '?!', '！？', '“…”', '「……」', '「——」', "'—'", '"*"', '«…»', 'Ox.', 'Ooo…', 'Oh', 'O', 'No', 'Да', '咦', 'नहीं',
      // Counted.
      '1', '1.', '2)', 'II.', 'X', 'XX', '一', '１', '①', '*1*', '3 / 3', '10:30',
      // Nothing.
      '', ' ', '&nbsp;', '<br>', '\u200b',
    ])('but not for: %s', text => {
      expect(flush(`<p>${text}</p>`)).toEqual([null]);
    });

    test('for a picture without words', () => {
      const picture = '<img src="https://e.example/a.png" alt="A map">';
      expect(flush(`<p>${picture}</p><p><a href="https://e.example"> ${picture}</a>&nbsp;</p><p>${picture} The map.</p>`)).toEqual(['', '', null]);
    });

    test('for what stands in the middle or at the right, by the nearest that says so', () => {
      const text = align => `<p align="${align}">One</p>`;
      expect(flush(['center', 'CENTER', 'middle', 'right', 'left', 'justify', 'wrong'].map(text).join(''))).toEqual(['', '', '', '', null, null, null]);
      expect(flush(`<center><p>One</p>${text('left')}${text('wrong')}<blockquote><p>Two</p></blockquote></center><p>Three</p>`)).toEqual(['', null, '', '', null]);
      expect(flush(`<div align="right"><p>One</p><div align="justify"><p>Two</p><div><p>Three</p></div></div></div>`)).toEqual(['', null, null]);
      // Where no browser heeds it.
      expect(flush('<blockquote align="center"><p>One</p></blockquote>')).toEqual([null]);
    });

    test('in text from right to left it is the left side that is another one', () => {
      expect(flush('<div dir="rtl"><p align="right">א</p><p align="left">ב</p><p align="center">ג</p><p>ד</p></div>')).toEqual([null, '', '', null]);
      expect(flush('<p dir="RTL" align="right">א</p><div dir="rtl"><p dir="ltr" align="right">One</p></div>')).toEqual([null, '']);
      expect(flush('<div dir="rtl"><p dir="" align="right">א</p></div>')).toEqual([null]);
    });

    test('in a list, a table or a figure, but not in a quotation', () => {
      expect(flush('<ul><li><p>One</p><blockquote><p>Two</p></blockquote></li></ul><dl><dt><p>a</p></dt><dd><p>b</p></dd></dl>')).toEqual(['', '', '', '']);
      expect(flush('<table><tr><td align="left"><p align="left">One</p></td></tr></table><figure><p>Two</p><figcaption><p>Three</p></figcaption></figure>')).toEqual(['', '', '']);
      expect(flush('<blockquote><p>One</p></blockquote><details><summary>More</summary><p>Two</p></details>')).toEqual([null, null]);
    });

    test('where the author has made one with spaces, which is told apart', () => {
      for (const spaces of ['\u3000\u3000', '\u3000', '&emsp;', '&ensp;', '&nbsp;&nbsp;', '&nbsp; &nbsp; ', ' \n&nbsp;\n&nbsp;', '\u200b\u3000', '<em>&nbsp;</em>&nbsp;']) {
        expect(flush(`<p>${spaces}One</p>`)).toEqual(['spaces']);
      }
      // One, a word processor leaves behind.
      expect(flush('<p>&nbsp;One</p><p>One\u3000\u3000Two</p><p>One&nbsp;&nbsp;Two</p>')).toEqual([null, null, null]);
      expect(flush('<p align="center">&nbsp;&nbsp;One</p>')).toEqual(['']);
    });
  });

  test('letters that join: on the element that has them, not on one around it', () => {
    const joined = text => marks(`<p>${text}</p>`, 'data-tdm-joined')[0] === '';
    for (const text of ['مرحبا', 'سلام (hello)', 'ܫܠܡܐ', 'ߒߞߏ', 'ࡀࡁࡂ', 'ᠮᠣᠩᠭᠣᠯ', 'ꡖꡍꡂ', '𞤀𞤣𞤤𞤢𞤥', '𐴀𐴁', 'नमस्ते', 'নমস্কার', 'ਸਤਿ', 'ﷺ ﻣﺮ']) {
      expect([text, joined(text)]).toEqual([text, true]);
    }
    // The last three are faces, drawn with single letters of such scripts.
    for (const text of ['One', '你好', 'かな', '안녕', 'Привет', 'שלום', 'ไทย', 'தமிழ்', 'ગુજરાતી', '٩(ˊᗜˋ*)و', 'ლ(´ڡ`ლ)', '(；´༎ຶД༎ຶ`)']) {
      expect([text, joined(text)]).toEqual([text, false]);
    }
    expect(serialize('<ul><li>مرحبا</li></ul><p>One <em>سلام</em> two</p><p>سلام <em>One</em></p>')).toBe(
      wrap(
        '<ul><li data-tdm-joined="">مرحبا</li></ul><p>One <em data-tdm-joined="">سلام</em> two</p><p data-tdm-joined="">سلام <em>One</em></p>',
      ),
    );
  });

  test('the content cannot set them', () => {
    expect(serialize('<p data-tdm-flush="" data-tdm-joined="">One</p><p data-tdm-flush="x" align="center">Two</p>')).toBe(
      wrap('<p>One</p><p align="center" data-tdm-flush="">Two</p>'),
    );
  });
});

describe('escapeStyleText', () => {
  test('breaks every form of a closing style tag', () => {
    expect(escapeStyleText('a</style><x></STYLE ><y></style\n>')).toBe(
      'a<\\/style><x><\\/STYLE ><y><\\/style\n>',
    );
  });
});

describe('isSafeUrl', () => {
  test('allows relative, fragment, http(s) and mailto only', () => {
    expect(isSafeUrl('#x')).toBe(true);
    expect(isSafeUrl('chapters/2')).toBe(true);
    expect(isSafeUrl('HTTPS://a.example')).toBe(true);
    expect(isSafeUrl('mailto:a@b.c', { allowMailto: false })).toBe(false);
    expect(isSafeUrl('\u0001javascript:x')).toBe(false);
    expect(isSafeUrl('intent://x')).toBe(false);
    expect(isSafeUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeUrl(null)).toBe(false);
  });
});

describe('sanitizeStoredHtml', () => {
  const { sanitizeStoredHtml } = require('../main/web/worksScreen/serializeHtml');

  test('cleans HTML written by the old serialiser', () => {
    expect(
      sanitizeStoredHtml('<div id="workskin"><p>a <script>x()</script><br></br>b</p></div>'),
    ).toBe('<div id="workskin"><p>a <br>b</p></div>');
  });

  test('is idempotent on its own output', () => {
    const once = serialize('<p>Tom &amp; &lt;i&gt; <em>x</em><br>y</p>');
    expect(sanitizeStoredHtml(once)).toBe(once);
  });
});
