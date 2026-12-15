import { describe, it, expect } from 'vitest';
import config from '../vitest.config.js';

describe('B-11 backend coverage gate configuration (Review Focus #2)', () => {
  it('measures backend/src/**/*.js via v8 without excluding business modules and enforces >=60% statements & lines', () => {
    const coverage = config?.test?.coverage;
    expect(coverage).toBeDefined();
    expect(coverage.provider).toBe('v8');
    expect(coverage.include).toContain('src/**/*.js');

    const excluded = coverage.exclude || [];
    for (const pattern of excluded) {
      expect(pattern).not.toMatch(/modules|security|middleware|config|utils/);
    }

    expect(coverage.thresholds?.statements).toBeGreaterThanOrEqual(60);
    expect(coverage.thresholds?.lines).toBeGreaterThanOrEqual(60);
  });
});
