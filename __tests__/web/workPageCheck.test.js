import { workPageProblem } from '../../main/web/worksScreen/workPageCheck';

describe('workPageProblem', () => {
  it('accepts a work page', () => {
    expect(workPageProblem({ title: 'A Work', chapterStat: '3/10' })).toBeNull();
    expect(workPageProblem({ title: 'A Work', chapterStat: '3/10', chaptersFound: 3 })).toBeNull();
    expect(workPageProblem({ title: 'A Work', chapterStat: '12/?', chaptersFound: 12 })).toBeNull();
  });

  it('accepts a one-shot with no chapter list', () => {
    expect(workPageProblem({ title: 'A Work', chapterStat: '1/1', chaptersFound: 0 })).toBeNull();
    expect(workPageProblem({ title: 'A Work', chapterStat: '1/?', chaptersFound: 0 })).toBeNull();
  });

  // An error page, a login page or a Cloudflare page that arrived as a normal reply.
  it('refuses a page with neither a title nor chapter statistics', () => {
    expect(workPageProblem({ title: null, chapterStat: null })).toBe('not a work page');
    expect(workPageProblem({ title: '', chapterStat: undefined, chaptersFound: 0 })).toBe('not a work page');
    expect(workPageProblem({ title: null, chapterStat: 'Retry later' })).toBe('not a work page');
  });

  it('accepts a page when only one of the two could be read', () => {
    expect(workPageProblem({ title: 'A Work', chapterStat: null, chaptersFound: 0 })).toBeNull();
    expect(workPageProblem({ title: null, chapterStat: '1/1', chaptersFound: 0 })).toBeNull();
  });

  // The chapter index failed to load: not a one-shot.
  it('refuses an empty chapter list when several chapters are posted', () => {
    expect(workPageProblem({ title: 'A Work', chapterStat: '5/10', chaptersFound: 0 })).toBe('chapter list missing');
    expect(workPageProblem({ title: 'A Work', chapterStat: '2/?', chaptersFound: 0 })).toBe('chapter list missing');
    expect(workPageProblem({ title: 'A Work', chapterStat: '1,000/?', chaptersFound: 0 })).toBe('chapter list missing');
  });

  it('does not judge the chapter list before it has been fetched', () => {
    expect(workPageProblem({ title: 'A Work', chapterStat: '5/10' })).toBeNull();
  });
});
