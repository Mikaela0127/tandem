// Allowance lines shared by the whole-work dialog and the usage screen (design 10).
import { allowanceLines } from '../../main/screens/translation/allowanceText';

const t = (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
const day = { unit: 'neurons', limit: 10000, period: 'day', since: 0, resets: 'daily-utc', used: 1234 };

test('limit and used lines, in the unit and period of the allowance', () => {
  const lines = allowanceLines(t, day);
  expect(lines.limit).toBe('allowance_limit_day {"limit":"10k","unit":"allowance_unit_neurons"}');
  expect(lines.used).toBe('allowance_used_day {"used":"1.2k","unit":"allowance_unit_neurons","share":"12"}');
  expect(lines.need).toBeNull();
  expect(lines.over).toBe(false);
});

test('what an estimate needs, and whether it is more than is left', () => {
  expect(allowanceLines(t, day, 8000)).toMatchObject({
    need: 'allowance_need {"need":"8k","unit":"allowance_unit_neurons","share":"80"}',
    over: false,
  });
  expect(allowanceLines(t, day, 8767).over).toBe(true);
  expect(allowanceLines(t, { ...day, period: 'month', unit: 'characters' }, 0)).toMatchObject({ need: null, over: false });
});
