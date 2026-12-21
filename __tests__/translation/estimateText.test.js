import { estimateLines } from '../../main/screens/translation/estimateText';

const t = (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
const priced = extra => ({
  kind: 'priced',
  unit: 'characters',
  characters: 28000,
  cost: 0.28,
  low: 0.2,
  high: 0.36,
  currency: 'USD',
  read: '2026-12-20',
  rough: false,
  mayBeLowerWithCaching: false,
  freeTier: false,
  ...extra,
});

describe('estimateLines', () => {
  test('a free-plan preset says that its free plan may cover the cost', () => {
    const lines = estimateLines({ estimate: priced({ freeTier: true }), model: 'default', providerName: 'Microsoft' }, t);
    expect(lines.notes).toEqual(['whole_work_free_tier']);
  });

  test('a paid preset has no free-plan note', () => {
    const lines = estimateLines({ estimate: priced({ rough: true }), model: 'm', providerName: 'P' }, t);
    expect(lines.notes).toEqual(['translation_estimate_rough']);
  });
});
