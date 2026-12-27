import i18n from 'i18next';
import { getUsername } from '../../storage/Credentials';

/**
 * The reader's own name, for the addresses of AO3's pages. An earlier version kept what was typed at the
 * login, which can be an e-mail address: AO3 has no page for that.
 */
export async function ownName() {
  const name = await getUsername();
  if (name?.includes('@')) throw new Error(i18n.t('account_name_needed'));
  return name;
}
