/* global Response */
// AO3 as far as the app's own requests for a work see it, after its public source (otwarchive: works#show and
// #navigate, chapters#show, check_visibility and access_denied, views/works, views/chapters, views/users/sessions):
// who gets which page, where an address leads on to, and what counts as a visit in the reader's history. With it goes
// what React Native does with the cookies of a request (RCTHTTPRequestHandler.mm, NetworkingModule.kt).

const LOCK = '<img alt="(Restricted)" title="Restricted" src="/images/lockblue.png" width="15" height="15" />';

/** What ky throws for a page that is refused. */
export const refused = (status, html = '', headers = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    name: 'HTTPError',
    response: new Response(html, { status, headers }),
  });

/** What ky throws for a page that has not come in time. */
export const tooSlow = address =>
  Object.assign(new Error('Request timed out'), { name: 'TimeoutError', request: { url: `https://archiveofourown.org${address}` } });

/**
 * `work`: { id, title, chapters: [{ id, title, text, draft }], planned, adult, membersOnly, unrevealed, anonymous,
 * warnings, fandoms, tags, updated, style }, `style` being the CSS of its author. `account`: null while nobody is
 * logged in, else what the reader has set there: { wholeWork, hidesWarnings, hidesTags, hidesStyles, isAuthor, updated }.
 */
export function fakeAo3({ work, account = null, platform = 'android' }) {
  const ao3 = {
    work,
    account,
    // address => an older state of the work, if AO3 still has that page of it for guests.
    olderForGuests: () => null,
    // (who, address) => what is answered in place of the page: an error, or HTML.
    instead: () => undefined,
    // request => what goes on while the answer, which AO3 has given by then, is on its way.
    meanwhile: async () => {},
    // The requests that went out, "guest" without cookies and "session" with them, and the visits they left.
    asked: [],
    visits: 0,
    get: (url, { credentials, headers }) => {
      const who = credentials === 'omit' ? 'guest' : 'session';
      const address = url.replace('https://archiveofourown.org', '');
      ao3.asked.push(`${who} ${address}`);
      const other = ao3.instead(who, address);
      if (other?.request) other.request.credentials = credentials;
      const own = { viewAdult: headers?.Cookie === 'view_adult=true' };
      return {
        text: async () => {
          const answer = other === undefined ? follow(address, who, own) : textOf(other);
          await ao3.meanwhile(`${who} ${address}`);
          return answer;
        },
      };
    },
    /** What was asked, and the visits, since the last time. */
    sinceThen: () => {
      const seen = { asked: [...ao3.asked], visits: ao3.visits };
      ao3.asked.length = 0;
      ao3.visits = 0;
      return seen;
    },
  };
  // The cookies of the reader. Those that AO3 gives a guest are gone after each hop; the ones that a request brings
  // itself stay with it (`own`).
  const cookies = {};

  function textOf(answer) {
    if (answer instanceof Error) throw answer;
    return answer;
  }

  function follow(address, who, own) {
    let hasCookies = who === 'session';
    for (let to = address; ; ) {
      const answer = page(to, hasCookies ? ao3.account : null, hasCookies ? cookies : { ...own });
      if (!answer.to) return textOf(answer);
      to = answer.to;
      // iOS: on every redirect React Native puts the stored cookies on, whatever the request said.
      hasCookies ||= platform === 'ios';
    }
  }

  function page(address, reader, jar) {
    const { pathname, searchParams } = new URL(address, 'https://archiveofourown.org');
    if (pathname === '/users/login') return reader ? { to: searchParams.get('return_to') } : loginPage();
    if (pathname === '/') return layout(reader, '<div class="splash"></div>');
    const [, id, action, chapterId] = /^\/works\/(\d+)(?:\/(navigate|chapters\/(\d+)))?$/.exec(pathname);
    const it = (!reader && ao3.olderForGuests(address)) || ao3.work;
    if (id !== it.id || it.isGone) return refused(404);
    // check_visibility_for: the index of a work tells whoever may not see it neither that it is for members nor that it
    // is not revealed yet.
    if (action === 'navigate' && !reader?.isAuthor && (it.unrevealed || (it.membersOnly && !reader))) return { to: '/' };
    if (it.membersOnly && !reader) return { to: `/users/login?restricted=true&return_to=${encodeURIComponent(address)}` };

    const shown = it.chapters.filter(({ draft }) => !draft || reader?.isAuthor);
    if (action === 'navigate') return indexPage(it, shown, reader);

    if (chapterId) {
      const chapter = it.chapters.find(ch => String(ch.id) === chapterId);
      if (!chapter) return { to: `/works/${id}` };
      if (!shown.includes(chapter)) return { to: `/users/login?return_to=${encodeURIComponent(address)}` };
      if (isStoppedForAdults(it, searchParams, jar)) return noticePage(reader);
      noteVisit(reader);
      return workPage(it, shown, chapter, reader, isPlain(searchParams, reader));
    }

    if (isStoppedForAdults(it, searchParams, jar)) return noticePage(reader);
    const isWhole = searchParams.has('view_full_work') || reader?.wholeWork;
    // "view_adult" is not in this address: only the cookie knows of it.
    if (it.planned !== 1 && !isWhole) return { to: `/works/${id}/chapters/${shown[0].id}` };
    noteVisit(reader);
    return workPage(it, shown, null, reader, isPlain(searchParams, reader));
  }

  function noteVisit(reader) {
    if (reader && !reader.isAuthor) ao3.visits++;
  }

  return ao3;
}

function isStoppedForAdults({ adult }, searchParams, jar) {
  if (searchParams.has('view_adult')) jar.viewAdult = true;
  return adult && !jar.viewAdult;
}

// Preference.disable_work_skin?
const isPlain = (searchParams, reader) =>
  (searchParams.has('style') ? searchParams.get('style') === 'disable' : Boolean(reader?.hidesStyles));

const layout = (reader, main) => `<html><body>
${reader
  ? '<ul class="user navigation actions"><li><a rel="nofollow" data-method="delete" href="/users/logout">Log Out</a></li></ul>'
  : '<div id="login"><a id="login-dropdown" href="/users/login">Log In</a><div id="small_login"><form action="/users/login" method="post"></form></div></div>'}
<div id="main">${main}</div></body></html>`;

const loginPage = () => layout(null, '<h2 class="heading">Log in</h2><div id="loginform"><form id="new_user" action="/users/login"></form></div>');

const noticePage = reader => layout(reader, '<p class="caution notice">This work could have adult content.</p><ol class="work index group"><li class="work blurb group"></li></ol>');

// Chapter#display_title, and #abbreviated_display_title in the menu. Ruby counts an emoji as one.
const nameOf = ({ title }, i) => `${i + 1}. ${title ?? `Chapter ${i + 1}`}`;
const cut = name => (Array.from(name).length > 50 ? `${Array.from(name).slice(0, 51).join('')}...` : name);

const indexPage = (it, shown, reader) => layout(reader, `<h2 class="heading">Chapter Index for <a href="/works/${it.id}">${it.title}</a></h2>
<ol class="chapter index group" role="navigation">${shown
  .map((ch, i) => `<li><a href="/works/${it.id}/chapters/${ch.id}">${nameOf(ch, i)}</a> <span class="datetime">(${ch.date ?? '2026-01-02'})</span></li>`)
  .join('')}</ol>`);

const tagRow = (type, tags) =>
  `<dt class="${type} tags">Tags:</dt><dd class="${type} tags"><ul class="commas">${tags.map(tag => `<li><a class="tag" href="/tags/x/works">${tag}</a></li>`).join('')}</ul></dd>`;
// TagsHelper#show_hidden_tags_link
const hiddenRow = (type, words, { id }) =>
  `<dt class="${type} tags">Tags:</dt><dd class="${type} tags"><ul class="commas"><li id="work_${id}_category_${type}s"><strong><a data-remote="true" href="/tags/show_hidden?creation_id=${id}&amp;creation_type=Work&amp;tag_type=${type}s">${words}</a></strong></li></ul></dd>`;
const stat = (name, text) => `<dt class="${name}">${name}:</dt><dd class="${name}">${text}</dd>`;

// BylineHelper#byline
function byline({ anonymous }, reader) {
  const name = '<a rel="author" href="/users/someone">someone</a>';
  if (!anonymous) return name;
  return reader?.isAuthor ? `Anonymous [${name}]` : 'Anonymous';
}

// `chapter`: the one on show, or null for the whole work. `plain`: without the style of its author.
function workPage(it, shown, chapter, reader, plain) {
  if (it.unrevealed) return layout(reader, '<p class="notice">This work is part of an ongoing challenge and will be revealed soon!</p>');
  const menu = shown.length > 1 && chapter
    ? `<li class="chapter"><ul id="chapter_index"><li><form action="/works/${it.id}/chapters"><select name="selected_id" id="selected_id">${shown
      .map((ch, i) => `<option${ch === chapter ? ' selected="selected"' : ''} value="${ch.id}">${cut(nameOf(ch, i))}</option>`)
      .join('')}</select></form></li></ul></li>`
    : '';
  const styleLink = it.style
    ? `<li class="style">
        <a href="/works/${it.id}?style=${plain ? 'creator' : 'disable'}">${plain ? 'Show' : 'Hide'} Creator&#39;s Style</a>
    </li>`
    : '';
  const posted = shown.filter(({ draft }) => !draft).length;
  // Without a plan for more, the text stands alone; else each chapter has its own part.
  const text = it.planned === 1 && !chapter
    ? `<h3 class="landmark heading" id="work">Work Text:</h3><div class="userstuff"><p>${shown[0].text}</p></div>`
    : (chapter ? [chapter] : shown)
      .map(ch => `<div class="chapter${ch.draft ? ' draft' : ''}" id="chapter-${it.chapters.indexOf(ch) + 1}"><div class="chapter preface group"><h3 class="title">
<a href="/works/${it.id}/chapters/${ch.id}">Chapter ${it.chapters.indexOf(ch) + 1}</a>${ch.title ? `: ${ch.title}` : ''}</h3></div>${ch.summary ? `<div id="summary" class="summary module"><blockquote class="userstuff"><p>${ch.summary}</p></blockquote></div>` : ''}
<div class="userstuff module" role="article"><h3 class="landmark heading" id="work">Chapter Text</h3><p>${ch.text}</p></div></div>`)
      .join('');
  const tags = it.tags ?? ['Fluff'];
  // TagsHelper#hide_warnings? and #hide_freeform?: an author always sees those of the own work.
  const hides = reader && !reader.isAuthor ? reader : {};
  const edit = reader?.isAuthor ? `<li class="edit"><a href="/works/${it.id}/edit">Edit</a></li>` : '';
  return layout(reader, `<div class="work"><ul class="work navigation actions">${edit}${menu}${styleLink}</ul>
<dl class="work meta group">
${tagRow('rating', [it.adult ? 'Explicit' : 'General Audiences'])}
${hides.hidesWarnings ? hiddenRow('warning', 'Show warnings', it) : tagRow('warning', it.warnings ?? ['No Archive Warnings Apply'])}
${tagRow('fandom', it.fandoms ?? ['Some Fandom'])}
${hides.hidesTags && tags.length ? hiddenRow('freeform', 'Show additional tags', it) : tagRow('freeform', tags)}
<dt class="language">Language:</dt><dd class="language">English</dd>
<dt class="stats">Stats:</dt><dd class="stats"><dl class="stats">${stat('published', '2026-01-02')}${
  it.planned === 1 ? '' : stat('status', reader?.updated ?? it.updated ?? '2026-05-06')}${
  stat('words', it.words ?? '1,234')}${stat('chapters', `${posted}/${it.planned ?? '?'}`)}</dl></dd></dl>
${it.style && !plain ? `<style type="text/css">${it.style}</style>` : ''}
<div id="workskin"><div class="preface group"><h2 class="title heading">
${it.membersOnly ? LOCK : ''}
${it.title}
</h2><h3 class="byline heading">${byline(it, reader)}</h3>${
  (chapter ?? shown[0]) === it.chapters[0] ? `<div class="summary module"><blockquote class="userstuff"><p>${it.summary ?? 'What it is about.'}</p></blockquote></div>` : ''}</div>
<div id="chapters">${text}</div></div></div>`);
}
