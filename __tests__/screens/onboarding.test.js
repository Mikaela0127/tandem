// The default Y/N rule is written in the language chosen on the way, not the first one.
import React from 'react';
import { act, create } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import MainOnboardScreen from '../../main/onboard/MainOnboardScreen';

let mockLanguage = 'zh';
const mockSteps = {};
jest.mock('react-native', () => ({
  View: 'View',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Platform: { select: options => options.ios },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: key => `${mockLanguage}:${key}` }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('../../main/onboard/Screens/Step1Screen', () => props => {
  mockSteps.one = props;
  return null;
});
jest.mock('../../main/onboard/Screens/Step2Screen', () => () => null);
jest.mock('../../main/onboard/Screens/Step3Screen', () => () => null);
jest.mock('../../main/onboard/Screens/Step4Screen', () => props => {
  mockSteps.four = props;
  return null;
});

const finish = async () => {
  const onFinish = jest.fn();
  await act(async () => {
    create(<MainOnboardScreen currentTheme={{}} onFinish={onFinish} />);
  });
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  mockLanguage = 'en';
  await act(async () => mockSteps.one.setScreen(3));
  await act(async () => mockSteps.four.onFinish());
  expect(onFinish).toHaveBeenCalledTimes(1);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLanguage = 'zh';
});

it('saves the rule at the end, in the chosen language', async () => {
  await finish();
  const [key, value] = AsyncStorage.setItem.mock.calls[0];
  expect(key).toBe('WordReplaceRules');
  expect(JSON.parse(value)[0]).toMatchObject({ title: 'en:onboard_yn_rule_title', match: 'y/n' });
});

it('leaves existing rules alone', async () => {
  AsyncStorage.getItem.mockResolvedValueOnce('[]');
  await finish();
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});
