// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog, DialogTitle, DialogDescription } from './ui/dialog.jsx';

afterEach(cleanup);

function Example({ removeTrigger = false }) {
  const [open, setOpen] = React.useState(false);
  return <div data-testid="container">
    {(!open || !removeTrigger) && <button onClick={() => setOpen(true)}>Open</button>}
    <Dialog open={open} onClose={() => setOpen(false)}>
      <DialogTitle>Confirm</DialogTitle>
      <NestedDescription />
      <button>Continue</button>
    </Dialog>
  </div>;
}
function NestedDescription() { return <DialogDescription>Confirm this action</DialogDescription>; }

describe('Dialog accessibility', () => {
  it('names and describes the dialog, traps focus and restores it on Escape', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Confirm', description: 'Confirm this action' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    const last = within(dialog).getByRole('button', { name: 'Continue' });
    last.focus();
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
  it('does not focus hidden or negative-tabindex controls', async () => {
    const user = userEvent.setup();
    render(<Dialog open aria-label="Confirm action" aria-describedby={undefined}>
      <button>First</button><button tabIndex={-1}>Skip</button><div style={{ display: 'none' }}><button>Hidden</button></div><button>Last</button>
    </Dialog>);
    screen.getByText('Last').focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByText('First'));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByText('Last'));
  });
  it('does not dismiss on Escape without onClose', async () => {
    const user = userEvent.setup();
    render(<Dialog open aria-label="Pending operation" aria-describedby={undefined}><button>Wait</button></Dialog>);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Pending operation' })).toBeTruthy();
  });
  it('focuses a surviving ancestor when the trigger was removed', async () => {
    const user = userEvent.setup();
    render(<Example removeTrigger />);
    await user.click(screen.getByText('Open'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('container')));
  });
  it('keeps the dialog centered when the consumer supplies horizontal margins', () => {
    render(<Dialog open className="mx-4" aria-label="Centered" aria-describedby={undefined}><button>OK</button></Dialog>);
    const dialog = screen.getByRole('dialog', { name: 'Centered' });
    expect(dialog.className).toContain('mx-auto');
    expect(dialog.className).not.toContain('mx-4');
    expect(dialog.className).toContain('inset-x-0');
  });
  it('respects a consumer that prevents focus restoration', async () => {
    const onCloseAutoFocus = vi.fn((event) => event.preventDefault());
    const user = userEvent.setup();
    function ControlledDialog() {
      const [open, setOpen] = React.useState(false);
      return <><button onClick={() => setOpen(true)}>Open</button>
        <Dialog open={open} onClose={() => setOpen(false)} onCloseAutoFocus={onCloseAutoFocus} aria-label="Example" aria-describedby={undefined}>
          <button>Continue</button>
        </Dialog></>;
    }
    render(<ControlledDialog />);
    await user.click(screen.getByText('Open'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onCloseAutoFocus).toHaveBeenCalledOnce());
    expect(document.activeElement).not.toBe(screen.getByText('Open'));
  });
});
