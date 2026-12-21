// The active provider at run time: one adapter and one scheduler per saved
// configuration, shared by every chapter (translation design 3, 6.4). Rebuilt when the
// active configuration changes; sessions and jobs started before the change keep the
// ones they were given until they end.

import { loadTranslationSettings } from './configStore';
import { appAdapterDeps } from './appDeps';
import { createAdapter, effectiveLimits, findPreset } from './providers/registry';
import { createScheduler, type Scheduler } from './scheduler';
import { providerIdFor } from './cache';
import type { Limits, ProviderConfig, TargetLang, TranslationAdapter } from './providers/types';

export interface TranslationRuntime {
  config: ProviderConfig;
  providerName: string;
  providerId: string; // cache and usage rows
  adapter: TranslationAdapter;
  scheduler: Scheduler;
  limits: Limits;
  target: TargetLang;
}

let current: { signature: string; runtime: TranslationRuntime } | null = null;

// The runtime for the active configuration, or null when none is set up. Throws a
// TranslationError if the configuration cannot be used (unknown preset, bad URL).
export async function activeRuntime(): Promise<TranslationRuntime | null> {
  const settings = await loadTranslationSettings();
  const config = settings.configs.find(c => c.id === settings.activeId);
  if (!config) return null;
  const signature = JSON.stringify(config);
  if (current?.signature !== signature) {
    const preset = findPreset(config.presetId);
    const adapter = createAdapter(config, appAdapterDeps(config));
    const limits = effectiveLimits(preset!, config);
    // The old scheduler is not disposed: an open reader session or a whole-work job may
    // still hold it, and a disposed scheduler refuses everything at once. It goes on
    // serving them, drains when they end, and is collected once nothing refers to it.
    current = {
      signature,
      runtime: {
        config,
        providerName: preset!.name,
        providerId: providerIdFor(config),
        adapter,
        scheduler: createScheduler({ limits }),
        limits,
        target: settings.target,
      },
    };
  }
  return { ...current.runtime, target: settings.target };
}
