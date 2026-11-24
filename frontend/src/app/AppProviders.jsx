import { QueryClientProvider } from '@tanstack/react-query';
import { TicketSessionProvider } from '../features/tickets/TicketSession.jsx';

// One in-memory ticket session is shared by Ticket Lookup and Ticket Detail routes.
// AppProviders wraps RouterProvider in main.jsx and survives route changes.
export function AppProviders({ queryClient, children }) {
  return (
    <QueryClientProvider client={queryClient}>
      <TicketSessionProvider>{children}</TicketSessionProvider>
    </QueryClientProvider>
  );
}
