import {
  siApache,
  siCaddy,
  siCloudflare,
  siDebian,
  siDiscord,
  siDocker,
  siElectron,
  siEsbuild,
  siFirefox,
  siGit,
  siGithub,
  siGnubash,
  siGo,
  siGooglechrome,
  siGooglegemini,
  siGraphql,
  siKubernetes,
  siLinux,
  siMariadb,
  siMongodb,
  siMysql,
  siNextdotjs,
  siNginx,
  siNodedotjs,
  siNpm,
  siOpenjdk,
  siPhp,
  siPnpm,
  siPodman,
  siPostgresql,
  siPostman,
  siPython,
  siReact,
  siRedis,
  siRuby,
  siRust,
  siSafari,
  siSqlite,
  siTelegram,
  siTypescript,
  siUbuntu,
  siVite,
  siWebpack,
  siYarn,
} from 'simple-icons';

export type SoftwareIconKey =
  | 'nodejs'
  | 'chromium'
  | 'python'
  | 'database'
  | 'webserver'
  | 'container'
  | 'build'
  | 'terminal'
  | 'cpu'
  | 'memory'
  | 'disk'
  | 'network'
  | 'brain'
  | 'bot'
  | 'workflow'
  | 'shield'
  | 'task'
  | 'tool'
  | 'core';

export interface SoftwareAppBadge {
  id: string;
  label: string;
  shortCode: string;
  colorHex: string;
  iconKey: SoftwareIconKey;
  /** Official 24x24 filled SVG path (from simple-icons or resolved dynamically). */
  svgPath?: string;
  /** Clean 24x24 stroked SVG paths for hardware/Dhiyami vector glyphs (used when svgPath is absent). */
  strokePaths?: string[];
  /** Authentic multi-color brand icon override ('chrome' 4-tone ring, 'python' twin snakes). */
  multiColor?: 'chrome' | 'python';
  /** True when the icon came from an unknown/generic fallback so the UI may fetch an exact match online. */
  needsLookup?: boolean;
  /** Raw process name used for dynamic server-side icon catalog lookup. */
  lookupQuery?: string;
}

/**
 * Clean 24x24 stroked vector paths used identically in both 2D React SVG and 3D Three.js Path2D.
 * Zero short-code letters — every node renders a crisp recognizable icon graphic.
 */
const VECTOR_STROKES = {
  core: [
    'M12 2 4 6.5v11L12 22l8-4.5v-11L12 2Z',
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
    'M12 2v6M12 16v6M4 6.5l4.5 3M15.5 14.5 20 17.5M20 6.5l-4.5 3M8.5 14.5 4 17.5',
  ],
  cpu: [
    'M6 6h12v12H6z',
    'M9 9h6v6H9z',
    'M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4',
  ],
  memory: [
    'M2 7h20v8H2z',
    'M6 10h2v2H6zM11 10h2v2h-2zM16 10h2v2h-2z',
    'M5 15v3M9 15v3M15 15v3M19 15v3',
  ],
  disk: [
    'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
    'M2 13h20',
    'M6 16h.01M10 16h.01',
  ],
  network: [
    'M2 8.5a15 15 0 0 1 20 0',
    'M5.5 12a10 10 0 0 1 13 0',
    'M9 15.5a5 5 0 0 1 6 0',
    'M12 19a1 1 0 1 0 0 .01',
  ],
  brain: [
    'M9.5 4a3.5 3.5 0 0 0-3.4 2.7A3 3 0 0 0 4 9.5c0 1.2.7 2.3 1.8 2.8A3.2 3.2 0 0 0 7 18c1.1 1.2 2.8 1.5 4.2.8.3-.2.8-.6.8-1V5.5A2.5 2.5 0 0 0 9.5 4Z',
    'M14.5 4a3.5 3.5 0 0 1 3.4 2.7A3 3 0 0 1 20 9.5c0 1.2-.7 2.3-1.8 2.8A3.2 3.2 0 0 1 17 18c-1.1 1.2-2.8 1.5-4.2.8-.3-.2-.8-.6-.8-1V5.5A2.5 2.5 0 0 1 14.5 4Z',
  ],
  bot: [
    'M12 3v3',
    'M5 8h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
    'M9 13h.01M15 13h.01',
    'M2 13h1M21 13h1',
    'M9 16.5h6',
  ],
  workflow: [
    'M6 3v12',
    'M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    'M6 9a9 9 0 0 0 9-9',
    'M18 9c0 5-3 7-9 7',
  ],
  shield: [
    'M12 2 4 5.5v6c0 5 3.4 9.5 8 10.5 4.6-1 8-5.5 8-10.5v-6L12 2Z',
    'M12 8v5',
    'M12 16h.01',
  ],
  task: [
    'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
    'M8.5 12.2 11 14.7l4.8-5',
  ],
  tool: [
    'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z',
  ],
  terminal: [
    'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z',
    'M7 10l3 2.5-3 2.5',
    'M12 15h4',
  ],
};

interface BrandRule {
  match: RegExp;
  id: string;
  label: string;
  shortCode: string;
  iconKey: SoftwareIconKey;
  colorHex: string;
  svgPath: string;
  multiColor?: 'chrome' | 'python';
}

const BRAND_RULES: BrandRule[] = [
  { match: /chrom|google-chrome/, id: 'chromium', label: 'Chromium', shortCode: 'CR', iconKey: 'chromium', colorHex: '#4285F4', svgPath: siGooglechrome.path, multiColor: 'chrome' },
  { match: /\bnode(js)?\b/, id: 'nodejs', label: 'Node.js', shortCode: 'JS', iconKey: 'nodejs', colorHex: `#${siNodedotjs.hex}`, svgPath: siNodedotjs.path },
  { match: /python|uvicorn|gunicorn|pytest/, id: 'python', label: 'Python', shortCode: 'PY', iconKey: 'python', colorHex: `#${siPython.hex}`, svgPath: siPython.path, multiColor: 'python' },
  { match: /postgres|psql|pg_/, id: 'postgresql', label: 'PostgreSQL', shortCode: 'PG', iconKey: 'database', colorHex: `#${siPostgresql.hex}`, svgPath: siPostgresql.path },
  { match: /maria/, id: 'mariadb', label: 'MariaDB', shortCode: 'MD', iconKey: 'database', colorHex: `#${siMariadb.hex}`, svgPath: siMariadb.path },
  { match: /mysql|mysqld/, id: 'mysql', label: 'MySQL', shortCode: 'MY', iconKey: 'database', colorHex: `#${siMysql.hex}`, svgPath: siMysql.path },
  { match: /redis/, id: 'redis', label: 'Redis', shortCode: 'RD', iconKey: 'database', colorHex: `#${siRedis.hex}`, svgPath: siRedis.path },
  { match: /mongo/, id: 'mongodb', label: 'MongoDB', shortCode: 'MG', iconKey: 'database', colorHex: `#${siMongodb.hex}`, svgPath: siMongodb.path },
  { match: /sqlite/, id: 'sqlite', label: 'SQLite', shortCode: 'SQ', iconKey: 'database', colorHex: `#${siSqlite.hex}`, svgPath: siSqlite.path },
  { match: /nginx/, id: 'nginx', label: 'Nginx', shortCode: 'NX', iconKey: 'webserver', colorHex: `#${siNginx.hex}`, svgPath: siNginx.path },
  { match: /apache|httpd/, id: 'apache', label: 'Apache', shortCode: 'AP', iconKey: 'webserver', colorHex: `#${siApache.hex}`, svgPath: siApache.path },
  { match: /caddy/, id: 'caddy', label: 'Caddy', shortCode: 'CD', iconKey: 'webserver', colorHex: `#${siCaddy.hex}`, svgPath: siCaddy.path },
  { match: /docker|containerd/, id: 'docker', label: 'Docker', shortCode: 'DK', iconKey: 'container', colorHex: `#${siDocker.hex}`, svgPath: siDocker.path },
  { match: /podman/, id: 'podman', label: 'Podman', shortCode: 'PM', iconKey: 'container', colorHex: `#${siPodman.hex}`, svgPath: siPodman.path },
  { match: /kube|k3s|kubectl/, id: 'kubernetes', label: 'Kubernetes', shortCode: 'K8', iconKey: 'container', colorHex: `#${siKubernetes.hex}`, svgPath: siKubernetes.path },
  { match: /esbuild/, id: 'esbuild', label: 'esbuild', shortCode: 'ES', iconKey: 'build', colorHex: `#${siEsbuild.hex}`, svgPath: siEsbuild.path },
  { match: /\bvite\b/, id: 'vite', label: 'Vite', shortCode: 'VT', iconKey: 'build', colorHex: `#${siVite.hex}`, svgPath: siVite.path },
  { match: /webpack/, id: 'webpack', label: 'Webpack', shortCode: 'WP', iconKey: 'build', colorHex: `#${siWebpack.hex}`, svgPath: siWebpack.path },
  { match: /\bpnpm\b/, id: 'pnpm', label: 'pnpm', shortCode: 'PN', iconKey: 'build', colorHex: `#${siPnpm.hex}`, svgPath: siPnpm.path },
  { match: /\byarn\b/, id: 'yarn', label: 'Yarn', shortCode: 'YN', iconKey: 'build', colorHex: `#${siYarn.hex}`, svgPath: siYarn.path },
  { match: /\bnpm\b|\bnpx\b/, id: 'npm', label: 'npm', shortCode: 'NP', iconKey: 'build', colorHex: `#${siNpm.hex}`, svgPath: siNpm.path },
  { match: /\btsc\b|typescript|tsx/, id: 'typescript', label: 'TypeScript', shortCode: 'TS', iconKey: 'build', colorHex: `#${siTypescript.hex}`, svgPath: siTypescript.path },
  { match: /nextjs|\bnext\b/, id: 'nextjs', label: 'Next.js', shortCode: 'NX', iconKey: 'webserver', colorHex: '#38bdf8', svgPath: siNextdotjs.path },
  { match: /\breact\b/, id: 'react', label: 'React', shortCode: 'RC', iconKey: 'build', colorHex: `#${siReact.hex}`, svgPath: siReact.path },
  { match: /electron/, id: 'electron', label: 'Electron', shortCode: 'EL', iconKey: 'chromium', colorHex: `#${siElectron.hex}`, svgPath: siElectron.path },
  { match: /firefox/, id: 'firefox', label: 'Firefox', shortCode: 'FF', iconKey: 'chromium', colorHex: `#${siFirefox.hex}`, svgPath: siFirefox.path },
  { match: /safari/, id: 'safari', label: 'Safari', shortCode: 'SF', iconKey: 'chromium', colorHex: `#${siSafari.hex}`, svgPath: siSafari.path },
  { match: /\bbash\b|\bsh\b|\bzsh\b|shell/, id: 'bash', label: 'Shell', shortCode: 'SH', iconKey: 'terminal', colorHex: '#4EAA25', svgPath: siGnubash.path },
  { match: /github/, id: 'github', label: 'GitHub', shortCode: 'GH', iconKey: 'build', colorHex: '#e2e8f0', svgPath: siGithub.path },
  { match: /\bgit\b/, id: 'git', label: 'Git', shortCode: 'GT', iconKey: 'build', colorHex: `#${siGit.hex}`, svgPath: siGit.path },
  { match: /ubuntu/, id: 'ubuntu', label: 'Ubuntu', shortCode: 'UB', iconKey: 'terminal', colorHex: `#${siUbuntu.hex}`, svgPath: siUbuntu.path },
  { match: /debian/, id: 'debian', label: 'Debian', shortCode: 'DB', iconKey: 'terminal', colorHex: `#${siDebian.hex}`, svgPath: siDebian.path },
  { match: /linux|systemd|kworker|init/, id: 'linux', label: 'Linux', shortCode: 'LX', iconKey: 'terminal', colorHex: '#f59e0b', svgPath: siLinux.path },
  { match: /cloudflare|cloudflared/, id: 'cloudflare', label: 'Cloudflare', shortCode: 'CF', iconKey: 'network', colorHex: `#${siCloudflare.hex}`, svgPath: siCloudflare.path },
  { match: /graphql/, id: 'graphql', label: 'GraphQL', shortCode: 'GQ', iconKey: 'database', colorHex: `#${siGraphql.hex}`, svgPath: siGraphql.path },
  { match: /postman/, id: 'postman', label: 'Postman', shortCode: 'PM', iconKey: 'tool', colorHex: `#${siPostman.hex}`, svgPath: siPostman.path },
  { match: /discord/, id: 'discord', label: 'Discord', shortCode: 'DC', iconKey: 'network', colorHex: `#${siDiscord.hex}`, svgPath: siDiscord.path },
  { match: /telegram/, id: 'telegram', label: 'Telegram', shortCode: 'TG', iconKey: 'network', colorHex: `#${siTelegram.hex}`, svgPath: siTelegram.path },
  { match: /\brust\b|rustc|cargo/, id: 'rust', label: 'Rust', shortCode: 'RS', iconKey: 'build', colorHex: '#f97316', svgPath: siRust.path },
  { match: /\bgo\b|golang/, id: 'go', label: 'Go', shortCode: 'GO', iconKey: 'build', colorHex: `#${siGo.hex}`, svgPath: siGo.path },
  { match: /\bphp\b/, id: 'php', label: 'PHP', shortCode: 'PH', iconKey: 'webserver', colorHex: `#${siPhp.hex}`, svgPath: siPhp.path },
  { match: /\bruby\b|puma|rails/, id: 'ruby', label: 'Ruby', shortCode: 'RB', iconKey: 'webserver', colorHex: `#${siRuby.hex}`, svgPath: siRuby.path },
  { match: /\bjava\b|openjdk|jvm/, id: 'java', label: 'Java', shortCode: 'JV', iconKey: 'build', colorHex: '#ef4444', svgPath: siOpenjdk.path },
  { match: /gemini/, id: 'gemini', label: 'Gemini AI', shortCode: 'GM', iconKey: 'brain', colorHex: `#${siGooglegemini.hex}`, svgPath: siGooglegemini.path },
];

/**
 * Identifies the concrete running software, runtime, or subsystem represented
 * by a graph node so both the 2D Node Map and 3D Scanner display real brand icons.
 */
export function identifySoftwareApp(params: {
  id: string;
  title: string;
  layer: string;
  shape: string;
  category?: string;
}): SoftwareAppBadge {
  const { id, title, layer, shape, category } = params;
  const lowerTitle = (title || '').toLowerCase();
  const lowerCat = (category || '').toLowerCase();

  // Direct Dhiyami / System subsystem IDs
  if (id === 'core:dhiyami') {
    return { id: 'dhiyami', label: 'Dhiyami Core', shortCode: 'DH', colorHex: '#06b6d4', iconKey: 'core', strokePaths: VECTOR_STROKES.core };
  }
  if (id === 'learn:auto-engine') {
    return { id: 'autolearn', label: 'Auto-Learn AI', shortCode: 'AI', colorHex: '#10b981', iconKey: 'brain', strokePaths: VECTOR_STROKES.brain };
  }
  if (id === 'sys:cpu') {
    return { id: 'cpu', label: 'CPU Scheduler', shortCode: 'CPU', colorHex: '#14b8a6', iconKey: 'cpu', strokePaths: VECTOR_STROKES.cpu };
  }
  if (id === 'sys:memory') {
    return { id: 'memory', label: 'RAM & V8 Heap', shortCode: 'RAM', colorHex: '#06b6d4', iconKey: 'memory', strokePaths: VECTOR_STROKES.memory };
  }
  if (id === 'sys:disk') {
    return { id: 'disk', label: 'Disk Storage', shortCode: 'FS', colorHex: '#38bdf8', iconKey: 'disk', strokePaths: VECTOR_STROKES.disk };
  }
  if (id === 'sys:network') {
    return { id: 'network', label: 'Network Stack', shortCode: 'NET', colorHex: '#10b981', iconKey: 'network', strokePaths: VECTOR_STROKES.network };
  }
  if (id === 'sys:runtime') {
    return { id: 'node-runtime', label: 'Node.js', shortCode: 'JS', colorHex: `#${siNodedotjs.hex}`, iconKey: 'nodejs', svgPath: siNodedotjs.path };
  }

  // Real OS processes detected by executable name (matches 40+ official simple-icons brands!)
  if (id.startsWith('sys:proc:') || lowerCat === 'os_process') {
    for (const rule of BRAND_RULES) {
      if (rule.match.test(lowerTitle)) {
        return {
          id: rule.id,
          label: rule.label,
          shortCode: rule.shortCode,
          colorHex: rule.colorHex,
          iconKey: rule.iconKey,
          svgPath: rule.svgPath,
          multiColor: rule.multiColor,
        };
      }
    }
    return {
      id: `os-unknown:${lowerTitle.replace(/[^a-z0-9]/g, '') || 'proc'}`,
      label: title || 'OS Process',
      shortCode: 'OS',
      colorHex: '#64748b',
      iconKey: 'terminal',
      strokePaths: VECTOR_STROKES.terminal,
      needsLookup: true,
      lookupQuery: title,
    };
  }

  // Dhiyami functional modules
  if (id.startsWith('agent:') || (layer === 'intelligence' && shape === 'diamond')) {
    return { id: 'agent', label: 'AI Agent', shortCode: 'AG', colorHex: '#6366f1', iconKey: 'bot', strokePaths: VECTOR_STROKES.bot };
  }
  if (id.startsWith('wf:') || layer === 'orchestration') {
    return { id: 'workflow', label: 'Workflow', shortCode: 'WF', colorHex: '#0ea5e9', iconKey: 'workflow', strokePaths: VECTOR_STROKES.workflow };
  }
  if (id.startsWith('approval:') || shape === 'shield') {
    return { id: 'security-gate', label: 'Safety Gate', shortCode: 'SG', colorHex: '#f59e0b', iconKey: 'shield', strokePaths: VECTOR_STROKES.shield };
  }
  if (id.startsWith('task:') || shape === 'ticket') {
    return { id: 'task', label: 'Task Queue', shortCode: 'TK', colorHex: '#38bdf8', iconKey: 'task', strokePaths: VECTOR_STROKES.task };
  }
  return { id: 'tool', label: 'Tool Runner', shortCode: 'TL', colorHex: '#8b5cf6', iconKey: 'tool', strokePaths: VECTOR_STROKES.tool };
}

/**
 * Shared vector canvas renderer used by Three.js 3D sprite badges.
 * Draws the authentic official SVG logo (including multi-color Chrome/Chromium & Python)
 * or crisp hardware/Dhiyami stroked vector icons — never plain letter abbreviations!
 */
export function drawSoftwareIconToCanvas(
  ctx: CanvasRenderingContext2D,
  badge: SoftwareAppBadge,
  x: number,
  y: number,
  iconSize: number
): void {
  ctx.save();
  ctx.translate(x, y);
  const scale = iconSize / 24;
  ctx.scale(scale, scale);

  if (badge.multiColor === 'chrome') {
    // Authentic 4-color Google Chrome / Chromium circular emblem
    const drawSector = (startDeg: number, endDeg: number, color: string) => {
      ctx.beginPath();
      ctx.moveTo(12, 12);
      ctx.arc(12, 12, 10.5, (startDeg * Math.PI) / 180, (endDeg * Math.PI) / 180);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    drawSector(-150, -30, '#EA4335'); // Red top
    drawSector(-30, 90, '#FBBC05'); // Yellow right
    drawSector(90, 210, '#34A853'); // Green left
    // Outer ring clipping polish & center white/blue iris
    ctx.beginPath();
    ctx.arc(12, 12, 5.4, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(12, 12, 4.1, 0, Math.PI * 2);
    ctx.fillStyle = '#4285F4';
    ctx.fill();
  } else if (badge.multiColor === 'python' && badge.svgPath && typeof Path2D !== 'undefined') {
    // Authentic dual-tone Python blue & gold emblem via gradient clip
    const path = new Path2D(badge.svgPath);
    const grad = ctx.createLinearGradient(2, 2, 22, 22);
    grad.addColorStop(0, '#3776AB');
    grad.addColorStop(0.5, '#3776AB');
    grad.addColorStop(0.55, '#FFD43B');
    grad.addColorStop(1, '#FFD43B');
    ctx.fillStyle = grad;
    ctx.fill(path);
  } else if (badge.svgPath && typeof Path2D !== 'undefined') {
    const path = new Path2D(badge.svgPath);
    ctx.fillStyle = badge.colorHex;
    ctx.fill(path);
  } else if (badge.strokePaths && typeof Path2D !== 'undefined') {
    ctx.strokeStyle = badge.colorHex;
    ctx.lineWidth = 2.05;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const d of badge.strokePaths) {
      ctx.stroke(new Path2D(d));
    }
  }

  ctx.restore();
}
