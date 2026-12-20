import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Set R117_PLAYWRIGHT_DIR to a directory containing an independently installed Playwright.
const require = createRequire(process.env.R117_PLAYWRIGHT_DIR ? join(resolve(process.env.R117_PLAYWRIGHT_DIR), 'package.json') : import.meta.url);
const { chromium } = require('playwright');
const OUT = process.env.OUT || dirname(fileURLToPath(import.meta.url));
const BASE = process.env.R117_BASE || 'http://localhost:5173';
const EMAIL = process.env.R117_EMAIL || 'e2e.customer@example.test';
const PASSWORD = process.env.R117_PASSWORD || (() => { throw new Error('R117_PASSWORD required'); })();
const report = { date: '2026-12-17', base: BASE, browser: 'Chrome headless', viewports: [], errors: [] };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [width, height] of [[360, 740], [768, 1024], [1280, 800]]) {
    const context = await browser.newContext({ viewport: { width, height }, timezoneId: 'UTC' });
    const page = await context.newPage();
    let blockedCancelPosts = 0;
    const entry = { viewport: { width, height }, pages: {}, blockedCancelPosts: 0 };
    report.viewports.push(entry);
    await page.route('**/*', route => {
      const req = route.request();
      if (req.method() === 'POST' && /\/cancel\/?$/.test(new URL(req.url()).pathname)) { blockedCancelPosts++; return route.abort(); }
      return route.continue();
    });
    // Install helpers per document, including after navigation.
    await page.addInitScript(() => {
      const selector = e => {
        if (e.id) return `#${CSS.escape(e.id)}`;
        const parts = [];
        while (e && e.nodeType === 1) {
          let part = e.localName;
          if (e.parentElement) part += `:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`;
          parts.unshift(part); e = e.parentElement;
        }
        return parts.join(' > ');
      };
      const rgba = s => {
        const m = s.match(/^rgba?\(\s*([\d.]+)[, ]+\s*([\d.]+)[, ]+\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/);
        if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
        if (!CSS.supports('color', s)) return null;
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
        ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1);
        const pixel = ctx.getImageData(0, 0, 1, 1, { colorSpace: 'srgb', pixelFormat: 'rgba-float16' }).data;
        return [pixel[0] * 255, pixel[1] * 255, pixel[2] * 255, pixel[3]];
      };
      const over = (a, b) => {
        const alpha = a[3] + b[3] * (1 - a[3]);
        return alpha ? [0, 1, 2].map(i => ((a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / alpha)).concat(alpha) : [0, 0, 0, 0];
      };
      const background = start => {
        // An ancestor can composite the whole subtree even when a nearer background is opaque.
        for (let e = start; e; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (Number(s.opacity) < 1 || s.filter !== 'none' || s.mixBlendMode !== 'normal') return { reason: 'opacity, filter or blend on background ancestor' };
        }
        let color = [0, 0, 0, 0];
        for (let e = start; e; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.backgroundImage !== 'none') return { reason: 'background image or gradient' };
          const bg = rgba(s.backgroundColor);
          if (!bg) return { reason: 'unsupported background color' };
          color = over(color, bg);
          if (color[3] >= 0.99999) return { color };
        }
        // Browsers render the root canvas white when no opaque page background is specified.
        return { color: over(color, [255, 255, 255, 1]) };
      };
      const luminance = c => c.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const visible = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility === 'visible' && Number(s.opacity) > 0 && r.width > 0 && r.height > 0 && !e.closest('[hidden], [inert]'); };
      window.r117Text = root => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const result = [];
        while (walker.nextNode()) {
          const node = walker.currentNode, text = node.textContent.replace(/\s+/g, ' ').trim(), e = node.parentElement;
          if (!text || !e || !visible(e) || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(e.tagName)) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          if (![...range.getClientRects()].some(r => r.width > 0 && r.height > 0)) continue;
          const s = getComputedStyle(e), fg = rgba(s.color), bg = background(e);
          const row = { selector: selector(e), text, fontSizePx: parseFloat(s.fontSize), fontWeight: s.fontWeight, foreground: s.color, background: bg.color || null };
          if (bg.reason || !fg || s.backgroundClip === 'text' || s.webkitTextFillColor !== s.color || s.textShadow !== 'none') {
            row.status = 'not measurable'; row.reason = bg.reason || 'text fill, shadow or unsupported color';
          } else {
            const actual = over(fg, bg.color), value = ratio(actual, bg.color);
            const large = row.fontSizePx >= 24 || (row.fontSizePx >= 18.66 && (s.fontWeight === 'bold' || Number(s.fontWeight) >= 700));
            Object.assign(row, { effectiveForeground: actual, ratio: Number(value.toFixed(3)), threshold: large ? 3 : 4.5, status: value >= (large ? 3 : 4.5) ? 'pass' : 'fail' });
          }
          result.push(row);
        }
        return result;
      };
      window.r117Focus = e => {
        const s = getComputedStyle(e), bg = background(e.parentElement), fg = rgba(s.outlineColor);
        const row = { selector: selector(e), text: (e.getAttribute('aria-label') || e.innerText || '').trim(), outline: { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, offset: s.outlineOffset }, boxShadow: s.boxShadow, adjacentBackground: bg.color || null };
        if (s.outlineStyle === 'auto') {
          row.status = 'not measurable'; row.reason = 'browser-drawn auto outline';
        } else if (s.outlineStyle === 'none' || s.outlineStyle === 'hidden' || parseFloat(s.outlineWidth) === 0) {
          row.status = 'not measurable'; row.reason = s.boxShadow !== 'none' ? 'focus indicator uses box-shadow; adjacent pixels not sampled' : 'no visible outline';
        } else if (bg.reason || !fg || Number(s.opacity) < 1 || s.filter !== 'none' || s.mixBlendMode !== 'normal' || parseFloat(s.outlineOffset) < 0) {
          row.status = 'not measurable'; row.reason = bg.reason || 'unsupported outline compositing or inset outline';
        } else {
          const value = ratio(over(fg, bg.color), bg.color);
          Object.assign(row, { ratio: Number(value.toFixed(3)), threshold: 3, status: value >= 3 ? 'pass' : 'fail' });
        }
        return row;
      };
      window.r117Selector = selector;
    });
    const measure = async (name, scope) => {
      const text = await scope.evaluate(e => window.r117Text(e));
      const allImages = await page.locator('img').evaluateAll(es => es.map(e => ({ selector: window.r117Selector(e), hasAlt: e.hasAttribute('alt'), alt: e.getAttribute('alt') })));
      const controls = [];
      for (const item of await page.locator('button, a').all()) {
        const selector = await item.evaluate(e => window.r117Selector(e));
        const snapshot = await item.ariaSnapshot();
        const match = snapshot.match(/^- (?:button|link)(?: "((?:[^"\\]|\\.)*)")?/);
        controls.push({ selector, accessibleName: match?.[1] || '', hasAccessibleName: snapshot.trim() ? Boolean(match?.[1]?.trim()) : null, ariaSnapshot: snapshot.trim(), status: snapshot.trim() ? 'exposed' : 'not exposed in accessibility tree' });
      }
      const headings = await page.locator('h1').allTextContents();
      const lang = await page.locator('html').getAttribute('lang');
      // Start at the beginning and follow actual keyboard focus; never activate controls.
      await page.evaluate(() => document.activeElement?.blur());
      const focus = [], seen = new Set();
      for (let i = 0; i < 150; i++) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(250); // Let focus-color transitions finish before reading the outline.
        const state = await page.evaluate(root => {
          const e = document.activeElement;
          if (!e || e === document.body) return null;
          return { inScope: document.querySelector(root)?.contains(e) || false, data: window.r117Focus(e) };
        }, name === 'dialog' ? '[role="dialog"]' : 'main');
        if (!state) continue;
        if (seen.has(state.data.selector)) break;
        seen.add(state.data.selector);
        if (state.inScope) focus.push(state.data);
      }
      entry.pages[name] = { text, focus, accessibility: { htmlLang: lang, h1Count: headings.length, h1: headings, images: allImages, controls } };
    };
    try {
      await page.goto(`${BASE}/login`);
      await page.getByLabel('Email').fill(EMAIL);
      await page.getByLabel('Mật khẩu').fill(PASSWORD);
      await page.getByRole('button', { name: 'Đăng nhập' }).click();
      await page.waitForURL(u => !u.pathname.startsWith('/login'));
      await page.goto(`${BASE}/account/bookings`);
      await page.waitForFunction(() => document.body.innerText.includes('E2E-'), null, { timeout: 10000 });
      await measure('history', page.locator('main'));
      await page.getByRole('link', { name: 'Xem chi tiết' }).first().click();
      await page.waitForURL(/\/account\/bookings\/E2E-/);
      const cancel = page.getByRole('button', { name: 'Hủy đặt vé', exact: true });
      await cancel.waitFor();
      await measure('detail', page.locator('main'));
      await cancel.click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      await measure('dialog', dialog);
    } catch (error) {
      report.errors.push({ viewport: width, error: String(error).split('\n')[0] });
    } finally {
      entry.blockedCancelPosts = blockedCancelPosts;
      await context.close();
    }
  }
} finally {
  await browser.close();
  writeFileSync(join(OUT, 'contrast-117-log.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ errors: report.errors, viewports: report.viewports.map(v => ({ viewport: v.viewport, blockedCancelPosts: v.blockedCancelPosts, pages: Object.keys(v.pages) })) }));
if (report.errors.length || report.viewports.some(v => v.blockedCancelPosts || Object.keys(v.pages).length !== 3)) process.exitCode = 1;
