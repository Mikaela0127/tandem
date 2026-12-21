// "On this phone" adapter (translation design 4.4): Apple's Translation framework on
// iOS 18+, Google ML Kit on Android, through the OnDeviceTranslation native module.
// No account, no key, no network request from here: `fetch` and `getKey` are never
// called, and no source or translated text goes into an error or a log.
//
// The engines take and return plain text, so segments go out as plain text (markers
// stripped, entities decoded) and replies come back into the segment format. Each line
// of a segment is sent as its own text and the lines are joined again with '\n': ML Kit
// turns a line break inside a text into a space (seen on the Android emulator,
// 2026-12-20), which would merge verse and message lines. ML Kit only writes
// Simplified Chinese; zh-Hant is converted with OpenCC.

import { validateTranslation } from '../batch';
import { toTraditional } from '../opencc';
import { testBatchRequest } from '../prompt';
import { plainTextToSegment, segmentPlainText } from './mtText';
import {
  AdapterDeps,
  BatchRequest,
  BatchResult,
  ErrorKind,
  OnDeviceInfo,
  OnDeviceNative,
  OnDeviceStatus,
  Preset,
  ProviderConfig,
  Segment,
  TargetLang,
  TestResult,
  TranslationAdapter,
  TranslationError,
} from './types';

// Native reject codes -> TranslationError (contract table). The native message is not
// passed on: fixed phrases keep any text the platform might echo out of errors.
const NATIVE_ERRORS: Record<string, { kind: ErrorKind; code?: string; message: string }> = {
  E_UNSUPPORTED: {
    kind: 'bad_request',
    code: 'on_device_unsupported',
    message: 'On-device translation is not available on this device',
  },
  E_NOT_INSTALLED: {
    kind: 'not_found',
    code: 'on_device_not_installed',
    message: 'The language is not downloaded on this device yet',
  },
  E_WIFI_REQUIRED: {
    kind: 'network',
    code: 'on_device_wifi_required',
    message: 'The language download needs Wi-Fi',
  },
  E_DOWNLOAD_FAILED: {
    kind: 'network',
    code: 'on_device_download_failed',
    message: 'The language download failed',
  },
  // iOS: the reader accepted the download, but it was still running when prepare stopped
  // waiting. Poll getStatus until 'installed'.
  E_DOWNLOAD_PENDING: {
    kind: 'network',
    code: 'on_device_download_pending',
    message: 'The language is still downloading',
  },
  E_DOWNLOAD_DECLINED: {
    kind: 'aborted',
    code: 'on_device_download_declined',
    message: 'The language download was declined',
  },
  E_CANCELLED: { kind: 'aborted', message: 'Cancelled' },
  E_NO_WINDOW: {
    kind: 'overloaded',
    code: 'on_device_no_window',
    message: 'The app must be open on screen to use on-device translation',
  },
  E_BAD_ARGS: {
    kind: 'bad_request',
    code: 'on_device_bad_args',
    message: 'Invalid on-device translation request',
  },
  E_INTERNAL: {
    kind: 'overloaded',
    code: 'on_device_internal',
    message: 'On-device translation failed',
  },
};

// Every error built from NATIVE_ERRORS. The setup screen gives on-device advice only for
// these: a remote provider can send any error code, but cannot add to this set.
const ON_DEVICE_ERRORS = new WeakSet<TranslationError>();

export function isOnDeviceError(e: unknown): boolean {
  return e instanceof TranslationError && ON_DEVICE_ERRORS.has(e);
}

function nativeError(code: string): TranslationError {
  // Own keys only: a reject code such as 'toString' must not find Object.prototype.
  const e = Object.prototype.hasOwnProperty.call(NATIVE_ERRORS, code) ? NATIVE_ERRORS[code] : NATIVE_ERRORS.E_INTERNAL;
  const error = new TranslationError(e.kind, { code: e.code, providerMessage: e.message });
  ON_DEVICE_ERRORS.add(error);
  return error;
}

// Any rejection from the native module as a TranslationError; unknown codes and
// thrown JS errors are internal failures.
export function onDeviceError(e: unknown): TranslationError {
  if (e instanceof TranslationError) return e;
  const code = e && typeof e === 'object' ? (e as { code?: unknown }).code : undefined;
  return nativeError(typeof code === 'string' ? code : 'E_INTERNAL');
}

function present(native: OnDeviceNative | null | undefined): OnDeviceNative {
  if (!native) throw nativeError('E_UNSUPPORTED');
  return native;
}

// Calls a native method, turning a synchronous throw (a method missing from an older
// build, say) into a rejection, and every rejection into a TranslationError.
async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw onDeviceError(e);
  }
}

function aborted(): TranslationError {
  return new TranslationError('aborted');
}

// Settles with `p`, or rejects 'aborted' as soon as `signal` aborts (after running
// `onAbort`). A later settlement of `p` is absorbed, so it never surfaces as an
// unhandled rejection.
function untilAborted<T>(p: Promise<T>, signal: AbortSignal, onAbort?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      onAbort?.();
      reject(aborted());
    };
    if (signal.aborted) {
      p.catch(() => {});
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    p.then(
      v => {
        signal.removeEventListener('abort', abort);
        resolve(v);
      },
      e => {
        signal.removeEventListener('abort', abort);
        reject(e);
      },
    );
  });
}

// ---------------------------------------------------------------------------
// Helpers for the setup screen

const ENGINES = new Set(['apple', 'mlkit', 'none']);
const STATUSES = new Set(['installed', 'downloadable', 'unsupported']);

export async function onDeviceInfo(native: OnDeviceNative | null | undefined): Promise<OnDeviceInfo> {
  const n = present(native);
  const info: unknown = await call(() => n.getInfo());
  const engine = info && typeof info === 'object' ? (info as { engine?: unknown }).engine : undefined;
  if (typeof engine !== 'string' || !ENGINES.has(engine)) throw nativeError('E_INTERNAL');
  return {
    engine: engine as OnDeviceInfo['engine'],
    highFidelity: (info as { highFidelity?: unknown }).highFidelity === true,
  };
}

export async function onDeviceStatus(
  native: OnDeviceNative | null | undefined,
  target: TargetLang,
  model: string,
): Promise<OnDeviceStatus> {
  const n = present(native);
  const status: unknown = await call(() => n.getStatus(target, model));
  if (typeof status !== 'string' || !STATUSES.has(status)) throw nativeError('E_INTERNAL');
  return status as OnDeviceStatus;
}

// Downloads the language if needed; the only call that may show system UI.
export async function prepareOnDevice(
  native: OnDeviceNative | null | undefined,
  target: TargetLang,
  model: string,
  options: { allowCellular: boolean },
): Promise<void> {
  const n = present(native);
  await call(() => n.prepare(target, model, { allowCellular: options.allowCellular === true }));
}

export async function deleteOnDeviceModel(
  native: OnDeviceNative | null | undefined,
  target: TargetLang,
): Promise<void> {
  const n = present(native);
  await call(() => n.deleteModel(target));
}

// ---------------------------------------------------------------------------
// Adapter

// A line worth sending to the engine has at least one letter or digit, in any script.
const HAS_WORDS = /[\p{L}\p{N}]/u;

// Opaque ids for cancel(); unique for the app's lifetime.
let requestCounter = 0;

export function createOnDeviceAdapter(
  preset: Preset,
  config: ProviderConfig,
  deps: AdapterDeps,
): TranslationAdapter {
  const model = config.model || preset.models[0]?.id || 'default';

  // The engine does not change while the app runs; a failed read is retried next time.
  let info: Promise<OnDeviceInfo> | null = null;
  function engineInfo(native: OnDeviceNative): Promise<OnDeviceInfo> {
    if (!info) {
      const pending = onDeviceInfo(native);
      info = pending;
      pending.catch(() => {
        if (info === pending) info = null;
      });
    }
    return info;
  }

  async function translateBatch(req: BatchRequest): Promise<BatchResult> {
    if (!req.segments.length) return { translations: new Map(), finish: 'complete', model };
    if (req.signal.aborted) throw aborted();
    const native = present(deps.onDevice);

    const { engine } = await untilAborted(engineInfo(native), req.signal);
    if (engine === 'none') throw nativeError('E_UNSUPPORTED');
    // ML Kit has one Chinese, written Simplified.
    const nativeTarget: TargetLang = engine === 'mlkit' ? 'zh-Hans' : req.target;
    const convert = nativeTarget !== req.target && req.target === 'zh-Hant';

    // Per sent segment, for each of its lines either its position in `texts` or the text
    // to put back as it is: '' for a blank line, the line itself for one with no letters
    // or digits (a scene break such as '* * *', a spacer character). Those are not sent:
    // an engine may return nothing for them, which would leave the segment missing.
    const sent: { segment: Segment; lines: (number | string)[] }[] = [];
    const texts: string[] = [];
    // A segment with no letters or digits at all (a scene break, a row of symbols) is
    // copied as is, as the prompt asks of the AI providers (section 7 rule 7). A blank
    // one stays missing.
    const copied = new Map<number, string>();
    for (const segment of req.segments) {
      const plain = segmentPlainText(segment.text);
      if (!HAS_WORDS.test(plain)) {
        if (plain.trim()) copied.set(segment.index, segment.text);
        continue;
      }
      const lines = plain.split('\n').map(line => {
        const trimmed = line.trim();
        if (!HAS_WORDS.test(trimmed)) return trimmed;
        texts.push(trimmed);
        return texts.length - 1;
      });
      sent.push({ segment, lines });
    }
    if (!texts.length) return { translations: copied, finish: 'complete', model };
    if (req.signal.aborted) throw aborted();

    const requestId = String(++requestCounter);
    const reply: unknown = await untilAborted(
      call(() => native.translate(requestId, texts, nativeTarget, model)).catch(e => {
        // 'aborted' tells the scheduler the reader left, so it drops the batch. A
        // cancellation the engine made on its own (iOS tearing down the hidden host, the
        // module shutting down) is a failure to retry instead.
        if (e instanceof TranslationError && e.kind === 'aborted' && !e.code && !req.signal.aborted) {
          throw nativeError('E_INTERNAL');
        }
        throw e;
      }),
      req.signal,
      () => {
        call(() => native.cancel(requestId)).catch(() => {});
      },
    );
    if (!Array.isArray(reply) || reply.length !== texts.length) {
      throw new TranslationError('bad_output', {
        providerMessage: `Expected ${texts.length} translations, got ${Array.isArray(reply) ? reply.length : 'none'}`,
      });
    }

    const translations = new Map<number, string>(copied);
    for (const { segment, lines } of sent) {
      const out: string[] = [];
      // A line that failed on its own, or came back empty, leaves the whole segment
      // missing: the caller retries it. Validation of the joined text alone would not
      // notice one missing line in a long paragraph.
      if (!lines.every(i => typeof i === 'string' || (typeof reply[i] === 'string' && (reply[i] as string).trim() !== ''))) {
        continue;
      }
      for (const i of lines) out.push(typeof i === 'string' ? i : (reply[i] as string).replace(/[\r\n]+/g, ' ').trim());
      let text = plainTextToSegment(out.join('\n'));
      if (convert) text = toTraditional(text);
      if (validateTranslation(segment.text, text, req.target, req.purpose)) translations.set(segment.index, text);
    }
    return { translations, finish: 'complete', model };
  }

  async function test(target: TargetLang, signal: AbortSignal): Promise<TestResult> {
    const now = deps.now ?? Date.now;
    const started = now();
    const result = await translateBatch(testBatchRequest(target, signal));
    const sample = result.translations.get(0);
    if (sample === undefined) {
      throw new TranslationError('bad_output', { providerMessage: 'The test sample came back without a usable translation' });
    }
    return { sample, ms: now() - started };
  }

  return { kind: 'on-device', model, translateBatch, test };
}
