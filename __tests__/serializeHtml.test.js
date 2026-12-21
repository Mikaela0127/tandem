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
