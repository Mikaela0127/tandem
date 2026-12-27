import { getUsername } from '../../storage/Credentials';
import { listOnPage } from '../browse/fetchWorks';
import getUrl from '../requestManager';

export async function fetchUserWorks(page, username, pseud) {
  const resolvedUsername = username || await getUsername();
  const who = pseud ? `${resolvedUsername}/pseuds/${encodeURIComponent(pseud)}` : resolvedUsername;
  const { works, hasMore } = listOnPage(await getUrl(`https://archiveofourown.org/users/${who}/works?page=${page}`));
  return { works, hasMore };
}
