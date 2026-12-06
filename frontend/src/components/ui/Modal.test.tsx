import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Modal from './Modal';

describe('Modal', () => {
  it('does not render content when closed', () => {
    render(<Modal isOpen={false} onClose={vi.fn()} title="Hello"><p>Body</p></Modal>);
    expect(screen.queryByText('Body')).toBeNull();
  });

  it('renders content when open', () => {
    render(<Modal isOpen onClose={vi.fn()} title="Hello"><p>Body</p></Modal>);
    expect(screen.getByText('Body')).toBeDefined();
  });

  it('renders the title', () => {
    render(<Modal isOpen onClose={vi.fn()} title="My Title"><p>x</p></Modal>);
    expect(screen.getByText('My Title')).toBeDefined();
  });

  it('calls onClose when close button clicked', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal isOpen onClose={onClose} title="Hi"><p>x</p></Modal>);
    await user.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('calls onClose on Escape key', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal isOpen onClose={onClose} title="Hi"><p>x</p></Modal>);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
