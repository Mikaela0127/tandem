// The four-square icon of an update notification (Android), named after the work.
jest.mock('react-native', () => ({ AppRegistry: {}, NativeModules: {}, Platform: { OS: 'ios' } }));
jest.mock('react-native-notify-kit', () => ({ __esModule: true, default: {} }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
jest.mock('../../main/web/worksScreen/fetchWork', () => ({}));
jest.mock('../../main/downloads/DownloadManager', () => ({}));
jest.mock('../../main/storage/DatabaseManager', () => ({}));
jest.mock('../../main/storage/onlyChapter', () => ({}));
jest.mock('../../main/storage/jsonSettings', () => ({}));
jest.mock('../../main/web/other/bookmarks', () => ({}));
jest.mock('../../main/storage/Credentials', () => ({}));
jest.mock('../../main/web/ao3Pace', () => ({}));
jest.mock('../../main/web/account/logout', () => ({}));

import { getMergedIconName } from '../../main/web/updater';

const work = {
  rating: 'Mature',
  category: 'M/M',
  warnings: ['No Archive Warnings Apply'],
  warningStatus: 'No',
  chapterCount: 5,
  currentChapter: 3,
};
const OPT_OUT = 'Creator Chose Not To Use Archive Warnings';

it.each([
  ['no warnings', {}, 'ic_mat_mm_none_wip'],
  ['a real warning', { warnings: ['Major Character Death'], warningStatus: 'Yes' }, 'ic_mat_mm_warn_wip'],
  ['the opt-out', { warnings: [OPT_OUT], warningStatus: OPT_OUT }, 'ic_mat_mm_cntua_wip'],
  ['the opt-out as a list has it', { warnings: ['Choose Not To Use Archive Warnings'] }, 'ic_mat_mm_cntua_wip'],
  // An account can hide them. AO3 has the sign of the opt-out for a work without any, too.
  ['warnings that are not known', { warnings: [] }, 'ic_mat_mm_cntua_wip'],
  ["no warnings, by AO3's sign in a list", { warnings: [], warningStatus: 'No Archive Warnings Apply' }, 'ic_mat_mm_none_wip'],
  ['several categories', { category: 'F/M, M/M' }, 'ic_mat_multi_none_wip'],
])('names the icon of a work with %s', (_, changes, icon) => {
  expect(getMergedIconName({ ...work, ...changes })).toBe(icon);
});
