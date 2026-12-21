// Credit an engine's terms require where its translations are shown (translation design
// 4.4 and 13.3). The on-device provider uses Google ML Kit on Android, whose terms apply
// the Cloud Translation attribution rules: "Translated by Google" (or Google's logo)
// close to the translated text. On iOS the same provider uses Apple's Translation
// framework, which needs no credit, and the account providers need none either.
//
// Screens pass the adapter kind of the active provider (TranslationRuntime.adapter.kind)
// and Platform.OS, and show the `translation_attribution_google` string when this says
// so: once per chapter or tag list, never per paragraph.

import type { AdapterKind } from './providers/types';

export function needsGoogleAttribution(kind: AdapterKind | null | undefined, os: string): boolean {
  return os === 'android' && kind === 'on-device';
}
