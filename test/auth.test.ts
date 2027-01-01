import { beforeEach, expect, it, vi } from 'vitest';
import * as auth from '../app/auth.ts';

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
});

it('unlocks only with the right password and never stores the token in the clear', async () => {
  await auth.setUp('correct horse', 'github_pat_secret', false);
  expect(localStorage.getItem('vault')).not.toContain('secret');
  expect(await auth.unlock('wrong', false)).toBeNull();
  expect(await auth.unlock('correct horse', false)).toBe('github_pat_secret');
});
