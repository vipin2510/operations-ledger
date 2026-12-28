// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildChart, OrgChart } from './OrgChart.jsx';

const roles = {
  admin: { label: 'Admin' }, ceo: { label: 'CEO' }, manager: { label: 'Manager' }, developer: { label: 'Developer' }, intern: { label: 'Intern' },
  ca_office: { label: 'CA Office', rank: 3, chain: 'ca' }, tender_office: { label: 'Tender Office', rank: 3, chain: 'tender' },
};
const chains = { ca: { label: 'CA office' }, tender: { label: 'Tender office' } };
const U = (name, role, chain = '') => ({ email: name + '@x.com', name, role, chain, active: true });
const users = [U('Boss', 'admin'), U('Sahil', 'ceo'), U('Mina', 'manager'), U('Dev', 'developer'), U('Kid', 'intern'), U('Ravi', 'ca_office', 'ca'), U('Tej', 'ca_office', 'ca'), U('Tina', 'tender_office', 'tender')];

describe('org chart', () => {
  const c = buildChart(users, roles, chains);
  it('puts Admin and CEO on top, then one column per chain', () => {
    expect(c.top.map(n => n.label)).toEqual(['Admin', 'CEO']);
    expect(c.columns.map(x => x.label)).toEqual(['Main chain', 'CA office', 'Tender office']);
  });
  it('stacks each chain from the highest level down, with the people of each level', () => {
    expect(c.columns[0].levels.map(n => n.label + ':' + n.people.length)).toEqual(['Manager:1', 'Developer:1', 'Intern:1']);
    expect(c.columns[1].levels.map(n => n.label + ':' + n.people.map(p => p.name).join('+'))).toEqual(['CA Office:Ravi+Tej']);
    expect(c.columns[2].levels.map(n => n.label)).toEqual(['Tender Office']);
  });
  it('shows a role in its home chain even when nobody has it yet, and a person in the chain they belong to', () => {
    const none = buildChart([U('Boss', 'admin')], roles, chains);
    expect(none.columns[1].levels.map(n => n.label + ':' + n.people.length)).toEqual(['CA Office:0']);
    const odd = buildChart([U('Dev2', 'developer', 'ca')], roles, chains);
    expect(odd.columns[1].levels.some(n => n.label === 'Developer' && n.people.length === 1)).toBe(true);
  });
  it('renders the chart', () => {
    const html = renderToStaticMarkup(<OrgChart users={users} roles={roles} chains={chains} admin onEdit={() => {}} />);
    expect(html).toContain('Main chain'); expect(html).toContain('Tender Office'); expect(html).toContain('oc-node');
  });
});
