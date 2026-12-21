import { nameCandidates } from '../../main/translation/glossary/candidates';

describe('nameCandidates', () => {
  it('finds capitalised runs, most frequent first, without sentence-start words', () => {
    const text =
      'The rain fell on Hogwarts. Harry Potter looked at Ron. "Ron," Harry said, "we should go." ' +
      'Then Professor McGonagall arrived from Gryffindor Tower. She frowned at Harry.';
    expect(nameCandidates(text)).toEqual([
      'Ron', 'Harry', 'Hogwarts', 'Harry Potter', 'Professor McGonagall', 'Gryffindor Tower',
    ]);
  });

  it('drops possessives, known names, shouting and the limit', () => {
    expect(nameCandidates("Draco's wand. DRACO! Draco.", ['draco'])).toEqual([]);
    expect(nameCandidates("Draco's wand.")).toEqual(['Draco']);
    // Five capitalised words in a row are a heading, not a name.
    expect(nameCandidates('Ann Bob Cat Dan Eve. Fay. Gus. Hal. Ian. Jo.', [], 3)).toEqual(['Fay', 'Gus', 'Hal']);
  });

  it('handles accented names', () => {
    expect(nameCandidates('They met Zoë and Ángel.')).toEqual(['Zoë', 'Ángel']);
  });

  it('keeps multi-word names together in decomposed (NFD) text', () => {
    const nfc = 'They met Zoé Martin today. Then Zoé Martin left with René Dubois.';
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);
    expect(nameCandidates(nfc)).toEqual(['Zoé Martin', 'René Dubois']);
    expect(nameCandidates(nfd)).toEqual(['Zoé Martin', 'René Dubois']);
  });
});
