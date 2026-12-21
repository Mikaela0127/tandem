// Names a paragraph may hold, for "Add a name to the glossary" (translation design
// 11): runs of capitalised words, most frequent first, without the words that are
// capitalised only because they start a sentence.

const STOP = new Set(
  (
    'a an the and but or nor so yet for if then than when while where what who whom whose why how ' +
    'i me my mine you your yours he him his she her hers it its we us our ours they them their theirs ' +
    'this that these those there here no not yes oh ah well now just still only even also maybe perhaps ' +
    'after before because though although once until unless since as at by from in into of off on onto ' +
    'out over to under up with without about above across against along among around behind below ' +
    'beside between beyond during except inside near outside past through toward towards upon within ' +
    'mr mrs ms miss dr sir lady lord okay ok hey hi hello thanks sorry please chapter part ' +
    'monday tuesday wednesday thursday friday saturday sunday january february march april may june ' +
    'july august september october november december'
  ).split(' '),
);

const WORD = /[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'’-]*/g;

function capitalised(w: string): boolean {
  return /^[A-ZÀ-Þ]/.test(w) && w !== w.toUpperCase();
}

export function nameCandidates(text: string, known: Iterable<string> = [], limit = 8): string[] {
  const skip = new Set([...known].map(k => k.trim().toLowerCase()));
  const counts = new Map<string, { n: number; first: number }>();
  const add = (run: string[], at: number) => {
    while (run.length && STOP.has(run[0].toLowerCase())) run.shift();
    while (run.length && STOP.has(run[run.length - 1].toLowerCase())) run.pop();
    if (!run.length || run.length > 4) return;
    const name = run.join(' ').replace(/['’]s$/, '');
    if (name.length < 2 || skip.has(name.toLowerCase())) return;
    const c = counts.get(name);
    if (c) c.n += 1;
    else counts.set(name, { n: 1, first: at });
  };

  // Words are grouped into runs; a run ends at a lower-case word or punctuation. The
  // gaps are read from the same normalised text the match indices refer to.
  const s = String(text ?? '').normalize('NFC');
  let run: string[] = [];
  let runAt = 0;
  let last = 0;
  for (const m of s.matchAll(WORD)) {
    const gap = s.slice(last, m.index);
    if (run.length && /[^\s]/.test(gap)) {
      add(run, runAt);
      run = [];
    }
    last = (m.index ?? 0) + m[0].length;
    if (capitalised(m[0])) {
      if (!run.length) runAt = m.index ?? 0;
      run.push(m[0]);
    } else if (run.length) {
      add(run, runAt);
      run = [];
    }
  }
  if (run.length) add(run, runAt);

  return [...counts.entries()]
    .sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)
    .slice(0, limit)
    .map(([name]) => name);
}
