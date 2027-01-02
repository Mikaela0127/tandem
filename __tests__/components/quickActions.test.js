// The dialog behind a long press on a work card asks before it removes the work.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Toast from 'react-native-toast-message';
import QuickActionsModal from '../../main/components/Library/QuickActionsModal';
import { RateLimitedError } from '../../main/web/ao3Pace';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import { bookmark } from '../../main/web/other/bookmarks';
import { markForLater } from '../../main/web/other/markedLater';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: options => options.default },
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/components/WorkScreen/CategorySelectionModal', () => 'CategorySelectionModal');
jest.mock('../../main/web/other/markedLater', () => ({ markForLater: jest.fn() }));
jest.mock('../../main/web/other/bookmarks', () => ({ bookmark: jest.fn() }));
jest.mock('../../main/web/other/bookmarkVisibility', () => ({ askBookmarkVisibility: async () => ({ isPrivate: true }) }));
jest.mock('../../main/storage/dao/WorkDAO', () => ({ normalizeWorkData: work => work }));

const libraryDAO = { isInLibrary: async () => true, remove: jest.fn(async () => true) };
const onClose = jest.fn();
let tree;

beforeEach(async () => {
  jest.clearAllMocks();
  await act(async () => {
    tree = create(
      <QuickActionsModal isOpen onClose={onClose} work={{ id: '7', title: 'A Title' }} theme={{}} libraryDAO={libraryDAO} />,
    );
  });
  const button = tree.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_remove' }).length);
  await act(async () => button.props.onPress());
});
afterEach(() => act(() => tree.unmount()));

const answer = style =>
  act(async () => Alert.alert.mock.calls[0][2].find(button => button.style === style).onPress());

test('Cancel keeps the work and the dialog', async () => {
  expect(libraryDAO.remove).not.toHaveBeenCalled();
  await answer('cancel');
  expect(libraryDAO.remove).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test('Remove takes the work out and closes the dialog', async () => {
  await answer('destructive');
  expect(libraryDAO.remove).toHaveBeenCalledWith('7');
  expect(onClose).toHaveBeenCalled();
});

test('a fault of the storage is told in the words of the app', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  libraryDAO.remove.mockRejectedValueOnce(new Error('database is locked (code 5)'));
  await answer('destructive');
  expect(Toast.show.mock.calls).toEqual([[{
    type: 'error',
    text1: 'component_quick_actions_toast_library_remove_failed_title',
    text2: 'component_quick_actions_toast_library_remove_failed_sub',
  }]]);
  console.error.mockRestore();
});

test.each([
  ['Bookmark', bookmark, 'component_quick_actions_button_bookmark', 'component_quick_actions_toast_bookmark_failed'],
  ['Mark for later', markForLater, 'component_quick_actions_button_mark_later', 'component_quick_actions_toast_mark_later_failed'],
])('%s says why it failed, but leaves the notice of a pause where it is', async (_name, request, label, failed) => {
  const saidAfter = async error => {
    Toast.show.mockClear();
    request.mockRejectedValueOnce(error);
    await act(async () =>
      tree.root
        .findAllByType('TouchableOpacity')
        .find(b => b.findAllByProps({ children: label }).length)
        .props.onPress(),
    );
    return Toast.show.mock.calls.map(([notice]) => notice);
  };
  const notice = text2 => [{ type: 'error', text1: `${failed}_title`, text2 }];
  // Meant for a developer.
  expect(await saidAfter(new Error('Post failed with status: 500'))).toEqual(notice(`${failed}_sub`));
  // Meant for the reader: AO3's words, and that the page was not AO3's.
  expect(await saidAfter(new Ao3Refusal('Your account has been suspended.'))).toEqual(notice('Your account has been suspended.'));
  expect(await saidAfter(new Error('ao3_page_unknown'))).toEqual(notice('ao3_page_unknown'));
  expect(await saidAfter(new RateLimitedError(Date.now() + 60000))).toEqual([]);
});

test('at a place on an iPad it is a menu that chooses the category itself', async () => {
  const dao = { isInLibrary: async () => false, add: jest.fn(async () => true) };
  const works = { get: async () => ({ id: '7' }) };
  AsyncStorage.getItem = async () => JSON.stringify(['Default', 'Winter']);
  let menu;
  await act(async () => {
    menu = create(
      <QuickActionsModal isOpen onClose={onClose} anchorRef={{}} work={{ id: '7', title: 'A Title' }} theme={{}} libraryDAO={dao} workDAO={works} />,
    );
  });
  const press = label =>
    act(async () =>
      menu.root
        .findAllByType('TouchableOpacity')
        .find(b => b.findAllByProps({ children: label }).length)
        .props.onPress(),
    );
  expect(menu.root.findAllByType('Modal')).toHaveLength(0);
  await press('component_quick_actions_button_library_add');
  expect(dao.add).not.toHaveBeenCalled();
  await press('Winter');
  expect(dao.add).toHaveBeenCalledWith('7', 'Winter');
  expect(onClose).toHaveBeenCalled();
  act(() => menu.unmount());
});

test.each([
  ['the only category', ['Default']],
  ['one of several categories', ['Default', 'Winter']],
])('adding to %s that fails is not told as done, and a second tap does it', async (_name, names) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  AsyncStorage.getItem = async () => JSON.stringify(names);
  const category = names[names.length - 1];
  const stored = new Map();
  const works = { get: async id => stored.get(id) ?? null, add: jest.fn(async work => stored.set(work.id, work)) };
  const dao = { isInLibrary: async () => false, add: jest.fn(async () => {}) };
  let dialog;
  await act(async () => {
    dialog = create(
      <QuickActionsModal isOpen onClose={onClose} work={{ id: '7', title: 'A Title' }} theme={{}} libraryDAO={dao} workDAO={works} />,
    );
  });
  const button = label =>
    dialog.root.findAllByType('TouchableOpacity').find(b => b.findAllByProps({ children: label }).length);
  const add = async () => {
    Toast.show.mockClear();
    await act(async () => button('component_quick_actions_button_library_add').props.onPress());
    if (names.length > 1) await act(async () => dialog.root.findByType('CategorySelectionModal').props.onSelect(category));
    return Toast.show.mock.calls.map(([notice]) => notice);
  };
  const failed = [{
    type: 'error',
    text1: 'component_quick_actions_toast_library_add_failed_title',
    text2: 'component_quick_actions_toast_library_add_failed_sub',
  }];

  // Nothing is stored.
  works.add.mockRejectedValueOnce(new Error('database or disk is full (code 13)'));
  expect(await add()).toEqual(failed);
  expect(dao.add).not.toHaveBeenCalled();
  // The work is stored, but in no category.
  dao.add.mockRejectedValueOnce(new Error('database is locked (code 5)'));
  expect(await add()).toEqual(failed);
  expect(button('component_quick_actions_button_library_remove')).toBeUndefined();

  expect(await add()).toEqual([expect.objectContaining({ type: 'success' })]);
  expect(works.add).toHaveBeenCalledTimes(2);
  expect(dao.add).toHaveBeenLastCalledWith('7', category);
  expect(button('component_quick_actions_button_library_remove')).toBeDefined();
  act(() => dialog.unmount());
  console.error.mockRestore();
});

// The dialog belongs to a card of a list, which stays below the page of the work.
test('knows of a work that was added on its own page since the card was drawn', async () => {
  let isIn = false;
  const props = { onClose, work: { id: '7', title: 'A Title' }, theme: {}, libraryDAO: { isInLibrary: async () => isIn } };
  let dialog;
  await act(async () => { dialog = create(<QuickActionsModal {...props} isOpen={false} />); });
  isIn = true;
  await act(async () => dialog.update(<QuickActionsModal {...props} isOpen />));
  expect(dialog.root.findAllByProps({ children: 'component_quick_actions_button_library_remove' }).length).toBeGreaterThan(0);
  act(() => dialog.unmount());
});

test.each([
  ['is there by now', async () => true, 0],
  ['is still not there', async () => false, 1],
  ['cannot be looked for', async () => { throw new Error('database is locked (code 5)'); }, 1],
])('"Add" waits for the library again when the dialog of a work that was not there opens: it %s', async (_name, look, times) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  AsyncStorage.getItem = async () => JSON.stringify(['Default']);
  let answer;
  const dao = {
    isInLibrary: () => new Promise((resolve, reject) => { answer = reply => reply().then(resolve, reject); }),
    add: jest.fn(async () => {}),
  };
  const props = { onClose, work: { id: '7', title: 'A Title' }, theme: {}, libraryDAO: dao, workDAO: { get: async () => ({ id: '7' }) } };
  let dialog;
  await act(async () => { dialog = create(<QuickActionsModal {...props} isOpen={false} />); });
  await act(async () => answer(async () => false));
  await act(async () => dialog.update(<QuickActionsModal {...props} isOpen />));
  const button = dialog.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_add' }).length);
  await act(async () => button.props.onPress());
  expect(dao.add).not.toHaveBeenCalled();
  await act(async () => answer(look));
  expect(dao.add).toHaveBeenCalledTimes(times);
  act(() => dialog.unmount());
  console.error.mockRestore();
});

// The dialog of a card is there from the start of its list, and the reader makes a category meanwhile.
describe('the categories are read again when the dialog opens, and "Add" waits for them', () => {
  const props = () => ({
    onClose,
    work: { id: '7', title: 'A Title' },
    theme: {},
    libraryDAO: { isInLibrary: async () => false, add: jest.fn(async () => {}) },
    workDAO: { get: async () => ({ id: '7' }) },
  });
  const press = dialog =>
    act(async () =>
      dialog.root
        .findAllByType('TouchableOpacity')
        .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_add' }).length)
        .props.onPress(),
    );
  let reads;
  beforeEach(() => {
    reads = [];
    AsyncStorage.getItem = () => new Promise(resolve => { reads.push(names => resolve(JSON.stringify(names))); });
  });
  const answer = (read, names) => act(async () => read(names));

  test.each([[false], [true]])('the only one there was before does not take the work (its answer comes late: %s)', async isLate => {
    const given = props();
    let dialog;
    await act(async () => { dialog = create(<QuickActionsModal {...given} isOpen={false} />); });
    const [before] = reads.splice(0);
    if (!isLate) await answer(before, ['Default']);
    await act(async () => dialog.update(<QuickActionsModal {...given} isOpen />));
    const [now] = reads.splice(0);
    if (isLate) await answer(before, ['Default']);
    await press(dialog);
    expect(given.libraryDAO.add).not.toHaveBeenCalled();
    await answer(now, ['Default', 'Winter']);
    expect(given.libraryDAO.add).not.toHaveBeenCalled();
    const chooser = dialog.root.findByType('CategorySelectionModal').props;
    expect(chooser).toMatchObject({ visible: true, categories: ['Default', 'Winter'] });
    await act(async () => chooser.onSelect('Winter'));
    expect(given.libraryDAO.add.mock.calls).toEqual([['7', 'Winter']]);
    act(() => dialog.unmount());
  });
});

test('offers "Remove" at once for a work that it knows to be there, while it looks again', async () => {
  let look = async () => true;
  const props = { onClose, work: { id: '7', title: 'A Title' }, theme: {}, libraryDAO: { isInLibrary: () => look() } };
  let dialog;
  await act(async () => { dialog = create(<QuickActionsModal {...props} isOpen={false} />); });
  look = () => new Promise(() => {});
  await act(async () => dialog.update(<QuickActionsModal {...props} isOpen />));
  expect(dialog.root.findAllByProps({ children: 'component_quick_actions_button_library_remove' }).length).toBeGreaterThan(0);
  act(() => dialog.unmount());
});

describe('"Add" that is tapped before the categories are loaded', () => {
  const isIn = async () => true;
  const isNotIn = async () => false;
  let dialog;
  let dao;
  let load;

  const show = isOpen => (
    <QuickActionsModal
      isOpen={isOpen}
      onClose={onClose}
      work={{ id: '7', title: 'A Title' }}
      theme={{}}
      libraryDAO={dao}
      workDAO={{ get: async () => ({ id: '7' }) }}
    />
  );
  // Twice, as nothing happens at first.
  const tapEarly = async (names, isInLibrary) => {
    const reads = [];
    AsyncStorage.getItem = () => new Promise(resolve => { reads.push(() => resolve(JSON.stringify(names))); });
    load = () => act(async () => reads.forEach(read => read()));
    dao = { isInLibrary, add: jest.fn(async () => {}), remove: jest.fn() };
    act(() => { dialog = create(show(true)); });
    const button = dialog.root
      .findAllByType('TouchableOpacity')
      .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_add' }).length);
    jest.clearAllMocks();
    await act(async () => {
      button.props.onPress();
      button.props.onPress();
    });
    expect(dao.add).not.toHaveBeenCalled();
  };
  const chooser = () => dialog.root.findByType('CategorySelectionModal').props;
  afterEach(() => act(() => dialog.unmount()));

  test('is done as soon as they are', async () => {
    await tapEarly(['Default'], isNotIn);
    await load();
    expect(dao.add.mock.calls).toEqual([['7', 'Default']]);
    expect(Toast.show.mock.calls).toEqual([[expect.objectContaining({ type: 'success' })]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('asks for the category if there are several', async () => {
    await tapEarly(['Default', 'Winter'], isNotIn);
    expect(chooser().visible).toBe(false);
    await load();
    expect(chooser()).toMatchObject({ visible: true, categories: ['Default', 'Winter'] });
    await act(async () => chooser().onSelect('Winter'));
    expect(dao.add.mock.calls).toEqual([['7', 'Winter']]);
  });

  test('leaves a work alone that turns out to be in the library', async () => {
    await tapEarly(['Default'], isIn);
    await load();
    expect(dao.add).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  // One that is there would get another date, and "added" would not be true.
  test.each([
    ['is there', async () => true, 0],
    ['is not there', async () => false, 1],
    ['cannot be looked for', async () => { throw new Error('database is locked (code 5)'); }, 1],
  ])('waits for the answer of the library, too: the work %s', async (_name, look, times) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    let answer;
    await tapEarly(['Default'], () => new Promise((resolve, reject) => { answer = () => look().then(resolve, reject); }));
    await load();
    expect(dao.add).not.toHaveBeenCalled();
    await act(async () => answer());
    expect(dao.add).toHaveBeenCalledTimes(times);
    expect(onClose).toHaveBeenCalledTimes(times);
    expect(Alert.alert).not.toHaveBeenCalled();
    console.error.mockRestore();
  });

  test.each([[false], [true]])('counts no more once the dialog is closed (it is open again by then: %s)', async isOpenAgain => {
    await tapEarly(['Default', 'Winter'], isNotIn);
    await act(async () => dialog.update(show(false)));
    if (isOpenAgain) await act(async () => dialog.update(show(true)));
    await load();
    expect(chooser().visible).toBe(false);
  });
});
