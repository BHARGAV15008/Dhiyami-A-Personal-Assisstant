import type { SecurityFinding } from './rules';

export interface ModernAuditReport {
  domain: 'openapi' | 'graphql' | 'sbom' | 'container_k8s';
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  itemsChecked: number;
  summary: { critical: number; high: number; medium: number; low: number };
  findings: SecurityFinding[];
  passed: string[];
  detectedFormat: string;
}

function finalizeReport(
  domain: ModernAuditReport['domain'],
  detectedFormat: string,
  itemsChecked: number,
  rawScore: number,
  findings: SecurityFinding[],
  passed: string[]
): ModernAuditReport {
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const grade: ModernAuditReport['grade'] =
    score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : 'F';
  const summary = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) {
    if (f.severity !== 'info') summary[f.severity] += 1;
  }
  return { domain, score, grade, itemsChecked, summary, findings, passed, detectedFormat };
}

/**
 * Passive defensive security audit of an OpenAPI 3.x or Swagger 2.x JSON specification.
 * Checks authentication defaults, transport schemes, schema bounds, OAuth scopes,
 * rate-limit documentation (429), and sensitive response fields.
 */
export function auditOpenApiSpec(rawSpec: string): ModernAuditReport {
  const trimmed = rawSpec.trim();
  if (!trimmed) {
    throw new Error('OpenAPI specification JSON cannot be empty.');
  }

  let doc: Record<string, unknown>;
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('OpenAPI spec must be a JSON object.');
    }
    doc = parsed as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('JSON object')
        ? err.message
        : 'OpenAPI audit expects valid JSON (OpenAPI 3.x or Swagger 2.x).'
    );
  }

  const version = String(doc.openapi ?? doc.swagger ?? 'unknown');
  const format = version.startsWith('3') ? `OpenAPI ${version}` : version.startsWith('2') ? `Swagger ${version}` : 'OpenAPI JSON';
  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;
  let itemsChecked = 0;

  // 1. Server transport URLs
  const servers = Array.isArray(doc.servers) ? (doc.servers as Array<{ url?: string }>) : [];
  for (const srv of servers) {
    const url = String(srv?.url ?? '').trim();
    if (!url) continue;
    itemsChecked += 1;
    if (/^http:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(url)) {
      score -= 18;
      findings.push({
        id: `oas-http-${url}`,
        severity: 'high',
        title: 'Server URL uses plaintext HTTP instead of HTTPS',
        evidence: url,
        fix: 'Switch all production and staging server URLs to https:// and enforce HSTS.',
      });
    } else if (/^https:\/\//i.test(url)) {
      passed.push(`Server URL enforces HTTPS (${url}).`);
    }
  }

  // 2. Security schemes & global security
  const components = (doc.components ?? {}) as Record<string, unknown>;
  const secSchemes = (components.securitySchemes ?? doc.securityDefinitions ?? {}) as Record<string, Record<string, unknown>>;
  const schemeNames = Object.keys(secSchemes);
  const globalSecurity = Array.isArray(doc.security) ? doc.security : [];

  if (schemeNames.length === 0) {
    score -= 22;
    findings.push({
      id: 'oas-no-sec-schemes',
      severity: 'critical',
      title: 'No securitySchemes defined in API specification',
      evidence: 'components.securitySchemes is empty',
      fix: 'Define explicit authentication schemes (OAuth2, OpenID Connect, or Bearer JWT) under components.securitySchemes.',
    });
  } else {
    passed.push(`Defined ${schemeNames.length} security scheme(s): ${schemeNames.join(', ')}.`);
    for (const [name, scheme] of Object.entries(secSchemes)) {
      const sType = String(scheme?.type ?? '').toLowerCase();
      if (sType === 'http' && String(scheme?.scheme ?? '').toLowerCase() === 'basic') {
        score -= 12;
        findings.push({
          id: `oas-basic-auth-${name}`,
          severity: 'medium',
          title: `Security scheme "${name}" relies on HTTP Basic authentication`,
          evidence: `type: http, scheme: basic`,
          fix: 'Prefer OAuth 2.1, OpenID Connect, or short-lived signed JWT tokens with MFA over Basic auth.',
        });
      }
      if (sType === 'apikey' && String(scheme?.in ?? '').toLowerCase() === 'query') {
        score -= 14;
        findings.push({
          id: `oas-query-apikey-${name}`,
          severity: 'high',
          title: `API key "${name}" is passed via URL query string`,
          evidence: `type: apiKey, in: query`,
          fix: 'Move API keys to request headers (e.g., Authorization or X-API-Key) to avoid leaks in proxy/access logs.',
        });
      }
      // Check overly broad OAuth scopes
      const flows = (scheme?.flows ?? {}) as Record<string, { scopes?: Record<string, string> }>;
      for (const [flowName, flow] of Object.entries(flows)) {
        const scopes = Object.keys(flow?.scopes ?? {});
        const broad = scopes.filter((sc) => /^(\*|admin|all|write:all|root)$/i.test(sc));
        if (broad.length > 0) {
          score -= 10;
          findings.push({
            id: `oas-broad-scope-${name}-${flowName}`,
            severity: 'medium',
            title: `OAuth flow "${flowName}" defines overly broad scope(s)`,
            evidence: `Scopes: ${broad.join(', ')}`,
            fix: 'Split broad scopes into fine-grained least-privilege resource scopes (e.g., orders:read, orders:write).',
          });
        }
      }
    }
  }

  // 3. Operations check (auth, 429 rate-limits, deprecated endpoints)
  const paths = (doc.paths ?? {}) as Record<string, Record<string, Record<string, unknown>>>;
  const mutatingMethods = new Set(['post', 'put', 'patch', 'delete']);
  let unauthMutating = 0;
  let missing429 = 0;
  let deprecatedCount = 0;

  for (const [route, methods] of Object.entries(paths)) {
    if (!methods || typeof methods !== 'object') continue;
    for (const [method, op] of Object.entries(methods)) {
      const m = method.toLowerCase();
      if (!['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(m)) continue;
      if (!op || typeof op !== 'object') continue;
      itemsChecked += 1;

      const opSec = Array.isArray(op.security) ? op.security : null;
      const explicitlyPublic = opSec !== null && opSec.length === 0;
      const hasEffectiveAuth = opSec ? opSec.length > 0 : globalSecurity.length > 0;

      if (mutatingMethods.has(m) && (explicitlyPublic || !hasEffectiveAuth)) {
        unauthMutating += 1;
        if (unauthMutating <= 5) {
          score -= 12;
          findings.push({
            id: `oas-unauth-${m}-${route}`,
            severity: 'high',
            title: `Mutating endpoint ${m.toUpperCase()} ${route} lacks documented authentication`,
            evidence: explicitlyPublic ? 'security: [] overrides global policy' : 'No global or operation security requirement',
            fix: 'Require explicit server-side authentication and object-level authorization checks on state-changing routes.',
          });
        }
      }

      const responses = (op.responses ?? {}) as Record<string, unknown>;
      if (!responses['429']) {
        missing429 += 1;
      }

      if (op.deprecated === true) {
        deprecatedCount += 1;
      }
    }
  }

  if (itemsChecked > 0 && missing429 > 0) {
    score -= Math.min(12, missing429 * 3);
    findings.push({
      id: 'oas-missing-429',
      severity: 'medium',
      title: `${missing429} operation(s) do not document HTTP 429 rate limiting`,
      evidence: `No "429" response schema found on ${missing429}/${itemsChecked} endpoints`,
      fix: 'Apply per-identity rate limits and document 429 Too Many Requests with Retry-After headers (OWASP API4).',
    });
  } else if (itemsChecked > 0) {
    passed.push('All documented operations include HTTP 429 rate-limit responses.');
  }

  if (deprecatedCount > 0) {
    score -= 6;
    findings.push({
      id: 'oas-deprecated-ops',
      severity: 'low',
      title: `${deprecatedCount} deprecated operation(s) still exposed in inventory`,
      evidence: `Found ${deprecatedCount} endpoint(s) marked deprecated: true`,
      fix: 'Track sunset dates and decommission legacy endpoints to reduce Improper Inventory Management risk (OWASP API9).',
    });
  }

  // 4. Response schema sensitive field leakage check
  const serialized = JSON.stringify(components.schemas ?? {});
  const sensitiveMatches = Array.from(
    new Set(
      (serialized.match(/"(password|passwordHash|secret|clientSecret|privateKey|apiKey|ssn|accessToken)"\s*:/gi) ?? [])
        .map((m) => m.replace(/["\s:]/g, ''))
    )
  );
  if (sensitiveMatches.length > 0) {
    score -= 12;
    findings.push({
      id: 'oas-sensitive-fields',
      severity: 'medium',
      title: 'Component schemas reference sensitive credential/PII field names',
      evidence: `Fields: ${sensitiveMatches.slice(0, 8).join(', ')}`,
      fix: 'Confirm sensitive fields are strictly writeOnly in request schemas and omitted from API responses (OWASP API3).',
    });
  }

  return finalizeReport('openapi', format, itemsChecked, score, findings, passed);
}

/**
 * Passive defensive security audit of a GraphQL SDL schema, config JSON, or sample query.
 * Detects production introspection/debug flags, excessive query depth, alias amplification,
 * unguarded mutations, and unbounded list fields.
 */
export function auditGraphqlPosture(rawInput: string): ModernAuditReport {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('GraphQL config, schema, or query input cannot be empty.');
  }

  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;
  let itemsChecked = 0;

  const isJson = trimmed.startsWith('{');
  const format = isJson
    ? 'GraphQL Config JSON'
    : /\btype\s+(Query|Mutation|Subscription)\b/.test(trimmed)
      ? 'GraphQL SDL Schema'
      : 'GraphQL Operation / Snippet';

  // 1. Introspection, playground, debug flags
  if (/introspection["']?\s*:\s*true/i.test(trimmed)) {
    itemsChecked += 1;
    score -= 18;
    findings.push({
      id: 'gql-introspection-enabled',
      severity: 'high',
      title: 'GraphQL introspection enabled',
      evidence: 'introspection: true',
      fix: 'Disable introspection in production environments to limit unnecessary schema discovery.',
    });
  } else if (/introspection["']?\s*:\s*false/i.test(trimmed)) {
    itemsChecked += 1;
    passed.push('GraphQL introspection is explicitly disabled.');
  }

  if (/(playground|graphiql)["']?\s*:\s*true/i.test(trimmed)) {
    itemsChecked += 1;
    score -= 12;
    findings.push({
      id: 'gql-playground-enabled',
      severity: 'medium',
      title: 'Interactive GraphQL Playground / GraphiQL enabled',
      evidence: 'playground/graphiql: true',
      fix: 'Disable interactive explorers in production or place them behind VPN/SSO.',
    });
  }

  if (/(debug|includeStacktraceInErrorResponses|formatError.*stack)["']?\s*:\s*true/i.test(trimmed)) {
    itemsChecked += 1;
    score -= 14;
    findings.push({
      id: 'gql-debug-errors',
      severity: 'medium',
      title: 'GraphQL debug stack traces exposed in errors',
      evidence: 'debug / stacktrace option enabled',
      fix: 'Mask internal exceptions in production responses and log detailed traces strictly server-side.',
    });
  }

  // 2. Depth limiting config or query nesting depth
  const depthConfigMatch = trimmed.match(/depthLimit["']?\s*:\s*(\d+)/i);
  if (depthConfigMatch) {
    itemsChecked += 1;
    const limit = Number(depthConfigMatch[1]);
    if (limit > 8) {
      score -= 12;
      findings.push({
        id: 'gql-high-depth-limit',
        severity: 'medium',
        title: `GraphQL depthLimit (${limit}) is permissive`,
        evidence: `depthLimit: ${limit}`,
        fix: 'Keep maximum query depth at 5–7 for typical client UIs and pair with query cost analysis.',
      });
    } else {
      passed.push(`Depth limit configured safely (${limit}).`);
    }
  }

  // Measure brace nesting depth in query/schema
  let depth = 0;
  let maxDepth = 0;
  for (const ch of trimmed) {
    if (ch === '{') {
      depth += 1;
      if (depth > maxDepth) maxDepth = depth;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  if (!isJson && maxDepth > 0) {
    itemsChecked += 1;
    if (maxDepth > 6) {
      score -= 20;
      findings.push({
        id: 'gql-deep-nesting',
        severity: 'high',
        title: `Deeply nested GraphQL operation detected (depth ${maxDepth})`,
        evidence: `Brace nesting depth reached ${maxDepth} levels`,
        fix: 'Enforce a strict server-side query depth limit (e.g., max 6) and cost budget to prevent circular-query DoS.',
      });
    } else {
      passed.push(`Operation nesting depth is within safe baseline (${maxDepth}).`);
    }
  }

  // 3. Alias amplification check
  const aliasMatches = trimmed.match(/\b[a-zA-Z_]\w*\s*:\s*[a-zA-Z_]\w*\s*[\({]/g) ?? [];
  if (!isJson && aliasMatches.length >= 4) {
    itemsChecked += 1;
    score -= 16;
    findings.push({
      id: 'gql-alias-amplification',
      severity: 'high',
      title: `Multiple aliased fields detected (${aliasMatches.length}) — potential batching/cost amplification`,
      evidence: aliasMatches.slice(0, 4).join(', '),
      fix: 'Limit alias count and enforce per-operation complexity scoring and persisted queries.',
    });
  }

  // 4. Schema Mutation authorization & unbounded list checks
  const mutationBlock = trimmed.match(/type\s+Mutation\s*\{([\s\S]*?)\}/);
  if (mutationBlock) {
    const lines = mutationBlock[1]
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    itemsChecked += lines.length;
    const unguarded = lines.filter((l) => !/@(auth|authenticated|requiresRole|hasRole|guard)\b/i.test(l));
    if (unguarded.length > 0) {
      score -= Math.min(24, unguarded.length * 8);
      findings.push({
        id: 'gql-unguarded-mutations',
        severity: 'high',
        title: `${unguarded.length} Mutation field(s) lack visible authorization directive`,
        evidence: unguarded.slice(0, 3).join(' | '),
        fix: 'Enforce server-side resolver authorization and explicit @auth directives on every mutation.',
      });
    } else if (lines.length > 0) {
      passed.push('All Mutation fields declare authorization directives.');
    }
  }

  const unboundedLists = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^\w+\s*:\s*\[\s*\w+!?\s*\]!?$/.test(l));
  if (unboundedLists.length > 0) {
    itemsChecked += unboundedLists.length;
    score -= Math.min(12, unboundedLists.length * 4);
    findings.push({
      id: 'gql-unbounded-lists',
      severity: 'medium',
      title: `${unboundedLists.length} list field(s) lack pagination arguments`,
      evidence: unboundedLists.slice(0, 3).join(' | '),
      fix: 'Add mandatory pagination args (e.g., first: Int = 20, after: String) with server-side maximum caps.',
    });
  }

  if (itemsChecked === 0) itemsChecked = 1;
  return finalizeReport('graphql', format, itemsChecked, score, findings, passed);
}

const LEGACY_PACKAGE_NOTES: Record<string, { severity: SecurityFinding['severity']; note: string }> = {
  request: { severity: 'medium', note: 'Deprecated since 2020 with no security updates. Migrate to native fetch or undici.' },
  'event-stream': { severity: 'critical', note: 'Historically targeted in supply-chain compromise. Verify exact provenance and migrate away if unnecessary.' },
  'node-uuid': { severity: 'low', note: 'Deprecated package. Replace with built-in crypto.randomUUID() or maintained uuid package.' },
  moment: { severity: 'low', note: 'In maintenance mode with large bundle footprint. Consider Intl.DateTimeFormat or date-fns/Temporal.' },
};

/**
 * Passive defensive supply-chain / SBOM audit for package.json, CycloneDX JSON, or requirements.txt.
 */
export function auditSbomDependencies(rawManifest: string): ModernAuditReport {
  const trimmed = rawManifest.trim();
  if (!trimmed) {
    throw new Error('Manifest or SBOM input cannot be empty.');
  }

  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;
  let itemsChecked = 0;

  // Try JSON (package.json or CycloneDX SBOM)
  if (trimmed.startsWith('{')) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('Invalid JSON in package.json or CycloneDX SBOM input.');
    }

    // CycloneDX SBOM format
    if (Array.isArray(parsed.components)) {
      const components = parsed.components as Array<Record<string, unknown>>;
      let missingHashes = 0;
      let missingLicense = 0;
      let unpinned = 0;
      for (const comp of components) {
        itemsChecked += 1;
        const name = String(comp.name ?? 'unknown');
        const version = String(comp.version ?? '').trim();
        if (!version || version === '*' || version.toLowerCase() === 'latest') unpinned += 1;
        if (!Array.isArray(comp.hashes) || comp.hashes.length === 0) missingHashes += 1;
        if (!Array.isArray(comp.licenses) || comp.licenses.length === 0) missingLicense += 1;
        const legacy = LEGACY_PACKAGE_NOTES[name.toLowerCase()];
        if (legacy) {
          score -= legacy.severity === 'critical' ? 28 : 8;
          findings.push({
            id: `sbom-legacy-${name}`,
            severity: legacy.severity,
            title: `Supply-chain review flag on "${name}"`,
            evidence: `${name}@${version || 'unversioned'}`,
            fix: legacy.note,
          });
        }
      }
      if (unpinned > 0) {
        score -= Math.min(20, unpinned * 8);
        findings.push({
          id: 'sbom-unpinned',
          severity: 'high',
          title: `${unpinned} SBOM component(s) lack pinned exact versions`,
          evidence: `${unpinned}/${components.length} components`,
          fix: 'Pin exact immutable versions and lockfile digests (SLSA provenance best practice).',
        });
      }
      if (missingHashes > 0) {
        score -= Math.min(18, missingHashes * 4);
        findings.push({
          id: 'sbom-missing-hashes',
          severity: 'medium',
          title: `${missingHashes} SBOM component(s) missing cryptographic hashes`,
          evidence: `${missingHashes}/${components.length} without SHA-256/512 hashes`,
          fix: 'Emit SHA-256/SHA-512 integrity hashes when generating CycloneDX SBOMs in CI.',
        });
      } else if (components.length > 0) {
        passed.push('All SBOM components include cryptographic integrity hashes.');
      }
      if (missingLicense > 0) {
        score -= Math.min(10, missingLicense * 3);
        findings.push({
          id: 'sbom-missing-license',
          severity: 'low',
          title: `${missingLicense} component(s) missing license metadata`,
          evidence: `${missingLicense}/${components.length} without license field`,
          fix: 'Record SPDX license identifiers in CI to prevent compliance surprises.',
        });
      }
      return finalizeReport('sbom', 'CycloneDX SBOM JSON', itemsChecked, score, findings, passed);
    }

    // package.json format
    const deps = {
      ...((parsed.dependencies ?? {}) as Record<string, string>),
      ...((parsed.devDependencies ?? {}) as Record<string, string>),
    };
    let wildcardCount = 0;
    for (const [name, rawVer] of Object.entries(deps)) {
      itemsChecked += 1;
      const ver = String(rawVer ?? '').trim();
      if (ver === '*' || ver.toLowerCase() === 'latest' || ver.toLowerCase() === 'x') {
        wildcardCount += 1;
        score -= 12;
        findings.push({
          id: `pkg-wildcard-${name}`,
          severity: 'high',
          title: `Unpinned floating version for "${name}"`,
          evidence: `"${name}": "${ver}"`,
          fix: 'Pin dependencies to specific semver versions and commit your lockfile (package-lock.json).',
        });
      } else if (/^http:\/\//i.test(ver)) {
        score -= 22;
        findings.push({
          id: `pkg-http-${name}`,
          severity: 'critical',
          title: `Plaintext HTTP dependency URL for "${name}"`,
          evidence: `"${name}": "${ver}"`,
          fix: 'Never install packages over plaintext HTTP; use HTTPS registry sources with integrity checks.',
        });
      } else if (/^(git\+|github:)/i.test(ver) && !/#[0-9a-f]{40}/i.test(ver)) {
        score -= 14;
        findings.push({
          id: `pkg-git-unpinned-${name}`,
          severity: 'high',
          title: `Git dependency "${name}" is not pinned to an immutable commit SHA`,
          evidence: `"${name}": "${ver}"`,
          fix: 'Pin git dependencies to a full 40-character commit SHA to prevent branch-rewrite tampering.',
        });
      }
      const legacy = LEGACY_PACKAGE_NOTES[name.toLowerCase()];
      if (legacy) {
        score -= legacy.severity === 'critical' ? 28 : legacy.severity === 'medium' ? 10 : 5;
        findings.push({
          id: `pkg-legacy-${name}`,
          severity: legacy.severity,
          title: `Flagged dependency "${name}"`,
          evidence: `"${name}": "${ver}"`,
          fix: legacy.note,
        });
      }
    }

    const scripts = (parsed.scripts ?? {}) as Record<string, string>;
    for (const [scriptName, cmd] of Object.entries(scripts)) {
      if (!/(preinstall|install|postinstall|prepare)/i.test(scriptName)) continue;
      itemsChecked += 1;
      if (/(curl\s|wget\s|\|\s*(sh|bash)|eval\s|node\s+-e|powershell)/i.test(String(cmd))) {
        score -= 25;
        findings.push({
          id: `pkg-script-${scriptName}`,
          severity: 'critical',
          title: `Risky lifecycle hook script "${scriptName}" downloads or evaluates code`,
          evidence: `${scriptName}: ${String(cmd).slice(0, 120)}`,
          fix: 'Remove dynamic download-and-execute install scripts and run CI installs with --ignore-scripts where possible.',
        });
      }
    }

    if (itemsChecked > 0 && wildcardCount === 0) {
      passed.push('No wildcard ("*" or "latest") dependency versions found.');
    }
    return finalizeReport('sbom', 'package.json Manifest', itemsChecked, score, findings, passed);
  }

  // requirements.txt fallback
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  let unpinnedPy = 0;
  for (const line of lines) {
    itemsChecked += 1;
    if (/^http:\/\//i.test(line)) {
      score -= 22;
      findings.push({
        id: `py-http-${itemsChecked}`,
        severity: 'critical',
        title: 'Insecure plaintext HTTP requirement source',
        evidence: line,
        fix: 'Use HTTPS PyPI indexes and enforce --require-hashes in production installs.',
      });
    } else if (/^[a-zA-Z0-9._-]+$/.test(line) || />=/.test(line)) {
      unpinnedPy += 1;
    }
  }
  if (unpinnedPy > 0) {
    score -= Math.min(20, unpinnedPy * 6);
    findings.push({
      id: 'py-unpinned',
      severity: 'medium',
      title: `${unpinnedPy} Python requirement(s) are not strictly pinned with ==`,
      evidence: `${unpinnedPy}/${lines.length} line(s) unpinned`,
      fix: 'Pin exact versions with pip-compile/uv.lock and verify hashes during deployment.',
    });
  } else if (lines.length > 0) {
    passed.push('All Python requirements specify exact version pins.');
  }
  return finalizeReport('sbom', 'requirements.txt', itemsChecked, score, findings, passed);
}

/**
 * Passive defensive security audit of a Dockerfile or Kubernetes manifest (YAML/JSON text).
 */
export function auditContainerOrK8s(rawManifest: string): ModernAuditReport {
  const trimmed = rawManifest.trim();
  if (!trimmed) {
    throw new Error('Dockerfile or Kubernetes manifest cannot be empty.');
  }

  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;
  let itemsChecked = 0;

  const isDockerfile = /^\s*FROM\s+/im.test(trimmed);
  const format = isDockerfile ? 'Dockerfile' : 'Kubernetes Manifest';

  if (isDockerfile) {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    itemsChecked = lines.length;

    const fromLines = lines.filter((l) => /^FROM\s+/i.test(l));
    for (const fl of fromLines) {
      if (/:latest\b/i.test(fl) || (!/:[\w.-]+/.test(fl.replace(/^FROM\s+/i, '').split(/\s+/)[0]) && !/@sha256:/i.test(fl))) {
        score -= 14;
        findings.push({
          id: `df-latest-${fl.slice(0, 24)}`,
          severity: 'medium',
          title: 'Base image uses unpinned or :latest tag',
          evidence: fl,
          fix: 'Pin base images to an explicit version tag and SHA-256 digest for reproducible builds.',
        });
      } else {
        passed.push(`Base image appears explicitly pinned (${fl.slice(0, 64)}).`);
      }
    }

    const userLines = lines.filter((l) => /^USER\s+/i.test(l));
    if (userLines.length === 0) {
      score -= 20;
      findings.push({
        id: 'df-no-user',
        severity: 'high',
        title: 'Container runs as root (missing non-root USER instruction)',
        evidence: 'No USER directive found',
        fix: 'Create and switch to a dedicated non-root user (e.g., USER 1001:1001) before CMD/ENTRYPOINT.',
      });
    } else if (/^USER\s+(root|0(:0)?)\b/i.test(userLines[userLines.length - 1])) {
      score -= 22;
      findings.push({
        id: 'df-root-user',
        severity: 'high',
        title: 'Final container USER is explicitly set to root',
        evidence: userLines[userLines.length - 1],
        fix: 'Drop privileges to a non-root UID in the final runtime stage.',
      });
    } else {
      passed.push(`Non-root runtime user configured (${userLines[userLines.length - 1]}).`);
    }

    if (lines.some((l) => /(curl|wget)\b.*\|\s*(sh|bash)/i.test(l))) {
      score -= 22;
      findings.push({
        id: 'df-curl-pipe',
        severity: 'critical',
        title: 'Dockerfile pipes remote download directly into shell',
        evidence: 'Detected curl/wget | sh|bash',
        fix: 'Download artifacts explicitly, verify SHA-256 checksums, then install or extract cleanly.',
      });
    }

    if (lines.some((l) => /^(ENV|ARG)\s+.*(PASSWORD|SECRET|API_KEY|PRIVATE_KEY|TOKEN)\s*=/i.test(l))) {
      score -= 26;
      findings.push({
        id: 'df-secret-env',
        severity: 'critical',
        title: 'Potential secret embedded in Dockerfile ENV/ARG',
        evidence: 'Matched credential-like ENV/ARG assignment',
        fix: 'Inject runtime secrets via orchestrator secret stores or BuildKit secret mounts (--mount=type=secret).',
      });
    }

    if (lines.some((l) => /^EXPOSE\s+.*\b(22|23|2375|3389)\b/i.test(l))) {
      score -= 16;
      findings.push({
        id: 'df-exposed-admin-port',
        severity: 'high',
        title: 'Sensitive administrative port exposed by container image',
        evidence: 'Matched port 22, 23, 2375, or 3389 in EXPOSE',
        fix: 'Expose only application listener ports and manage containers via orchestrator exec/VPN.',
      });
    }

    if (lines.some((l) => /^ADD\s+https?:\/\//i.test(l))) {
      score -= 10;
      findings.push({
        id: 'df-add-remote',
        severity: 'medium',
        title: 'ADD instruction fetches remote URL without checksum validation',
        evidence: 'Detected ADD http(s)://',
        fix: 'Prefer verified COPY or explicit download with checksum verification.',
      });
    }

    return finalizeReport('container_k8s', format, itemsChecked, score, findings, passed);
  }

  // Kubernetes Manifest checks (works across both YAML and JSON text)
  const checks: Array<{ re: RegExp; id: string; severity: SecurityFinding['severity']; pts: number; title: string; fix: string }> = [
    {
      re: /["']?privileged["']?\s*:\s*true/i,
      id: 'k8s-privileged',
      severity: 'critical',
      pts: 28,
      title: 'Container runs in privileged mode',
      fix: 'Set securityContext.privileged: false and grant only minimal Linux capabilities.',
    },
    {
      re: /["']?hostNetwork["']?\s*:\s*true/i,
      id: 'k8s-host-network',
      severity: 'high',
      pts: 18,
      title: 'Pod shares host network namespace (hostNetwork: true)',
      fix: 'Remove hostNetwork: true and use Kubernetes Services and NetworkPolicies instead.',
    },
    {
      re: /["']?hostPID["']?\s*:\s*true/i,
      id: 'k8s-host-pid',
      severity: 'high',
      pts: 18,
      title: 'Pod shares host PID namespace (hostPID: true)',
      fix: 'Set hostPID: false to isolate container processes from the host node.',
    },
    {
      re: /["']?allowPrivilegeEscalation["']?\s*:\s*true/i,
      id: 'k8s-priv-esc',
      severity: 'high',
      pts: 16,
      title: 'allowPrivilegeEscalation is enabled',
      fix: 'Set securityContext.allowPrivilegeEscalation: false on every container.',
    },
    {
      re: /["']?runAsUser["']?\s*:\s*0\b/i,
      id: 'k8s-root-uid',
      severity: 'high',
      pts: 16,
      title: 'Container explicitly configured to run as UID 0 (root)',
      fix: 'Set runAsNonRoot: true and a non-zero UID (e.g., runAsUser: 10001).',
    },
    {
      re: /["']?image["']?\s*:\s*["']?[^\s"']+:latest\b/i,
      id: 'k8s-latest-img',
      severity: 'medium',
      pts: 10,
      title: 'Workload references mutable :latest container image tag',
      fix: 'Pin container images to immutable release tags or SHA-256 digests.',
    },
    {
      re: /["']?automountServiceAccountToken["']?\s*:\s*true/i,
      id: 'k8s-automount-sa',
      severity: 'medium',
      pts: 10,
      title: 'ServiceAccount token is automounted unnecessarily',
      fix: 'Set automountServiceAccountToken: false for pods that do not call the Kubernetes API.',
    },
  ];

  for (const c of checks) {
    itemsChecked += 1;
    if (c.re.test(trimmed)) {
      score -= c.pts;
      findings.push({
        id: c.id,
        severity: c.severity,
        title: c.title,
        evidence: 'Matched insecure manifest setting',
        fix: c.fix,
      });
    }
  }

  if (!/["']?readOnlyRootFilesystem["']?\s*:\s*true/i.test(trimmed)) {
    itemsChecked += 1;
    score -= 8;
    findings.push({
      id: 'k8s-rw-rootfs',
      severity: 'medium',
      title: 'readOnlyRootFilesystem is not enabled',
      evidence: 'readOnlyRootFilesystem: true not detected',
      fix: 'Set readOnlyRootFilesystem: true and mount emptyDir only for explicit writable temp paths.',
    });
  } else {
    passed.push('Root filesystem is mounted read-only.');
  }

  if (!/["']?limits["']?\s*:/i.test(trimmed)) {
    itemsChecked += 1;
    score -= 8;
    findings.push({
      id: 'k8s-no-limits',
      severity: 'medium',
      title: 'Container resource limits (CPU/memory) are missing',
      evidence: 'No resources.limits block detected',
      fix: 'Set explicit CPU and memory requests/limits to reduce denial-of-service blast radius.',
    });
  } else {
    passed.push('Resource limits block is configured.');
  }

  if (/["']?runAsNonRoot["']?\s*:\s*true/i.test(trimmed)) {
    passed.push('Container enforces runAsNonRoot: true.');
  }

  return finalizeReport('container_k8s', format, itemsChecked, score, findings, passed);
}
