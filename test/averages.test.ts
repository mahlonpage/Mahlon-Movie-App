import { afterEach, expect, it, vi } from 'vitest';
import { isDue, parseAverages, REFERENCE, updateAverages } from '../scraper/averages.ts';
import { appUrl } from '../scraper/notify.ts';
import { newDevice, openOnDevice } from '../shared/seal.ts';
import type { Averages } from '../shared/types.ts';

afterEach(() => vi.unstubAllGlobals());
const answer = (ref: number, other: number) => ({ ratings: [{ id: REFERENCE, rating: ref }, { id: 7, rating: other }, { id: 8, rating: null }] });

it('works out the scale, and refuses answers it cannot read', () => {
  expect([answer(4.7, 3.9), answer(9.4, 7.8), answer(94, 78)].map((a) => parseAverages(a)[7])).toEqual([3.9, 3.9, 3.9]);
  expect(parseAverages(answer(4.7, 3.9))[8]).toBeUndefined();
  expect(() => parseAverages({ ratings: [] })).toThrow();
});

it('refreshes recent and unrated films sooner than old ones', () => {
  const now = Date.parse('2027-01-10T12:00:00Z'), at = (d: number) => new Date(now - d * 86_400_000).toISOString();
  const due = (days: number, year: number, rating: number | null = 4) => isDue({ rating, at: at(days) }, year, now);
  expect([due(1, 2026), due(2, 2026), due(5, 1980), due(6, 1980), due(2, 1980, null), isDue(undefined, 1980, now)]).toEqual([false, true, false, true, true, true]);
});

it('seals for my devices only, reuses what it has, and adds a device later', async () => {
  const ask = vi.fn(async () => new Response(JSON.stringify(answer(4.7, 3.9))));
  vi.stubGlobal('fetch', ask);
  const phone = await newDevice(), laptop = await newDevice(), films = [{ id: 7, year: 1980 }, { id: 8, year: 1980 }];
  const one = await updateAverages(films, 'secret', [phone.device], null);
  expect(JSON.stringify(one.file)).not.toContain('3.9');
  expect((await openOnDevice<Averages>(one.file!, phone.device.id, phone.priv))![7]!.rating).toBe(3.9);
  expect(await openOnDevice(one.file!, laptop.device.id, laptop.priv)).toBeNull();
  await expect(openOnDevice(one.file!, phone.device.id, laptop.priv)).rejects.toThrow();

  const two = await updateAverages(films, 'secret', [phone.device], one.file);
  expect([two.file, two.asked, ask.mock.calls.length]).toEqual([null, 0, 1]);
  const three = await updateAverages(films, 'secret', [phone.device, laptop.device], one.file);
  expect((await openOnDevice<Averages>(three.file!, laptop.device.id, laptop.priv))![7]!.rating).toBe(3.9);
});

it('keeps old ratings when the key is refused, without leaking it', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 401 }));
  const r = await updateAverages([{ id: 7, year: 1980 }], 'my-secret', [], null);
  expect(r.error).toContain('refused');
  expect(r.error).not.toContain('my-secret');
});

it('gives devices a key even without MDBList, so a new one can read the tickets', async () => {
  const phone = await newDevice();
  const r = await updateAverages([], 'tmdb-key', [phone.device], null);
  expect(r.asked).toBe(0);
  expect(await openOnDevice(r.file!, phone.device.id, phone.priv)).toEqual({});
});

it('works out a fork\'s own address', () => {
  expect(['Ann/Movies-App', 'ann/Ann.github.io', undefined].map(appUrl)).toEqual(['https://ann.github.io/Movies-App/', 'https://ann.github.io/', undefined]);
});
