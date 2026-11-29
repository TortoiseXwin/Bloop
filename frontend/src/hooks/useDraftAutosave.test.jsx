import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useDraftAutosave from './useDraftAutosave';

// Complexity is 20 You must be kidding
describe('useDraftAutosave', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not save the baseline it was handed (restored draft)', () => {
    const save = vi.fn();
    renderHook(() => useDraftAutosave(true, { step: 3, lang: '' }, save));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(save).not.toHaveBeenCalled();
  });

  // Complexity is 5 Everything is cool!
  it('saves once, with the latest value, after changes stop', () => {
    const save = vi.fn();
    const { rerender } = renderHook(({ d }) => useDraftAutosave(true, d, save), { initialProps: { d: { step: 3, lang: '' } } });
    rerender({ d: { step: 3, lang: 'H' } });
    act(() => { vi.advanceTimersByTime(300); });
    rerender({ d: { step: 3, lang: 'Hindi' } });
    act(() => { vi.advanceTimersByTime(599); });
    expect(save).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ step: 3, lang: 'Hindi' });
  });

  it('saves immediately when the tab is hidden', () => {
    const save = vi.fn();
    const { rerender } = renderHook(({ d }) => useDraftAutosave(true, d, save), { initialProps: { d: { a: 1 } } });
    rerender({ d: { a: 2 } });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(save).toHaveBeenCalledWith({ a: 2 });
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  it('flushes a pending change when unmounted, and never saves the same thing twice', () => {
    const save = vi.fn();
    const { rerender, unmount } = renderHook(({ d }) => useDraftAutosave(true, d, save), { initialProps: { d: { a: 1 } } });
    rerender({ d: { a: 2 } });
    unmount();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ a: 2 });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does nothing until enabled, and never overwrites a draft before it has loaded', () => {
    const save = vi.fn();
    const { rerender, unmount } = renderHook(({ on, d }) => useDraftAutosave(on, d, save), { initialProps: { on: false, d: { step: 1 } } });
    rerender({ on: false, d: { step: 1, gender: 'male' } });
    unmount();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(save).not.toHaveBeenCalled();
  });
});