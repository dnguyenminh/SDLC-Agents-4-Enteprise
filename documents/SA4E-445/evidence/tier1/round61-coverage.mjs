// SA4E-445 — Vòng 6.1 — TIER-2 measurement tool (READ-ONLY) cho sample live E2E.
//
// MỤC TIÊU (2 tiêu chí của vòng 6.1):
//   (1) COVERAGE của forcedTurn: MỌI worker bị cắt `aborted` phải đã chạy forcedTurn
//       (100%) — không worker nào chết ở `[toolUse, ..., aborted]` mà không forcedTurn.
//   (2) REASONING của coordinator ở lượt RECOVERY / FINAL REPORT: đo thinking chars
//       theo TỪNG assistant turn (kèm thinkingLevel) + tổng.
//
// CLI: node documents/SA4E-445/evidence/tier1/round61-coverage.mjs --tag <tag>
// Đọc:  documents/SA4E-445/evidence/tier1/worker-stats-<tag>.json   (do worker-stats-round6.mjs sinh)
//       documents/SA4E-445/scorecards/e2e-<tag>.entry.json
// Ghi:  documents/SA4E-445/evidence/tier1/round61-coverage-<tag>.json + .md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTranscripts } from '../../../../scripts/uat/live-e2e-gate-checks.mjs';
import { pickCoordinator } from '../../../../scripts/scorecard/coordinator.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const GRACE = 120000;

function parseArgs(argv) {
  let tag = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tag') tag = argv[++i] ?? null;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!tag) throw new Error('Usage: round61-coverage.mjs --tag <tag>');
  return { tag };
}

function readJson(file) {
  if (!fs.existsSync(file)) throw new Error(`FAIL-LOUD: file MISSING: ${file}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Các assistant turn của 1 transcript (raw jsonl) — kèm thinkingLevel + số ký tự reasoning. */
function assistantTurns(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec; try { rec = JSON.parse(line); } catch { continue; }
    if (rec?.type !== 'message' || rec.message?.role !== 'assistant') continue;
    const m = rec.message;
    const blocks = Array.isArray(m.content) ? m.content : [];
    const sum = (type, key) => blocks.filter((b) => b?.type === type).reduce((s, b) => s + String(b?.[key] ?? '').length, 0);
    out.push({
      i: out.length,
      timestamp: rec.timestamp ?? m.timestamp ?? null,
      stopReason: m.stopReason ?? null,
      thinkingLevel: m.thinkingLevel ?? null,
      thinkingChars: sum('thinking', 'thinking'),
      textChars: sum('text', 'text'),
      reasoningTokens: m.usage?.reasoning ?? null,
    });
  }
  return out;
}

/** Các sự kiện thinking_level_change (để thấy cap trip ⇒ thinking tắt). */
function thinkingLevelEvents(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec; try { rec = JSON.parse(line); } catch { continue; }
    if (rec?.type === 'thinking_level_change') out.push({ timestamp: rec.timestamp ?? null, thinkingLevel: rec.thinkingLevel ?? null });
  }
  return out;
}

/** Coverage forcedTurn của các worker bị `aborted` (từ worker-stats). */
function coverageOf(workers) {
  const aborted = workers.filter((w) => w.workingLastStop === 'aborted' || w.lastStop === 'aborted');
  const withForced = aborted.filter((w) => w.forcedTurn === true);
  const violations = aborted.filter((w) => w.forcedTurn !== true)
    .map((w) => ({ tabId: w.tabId ?? null, transcript: w.transcriptFile, workingStop: w.workingLastStop, lastStop: w.lastStop }));
  return {
    workerCount: workers.length,
    abortedCount: aborted.length,
    abortedWithForcedTurnCount: withForced.length,
    abortedCoveragePct: aborted.length === 0 ? null : Math.round((100 * withForced.length) / aborted.length),
    violations,
    abortedRows: aborted.map((w) => ({ tabId: w.tabId ?? null, transcript: w.transcriptFile, workingStop: w.workingLastStop, lastStop: w.lastStop, forcedTurn: !!w.forcedTurn, incomplete: !!w.incompleteSynthesis })),
  };
}

/** Số liệu reasoning của coordinator ở lượt recovery / final report. */
function coordinatorReasoning(turns) {
  const last = turns[turns.length - 1] ?? null;
  const total = turns.reduce((s, t) => s + t.thinkingChars, 0);
  const withReasoning = turns.filter((t) => t.thinkingChars > 0);
  return {
    assistantTurnCount: turns.length,
    thinkingCharsTotal: total,
    finalTurn: last,
    finalTurnThinkingChars: last ? last.thinkingChars : null,
    finalTurnThinkingLevel: last ? last.thinkingLevel : null,
    finalTurnStopReason: last ? last.stopReason : null,
    turnsWithReasoning: withReasoning.length,
    maxThinkingCharsInATurn: turns.reduce((m, t) => Math.max(m, t.thinkingChars), 0),
    turns,
  };
}

function mdTable(head, rows) {
  return [`|${head.join('|')}|`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `|${r.join('|')}|`)].join('\n');
}

function buildReport(tag) {
  const stats = readJson(path.join(HERE, `worker-stats-${tag}.json`));
  const manifest = readJson(path.join(REPO, 'documents', 'SA4E-445', 'scorecards', `e2e-${tag}.entry.json`));
  const root = manifest.workspaceRoot ?? REPO;
  const transcripts = loadTranscripts(root);
  const win = { start: Date.parse(manifest.startedAt ?? ''), end: Date.parse(manifest.finishedAt ?? '') };
  const pick = pickCoordinator(transcripts, manifest.coordTabId, { window: win, graceMs: GRACE });
  if (!pick.transcript) throw new Error(`FAIL-LOUD: cannot resolve coordinator transcript (${pick.reason})`);
  const turns = assistantTurns(pick.transcript.file);
  return {
    schema: 'sa4e-445-round61-coverage', tag, generatedAt: new Date().toISOString(),
    coordTabId: manifest.coordTabId, coordinatorMatchedBy: pick.matchedBy,
    coordinatorTranscript: path.basename(pick.transcript.file),
    coverage: coverageOf(stats.workers ?? []),
    coordinatorReasoning: coordinatorReasoning(turns),
    thinkingLevelEvents: thinkingLevelEvents(pick.transcript.file),
  };
}

function markdown(r) {
  const c = r.coordinatorReasoning; const cv = r.coverage;
  const turnTable = mdTable(['#', 'stopReason', 'thinkingLevel', 'thinkingChars', 'textChars', 'reasoningTokens'],
    c.turns.map((t) => [t.i, t.stopReason ?? 'null', t.thinkingLevel ?? 'null', t.thinkingChars, t.textChars, t.reasoningTokens ?? 'null']));
  const workerTable = mdTable(['tabId', 'transcript', 'workingStop', 'lastStop', 'forcedTurn', 'incomplete'],
    cv.abortedRows.map((w) => [(w.tabId ?? 'null').slice(0, 8), w.transcript, w.workingStop ?? 'null', w.lastStop ?? 'null', String(w.forcedTurn), String(w.incomplete)]));
  const lines = [
    `# SA4E-445 — Vòng 6.1 coverage + reasoning — tag \`${r.tag}\``, '',
    `- Generated: ${r.generatedAt} · coordTabId: \`${r.coordTabId}\` · resolver: \`${r.coordinatorMatchedBy}\``,
    `- Coordinator transcript: \`${r.coordinatorTranscript}\``, '',
    '## Coverage forcedTurn (worker bị aborted)', '',
    `- workerCount=${cv.workerCount} · abortedCount=${cv.abortedCount} · abortedWithForcedTurn=${cv.abortedWithForcedTurnCount} · coverage=${cv.abortedCoveragePct ?? 'n/a'}%`,
    `- violations (aborted KHÔNG forcedTurn): ${cv.violations.length}`, '',
    (cv.abortedRows.length ? workerTable : '_Không có worker nào bị aborted._'), '',
    '## Coordinator reasoning theo từng turn', '',
    `- assistantTurnCount=${c.assistantTurnCount} · thinkingCharsTotal=${c.thinkingCharsTotal} · turnsWithReasoning=${c.turnsWithReasoning} · maxThinkingCharsInATurn=${c.maxThinkingCharsInATurn}`,
    `- FINAL turn: stopReason=${c.finalTurnStopReason} · thinkingLevel=${c.finalTurnThinkingLevel} · thinkingChars=${c.finalTurnThinkingChars}`, '',
    turnTable, '',
  ];
  return lines.join('\n');
}

function main() {
  const { tag } = parseArgs(process.argv.slice(2));
  const report = buildReport(tag);
  const jsonFile = path.join(HERE, `round61-coverage-${tag}.json`);
  const mdFile = path.join(HERE, `round61-coverage-${tag}.md`);
  fs.writeFileSync(jsonFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdFile, markdown(report), 'utf8');
  console.log(markdown(report));
  console.log(`Wrote ${jsonFile} · ${mdFile}`);
  if (report.coverage.violations.length > 0) { console.error(`ERROR: ${report.coverage.violations.length} worker aborted KHÔNG chạy forcedTurn`); process.exit(1); }
}

try { main(); } catch (err) { console.error(`ERROR: ${err.message}`); process.exit(1); }
