// Which page of the app a link in a chapter stands for. Strict: what is not plainly a work, a chapter or a person
// is nothing here and opens in the browser, which can show everything that AO3 has.

// AO3 under the name that the app asks it by, and that its own links get from the reader's page.
const AO3 = 'https://archiveofourown.org';
// Its other names, which authors write too: PERMITTED_HOSTS in its config.yml, without the servers for
// downloads and tests.
const ANY_NAME =
  /^https?:\/\/(?:(?:www\.)?(?:archiveofourown\.(?:org|com|net)|ao3\.org)|(?:in)?secure\.archiveofourown\.org)(?=\/)/i;

// With a zero in front it would be another work in the app's tables.
const ID = '([1-9]\\d{0,14})';
const WORK = new RegExp(`^/(?:collections/\\w+/)?works/${ID}/?$`);
const CHAPTER = new RegExp(`^(?:/works/${ID})?/chapters/${ID}/?$`);
const PERSON = /^\/users\/([^/]+)(?:\/pseuds\/([^/]+))?\/?$/;

// AO3 leads from any chapter to what stands after the last one with these. The reader would open that chapter
// at its start, and it would be the one that was read last.
const AFTER_THE_WORK = /#(?:work_endnotes|children)$/;

// The rules of AO3 for the names of users and pseuds (its models user.rb and pseud.rb), and the pages that it has
// in their places (routes.rb).
const USER = /^[A-Za-z0-9]\w{1,38}[A-Za-z0-9]$/;
const NO_USER = ['login', 'logout', 'password', 'sign_up', 'cancel', 'edit', 'confirmation', 'unlock'];
// Letters and digits of any script, "_", "-" and spaces. Above ASCII only punctuation is out, and what cannot be seen.
const PSEUD = /^[\w \-\u00aa-\u1fff\u2070-\u2fff\u3005-\u3007\u3021-\ufefe\uff00-\uffff]+$/;
const isPseud = name => PSEUD.test(name) && /[^\s_-]/.test(name) && name.trim() === name && name !== 'new';

const decoded = part => {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
};

/**
 * `{ work, chapter }`, the chapter only if the link names one; `{ chapter }` where it does not say of which work;
 * `{ user }`, a pseud as AO3 writes it in a byline: "Pseud (user)". Null for everything else.
 */
export function ao3Link(url) {
  if (typeof url !== 'string' || AFTER_THE_WORK.test(url)) return null;
  const address = url.replace(ANY_NAME, AO3);
  if (!address.startsWith(`${AO3}/`)) return null;
  const [path] = address.slice(AO3.length).split(/[?#]/);

  const [, work] = WORK.exec(path) ?? [];
  if (work) return { work };

  const [, of, chapter] = CHAPTER.exec(path) ?? [];
  if (chapter) return of ? { work: of, chapter } : { chapter };

  const [, user, part] = PERSON.exec(path) ?? [];
  if (!user || !USER.test(user) || NO_USER.includes(user)) return null;
  const pseud = part ? decoded(part) : user;
  if (!isPseud(pseud)) return null;
  return { user: pseud === user ? user : `${pseud} (${user})` };
}
