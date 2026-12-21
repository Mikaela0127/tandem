// The active provider at run time: one adapter and one scheduler per saved
// configuration, shared by every chapter (translation design 3, 6.4). Rebuilt when the
// active configuration changes; sessions and jobs started before the change keep the
// ones they were given until they end.

import { loadTranslationSettings, type TranslationSettings } from './configStore';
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

// One runtime per saved configuration, so the reader, tags and search results that use
// the same configuration share one scheduler: one rate limit, one halt.
const runtimes = new Map<string, { signature: string; runtime: TranslationRuntime }>();
// The configuration activeRuntime() last served.
let lastActive: string | null = null;

// A fresh runtime next time for `configId`: called after the reader saves it, since a
// new key or a topped-up account changes nothing the signature sees, and a scheduler
// stopped by the old key would otherwise stay stopped.
export function forgetRuntime(configId: string): void {
  runtimes.delete(configId);
}

// The runtime for the active configuration, or null when none is set up. Throws a
// TranslationError if the configuration cannot be used (unknown preset, bad URL).
export async function activeRuntime(): Promise<TranslationRuntime | null> {
  const settings = await loadTranslationSettings();
  // Choosing a configuration again starts it afresh, as when only one runtime was kept.
  // Not on the first call: search results may already share it.
  if (settings.activeId !== lastActive) {
    if (lastActive !== null && settings.activeId != null) runtimes.delete(settings.activeId);
    lastActive = settings.activeId;
  }
  return runtimeIn(settings, settings.activeId);
}

// The runtime for the saved configuration `configId`, or null when there is none.
export async function runtimeFor(configId: string | null): Promise<TranslationRuntime | null> {
  if (configId == null) return null;
  return runtimeIn(await loadTranslationSettings(), configId);
}

function runtimeIn(settings: TranslationSettings, configId: string | null): TranslationRuntime | null {
  // Deleted configurations: their runtimes go (sessions holding one keep it).
  for (const id of runtimes.keys()) if (!settings.configs.some(c => c.id === id)) runtimes.delete(id);
  if (configId == null) return null;
  const config = settings.configs.find(c => c.id === configId);
  if (!config) return null;
  const signature = JSON.stringify(config);
  let current = runtimes.get(config.id);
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
    runtimes.set(config.id, current);
  }
  return { ...current.runtime, target: settings.target };
}
