/**
 * Browser support for USB installation (INS-10, INS-17): reliable only in Chrome/Edge on desktop.
 * Without Web Serial the install button is disabled and only download remains. Firefox may offer
 * Web Serial but often fails in practice, so it gets a warning instead of a block.
 */
export type UsbSupport = 'ok' | 'firefox' | 'none';

export function usbSupport(nav: { serial?: unknown; userAgent: string } = navigator as Navigator & { serial?: unknown }): UsbSupport {
  const hasSerial = 'serial' in nav && !!nav.serial;
  if (!hasSerial) return 'none';
  return /firefox\//i.test(nav.userAgent) ? 'firefox' : 'ok';
}
