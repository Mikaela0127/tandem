// Credit some engines' terms ask for (design 4.4, 13.3): Google ML Kit, the on-device
// provider on Android, and nothing else.
import { needsGoogleAttribution } from '../../main/translation/attribution';
import type { AdapterKind } from '../../main/translation/providers/types';

describe('needsGoogleAttribution', () => {
  test('on-device translation on Android (ML Kit)', () => {
    expect(needsGoogleAttribution('on-device', 'android')).toBe(true);
  });

  test('not on iOS (Apple Translation) or the web build', () => {
    expect(needsGoogleAttribution('on-device', 'ios')).toBe(false);
    expect(needsGoogleAttribution('on-device', 'web')).toBe(false);
  });

  test('not for account providers, or with no provider', () => {
    const kinds: AdapterKind[] = ['openai-compatible', 'anthropic', 'deepl', 'google-v2', 'microsoft', 'niutrans'];
    for (const kind of kinds) expect(needsGoogleAttribution(kind, 'android')).toBe(false);
    expect(needsGoogleAttribution(null, 'android')).toBe(false);
    expect(needsGoogleAttribution(undefined, 'android')).toBe(false);
  });
});
