import { button, cluster, disclosure, dl, note, section, stack } from '../../components/index.js';
import { count } from '../../core/format.js';
import { shortHash } from './parts.js';

/** The files a person can take along of a finished change, the ones to work with first. */
export const candidateDownloads = Object.freeze([
  { format: 'bundle', label: 'Git bundle' }, { format: 'patch', label: 'Binary patch' }, { format: 'manifest', label: 'Manifest' },
  { format: 'attestation', label: 'Signed provenance', seldom: true }, { format: 'trace', label: 'Agent Trace', seldom: true },
]);

const download = ({ format, label }) => button({ label, icon: 'download', size: 'sm', action: 'candidate-download', data: { format } });

/** The change as a person takes it to their own repository. '' while there is none. */
export function candidatePart({ session }, { level = 2 } = {}) {
  const { candidate, review } = session;
  if (!candidate) return '';
  const part = options => section({ id: 'session-candidate', title: 'Repository handoff', level, ...options });
  if (candidate.status !== 'ready') return part({ body: note({ text: candidate.message || 'A complete repository export is unavailable for this session. Review the retained evidence and workspace before taking over.' }) });
  const offered = candidateDownloads.filter(({ format }) => candidate.formats?.includes(format));
  const [often, seldom] = [offered.filter(each => !each.seldom), offered.filter(each => each.seldom)];
  return part({
    description: review ? `${review.decision === 'accepted' ? 'Accepted' : 'Rejected'} by ${review.byName}. No changes have been pushed or merged.` : 'Human review and your repository’s checks are still required. No changes have been pushed or merged.',
    body: stack([
      dl([['Commit', candidate.headSha ? shortHash(candidate.headSha) : null], ['Changed files', candidate.fileCount === undefined ? null : `<span class="num">${count(candidate.fileCount)}</span>`]].filter(([, value]) => value), { rows: true }),
      cluster(often.map(download)), seldom.length ? disclosure({ id: 'session-provenance', plain: true, summary: 'Provenance and trace', body: cluster(seldom.map(download)) }) : '',
    ]),
  });
}
