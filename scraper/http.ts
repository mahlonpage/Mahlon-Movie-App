export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  status: number;
  constructor(status: number, url: string) { super(`HTTP ${status} for ${url}`); this.status = status; }
}

export async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; personal-showtimes/1.0)', ...headers },
        signal: AbortSignal.timeout(25_000),
      });
      if (r.ok) return r;
      throw new HttpError(r.status, url.split('?')[0]!);
    } catch (e) {
      const permanent = e instanceof HttpError && e.status < 500 && e.status !== 429;
      if (permanent || attempt >= 2) throw e;
      await sleep(2000 * (attempt + 1));
    }
  }
}
export const getText = async (url: string) => (await get(url)).text();
