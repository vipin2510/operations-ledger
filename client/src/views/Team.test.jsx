// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { roleSummary, sortRoleKeys } from './Team.jsx';

const PERMS = { admin: { users: true, pipelines: true, financials: true, projects: { view: 'all', create: true }, meetings: 'edit', people: 'edit' },
  manager: { users: false, pipelines: false, financials: true, projects: { view: 'all', create: true }, meetings: 'edit', people: 'edit' },
  dev: { users: false, pipelines: false, financials: false, projects: { view: 'own', create: false }, meetings: 'view', people: 'view' } };
describe('team & roles accordion helpers', () => {
  it('orders roles Admin, CEO, Manager, Developer, Intern, then custom ones', () => {
    expect(sortRoleKeys(['intern', 'zeta', 'manager', 'admin', 'developer', 'ceo', 'alpha'])).toEqual(['admin', 'ceo', 'manager', 'developer', 'intern', 'alpha', 'zeta']);
  });
  it('Admin and Manager read differently; a developer is limited to their own projects', () => {
    const a = roleSummary({ perms: PERMS.admin }), m = roleSummary({ perms: PERMS.manager }), d = roleSummary({ perms: PERMS.dev });
    expect(a).toContain('Manages team & roles'); expect(a).toContain('Edits pipelines');
    expect(m).not.toContain('Manages team & roles'); expect(m).not.toContain('Edits pipelines'); expect(m).toContain('All projects');
    expect(d).toContain('Only own projects'); expect(d).toContain('No money access'); expect(d).not.toContain('Creates projects');
  });
});
