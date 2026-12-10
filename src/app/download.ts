import { zipSync } from 'fflate';
import type { Firmware } from '../core/firmwareIndex';

/** ZIP with all flash parts and build-info.json (INS-20), assembled in the browser. */
export async function downloadZip(fw: Firmware): Promise<void> {
  const base = `${import.meta.env.BASE_URL}fw/${fw.id}/`;
  const files: Record<string, Uint8Array> = {};
  for (const p of fw.info.parts) {
    const r = await fetch(base + p.file);
    if (!r.ok) throw new Error(`${p.file}: HTTP ${r.status}`);
    files[p.file] = new Uint8Array(await r.arrayBuffer());
  }
  files['build-info.json'] = new TextEncoder().encode(JSON.stringify(fw.info, null, 2) + '\n');
  const zip = zipSync(files, { level: 0 });
  const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fw.info.release_name}_${fw.release.version}.zip`.replace(/[^\w.-]+/g, '_');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
