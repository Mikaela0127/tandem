export const co3Version = "V0.1.3"

// Tandem's own repository, for example "https://github.com/<owner>/<repo>" (issue and
// release links are made from it, GitHub style). Empty until the repository exists;
// every link that needs it is hidden while it is empty.
export const projectUrl = 'https://github.com/Mikaela0127/tandem';

// A page of the project's repository ('' for the repository itself, '/issues',
// '/releases'), or '' while there is no project URL.
export function projectLink(page = '') {
  const base = projectUrl.replace(/\/+$/, '');
  return base ? `${base}${page}` : '';
}

// CO3, the project Tandem is a fork of, credited on the About screen.
export const upstreamUrl = 'https://github.com/tbvns/CO3';
export const licenceUrl = 'https://www.gnu.org/licenses/gpl-3.0.html';
