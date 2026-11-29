import { Suspense } from 'react';
import { describe, it, expect } from 'vitest';
import { PublicLayout } from './PublicLayout.jsx';
import { DashboardLayout } from './DashboardLayout.jsx';
import { routes } from '../app/router.jsx';

describe('Shared Layouts (Role B)', () => {
  it('exports PublicLayout and DashboardLayout functions', () => {
    expect(typeof PublicLayout).toBe('function');
    expect(typeof DashboardLayout).toBe('function');
  });

  it('configures routes with PublicLayout as root element and DashboardLayout for /admin', () => {
    expect(routes).toBeDefined();
    expect(routes.length).toBeGreaterThanOrEqual(2);

    const publicRoute = routes[0];
    expect(publicRoute.element).toBeDefined();
    expect(publicRoute.children).toBeDefined();

    const adminRoute = routes.find((r) => r.path === '/admin');
    expect(adminRoute).toBeDefined();
    expect(adminRoute.children.length).toBeGreaterThanOrEqual(10);
  });

  it('provides all designated role subroutes under /admin', () => {
    const adminRoute = routes.find((r) => r.path === '/admin');
    const childPaths = adminRoute.children.map((c) => c.path || 'index');

    // Role A subroutes
    expect(childPaths).toContain('cinemas');
    expect(childPaths).toContain('rooms');
    expect(childPaths).toContain('users');

    // Role B subroutes
    expect(childPaths).toContain('movies');
    expect(childPaths).toContain('showtimes');
    expect(childPaths).toContain('prices');
    expect(childPaths).toContain('reports');

    // Role C subroutes
    expect(childPaths).toContain('bookings');
    expect(childPaths).toContain('payments');

    // Role D subroutes
    expect(childPaths).toContain('checkin');
    expect(childPaths).toContain('system');
  });

  it('preserves lazy-loaded public routes for Auth/Cinema, Booking, and Ticket flows', () => {
    const publicRoute = routes[0];
    for (const routePath of ['/cinemas', '/booking/demo', '/tickets', '/tickets/detail', '/ui-showcase']) {
      const match = publicRoute.children.find((c) => c.path === routePath);
      expect(match).toBeDefined();
      expect(match.element.type).toBe(Suspense);
      expect(match.element.props.children.type.$$typeof).toBe(Symbol.for('react.lazy'));
    }
  });
});
