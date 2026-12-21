// Text for a cost estimate, shared by the reader's waiting line and the whole-work
// dialog (translation design 10).

import { formatCount, formatMoneyRange } from '../../translation/estimate';

// The estimate, then its notes. `ask` is the line used when there is no price.
export function estimateLines(info, t, ask = t('translation_estimate_ask')) {
  const e = info?.estimate;
  if (e?.kind === 'unpriced') {
    return { text: ask, notes: [t('translation_estimate_unpriced', { model: info.model })] };
  }
  if (e?.kind !== 'priced') return { text: ask, notes: [] };
  const cost = formatMoneyRange(e.low, e.high, e.currency);
  const text =
    e.unit === 'tokens'
      ? t('translation_estimate_tokens', { amount: formatCount(e.tokens), cost, model: info.model, date: e.read })
      : t('translation_estimate_characters', { amount: formatCount(e.characters), cost, model: info.providerName, date: e.read });
  const notes = [];
  if (e.mayBeLowerWithCaching) notes.push(t('translation_estimate_caching'));
  if (e.rough) notes.push(t('translation_estimate_rough'));
  return { text, notes };
}
