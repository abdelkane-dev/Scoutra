import { crc32, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { toXlsx } from '../src/xlsx';

/** Relit l'archive par son répertoire central et vérifie tailles et sommes de contrôle. */
function unzip(buf: Buffer): Record<string, string> {
  const end = buf.length - 22;
  expect(buf.readUInt32LE(end)).toBe(0x06054b50);
  let at = buf.readUInt32LE(end + 16);
  const out: Record<string, string> = {};
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString('ascii');
    const start = local + 30 + nameLength;
    const raw = inflateRawSync(buf.subarray(start, start + size));
    expect(crc32(raw)).toBe(buf.readUInt32LE(at + 16));
    out[name] = raw.toString('utf8');
    at += 46 + nameLength;
  }
  return out;
}

describe('toXlsx', () => {
  it('textes jamais évalués, XML échappé, nombres conservés', () => {
    const files = unzip(
      toXlsx(['name', 'score', 'phone'], [['=HYPERLINK("x") & <Awa>\u0001', 82, '+221771234567']]),
    );
    expect(Object.keys(files)).toContain('xl/workbook.xml');
    const sheet = files['xl/worksheets/sheet1.xml']!;
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('=HYPERLINK(&quot;x&quot;) &amp; &lt;Awa&gt;</t>');
    expect(sheet).toContain('<c r="B2"><v>82</v></c>');
    expect(sheet).toContain('+221771234567');
  });
});
