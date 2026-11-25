// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { AppProviders } from './AppProviders.jsx';
import { TicketLookupPage } from '../features/tickets/TicketLookupPage.jsx';
import { TicketDetailPage } from '../features/tickets/TicketDetailPage.jsx';
import { ProtectedRoute } from '../features/auth/ProtectedRoute.jsx';

afterEach(cleanup);
function setup(path) {
  return render(<AppProviders queryClient={new QueryClient()}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/tickets" element={<TicketLookupPage />} />
    <Route path="/tickets/detail" element={<TicketDetailPage />} />
    <Route path="/admin" element={<ProtectedRoute><p>Secret</p></ProtectedRoute>} />
    <Route path="/login" element={<p>Login required</p>} />
  </Routes></MemoryRouter></AppProviders>);
}
it('renders ticket lookup and redirects direct unverified ticket detail', () => {
  const first = setup('/tickets');
  expect(screen.getByRole('heading', { name: 'Tra cứu vé điện tử' })).toBeTruthy();
  first.unmount();
  setup('/tickets/detail');
  expect(screen.getByRole('heading', { name: 'Tra cứu vé điện tử' })).toBeTruthy();
});
it('keeps auth route protection when ticket provider is mounted', () => {
  setup('/admin');
  expect(screen.getByText('Login required')).toBeTruthy();
  expect(screen.queryByText('Secret')).toBeNull();
});
