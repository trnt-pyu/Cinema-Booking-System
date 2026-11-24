import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../features/auth/AuthProvider.jsx';
import { TicketSessionProvider } from '../features/tickets/TicketSession.jsx';

export function AppProviders({ queryClient, children }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TicketSessionProvider>
          {children}
        </TicketSessionProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}