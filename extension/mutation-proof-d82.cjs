/**
 * SA4E-454 dot 8.2 — Mutation Proof (4 mutations, mỗi mutant PHẢI bị kill).
 * Sau mỗi mutant: restore byte-exact + xác nhận 0 residue (git diff rỗng).
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const EXT = path.resolve(__dirname);
const ROOT = path.resolve(EXT, '..');
const LOG = path.join(ROOT, 'documents', 'SA4E-454', 'evidence', 'mutation-proof-dot82.log');
const out = [];
const say = (s) => { out.push(s); console.log(s); };

function sha(buf) { return require('crypto').createHash('sha256').update(buf).digest('hex'); }

function runVitest(files) {
  try {
    execSync(`node ../node_modules/vitest/vitest.mjs run --retry=0 ${files}`, { cwd: EXT, stdio: 'pipe', encoding: 'utf8', timeout: 300000 });
    return 'PASS';
  } catch (e) {
    const t = (e.stdout || '') + (e.stderr || '');
    return /Tests\s+\d+\s+failed|failed\s+\(/.test(t) || /FAIL/.test(t) ? 'FAIL' : 'ERROR:' + t.slice(0, 200);
  }
}

/** 1 mutation = { name, suite, swaps: [{file, from, to}] } */
function mutate(m) {
  say(`\n=== MUTANT ${m.name} ===`);
  const saved = [];
  for (const s of m.swaps) {
    const buf = fs.readFileSync(s.file);
    saved.push({ file: s.file, buf });
    const text = buf.toString('utf8');
    if (!text.includes(s.from)) { say(`SWAP-NOT-FOUND in ${s.file}: ${s.from.slice(0, 60)}`); }
    fs.writeFileSync(s.file, text.replace(s.from, s.to));
  }
  const verdict = runVitest(m.suite);
  say(`suite ${m.suite}: ${verdict}  =>  ${verdict === 'FAIL' ? 'KILLED ✔' : 'SURVIVED ✘'}`);
  for (const s of saved) {
    fs.writeFileSync(s.file, s.buf);
    const now = fs.readFileSync(s.file);
    say(`restore ${path.basename(s.file)}: ${sha(now) === sha(s.buf) ? 'byte-exact ✔' : 'MISMATCH ✘'}`);
  }
  return verdict === 'FAIL';
}

const P = (f) => path.join(EXT, f);

const mutants = [
  {
    name: 'M1 — revert hasFileLineCitation guard (verifier nhận body mù)',
    suite: 'src/pi-workflow/peer/__tests__/sa4e-454-dot82-verifier-brief.test.ts',
    swaps: [{
      file: P('src/pi-workflow/peer/delegation-quote-matched-spec.ts'),
      from: 'if (isVerifiableReply(body) && hasFileLineCitation(body)) return buildVerifierSpec(spec, body);',
      to: 'if (isVerifiableReply(body)) return buildVerifierSpec(spec, body);',
    }],
  },
  {
    name: 'M2 — revert BORDER_CHARS (bỏ "|" và ":")',
    suite: 'src/pi-workflow/__tests__/sa4e-454-dot82-table-separator.test.ts',
    swaps: [{
      file: P('src/pi-workflow/assistant-repetition-monitor.ts'),
      from: "'*', '#', '|', ':', ' ', '\\t'",
      to: "'*', '#', ' ', '\\t'",
    }],
  },
  {
    name: 'M3a — revert intro ví dụ tiếng Việt + absence mention',
    suite: 'src/pi-workflow/peer/__tests__/sa4e-454-dot82-sanitizer-precision.test.ts',
    swaps: [
      {
        file: P('src/pi-workflow/peer/finding-citations-example.ts'),
        from: '(?:^|[\\s(,;:])(?:như|chẳng\\s+hạn|kiểu\\s+như)(?=[\\s:\'"`])',
        to: 'zzz-never-intro-zzz',
      },
      {
        file: P('src/pi-workflow/peer/source-matcher-anchors.ts'),
        from: '  if (hasAbsenceMention(text, at)) return true;\n  return EXAMPLE_INTRO_NEAR_RE.test',
        to: '  return EXAMPLE_INTRO_NEAR_RE.test',
      },
    ],
  },
  {
    name: 'M3c — revert table-row split (markerBlockEnd → blockEnd)',
    suite: 'src/pi-workflow/peer/__tests__/sa4e-454-dot82-sanitizer-precision.test.ts',
    swaps: [{
      file: P('src/pi-workflow/peer/report-sanitize.ts'),
      from: 'const end = markerBlockEnd(lines, i);',
      to: 'const end = blockEnd(lines, i);',
    }],
  },
];

const results = mutants.map((m) => mutate(m));
const killed = results.filter(Boolean).length;
say(`\n=== SUMMARY: ${killed}/${results.length} KILLED ===`);
const residue = execSync('git status --short -- extension/src', { cwd: ROOT, encoding: 'utf8' }).trim();
say(`residue (git status extension/src after restores): ${residue.length === 0 ? '0 ✔' : residue}`);
fs.mkdirSync(path.dirname(LOG), { recursive: true });
fs.writeFileSync(LOG, out.join('\n'), 'utf8');
console.log('LOG written: ' + LOG);
