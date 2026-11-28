// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { MovieSearchBar } from './MovieSearchBar.jsx';
import { searchMovies } from './movie.api.js';
vi.mock('./movie.api.js', () => ({ searchMovies: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it('keeps the active option visible and reopens on ArrowDown after Escape', async () => {
  searchMovies.mockResolvedValue({ data: Array.from({ length: 5 }, (_, i) => ({ id: String(i), title: `Movie ${i}` })) });
  const scroll = vi.fn();
  Object.defineProperty(globalThis.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  const user = userEvent.setup();
  render(<MemoryRouter><MovieSearchBar /></MemoryRouter>);
  const input = screen.getByRole('combobox');
  await user.type(input, 'movie');
  await screen.findByRole('option', { name: /Movie 4/ });
  await user.keyboard('{ArrowUp}');
  expect(input.getAttribute('aria-activedescendant')).toBe('movie-option-4');
  await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'nearest' }));
  await user.keyboard('{Escape}');
  expect(input.getAttribute('aria-expanded')).toBe('false');
  await user.keyboard('{ArrowDown}');
  expect(input.getAttribute('aria-expanded')).toBe('true');
  expect(input.getAttribute('aria-activedescendant')).toBe('movie-option-0');
  delete globalThis.HTMLElement.prototype.scrollIntoView;
});

it('shows an error alert instead of empty state when autocomplete search fails', async () => {
  searchMovies.mockRejectedValueOnce(new Error('Mất kết nối API'));
  const user = userEvent.setup();
  render(<MemoryRouter><MovieSearchBar /></MemoryRouter>);
  const input = screen.getByRole('combobox');
  await user.type(input, 'dune');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Mất kết nối API');
  expect(screen.queryByText(/Không tìm thấy phim phù hợp/i)).toBeNull();
  expect(input.getAttribute('aria-controls')).toBeNull();
});

it('omits aria-controls when autocomplete dropdown has no listbox options', async () => {
  searchMovies.mockResolvedValueOnce({ data: [] });
  const user = userEvent.setup();
  render(<MemoryRouter><MovieSearchBar /></MemoryRouter>);
  const input = screen.getByRole('combobox');
  await user.type(input, 'khong-ton-tai');
  await screen.findByText(/Không tìm thấy phim phù hợp/i);
  expect(document.getElementById('movie-search-listbox')).toBeNull();
  expect(input.getAttribute('aria-controls')).toBeNull();
});
