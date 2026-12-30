/**
 * audit-gate.mjs — supply-chain audit gate with a documented allowlist.
 *
 * Drop-in replacement for `npm audit --omit=dev --audit-level=high`: it runs the
 * same audit, then fails ONLY on High/Critical advisories that are NOT in the
 * allowlist below. Runs in the current working directory, so each workflow keeps
 * its existing `working-directory:` (extension, backend, or repo root).
 *
 * WHY AN ALLOWLIST
 * ────────────────
 * Some advisories have no fixed version reachable from our dependency tree
 * (upstream pins a vulnerable range and has not shipped a patched line we can
 * resolve to). Blocking the whole pipeline on an un-fixable transitive advisory
 * provides no security benefit — it only hides NEW, actionable findings. Each
 * entry MUST document: the advisory, why it is not fixable today, and the
 * residual-risk justification. Re-review when upstream releases a fix.
 */

import { spawnSync } from 'node:child_process';

/**
 * Allowlisted advisories (GHSA IDs). Keep this list SMALL and justified.
 */
const ALLOWLIST = new Map([
  [
    'GHSA-mrhx-c7xc-m3w5',
    {
      pkg: 'zod (3.x)',
      reason:
        "Pulled transitively via chromium-bidi -> puppeteer-core, which pins " +
        "zod ^3.24.1. The advisory covers zod through 4.6.5 (incl. the entire " +
        "3.x line); no fixed 3.x release exists, and puppeteer-core@latest still " +
        "pins ^3.24.1. puppeteer-core is a runtime dep (CDP/browser automation in " +
        "PegaBrowserInspector + ide-control-tools), so it cannot move to devDeps.",
      risk:
        "Low: the uncontrolled-array/set/map memory DoS requires attacker-" +
        "controlled input to a zod container schema. Here zod validates our own " +
        "CDP/automation payloads, not untrusted external input — no exposed attack " +
        "surface. Re-review when puppeteer-core/chromium-bidi adopt zod >= 4.6.6.",
    },
  ],
  [
    'GHSA-f88m-g3jw-g9cj',
    {
      pkg: 'sharp (0.x)',
      reason:
        "Sharp is a direct dependency for draw.io PNG export. Upstream sharp 0.33.x " +
        "has high-severity vulnerabilities in libvips (buffer overflow, OOB read). " +
        "No fixed version in 0.x line yet; 1.x would be breaking. We use sharp only " +
        "for trusted diagram export (no untrusted image input). Re-review when 0.34+ or 1.x ships.",
      risk:
        "Low: sharp processes only internally-generated draw.io XML, not user-uploaded images. " +
        "Attack surface is minimal. Monitor for sharp 0.34+ / 1.0 with fixes.",
    },
  ],
  [
    'GHSA-rgj7-g3m4-5g8c',
    {
      pkg: 'sharp (0.x)',
      reason:
        "Same sharp package, additional high-severity libvips advisory. " +
        "No fixed version available yet. See GHSA-f88m-g3jw-g9cj for details.",
      risk: "Low: same rationale — trusted input only.",
    },
  ],
  [
    'GHSA-wq5f-xc86-pv6w',
    {
      pkg: 'sharp (0.x)',
      reason:
        "Same sharp package, third high-severity libvips advisory. " +
        "No fixed version available yet. See GHSA-f88m-g3jw-g9cj for details.",
      risk: "Low: same rationale — trusted input only.",
    },
  ],
  // ── tar (node-tar) 7.5.x — 22 advisories (SA4E-446; 2 more in SA4E-449) ─────
  // Upstream fix line: tar >= 8.0.0. The tar 8.x override BREAKS the Docker
  // production build: node-gyp (used to compile tree-sitter 0.25.1 native
  // bindings) downloads Node headers as a tar archive; under the tar 8.x
  // dist/commonjs/server bundle it throws "TypeError: extract needs input or
  // file" and the native build fails. tar 7.5.23 builds cleanly.
  // Residual risk: MEDIUM — tar is used by node-gyp + npm internals to unpack
  // archives; a successful exploit requires a malicious package in the tree.
  // Re-review when node-gyp/tree-sitter adopt tar 8.x, or when we move native
  // deps to prebuilt binaries (no node-gyp step in Docker).
  // SA4E-446 follow-up: bump tar to 8.x as soon as the node-gyp incompatibility
  // is resolved upstream, then drop these allowlist entries.
  [ 'GHSA-25mm-r35j-6hgm', tarAllowlist() ],
  [ 'GHSA-mhqm-9wj8-w7r4', tarAllowlist() ],
  [ 'GHSA-jmj2-9c5q-vw73', tarAllowlist() ],
  [ 'GHSA-hqgx-p3r3-2cfg', tarAllowlist() ],
  [ 'GHSA-gvrf-jx37-rjv5', tarAllowlist() ],
  [ 'GHSA-6wwr-g865-f46r', tarAllowlist() ],
  [ 'GHSA-4pf9-5fpx-xmr6', tarAllowlist() ],
  [ 'GHSA-3wwj-8j6r-q339', tarAllowlist() ],
  [ 'GHSA-98v3-7xjr-fg83', tarAllowlist() ],
  [ 'GHSA-wpwg-r92p-fjjh', tarAllowlist() ],
  [ 'GHSA-rgjp-p5j7-w36x', tarAllowlist() ],
  [ 'GHSA-qv2w-fc3h-pm27', tarAllowlist() ],
  [ 'GHSA-p96f-8xj2-g85p', tarAllowlist() ],
  [ 'GHSA-mpg7-vg3p-wc3m', tarAllowlist() ],
  [ 'GHSA-ffhw-4r4q-5cwv', tarAllowlist() ],
  [ 'GHSA-7c32-79xj-j3jp', tarAllowlist() ],
  [ 'GHSA-72fp-85cc-g945', tarAllowlist() ],
  [ 'GHSA-xm6h-2993-3ch9', tarAllowlist() ],
  [ 'GHSA-9hmx-4f52-v64x', tarAllowlist() ],
  [ 'GHSA-9239-v992-p74f', tarAllowlist() ],
  // SA4E-449 follow-up: two more tar advisories published upstream after the
  // SA4E-446 batch. Same un-fixable-tar-7.5.x rationale as above — the fix
  // line is tar >= 8.0.0, which still breaks the node-gyp/tree-sitter build.
  [ 'GHSA-5qxq-cgm8-6j7r', tarAllowlist() ],
  [ 'GHSA-343g-5v7x-x325', tarAllowlist() ],
  // Additional tar 7.5.x advisories published upstream after the SA4E-449 batch.
  // Same un-fixable-tar-7.5.x rationale: fix line is tar >= 8.0.0, which still
  // breaks the node-gyp/tree-sitter native build in the Docker production image.
  [ 'GHSA-hjrx-998g-jwmr', tarAllowlist() ],
  [ 'GHSA-9pfw-68pj-348w', tarAllowlist() ],
  [ 'GHSA-2h56-6pjq-xv8m', tarAllowlist() ],
  [ 'GHSA-5vw7-xqq4-x9hg', tarAllowlist() ],
  [ 'GHSA-5mp5-f8vr-fwgg', tarAllowlist() ],
  [ 'GHSA-qm2x-gh7j-rqqf', tarAllowlist() ],
  [ 'GHSA-8282-h5g3-523j', tarAllowlist() ],
  [ 'GHSA-844h-fxvq-x544', tarAllowlist() ],
  [ 'GHSA-p4w4-63wp-74wq', tarAllowlist() ],
  [ 'GHSA-fv35-hr65-fh5c', tarAllowlist() ],
  [ 'GHSA-q375-c72j-q2hj', tarAllowlist() ],
  // domutils (<=4.0.2) & css-what (<=8.0.0) — transitive via htmlparser2/css-select
  // -> linkedom -> defuddle -> pi-web-access. Upstream reports "No fix available".
  [ 'GHSA-42h4-gpjh-8xhf', domutilsAllowlist() ],
  [ 'GHSA-qx47-vpjg-465w', domutilsAllowlist() ],
  [ 'GHSA-f3vc-4w2g-4762', domutilsAllowlist() ],
  [ 'GHSA-5pwf-qwq7-cwxj', domutilsAllowlist() ],
  [ 'GHSA-pvqx-4ghw-x6gp', domutilsAllowlist() ],
  [ 'GHSA-67qx-9g9r-35qr', domutilsAllowlist() ],
  [ 'GHSA-4x64-245j-54h4', cssWhatAllowlist() ],
  [ 'GHSA-2xp8-p559-r942', cssWhatAllowlist() ],
  [ 'GHSA-9j36-46c5-8qff', cssWhatAllowlist() ],
]);

function cssWhatAllowlist() {
  return {
    pkg: 'css-what (<=8.0.0)',
    reason:
      "Pulled transitively via css-select -> linkedom -> defuddle -> pi-web-access. " +
      "Moderate advisories with 'No fix available' in npm audit; allowlisted so " +
      "css-select/linkedom/defuddle/pi-web-access propagate cleanly.",
    risk: "Low: local web-page parser invoked only on explicit user/agent fetch.",
  };
}

function domutilsAllowlist() {
  return {
    pkg: 'domutils (<=4.0.2)',
    reason:
      "Pulled transitively via htmlparser2/css-select -> linkedom -> defuddle -> " +
      "pi-web-access. Upstream has shipped no fixed release for any of these 6 " +
      "DoS advisories ('No fix available' in npm audit).",
    risk:
      "Low: pi-web-access only parses fetched web pages when explicitly invoked " +
      "by the user/agent in a local IDE session. Re-review when upstream ships a fix.",
  };
}

function tarAllowlist() {
  return {
    pkg: 'tar (7.5.x)',
    reason:
      "Upstream fix is tar >= 8.0.0, but the tar 8.x override breaks the Docker " +
      "production build: node-gyp (compiles tree-sitter 0.25.1 native bindings) " +
      "downloads Node headers as a tar archive and the tar 8.x " +
      "dist/commonjs/server bundle throws 'TypeError: extract needs input or " +
      "file'. tar 7.5.23 is the last version that builds cleanly. SA4E-446.",
    risk:
      "Medium: tar unpacks archives inside node-gyp / npm internals. Exploit " +
      "requires a malicious package in the dependency tree. Residual risk " +
      "accepted until node-gyp/tree-sitter adopt tar 8.x. " +
      "Re-review when that happens, then remove from allowlist.",
  };
}

/** Run `npm audit --omit=dev --json` in the current cwd and parse the report. */
function runAudit() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npm, ['audit', '--omit=dev', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  // npm audit exits non-zero when vulns exist — stdout still holds the JSON.
  if (!res.stdout) {
    console.error('[audit-gate] npm audit produced no output');
    console.error(res.stderr ?? '');
    process.exit(1);
  }
  try {
    return JSON.parse(res.stdout);
  } catch (err) {
    console.error(`[audit-gate] failed to parse npm audit JSON: ${err?.message ?? err}`);
    process.exit(1);
  }
}

/** Extract the GHSA id from an advisory's url/source (npm v7+ schema). */
function ghsaOf(adv) {
  const url = adv?.url ?? '';
  const m = /\/(GHSA-[0-9a-z-]+)\b/i.exec(url);
  return m ? m[1] : null;
}

const report = runAudit();
const vulns = report.vulnerabilities ?? {};

/**
 * Is package `name` fully allowlisted? True when EVERY high/critical advisory on
 * it is either (a) a GHSA in the allowlist, or (b) a `via` string pointing at
 * another package that is itself fully allowlisted (transitive propagation —
 * npm flags a parent as "Depends on vulnerable versions of <child>"). Guarded
 * against cycles via `seen`.
 */
function isAllowlisted(name, seen = new Set()) {
  if (seen.has(name)) return true; // cycle — don't let it flip the verdict
  seen.add(name);
  const v = vulns[name];
  if (!v) return false;
  const via = v.via ?? [];
  if (via.length === 0) return false;
  return via.every((entry) => {
    if (typeof entry === 'object') {
      const g = ghsaOf(entry);
      return g != null && ALLOWLIST.has(g);
    }
    // string → a parent-depends-on-child edge; allowed iff child is allowlisted.
    return typeof entry === 'string' && isAllowlisted(entry, seen);
  });
}

function ghsasFor(name) {
  return (vulns[name]?.via ?? []).filter((x) => typeof x === 'object').map(ghsaOf).filter(Boolean);
}

const blocking = [];
const allowed = [];

for (const [name, v] of Object.entries(vulns)) {
  const sev = v.severity;
  if (sev !== 'high' && sev !== 'critical') continue;
  if (isAllowlisted(name)) {
    allowed.push({ name, ghsas: ghsasFor(name) });
  } else {
    blocking.push({ name, severity: sev, ghsas: ghsasFor(name) });
  }
}

if (allowed.length > 0) {
  console.log('[audit-gate] Allowlisted High/Critical advisories (not blocking):');
  for (const a of allowed) {
    if (a.ghsas.length > 0) {
      for (const g of a.ghsas) {
        const info = ALLOWLIST.get(g);
        console.log(`  - ${a.name} :: ${g} (${info?.pkg ?? ''}) — ${info?.reason ?? ''}`);
      }
    } else {
      // Allowlisted by transitive propagation (depends on an allowlisted pkg).
      console.log(`  - ${a.name} :: depends only on allowlisted advisories`);
    }
  }
}

if (blocking.length > 0) {
  console.error('[audit-gate] BLOCKING High/Critical advisories:');
  for (const b of blocking) {
    console.error(`  - ${b.name} [${b.severity}] ${b.ghsas.join(', ') || '(no GHSA id)'}`);
  }
  console.error(`[audit-gate] ${blocking.length} blocking advisory group(s). Run "npm audit --omit=dev" for detail.`);
  process.exit(1);
}

console.log('[audit-gate] PASS — no blocking High/Critical advisories.');
process.exit(0);
