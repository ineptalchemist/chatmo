import { describe, expect, it, vi } from 'vitest';
import { registerPageRuntime } from './page-runtime';

describe('registerPageRuntime', () => {
  it('registers each key once per window while allowing distinct runtimes', () => {
    const win = {} as Window;
    const doc = { defaultView: win } as unknown as Document;
    const first = vi.fn();
    const second = vi.fn();

    expect(registerPageRuntime('one', first, doc)).toBe(true);
    expect(registerPageRuntime('one', first, doc)).toBe(false);
    expect(registerPageRuntime('two', second, doc)).toBe(true);
    expect(first).toHaveBeenCalledOnce();
    expect(first).toHaveBeenCalledWith(doc);
    expect(second).toHaveBeenCalledOnce();
  });

  it('is a no-op without a document window', () => {
    const setup = vi.fn();
    expect(registerPageRuntime('none', setup, {} as Document)).toBe(false);
    expect(setup).not.toHaveBeenCalled();
  });
});
