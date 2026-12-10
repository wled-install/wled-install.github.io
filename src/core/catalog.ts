import { z } from 'zod';
import { CHIPS } from './firmware/espImage';

/**
 * data/catalog.json: WHAT the site shows (lines, boards, releases, which package belongs where,
 * recommendations, texts DE/EN). Technical data stays in each package's build-info.json (INS-77).
 * Adding a board or firmware = one entry here (INS-63).
 */

const Text = z.object({ de: z.string().min(1), en: z.string().min(1) });
const Id = z.string().regex(/^[a-z0-9][a-z0-9_.-]*$/, 'ID: Kleinbuchstaben, Ziffern, . _ -');

export const CHANNELS = ['stable', 'nightly', 'old', 'exp'] as const;

export const CatalogSchema = z
  .object({
    schema: z.literal(1),
    lines: z.array(
      z.object({
        id: Id,
        name: Text,
        kind: z.enum(['standard', 'fork']),
        repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
        description: Text,
      }),
    ),
    boards: z.array(
      z.object({
        id: Id,
        name: z.string().min(1),
        chip: z.enum(CHIPS),
        spec: Text.nullable(),
        /** shown as ABC! card in step 1; others are reachable via the chip */
        featured: z.boolean(),
        /** image file under src/assets/boards/ without extension, or null; shown only if the file exists */
        image: z.string().nullable(),
        /** firmware id preselected for this board (settings included) */
        recommended: z.string().nullable(),
      }),
    ),
    releases: z.array(
      z.object({
        id: Id,
        line: Id,
        version: z.string().min(1),
        channel: z.enum(CHANNELS),
        /** release or build date (YYYY-MM-DD) if known */
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
        note: Text.nullable(),
      }),
    ),
    firmwares: z.array(
      z.object({
        /** package path below the firmware root: <line>/<version>/<release_name> */
        id: z.string().regex(/^[\w.-]+\/[\w.-]+\/[\w.-]+$/),
        release: Id,
        board: Id.nullable(),
        /** short description of the variant; technical data comes from build-info.json */
        label: Text,
        /** legacy URLs that must keep working (hard rule 1) */
        legacy: z.object({ download: z.string(), manifest: z.string(), manifest_noimprov: z.string() }).nullable(),
      }),
    ),
  })
  .superRefine((c, ctx) => {
    const err = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path });
    const dup = (ids: string[], what: string, key: string) => {
      const seen = new Set<string>();
      ids.forEach((id, i) => {
        if (seen.has(id)) err(`${what} "${id}" doppelt`, [key, i, 'id']);
        seen.add(id);
      });
    };
    dup(
      c.lines.map((x) => x.id),
      'Linie',
      'lines',
    );
    dup(
      c.boards.map((x) => x.id),
      'Board',
      'boards',
    );
    dup(
      c.releases.map((x) => x.id),
      'Release',
      'releases',
    );
    dup(
      c.firmwares.map((x) => x.id),
      'Firmware',
      'firmwares',
    );
    const lines = new Set(c.lines.map((x) => x.id));
    const releases = new Set(c.releases.map((x) => x.id));
    const boards = new Set(c.boards.map((x) => x.id));
    const fw = new Map(c.firmwares.map((x) => [x.id, x]));
    c.releases.forEach((r, i) => lines.has(r.line) || err(`unbekannte Linie "${r.line}"`, ['releases', i, 'line']));
    c.firmwares.forEach((f, i) => {
      if (!releases.has(f.release)) err(`unbekanntes Release "${f.release}"`, ['firmwares', i, 'release']);
      if (f.board && !boards.has(f.board)) err(`unbekanntes Board "${f.board}"`, ['firmwares', i, 'board']);
    });
    c.boards.forEach((b, i) => {
      if (!b.recommended) {
        if (b.featured) err('hervorgehobenes Board braucht eine Empfehlung', ['boards', i, 'recommended']);
        return;
      }
      const f = fw.get(b.recommended);
      if (!f) err(`empfohlene Firmware "${b.recommended}" fehlt`, ['boards', i, 'recommended']);
      else if (f.board !== b.id) err(`empfohlene Firmware gehört zu Board "${f.board}", nicht "${b.id}"`, ['boards', i, 'recommended']);
    });
  });

export type Catalog = z.infer<typeof CatalogSchema>;

export function validateCatalog(data: unknown): { ok: true; value: Catalog } | { ok: false; errors: string[] } {
  const r = CatalogSchema.safeParse(data);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(Wurzel)'}: ${i.message}`) };
}
