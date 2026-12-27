// The menu bar of the Mac app. Its entries are keys as useKeyCommands takes them: one can be
// chosen while a part of the app takes that key with a title, and does the same.
// ios/CO3/MacApp.swift puts them among the system's own entries.
import { useEffect } from 'react';
import { NativeModules } from 'react-native';
import { PLACES } from '../components/app/places';
import { idOf } from './keyCommands';
import { IS_MAC } from './tablet';

/** The entries in the language of `t`, each menu in groups with a line between them. */
export const macMenus = t => {
  const entry = (title, input, more) => {
    const key = { input, command: true, control: false, shift: false, ...more };
    return { ...key, id: idOf(key), title };
  };
  return [
    { place: 'settings', groups: [[entry(`${t('screen_preferences_title')}…`, ',')]] },
    { place: 'search', groups: [[entry(t('keys_search'), 'f')]] },
    { place: 'sidebar', groups: [[entry(t('sidebar_hide'), 's', { control: true })]] },
    {
      place: 'go',
      title: t('menu_go'),
      groups: [
        PLACES.map((place, index) => entry(t(place.label), String(index + 1))),
        [entry(t('general_back'), '[')],
      ],
    },
    {
      place: 'chapter',
      title: t('menu_chapter'),
      groups: [
        [entry(t('screen_work_next_chapter'), 'right'), entry(t('reader_previous_chapter'), 'left')],
        [
          entry(t('translation_reader_turn_on'), 't'),
          entry(t('translation_reader_menu_open'), 't', { shift: true }),
        ],
      ],
    },
  ];
};

/** Fills the menu bar, again whenever the language changes. */
export const useMacMenu = (t, language) => {
  useEffect(() => {
    if (IS_MAC) NativeModules.TabletInput?.setMenus(macMenus(t), language);
  }, [t, language]);
};
