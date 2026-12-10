import type { Chip } from '../core/firmware/espImage';
import { CHIPS } from '../core/firmware/espImage';

/**
 * Optional automatic board detection (INS-04): connect via Web Serial, read chip type and
 * flash size with esptool-js. The result cannot tell an ABC! controller from a generic one,
 * so the UI asks afterwards.
 */
export interface Detected {
  chip: Chip;
  flashMb: number | null;
}

export function parseFlashSize(s: string | undefined): number | null {
  const m = /^(\d+)\s*MB$/i.exec(s ?? '');
  return m ? Number(m[1]) : null;
}

export function normalizeChipName(name: string): Chip | null {
  const n = name
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/^ESP32-?/, 'ESP32-')
    .replace(/-$/, '');
  const c = n === 'ESP32-' ? 'ESP32' : n;
  return (CHIPS as readonly string[]).includes(c) ? (c as Chip) : null;
}

export async function detectBoard(): Promise<Detected> {
  const serial = (navigator as Navigator & { serial?: { requestPort(): Promise<unknown> } }).serial;
  if (!serial) throw new Error('Web Serial nicht verfügbar');
  const port = await serial.requestPort();
  const { ESPLoader, Transport } = await import('esptool-js');
  const transport = new Transport(port as ConstructorParameters<typeof Transport>[0], false);
  try {
    const loader = new ESPLoader({ transport, baudrate: 115200 });
    await loader.main();
    const name = loader.chip.CHIP_NAME;
    const chip = normalizeChipName(name);
    if (!chip) throw new Error(name);
    return { chip, flashMb: parseFlashSize(await loader.detectFlashSize()) };
  } finally {
    await transport.disconnect().catch(() => undefined);
  }
}
