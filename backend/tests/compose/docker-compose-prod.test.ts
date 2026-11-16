/**
 * SEC-15 (SA4E-411) — static hardening checks for the PRODUCTION compose file
 * backend/docker-compose.yml. Dev/test/local-kb compose files are out of scope.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';

type Svc = Record<string, any>;
const raw = readFileSync(resolve(__dirname, '../../docker-compose.yml'), 'utf8');
const doc = parse(raw) as { services: Record<string, Svc>; networks?: Record<string, any>; secrets?: Record<string, any> };
const asList = (env: unknown): string[] =>
  Array.isArray(env) ? env.map(String) : Object.entries((env ?? {}) as object).map(([k, v]) => `${k}=${v}`);

describe.each(['sdlc-agent-4-enterprise', 'postgres'])('SEC-15 service %s', (name) => {
  const svc = doc.services[name];
  it('has resource limits', () => {
    expect(svc.mem_limit, 'mem_limit').toBeTruthy();
    expect(Number(svc.cpus), 'cpus').toBeGreaterThan(0);
    expect(Number(svc.pids_limit), 'pids_limit').toBeGreaterThan(0);
  });
  it('drops all capabilities and forbids privilege escalation', () => {
    expect(svc.cap_drop).toEqual(['ALL']);
    expect(svc.security_opt).toContain('no-new-privileges:true');
  });
});

describe('SEC-15 postgres exposure and secrets', () => {
  const pg = doc.services.postgres;
  it('does not publish 5432 on every interface', () => {
    for (const p of pg.ports ?? []) {
      expect(String(p), 'must bind loopback only').toMatch(/^127\.0\.0\.1:/);
    }
  });
  it('sits only on an internal network', () => {
    const nets = Array.isArray(pg.networks) ? pg.networks : Object.keys(pg.networks ?? {});
    expect(nets.length).toBeGreaterThan(0);
    for (const n of nets) expect(doc.networks?.[n]?.internal, `network ${n} internal`).toBe(true);
  });
  it('reads the password from a file secret, not an env literal', () => {
    const env = asList(pg.environment);
    expect(env.some(e => e.startsWith('POSTGRES_PASSWORD='))).toBe(false);
    expect(env).toContain('POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password');
    expect(pg.secrets).toContain('postgres_password');
    expect(doc.secrets?.postgres_password?.file).toMatch(/^\$\{[A-Z_]+:\?[^}]*\}$/);
  });
});

describe('SEC-15 no password values in compose', () => {
  it('no service passes POSTGRES_PASSWORD via env', () => {
    for (const [name, svc] of Object.entries(doc.services)) {
      expect(asList(svc.environment).some(e => e.startsWith('POSTGRES_PASSWORD=')), name).toBe(false);
    }
  });
  it('required variables use ${VAR:?} and never a real default', () => {
    expect(raw).not.toMatch(/\$\{POSTGRES_[A-Z_]*:-[^}]+\}/);
  });
});
