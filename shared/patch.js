// Change patches: the client sends only what changed, so two people editing different items never
// overwrite each other, and the server can check each change against the sender's role.
//   { replace: { pipelines?, targets? }, upsert: { projects?, tasks?, meetings?, people?, approvals? }, remove: { <list>: [id…] } }

export const LISTS = ['projects', 'tasks', 'meetings', 'people', 'approvals'];
export const SINGLES = ['pipelines', 'targets'];

const j = x => JSON.stringify(x);

export function makePatch(base, cur) {
  const patch = { replace: {}, upsert: {}, remove: {} };
  for (const k of SINGLES) if (j(base && base[k]) !== j(cur && cur[k])) patch.replace[k] = cur ? cur[k] : undefined;
  for (const k of LISTS) {
    const before = new Map(((base && base[k]) || []).map(x => [x.id, j(x)]));
    const now = (cur && cur[k]) || [];
    const up = now.filter(x => before.get(x.id) !== j(x));
    const seen = new Set(now.map(x => x.id));
    const rm = [...before.keys()].filter(id => !seen.has(id));
    if (up.length) patch.upsert[k] = up;
    if (rm.length) patch.remove[k] = rm;
  }
  return patch;
}

export const isEmptyPatch = p => !p || (!Object.keys(p.replace || {}).length && !Object.keys(p.upsert || {}).length && !Object.keys(p.remove || {}).length);
