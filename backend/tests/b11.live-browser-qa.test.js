import { describe, expect, it } from 'vitest';
import {
  evaluateAccessibilityDom,
  evaluateAuditResult,
  evaluateKeyboardReport,
  matchesPathname,
} from '../scripts/b11-live-browser-qa.mjs';

function makeValidMetrics(overrides = {}) {
  return {
    pathname: '/account/bookings',
    search: '',
    viewport: '1280x900',
    scrollWidth: 1280,
    innerWidth: 1280,
    overflowX: false,
    textLength: 140,
    hasNaN: false,
    hasLoadedQrImage: true,
    fullText: 'Vé của tôi\nB11LIVE-12345678\nTổng tiền: 90.000 ₫\nSuất chiếu: 19:30 · 15/12/2026',
    keyboard: {
      stops: [
        { tagName: 'A', text: 'Chuyển tới nội dung chính', hasVisibleFocus: true },
        { tagName: 'A', text: 'CinemaBooking', hasVisibleFocus: true },
        { tagName: 'INPUT', text: 'Email', hasVisibleFocus: true },
      ],
    },
    domAudit: {
      hasMainLandmark: true,
      hasNavLandmark: true,
      headingCount: 2,
      unlabeledInputsCount: 0,
      missingAltImagesCount: 0,
      brokenImagesCount: 0,
      contrastCheckedCount: 12,
      minContrastRatio: 7.4,
      contrastFailures: [],
    },
    ...overrides,
  };
}

function makeOkEvents(baseUrl = 'http://127.0.0.1:4000', apiPath = '/api/v1/bookings/me') {
  return [
    {
      method: 'Network.responseReceived',
      params: { response: { url: `${baseUrl}/account/bookings`, status: 200 } },
    },
    {
      method: 'Network.responseReceived',
      params: { response: { url: `${baseUrl}${apiPath}`, status: 200 } },
    },
  ];
}

describe('B-11 live browser QA evaluator (regression guards)', () => {
  it('passes only when route, required text, business APIs, keyboard Tab, a11y, VND, and VN timestamp all succeed', () => {
    const result = evaluateAuditResult(
      makeValidMetrics(),
      makeOkEvents(),
      {
        baseUrl: 'http://127.0.0.1:4000',
        route: '/account/bookings',
        expectedPath: '/account/bookings',
        expectedTexts: ['Vé của tôi', 'B11LIVE-12345678'],
        expectedApis: ['/api/v1/bookings/me'],
        checkKeyboard: true,
        requireVnd: true,
        requireVnTime: true,
        requireQrImage: true,
      },
    );

    expect(result.pass).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.activeTagAfterTab).toBe('INPUT');
    expect(result.hasVnd).toBe(true);
    expect(result.hasVnTime).toBe(true);
  });

  it('fails on unexpected route redirect (e.g. customer route redirected to /login) even when textLength > 40', () => {
    const result = evaluateAuditResult(
      makeValidMetrics({
        pathname: '/login',
        fullText: 'Đăng nhập vào hệ thống CinemaBooking để tiếp tục đặt vé và xem lịch sử đơn hàng của bạn.',
      }),
      makeOkEvents(),
      {
        baseUrl: 'http://127.0.0.1:4000',
        route: '/account/bookings',
        expectedPath: '/account/bookings',
        expectedTexts: ['Đăng nhập'],
      },
    );

    expect(result.pass).toBe(false);
    expect(result.reasons.some((r) => r.includes('route mismatch'))).toBe(true);
  });

  it('fails strictly when expected route text is missing even if rendered textLength > 40 (no length bypass)', () => {
    const result = evaluateAuditResult(
      makeValidMetrics({
        pathname: '/movies',
        search: '?q=zzz-no-match-b11',
        fullText: 'Đang hiển thị danh sách dự phòng với độ dài lớn hơn 40 ký tự nhưng thiếu thông báo rỗng.',
      }),
      makeOkEvents('http://127.0.0.1:4000', '/api/v1/movies?q=zzz-no-match-b11'),
      {
        baseUrl: 'http://127.0.0.1:4000',
        route: '/movies?q=zzz-no-match-b11',
        expectedPath: '/movies',
        expectedSearch: 'q=zzz-no-match-b11',
        expectedTexts: ['Không tìm thấy phim phù hợp', 'Xóa tất cả bộ lọc'],
        expectedApis: ['/api/v1/movies'],
      },
    );

    expect(result.pass).toBe(false);
    expect(result.reasons.some((r) => r.includes('Không tìm thấy phim phù hợp'))).toBe(true);
  });

  it('fails on unexpected 4xx/5xx API responses, missing required API 200, or Network.loadingFailed', () => {
    const baseUrl = 'http://127.0.0.1:4000';
    const failed401 = evaluateAuditResult(
      makeValidMetrics(),
      [
        {
          method: 'Network.responseReceived',
          params: { response: { url: `${baseUrl}/api/v1/bookings/me`, status: 401 } },
        },
        {
          method: 'Network.loadingFailed',
          params: { canceled: false, errorText: 'net::ERR_CONNECTION_REFUSED' },
        },
      ],
      {
        baseUrl,
        route: '/account/bookings',
        expectedPath: '/account/bookings',
        expectedTexts: ['Vé của tôi'],
        expectedApis: ['/api/v1/bookings/me'],
      },
    );

    expect(failed401.pass).toBe(false);
    expect(failed401.unexpected4xxCount).toBe(1);
    expect(failed401.loadingFailedCount).toBe(1);
    expect(failed401.reasons.some((r) => r.includes('expected API call /api/v1/bookings/me -> 200'))).toBe(true);
  });

  it('fails when keyboard Tab focus remains stuck on BODY or lacks visible focus styles', () => {
    const stuckBody = evaluateKeyboardReport({
      stops: [
        { tagName: 'BODY', text: '', hasVisibleFocus: false },
        { tagName: 'BODY', text: '', hasVisibleFocus: false },
        { tagName: 'BODY', text: '', hasVisibleFocus: false },
      ],
    });
    expect(stuckBody.pass).toBe(false);
    expect(stuckBody.reasons[0]).toContain('BODY');

    const noIndicator = evaluateKeyboardReport({
      stops: [
        { tagName: 'A', text: 'Phim', hasVisibleFocus: false },
        { tagName: 'BUTTON', text: 'Đặt vé', hasVisibleFocus: false },
        { tagName: 'A', text: 'Tra cứu vé', hasVisibleFocus: false },
      ],
    });
    expect(noIndicator.pass).toBe(false);
    expect(noIndicator.reasons[0]).toContain('visible focus indicator');

    const integrated = evaluateAuditResult(
      makeValidMetrics({
        keyboard: {
          stops: [
            { tagName: 'BODY', text: '', hasVisibleFocus: false },
            { tagName: 'BODY', text: '', hasVisibleFocus: false },
            { tagName: 'BODY', text: '', hasVisibleFocus: false },
          ],
        },
      }),
      makeOkEvents(),
      {
        baseUrl: 'http://127.0.0.1:4000',
        expectedPath: '/account/bookings',
        expectedTexts: ['Vé của tôi'],
        checkKeyboard: true,
      },
    );
    expect(integrated.pass).toBe(false);
  });

  it('fails on horizontal overflow, NaN, missing VND / VN time, broken QR, and WCAG contrast/landmark failures', () => {
    const a11yFail = evaluateAccessibilityDom({
      hasMainLandmark: false,
      headingCount: 0,
      unlabeledInputsCount: 1,
      missingAltImagesCount: 1,
      brokenImagesCount: 1,
      contrastFailures: [{ tag: 'P', text: 'Low contrast text', ratio: 2.3, threshold: 4.5 }],
    });
    expect(a11yFail.pass).toBe(false);
    expect(a11yFail.reasons.length).toBeGreaterThanOrEqual(5);

    const domainFail = evaluateAuditResult(
      makeValidMetrics({
        overflowX: true,
        scrollWidth: 390,
        innerWidth: 360,
        hasNaN: true,
        hasLoadedQrImage: false,
        fullText: 'Vé của tôi không có giá và không có giờ chiếu NaN',
      }),
      makeOkEvents(),
      {
        baseUrl: 'http://127.0.0.1:4000',
        expectedPath: '/account/bookings',
        expectedTexts: ['Vé của tôi'],
        requireVnd: true,
        requireVnTime: true,
        requireQrImage: true,
      },
    );

    expect(domainFail.pass).toBe(false);
    expect(domainFail.reasons.some((r) => r.includes('horizontal overflow'))).toBe(true);
    expect(domainFail.reasons.some((r) => r.includes('NaN'))).toBe(true);
    expect(domainFail.reasons.some((r) => r.includes('VND'))).toBe(true);
    expect(domainFail.reasons.some((r) => r.includes('Asia/Ho_Chi_Minh'))).toBe(true);
    expect(domainFail.reasons.some((r) => r.includes('QR image'))).toBe(true);
  });

  it('matches strict pathnames and optional query search parameters cleanly', () => {
    expect(matchesPathname('/movies', '/movies', '?q=zzz-no-match-b11', 'q=zzz-no-match-b11')).toBe(true);
    expect(matchesPathname('/login', '/account/bookings')).toBe(false);
    expect(matchesPathname('/movies', '/movies', '?q=other', 'q=zzz-no-match-b11')).toBe(false);
  });
});
