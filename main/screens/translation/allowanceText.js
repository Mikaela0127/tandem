// Free allowance lines (translation design 4.4, 10), shared by the whole-work dialog
// and the usage screen: what an estimate would use and what this phone's calls used
// in the current period. Other apps on the same account are not counted, so the used
// share is "at least".

import { usageTotals } from '../../translation/cache';
import { allowanceUsed, allowanceWindow, formatShare } from '../../translation/allowance';
import { formatCount } from '../../translation/estimate';

// The allowance of a preset in its current period, with what was used in it; null for
// a preset without one.
export async function readAllowance(db, preset, now = new Date()) {
  const win = allowanceWindow(preset?.free, now);
  if (!win) return null;
  const totals = await usageTotals(db, { since: win.since, providerId: preset.id });
  return { ...win, used: allowanceUsed(win.unit, totals, preset) };
}

// { limit, need, used, over }: lines for an allowance and, when given, what an
// estimate would use of it (in the allowance's unit).
export function allowanceLines(t, allowance, need = null) {
  const unit = t(`allowance_unit_${allowance.unit}`);
  const limit = formatCount(allowance.limit);
  const out = {
    limit: t(`allowance_limit_${allowance.period}`, { limit, unit }),
    used: t(`allowance_used_${allowance.period}`, {
      used: formatCount(allowance.used),
      unit,
      share: formatShare(allowance.used, allowance.limit),
    }),
    need: null,
    over: false,
  };
  if (need != null && need > 0) {
    out.need = t('allowance_need', { need: formatCount(need), unit, share: formatShare(need, allowance.limit) });
    out.over = allowance.used + need > allowance.limit;
  }
  return out;
}
