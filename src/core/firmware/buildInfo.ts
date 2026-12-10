import { z } from 'zod';
import { BOOTLOADER_OFFSET, CHIPS, FLASH_MODES } from './espImage';

/** Schema of build-info.json, the self-description of a firmware package (docs/05-firmware-paket.md). */

export const PART_ROLES = ['bootloader', 'partitions', 'boot_app0', 'app'] as const;

export const PartSchema = z.object({
  role: z.enum(PART_ROLES),
  file: z.string().regex(/^[A-Za-z0-9._-]+\.bin$/, 'Dateiname: nur Buchstaben, Ziffern, . _ - und Endung .bin'),
  offset: z.number().int().nonnegative(),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'sha256 als 64 Hex-Zeichen (klein)'),
});

const optionalText = z.string().min(1).nullable().optional();

export const BuildInfoSchema = z
  .object({
    schema: z.literal(1),
    /** how the file was created: by the packaging script from a PlatformIO build, or by hand for old binaries */
    source: z.enum(['pio', 'manual']),
    /** PlatformIO env; unknown (null) for old binaries described by hand */
    env: z.string().min(1).nullable(),
    release_name: z.string().min(1),
    product_name: optionalText,
    version: z.string().min(1),
    repo: optionalText,
    branch: optionalText,
    /** git tag the source was checked out at (release builds, INS-80) */
    tag: optionalText,
    commit: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/)
      .nullable()
      .optional(),
    /** build time; may be unknown (null) for old binaries described by hand */
    built_at: z.iso.datetime({ offset: true }).nullable(),
    chip: z.enum(CHIPS),
    flash: z.object({
      size_mb: z.number().positive(),
      /** flash the partition table needs; may be smaller than size_mb */
      min_mb: z.number().positive().nullable().optional(),
      mode: z.enum(FLASH_MODES),
      freq: z.string().min(1),
    }),
    idf: optionalText,
    psram: z.boolean().optional(),
    features: z.array(z.string().regex(/^[a-z0-9_]+$/)).default([]),
    app_offset: z.number().int().nonnegative(),
    parts: z.array(PartSchema).min(1),
  })
  .superRefine((b, ctx) => {
    const issue = (message: string, path: (string | number)[] = ['parts']) => ctx.addIssue({ code: 'custom', message, path });
    if (b.source === 'pio' && b.env === null) issue('env fehlt (bei source "pio" Pflicht)', ['env']);
    if (b.source === 'pio' && b.built_at === null) issue('built_at fehlt (bei source "pio" Pflicht)', ['built_at']);
    const sorted = [...b.parts].sort((x, y) => x.offset - y.offset);

    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (prev.offset + prev.size > cur.offset) {
        issue(
          `Teile überlappen: ${prev.file} (bis 0x${(prev.offset + prev.size).toString(16)}) und ${cur.file} (ab 0x${cur.offset.toString(16)})`,
        );
      }
    }
    const roles = b.parts.map((p) => p.role);
    for (const r of PART_ROLES) {
      if (roles.filter((x) => x === r).length > 1) issue(`Rolle "${r}" kommt mehrfach vor`);
    }
    const app = b.parts.find((p) => p.role === 'app');
    if (!app) issue('Teil mit Rolle "app" (Firmware) fehlt');
    else if (app.offset !== b.app_offset)
      issue(`Firmware liegt bei 0x${app.offset.toString(16)}, app_offset ist 0x${b.app_offset.toString(16)}`);

    if (b.chip === 'ESP8266') {
      if (b.parts.length !== 1 || app?.offset !== 0) issue('ESP8266: genau ein Teil (Firmware ab 0x0) erwartet');
    } else {
      for (const r of ['bootloader', 'partitions', 'app'] as const) {
        if (!roles.includes(r)) issue(`${b.chip}: Teil "${r}" fehlt`);
      }
      const bl = b.parts.find((p) => p.role === 'bootloader');
      const expected = BOOTLOADER_OFFSET[b.chip];
      if (bl && bl.offset !== expected)
        issue(`${b.chip}: Bootloader muss bei 0x${expected.toString(16)} liegen, nicht bei 0x${bl.offset.toString(16)}`);
    }

    const flashBytes = b.flash.size_mb * 1024 * 1024;
    const last = sorted[sorted.length - 1];
    if (last && last.offset + last.size > flashBytes) issue(`Teile reichen über die Flash-Größe von ${b.flash.size_mb} MB hinaus`);
    if (b.flash.min_mb != null && b.flash.min_mb > b.flash.size_mb) {
      issue(`Partitionstabelle braucht ${b.flash.min_mb} MB, Flash hat nur ${b.flash.size_mb} MB`, ['flash', 'min_mb']);
    }
  });

export type BuildInfo = z.infer<typeof BuildInfoSchema>;
export type Part = z.infer<typeof PartSchema>;

/** Validate unknown JSON; returns readable German error lines instead of throwing. */
export function validateBuildInfo(data: unknown): { ok: true; value: BuildInfo } | { ok: false; errors: string[] } {
  const r = BuildInfoSchema.safeParse(data);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(Wurzel)'}: ${i.message}`) };
}
