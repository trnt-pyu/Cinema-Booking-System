// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Dialog, DialogTitle, DialogDescription } from './ui/dialog.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  root = null;
});

function Example() {
  const [open, setOpen] = React.useState(false);
  return <>
    <button onClick={() => setOpen(true)}>Open</button>
    <Dialog open={open} onClose={() => setOpen(false)}>
      <DialogTitle>Confirm</DialogTitle>
      <DialogDescription>Confirm this action</DialogDescription>
      <button>Continue</button>
    </Dialog>
  </>;
}

describe('Dialog accessibility', () => {
  it('names the dialog, traps focus, closes on Escape, and restores focus', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<Example />));
    const trigger = container.querySelector('button');
    trigger.focus();
    await act(async () => trigger.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent).toBe('Confirm');
    expect(document.getElementById(dialog.getAttribute('aria-describedby')).textContent).toBe('Confirm this action');
    expect(dialog.contains(document.activeElement)).toBe(true);
    const last = Array.from(dialog.querySelectorAll('button')).at(-1);
    last.focus();
    await act(async () => last.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(dialog.querySelector('button'));
    await act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(last);
    await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it('wraps focus without selecting CSS-hidden or negative-tabindex controls', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(
      <Dialog open aria-label="Confirm action">
        <button>First</button>
        <button tabIndex={-1}>Not in tab order</button>
        <div style={{ display: 'none' }}><button>Hidden</button></div>
        <button>Last</button>
      </Dialog>,
    ));
    const dialog = document.querySelector('[role="dialog"]');
    const first = Array.from(dialog.querySelectorAll('button')).find((button) => button.textContent === 'First');
    const last = Array.from(dialog.querySelectorAll('button')).find((button) => button.textContent === 'Last');
    last.focus();
    await act(async () => last.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(first);
    await act(async () => first.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(last);
  });
  it('keeps a non-dismissible dialog open on Escape and supports an accessible label', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<Dialog open aria-label="Pending operation"><button>Wait</button></Dialog>));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.getAttribute('aria-label')).toBe('Pending operation');
    expect(dialog.className).toContain('overflow-y-auto');
    await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  });
  it('closes safely when the previously focused trigger is removed', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<Example />));
    const trigger = container.querySelector('button');
    trigger.focus();
    await act(async () => trigger.click());
    trigger.remove();
    await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    container.prepend(trigger);
  });
});
