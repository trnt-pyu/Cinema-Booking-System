import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  focusInitialDialogElement,
  restoreDialogFocus,
  handleDialogKeyDown,
} from './dialog.jsx';

function createMockElement(
  name,
  { disabled = false, hidden = false, ariaHidden = false, isConnected = true } = {}
) {
  return {
    name,
    isConnected,
    focus: vi.fn(),
    hasAttribute: (attr) => (attr === 'disabled' && disabled) || (attr === 'hidden' && hidden),
    getAttribute: (attr) => (attr === 'aria-hidden' && ariaHidden ? 'true' : null),
    closest: () => null,
  };
}

function createMockDialog(elements = []) {
  const dialog = {
    focus: vi.fn(),
    querySelectorAll: () => elements,
    contains: (el) => el === dialog || elements.includes(el),
  };
  return dialog;
}

describe('Shared Dialog accessibility & keyboard interactions', () => {
  it('links role="dialog" aria-labelledby to DialogTitle id and renders modal semantics', () => {
    const html = renderToStaticMarkup(
      <Dialog open={true} onClose={() => {}}>
        <DialogHeader>
          <DialogTitle>Xác nhận xóa phim</DialogTitle>
          <DialogDescription>Hành động này không thể hoàn tác.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <button type="button">Hủy</button>
          <button type="button">Xóa</button>
        </DialogFooter>
      </Dialog>
    );

    const labelledByMatch = html.match(/aria-labelledby="([^"]+)"/);
    const titleIdMatch = html.match(/<h2 id="([^"]+)"/);
    expect(labelledByMatch).not.toBeNull();
    expect(titleIdMatch).not.toBeNull();
    expect(labelledByMatch[1]).toBe(titleIdMatch[1]);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('type="button"');
  });

  it('omits auto aria-labelledby when explicit aria-label is provided and renders nothing when closed', () => {
    const closedHtml = renderToStaticMarkup(
      <Dialog open={false} onClose={() => {}}>
        <DialogTitle>Hidden</DialogTitle>
      </Dialog>
    );
    expect(closedHtml).toBe('');

    const labeledHtml = renderToStaticMarkup(
      <Dialog open={true} onClose={() => {}} aria-label="Thông báo nhanh">
        <p>Nội dung</p>
      </Dialog>
    );
    expect(labeledHtml).toContain('aria-label="Thông báo nhanh"');
    expect(labeledHtml).not.toContain('aria-labelledby=');
  });

  it('moves initial focus to the first enabled visible focusable element, or falls back to dialog container', () => {
    const disabledBtn = createMockElement('disabled', { disabled: true });
    const hiddenBtn = createMockElement('hidden', { hidden: true });
    const ariaHiddenBtn = createMockElement('ariaHidden', { ariaHidden: true });
    const closeBtn = createMockElement('close');
    const confirmBtn = createMockElement('confirm');
    const dialog = createMockDialog([disabledBtn, hiddenBtn, ariaHiddenBtn, closeBtn, confirmBtn]);

    const focused = focusInitialDialogElement(dialog);
    expect(focused).toBe(closeBtn);
    expect(closeBtn.focus).toHaveBeenCalledTimes(1);
    expect(disabledBtn.focus).not.toHaveBeenCalled();
    expect(hiddenBtn.focus).not.toHaveBeenCalled();
    expect(ariaHiddenBtn.focus).not.toHaveBeenCalled();

    const emptyDialog = createMockDialog([]);
    const fallback = focusInitialDialogElement(emptyDialog);
    expect(fallback).toBe(emptyDialog);
    expect(emptyDialog.focus).toHaveBeenCalledTimes(1);
  });

  it('traps Tab and Shift+Tab within dialog focusable elements, including when dialog container has focus', () => {
    const first = createMockElement('first');
    const middle = createMockElement('middle');
    const last = createMockElement('last');
    const outside = createMockElement('outside');
    const dialog = createMockDialog([first, middle, last]);

    // Tab on last -> wraps to first
    const tabOnLast = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabOnLast, dialog, vi.fn(), last);
    expect(tabOnLast.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);

    // Shift+Tab on first -> wraps to last
    const shiftTabOnFirst = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() };
    handleDialogKeyDown(shiftTabOnFirst, dialog, vi.fn(), first);
    expect(shiftTabOnFirst.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(1);

    // Shift+Tab on dialog container itself -> wraps to last (does not escape modal)
    const shiftTabOnDialog = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() };
    handleDialogKeyDown(shiftTabOnDialog, dialog, vi.fn(), dialog);
    expect(shiftTabOnDialog.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(2);

    // Tab on middle -> does not interfere with native tab order
    const tabOnMiddle = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabOnMiddle, dialog, vi.fn(), middle);
    expect(tabOnMiddle.preventDefault).not.toHaveBeenCalled();

    // Tab / Shift+Tab when focus escaped outside -> brings focus back inside
    const tabOutside = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabOutside, dialog, vi.fn(), outside);
    expect(tabOutside.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(2);

    const shiftTabOutside = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() };
    handleDialogKeyDown(shiftTabOutside, dialog, vi.fn(), outside);
    expect(shiftTabOutside.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(3);

    // Tab when dialog has no focusable children -> keeps focus on dialog container
    const emptyDialog = createMockDialog([]);
    const tabOnEmpty = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabOnEmpty, emptyDialog, vi.fn(), emptyDialog);
    expect(tabOnEmpty.preventDefault).toHaveBeenCalledTimes(1);
    expect(emptyDialog.focus).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape (only when onClose is provided) and restores focus on close', () => {
    const onClose = vi.fn();
    const escEvent = { key: 'Escape', preventDefault: vi.fn() };
    handleDialogKeyDown(escEvent, createMockDialog([]), onClose);
    expect(escEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    const escWithoutClose = { key: 'Escape', preventDefault: vi.fn() };
    handleDialogKeyDown(escWithoutClose, createMockDialog([]), undefined);
    expect(escWithoutClose.preventDefault).not.toHaveBeenCalled();

    const triggerBtn = createMockElement('trigger', { isConnected: true });
    expect(restoreDialogFocus(triggerBtn)).toBe(true);
    expect(triggerBtn.focus).toHaveBeenCalledTimes(1);

    const detachedBtn = createMockElement('detached', { isConnected: false });
    expect(restoreDialogFocus(detachedBtn)).toBe(false);
    expect(detachedBtn.focus).not.toHaveBeenCalled();
  });
});
