// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LedgerProvider } from '../context/LedgerContext.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { ToastProvider } from '../context/ToastContext.jsx';
import { WhatsAppButton } from './WhatsAppButton.jsx';

const wrap = ui => <ToastProvider><AuthProvider><LedgerProvider initialMe={{ name: 'Me', email: 'me@x.com', role: 'admin', perms: {} }}>{ui}</LedgerProvider></AuthProvider></ToastProvider>;
describe('WhatsApp follow-up button', () => {
  it('renders nothing when there is nobody to follow up with (or only yourself)', () => {
    expect(renderToStaticMarkup(wrap(<WhatsAppButton names={[]} message={() => ''} />))).not.toContain('wa-btn');
    expect(renderToStaticMarkup(wrap(<WhatsAppButton names={['me', '']} message={() => ''} />))).not.toContain('wa-btn');
  });
  it('shows a button for one person (named in its tooltip) and a menu button for several', () => {
    const one = renderToStaticMarkup(wrap(<WhatsAppButton names={['Ravi']} message={n => 'Hi ' + n} />));
    expect(one).toContain('wa-btn'); expect(one).toContain('Ravi'); expect(one).not.toContain('aria-haspopup'); expect(one).not.toContain('wa.me');       // no saved number → a button that takes you to People
    expect(renderToStaticMarkup(wrap(<WhatsAppButton names={['Ravi', 'Kiran', 'ravi']} message={() => ''} />))).toContain('aria-haspopup="menu"');
  });
});
