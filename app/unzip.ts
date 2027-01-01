/** Reads the top-level .csv files of a zip, using the browser's own decompressor. */
export async function unzipCsv(file: Blob): Promise<Record<string, string>> {
  const buf = await file.arrayBuffer(), v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('That file is not a .zip, or it did not download fully.');
  const out: Record<string, string> = {};
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    // Some zips wrap everything in one folder; deleted/ and orphaned/ hold copies we must not read.
    if (!/^(letterboxd-[^/]+\/)?[^/]+\.csv$/.test(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Blob([new Uint8Array(buf, start, size)]);
    const stream = method === 8 ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data.stream();
    out[name.split('/').at(-1)!] = await new Response(stream).text();
  }
  return out;
}
