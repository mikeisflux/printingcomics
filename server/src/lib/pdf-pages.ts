/**
 * Page count and page sizes of a PDF, read with poppler's `pdfinfo`. Shared
 * by the customer print-file measurement (lib/print-specs.ts) and the public
 * File Checker (lib/file-check.ts).
 */
import { spawn } from 'node:child_process';

function run(cmd: string, args: string[], timeoutMs = 60_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} timed out`)); }, timeoutMs);
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code: code ?? -1, stdout, stderr }); });
  });
}

const pts = (n: number) => n / 72;

/** Page sizes in inches, orientation as laid out (rotation applied). */
export async function readPdfPages(pdfPath: string): Promise<{ pageCount: number; sizes: { w: number; h: number }[]; encrypted: boolean }> {
  const info = await run('pdfinfo', [pdfPath], 30_000);
  if (info.code !== 0) throw new Error(info.stderr.trim().split('\n')[0] || 'pdfinfo could not open the file');
  const pm = /^Pages:\s+(\d+)/m.exec(info.stdout);
  if (!pm) throw new Error('Could not read the page count');
  const pageCount = Number(pm[1]);
  const encrypted = /^Encrypted:\s+yes/m.test(info.stdout);
  const all = await run('pdfinfo', ['-f', '1', '-l', String(pageCount), pdfPath], 60_000);
  const sizes: { w: number; h: number }[] = [];
  const re = /^Page\s+(\d+)\s+size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts(?:.*?)$/gm;
  const rot = new Map<number, number>();
  for (const m of all.stdout.matchAll(/^Page\s+(\d+)\s+rot:\s+(\d+)/gm)) rot.set(Number(m[1]), Number(m[2]));
  for (const m of all.stdout.matchAll(re)) {
    const n = Number(m[1]);
    let w = pts(Number(m[2]));
    let h = pts(Number(m[3]));
    const r = rot.get(n) ?? 0;
    if (r === 90 || r === 270) [w, h] = [h, w];
    sizes[n - 1] = { w, h };
  }
  return { pageCount, sizes: sizes.filter(Boolean), encrypted };
}
