import { useContext } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppContext } from '../app';
import { STORAGE_KEYS } from './constants';
import { forLog } from '../web/hideFromLog';

/** The settings of the menu, and of the sidebar of a tablet: each is saved as it changes, or stays and tells `false`. */
export function useDisplaySettings() {
  const {
    settingsDAO,
    theme,
    setTheme,
    viewMode,
    setViewMode,
    isIncognitoMode,
    setIsIncognitoMode,
  } = useContext(AppContext);

  const save = async (name, value, storageKey, show) => {
    try {
      if (settingsDAO) {
        await settingsDAO.updateSettings({ [name]: value });
      } else {
        console.warn(`SettingsDAO not initialized, cannot save ${name}.`);
        await AsyncStorage.setItem(storageKey, typeof value === 'string' ? value : JSON.stringify(value));
      }
      show(value);
      return true;
    } catch (error) {
      console.error(`Error saving ${name}:`, forLog(error));
      return false;
    }
  };

  return {
    theme,
    setTheme: value => save('theme', value, STORAGE_KEYS.THEME, setTheme),
    viewMode,
    setViewMode: value => save('viewMode', value, STORAGE_KEYS.VIEW_MODE, setViewMode),
    isIncognitoMode,
    setIsIncognitoMode: value => save('isIncognitoMode', value, STORAGE_KEYS.INCOGNITO_MODE, setIsIncognitoMode),
  };
}
