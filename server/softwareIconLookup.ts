import * as simpleIcons from 'simple-icons';

export interface ResolvedSoftwareIcon {
  found: boolean;
  slug?: string;
  title?: string;
  hex?: string;
  svgPath?: string;
}

interface SimpleIconEntry {
  title: string;
  slug: string;
  hex: string;
  path: string;
}

let cachedCatalog: SimpleIconEntry[] | null = null;

function getCatalog(): SimpleIconEntry[] {
  if (cachedCatalog) return cachedCatalog;
  const entries: SimpleIconEntry[] = [];
  for (const val of Object.values(simpleIcons)) {
    if (
      val &&
      typeof val === 'object' &&
      'slug' in val &&
      'title' in val &&
      'path' in val &&
      'hex' in val
    ) {
      entries.push(val as SimpleIconEntry);
    }
  }
  cachedCatalog = entries;
  return entries;
}

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .replace(/\.(exe|bin|sh|js|py|app)$/i, '')
    .replace(/-headless|-worker|-daemon|-helper|-server|-cli$/i, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Searches the full 3,000+ icon simple-icons catalog for an unknown OS process name
 * so newly encountered software displays its authentic logo automatically.
 */
export function resolveSoftwareIconFromPack(query: string): ResolvedSoftwareIcon {
  const clean = normalizeName(query || '');
  if (clean.length < 2) return { found: false };

  const catalog = getCatalog();
  // 1. Exact slug or normalized title match
  for (const entry of catalog) {
    const slugNorm = normalizeName(entry.slug);
    const titleNorm = normalizeName(entry.title);
    if (slugNorm === clean || titleNorm === clean) {
      return {
        found: true,
        slug: entry.slug,
        title: entry.title,
        hex: `#${entry.hex}`,
        svgPath: entry.path,
      };
    }
  }

  // 2. Prefix/contains match for longer executable names (e.g., "ffmpeg-static" -> "ffmpeg")
  if (clean.length >= 3) {
    const candidate = catalog.find((entry) => {
      const s = normalizeName(entry.slug);
      return s.length >= 3 && (clean.startsWith(s) || (clean.length >= 4 && s.startsWith(clean)));
    });
    if (candidate) {
      return {
        found: true,
        slug: candidate.slug,
        title: candidate.title,
        hex: `#${candidate.hex}`,
        svgPath: candidate.path,
      };
    }
  }

  return { found: false };
}
