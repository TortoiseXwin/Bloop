import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import Skeleton from './Skeleton';

describe('Skeleton', () => {
  it('renders a div with aria-hidden', () => {
    const { container } = render(<Skeleton />);
    expect(container.firstChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('applies numeric width and height as px', () => {
    const { container } = render(<Skeleton width={200} height={60} />);
    const el = container.firstChild as HTMLElement;
    expect(el.style.width).toBe('200px');
    expect(el.style.height).toBe('60px');
  });

  it('applies string width', () => {
    const { container } = render(<Skeleton width="100%" />);
    const el = container.firstChild as HTMLElement;
    expect(el.style.width).toBe('100%');
  });

  it('applies borderRadius', () => {
    const { container } = render(<Skeleton borderRadius={50} />);
    const el = container.firstChild as HTMLElement;
    expect(el.style.borderRadius).toBe('50px');
  });
});
