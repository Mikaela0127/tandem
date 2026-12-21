// Credit some engines' terms ask for (design 4.4, 13.3): Google ML Kit, the on-device
// provider on Android, and nothing else.
import { needsGoogleAttribution, providerNeedsGoogleAttribution } from '../../main/translation/attribution';
import { PRESETS } from '../../main/translation/providers/presets';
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

describe('providerNeedsGoogleAttribution (by the provider id stored with a translation)', () => {
  test('the on-device preset on Android only', () => {
    expect(providerNeedsGoogleAttribution('on-device', 'android')).toBe(true);
    expect(providerNeedsGoogleAttribution('on-device', 'ios')).toBe(false);
  });

  test('every other shipped preset, custom endpoints and unknown ids: no credit', () => {
    for (const preset of PRESETS) {
      if (preset.kind === 'on-device') continue;
      expect(providerNeedsGoogleAttribution(preset.id, 'android')).toBe(false);
    }
    expect(providerNeedsGoogleAttribution('custom:on-device', 'android')).toBe(false);
    expect(providerNeedsGoogleAttribution('no-such-preset', 'android')).toBe(false);
    expect(providerNeedsGoogleAttribution('', 'android')).toBe(false);
    expect(providerNeedsGoogleAttribution(null, 'android')).toBe(false);
    expect(providerNeedsGoogleAttribution(undefined, 'android')).toBe(false);
  });
});
