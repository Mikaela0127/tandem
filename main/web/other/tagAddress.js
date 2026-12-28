// Signs with a meaning of their own in an address, as AO3 writes them there (otwarchive, Tag.to_param).
const SIGNS = { '/': '*s*', '&': '*a*', '.': '*d*', '?': '*q*', '#': '*h*' };

/** The page of a tag on AO3, under the address that AO3 links to. Below it are the tag's works. */
export const tagAddress = name =>
  `https://archiveofourown.org/tags/${encodeURIComponent(name.replace(/[/&.?#]/g, sign => SIGNS[sign]))}`;

/** The name of the tag that an address on AO3 is for, or null. */
export function tagInAddress(address) {
  const [, part] = /^(?:https:\/\/archiveofourown\.org)?\/tags\/([^/?#]+)/.exec(address ?? '') ?? [];
  if (!part) return null;
  try {
    return decodeURIComponent(part).replace(/\*[sadqh]\*/g, sign => Object.keys(SIGNS).find(each => SIGNS[each] === sign));
  } catch {
    return null;
  }
}
