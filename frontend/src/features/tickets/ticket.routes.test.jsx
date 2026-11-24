import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { AppProviders } from '../../app/AppProviders.jsx';
import { TicketLookupPage } from './TicketLookupPage.jsx';
import { TicketDetailPage } from './TicketDetailPage.jsx';

function renderWithAppProviders(children) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </AppProviders>,
  );
}

describe('D-06 Ticket routes: provider regression', () => {
  it('renders the ticket lookup form without a missing TicketSessionProvider error', () => {
    expect(() => renderWithAppProviders(<TicketLookupPage />)).not.toThrow();
    const html = renderWithAppProviders(<TicketLookupPage />);
    expect(html).toContain('Tra cứu vé điện tử');
    expect(html).toContain('ticket-reference');
    expect(html).toContain('ticket-email');
  });

  it('does not crash for direct Ticket Detail navigation without a verified session', () => {
    expect(() => renderWithAppProviders(<TicketDetailPage />)).not.toThrow();
  });
});
