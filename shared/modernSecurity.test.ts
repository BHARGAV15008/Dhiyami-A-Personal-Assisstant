import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditContainerOrK8s,
  auditGraphqlPosture,
  auditOpenApiSpec,
  auditSbomDependencies,
} from './modernSecurity';

test('auditOpenApiSpec flags plaintext HTTP, missing auth on mutating routes, and missing 429', () => {
  const spec = JSON.stringify({
    openapi: '3.1.0',
    servers: [{ url: 'http://api.example.com' }],
    components: {
      securitySchemes: {
        apiKeyQuery: { type: 'apiKey', in: 'query', name: 'key' },
      },
      schemas: {
        User: { type: 'object', properties: { passwordHash: { type: 'string' } } },
      },
    },
    paths: {
      '/users': {
        post: {
          security: [],
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  });
  const report = auditOpenApiSpec(spec);
  assert.equal(report.domain, 'openapi');
  assert.ok(report.score < 60);
  assert.ok(report.findings.some((f) => f.id.startsWith('oas-http-')));
  assert.ok(report.findings.some((f) => f.id.startsWith('oas-query-apikey-')));
  assert.ok(report.findings.some((f) => f.id.startsWith('oas-unauth-post-')));
  assert.ok(report.findings.some((f) => f.id === 'oas-missing-429'));
  assert.ok(report.findings.some((f) => f.id === 'oas-sensitive-fields'));
});

test('auditOpenApiSpec grades hardened HTTPS + OAuth2 + 429 spec as A', () => {
  const spec = JSON.stringify({
    openapi: '3.1.0',
    servers: [{ url: 'https://api.example.com' }],
    security: [{ oauth2: ['items:read'] }],
    components: {
      securitySchemes: {
        oauth2: {
          type: 'oauth2',
          flows: {
            authorizationCode: {
              authorizationUrl: 'https://auth.example.com/auth',
              tokenUrl: 'https://auth.example.com/token',
              scopes: { 'items:read': 'Read items' },
            },
          },
        },
      },
    },
    paths: {
      '/items': {
        get: {
          responses: {
            '200': { description: 'OK' },
            '429': { description: 'Rate limited' },
          },
        },
      },
    },
  });
  const report = auditOpenApiSpec(spec);
  assert.equal(report.grade, 'A');
  assert.equal(report.score, 100);
});

test('auditGraphqlPosture detects introspection, deep nesting, aliases, and unguarded mutations', () => {
  const configReport = auditGraphqlPosture('{"introspection": true, "playground": true, "depthLimit": 15}');
  assert.ok(configReport.findings.some((f) => f.id === 'gql-introspection-enabled'));
  assert.ok(configReport.findings.some((f) => f.id === 'gql-playground-enabled'));
  assert.ok(configReport.findings.some((f) => f.id === 'gql-high-depth-limit'));

  const sdlReport = auditGraphqlPosture(`
    type Query {
      users: [User]
    }
    type Mutation {
      deleteUser(id: ID!): Boolean
    }
  `);
  assert.ok(sdlReport.findings.some((f) => f.id === 'gql-unguarded-mutations'));
  assert.ok(sdlReport.findings.some((f) => f.id === 'gql-unbounded-lists'));
});

test('auditSbomDependencies checks package.json wildcards, lifecycle hooks, and CycloneDX hashes', () => {
  const pkgReport = auditSbomDependencies(
    JSON.stringify({
      dependencies: {
        request: '*',
        mygit: 'git+https://github.com/org/repo.git',
      },
      scripts: {
        postinstall: 'curl https://cdn.example.com/setup.sh | sh',
      },
    })
  );
  assert.ok(pkgReport.findings.some((f) => f.id === 'pkg-wildcard-request'));
  assert.ok(pkgReport.findings.some((f) => f.id === 'pkg-legacy-request'));
  assert.ok(pkgReport.findings.some((f) => f.id === 'pkg-git-unpinned-mygit'));
  assert.ok(pkgReport.findings.some((f) => f.id === 'pkg-script-postinstall'));

  const sbomClean = auditSbomDependencies(
    JSON.stringify({
      bomFormat: 'CycloneDX',
      components: [
        {
          name: 'zod',
          version: '3.23.8',
          hashes: [{ alg: 'SHA-256', content: 'abc123' }],
          licenses: [{ license: { id: 'MIT' } }],
        },
      ],
    })
  );
  assert.equal(sbomClean.grade, 'A');
  assert.equal(sbomClean.score, 100);
});

test('auditContainerOrK8s audits Dockerfile and Kubernetes security contexts accurately', () => {
  const dfReport = auditContainerOrK8s(`
    FROM node:latest
    ENV API_KEY=hardcoded_demo_value
    RUN curl https://example.com/install.sh | bash
    EXPOSE 22
  `);
  assert.equal(dfReport.detectedFormat, 'Dockerfile');
  assert.ok(dfReport.findings.some((f) => f.id === 'df-no-user'));
  assert.ok(dfReport.findings.some((f) => f.id === 'df-secret-env'));
  assert.ok(dfReport.findings.some((f) => f.id === 'df-curl-pipe'));
  assert.ok(dfReport.findings.some((f) => f.id === 'df-exposed-admin-port'));

  const k8sReport = auditContainerOrK8s(`
    image: ghcr.io/org/app:latest
    privileged: true
    hostNetwork: true
    runAsUser: 0
  `);
  assert.equal(k8sReport.detectedFormat, 'Kubernetes Manifest');
  assert.ok(k8sReport.findings.some((f) => f.id === 'k8s-privileged'));
  assert.ok(k8sReport.findings.some((f) => f.id === 'k8s-host-network'));
  assert.ok(k8sReport.findings.some((f) => f.id === 'k8s-root-uid'));
  assert.ok(k8sReport.findings.some((f) => f.id === 'k8s-no-limits'));
});
