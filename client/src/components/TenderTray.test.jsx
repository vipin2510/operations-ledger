// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TenderJobsCtx } from '../context/TenderJobsContext.jsx';
import { UICtx as UIContext } from '../context/UIContext.jsx';
import { TenderTray } from './TenderTray.jsx';

const render = (jobs, watching = []) => renderToStaticMarkup(
  <UIContext.Provider value={{ openModal() {} }}>
    <TenderJobsCtx.Provider value={{ jobs, take() {}, watching }}><TenderTray /></TenderJobsCtx.Provider>
  </UIContext.Provider>);

describe('tenders read in the background', () => {
  it('shows progress for a running job, an open button for a finished one and the reason for a failed one', () => {
    const h = render([
      { id: 'a', name: 'bid-1.pdf', ctx: 'new:1', status: 'running', step: 'Reading linked documents (2 of 5)…', progress: 60 },
      { id: 'b', name: 'bid-2.pdf', ctx: 'p:9', status: 'done', tender: {} },
      { id: 'c', name: 'bid-3.pdf', ctx: 'new:2', status: 'error', error: 'The AI could not read it' },
    ]);
    expect(h).toContain('Reading linked documents (2 of 5)'); expect(h).toContain('width:60%'); expect(h).toContain('background');
    expect(h).toContain('Open the project'); expect(h).toContain('The AI could not read it');
  });
  it('shows nothing for a job whose window is open, or when there are no jobs', () => {
    expect(render([{ id: 'a', name: 'x', ctx: 'p:1', status: 'running', progress: 5 }], ['p:1'])).toBe('');
    expect(render([])).toBe('');
  });
});
