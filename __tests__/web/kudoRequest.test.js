// What a kudo is sent with. No request goes to AO3.
import sendKudo from '../../main/web/other/kudoRequest';
import { getCredsToken } from '../../main/storage/Credentials';
import { pacedFetch } from '../../main/web/pacedFetch';

jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({ fetchKudoAuthenticityToken: async () => 'form token' }));
jest.mock('../../main/storage/Credentials', () => ({ getCredsToken: jest.fn() }));

const headers = async token => {
  jest.clearAllMocks();
  getCredsToken.mockResolvedValue(token);
  pacedFetch.mockResolvedValue({ ok: true, url: 'https://archiveofourown.org/works/7' });
  expect(await sendKudo('7')).toBe(true);
  return pacedFetch.mock.calls[0][1].headers;
};

test('with a login the session goes along', async () => {
  expect((await headers('made up')).Cookie).toBe('user_credentials=1; _otwarchive_session=made up');
});

test('without one the cookies that the system adds are the only ones', async () => {
  expect(await headers(null)).not.toHaveProperty('Cookie');
});
