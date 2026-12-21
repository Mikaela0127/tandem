// Credit an engine's terms require where its translations are shown (translation design
// 4.4 and 13.3). The on-device provider uses Google ML Kit on Android, whose terms apply
// the Cloud Translation attribution rules: "Translated by Google" (or Google's logo)
// close to the translated text. On iOS the same provider uses Apple's Translation
// framework, which needs no credit, and the account providers need none either.
//
// The credit follows the translations on screen, not the provider active now: cached
// translations stay in use after the reader switches provider (design 9), so ML Kit's
// output read later under another provider keeps the credit, and another provider's
// output read later under ML Kit does not get it. Screens that show stored translations
// decide by the provider id stored with each one (providerNeedsGoogleAttribution); the
// setup screen's test sample, made by the preset being tested, by its adapter kind
// (needsGoogleAttribution). Either way the `translation_attribution_google` string is
// shown once per chapter or tag list, never per paragraph.

import { PRESETS } from './providers/presets';
import type { AdapterKind } from './providers/types';

export function needsGoogleAttribution(kind: AdapterKind | null | undefined, os: string): boolean {
  return os === 'android' && kind === 'on-device';
}

// By the provider id a translation was stored or made with (a cache row's provider_id,
// TranslationRuntime.providerId): the preset id, or `custom:<config id>` for a custom
// endpoint (cache.providerIdFor), which is never on-device.
export function providerNeedsGoogleAttribution(providerId: string | null | undefined, os: string): boolean {
  if (typeof providerId !== 'string' || !providerId) return false;
  return needsGoogleAttribution(PRESETS.find(p => p.id === providerId)?.kind, os);
}
