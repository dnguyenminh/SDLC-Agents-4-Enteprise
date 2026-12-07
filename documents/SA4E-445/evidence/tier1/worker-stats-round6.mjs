// SA4E-445 — Round 6 / WP7 — Tier-2 measurement tool (READ-ONLY) over REAL live-E2E transcripts; reuses existing resolvers, never touches production code.
// CLI: node documents/SA4E-445/evidence/tier1/worker-stats-round6.mjs --tag <tag>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTranscripts, loadIndexRows, tokensOf } from '../../../../scripts/uat/live-e2e-gate-checks.mjs';
import { isWorkerOf, autoDelegationCandidates, coordinatorByWorkerTime, overlapsWindow, lastAssistantAt } from '../../../../scripts/scorecard/coordinator.mjs';
import { mapEntriesToTranscripts } from '../../../../scripts/scorecard/session.mjs';
import { textOf } from '../../../../scripts/scorecard/transcript.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const GRACE = 120000;
const FORCED_RE = /Tools are DISABLED|STOP internal monologue/i;
const CIRCUIT_TEXT = 'Turn aborted by Circuit Breaker';
const EPERM_RE = /EPERM|EBUSY|EACCES/g;
const XML_MARK = '<tool_call>';
const INCOMPLETE_MARK = '[INCOMPLETE SYNTHESIS';

function parseArgs(argv) {
  let tag = null;
  for (let i = 0; i < argv.length; i++) { if (argv[i] === '--tag') tag = argv[++i] ?? null; else throw new Error(`Unknown argument: ${argv[i]}`); }
  if (!tag) throw new Error('Usage: worker-stats-round6.mjs --tag <tag>');
  return { tag };
}
function loadManifest(tag) {
  const file = path.join(REPO, 'documents', 'SA4E-445', 'scorecards', `e2e-${tag}.entry.json`);
  if (!fs.existsSync(file)) throw new Error(`entry manifest MISSING: ${file}`);
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!m.coordTabId) throw new Error(`entry manifest missing coordTabId: ${file}`);
  return { file, m };
}
// Coordinator transcript: same priority order as scorecard/gate; fail-loud when unresolved.
function pickCoord(transcripts, coordTabId, win) {
  const legacy = transcripts.find((t) => t.raw.includes(`"callerTabId":"${coordTabId}"`) && !isWorkerOf(t, coordTabId));
  if (legacy) return { t: legacy, by: 'caller-tab-id' };
  const cands = autoDelegationCandidates(transcripts, coordTabId);
  const inside = cands.filter((t) => overlapsWindow(t, win, GRACE));
  if (inside.length) return { t: [...inside].sort((a, b) => lastAssistantAt(b) - lastAssistantAt(a))[0], by: 'auto-delegation-in-run-window' };
  const byTime = coordinatorByWorkerTime(cands, transcripts.filter((t) => isWorkerOf(t, coordTabId)));
  if (byTime) return { t: byTime, by: 'auto-delegation-before-workers' };
  if (cands.length === 1) return { t: cands[0], by: 'auto-delegation-first-user' };
  return { t: null, by: null, reason: `${cands.length} auto-delegation candidates, ${inside.length} inside run window` };
}
// Static system sections (preamble/addendum/project_context) measured straight from the jsonl.
function systemSectionsOf(file) {
  const sectionChars = {}; let total = 0;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec; try { rec = JSON.parse(line); } catch { continue; }
    if (rec?.type !== 'message' || rec.message?.role !== 'system') continue;
    for (const [k, v] of Object.entries(rec.message.sections ?? {})) { const n = typeof v === 'string' ? v.length : 0; sectionChars[k] = (sectionChars[k] ?? 0) + n; total += n; }
  }
  return { sectionChars, total };
}
const usageMax = (as, key) => Math.max(0, ...as.map((a) => a.usage?.[key] ?? 0));
const thinkingOf = (m) => (m?.content ?? []).filter((b) => b?.type === 'thinking').reduce((s, b) => s + (b.thinking ?? '').length, 0);
const toolCallsOf = (t) => (t.assistants ?? []).flatMap((a) => (a.content ?? []).filter((b) => b?.type === 'toolCall'));
const clean = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
// Repeated read-family toolCall (same name + same arguments).
function dupReadOf(calls) {
  const seen = new Map();
  for (const c of calls.filter((c) => String(c.name ?? '').toLowerCase().includes('read'))) { const key = `${c.name}|${JSON.stringify(c.arguments ?? {})}`; seen.set(key, (seen.get(key) ?? 0) + 1); }
  const dups = [...seen].filter(([, n]) => n > 1);
  return { dupRead: dups.reduce((s, [, n]) => s + n - 1, 0), dupReadKeys: dups.map(([k]) => k).slice(0, 5) };
}
function epemOf(t) {
  let text = '';
  for (const m of t.msgs ?? []) { if (m.role === 'toolResult' || m.role === 'assistant') text += textOf(m); if (m.errorMessage) text += ` ${m.errorMessage}`; }
  return (text.match(EPERM_RE) ?? []).length;
}
function guardOf(t) {
  const texts = (t.assistants ?? []).map((a) => textOf(a)).filter((x) => x.includes(CIRCUIT_TEXT) || /tripped/i.test(x));
  return { guardAbort: texts.length, guardAbortTexts: texts.map((x) => x.slice(0, 200)) };
}
// Raw XML in assistant text + repair rescue (later non-XML message containing FINDINGS).
function xmlOf(t) {
  const as = t.assistants ?? [];
  const idx = as.map((a, i) => (textOf(a).includes(XML_MARK) ? i : -1)).filter((i) => i >= 0);
  const after = idx.map((i) => as.slice(i + 1).find((a) => !textOf(a).includes(XML_MARK) && textOf(a).includes('FINDINGS'))).find(Boolean);
  return { xmlToolCall: idx.length, xmlRepairTriggered: idx.length > 0, xmlRepairRescued: !!after, xmlRescuedText: after ? textOf(after).slice(0, 300) : null };
}
// naturalFinish: last assistant has stopReason=stop, no errorMessage, no circuit-breaker abort.
function finishOf(t) {
  const as = t.assistants ?? []; const last = as[as.length - 1]; const txt = last ? textOf(last) : '';
  const msgs = t.msgs ?? []; const cut = msgs.findIndex((m) => m.role === 'user' && FORCED_RE.test(textOf(m))); const work = msgs.filter((m, i) => m.role === 'assistant' && (cut < 0 || i < cut)); const lastWork = work[work.length - 1];
  return { naturalFinish: !!last && last.stopReason === 'stop' && !last.errorMessage && !txt.includes(CIRCUIT_TEXT), lastStop: last?.stopReason ?? null, forcedTurn: FORCED_RE.test(t.raw), workingLastStop: lastWork?.stopReason ?? null, workingNaturalFinish: lastWork?.stopReason === 'stop' && !lastWork?.errorMessage };
}
// [INCOMPLETE SYNTHESIS] in transcript text and in the worker findings artifact.
function incompleteOf(t, entry) {
  const inTranscript = (t.msgs ?? []).some((m) => textOf(m).includes(INCOMPLETE_MARK));
  const inArtifact = !!(entry?.localPath && fs.existsSync(entry.localPath) && fs.readFileSync(entry.localPath, 'utf8').includes(INCOMPLETE_MARK));
  return { incompleteSynthesis: inTranscript || inArtifact, incompleteInTranscript: inTranscript, incompleteInArtifact: inArtifact };
}
function coordinatorStats(coord, coordTabId) {
  const sec = systemSectionsOf(coord.file); const as = coord.assistants ?? []; const last = as[as.length - 1];
  return {
    tabId: coordTabId, transcriptFile: path.basename(coord.file),
    staticSections: {
      preambleChars: sec.sectionChars.preamble ?? null, addendumChars: sec.sectionChars.addendum ?? null,
      projectContextChars: sec.sectionChars.project_context ?? null, staticTotalChars: sec.total, sectionChars: sec.sectionChars,
    },
    maxIn: usageMax(as, 'input'), maxCacheRead: usageMax(as, 'cacheRead'), stopReasons: as.map((a) => a.stopReason ?? null),
    finalTextChars: last ? textOf(last).length : 0, thinkingCharsTotal: as.reduce((s, a) => s + thinkingOf(a), 0),
    assistantCount: as.length, totalTokens: tokensOf(coord),
  };
}
function workerStats(tabId, t, entry) {
  const calls = toolCallsOf(t); const as = t.assistants ?? []; const last = as[as.length - 1];
  return {
    tabId: tabId ?? null, transcriptFile: path.basename(t.file), toolCalls: calls.length,
    ...finishOf(t), ...guardOf(t), ...dupReadOf(calls), epem: epemOf(t), ...xmlOf(t),
    maxIn: usageMax(as, 'input'), maxCacheRead: usageMax(as, 'cacheRead'), finalTextChars: last ? textOf(last).length : 0,
    ...incompleteOf(t, entry), gapError: entry?.error ?? null, assistantCount: as.length, totalTokens: tokensOf(t),
  };
}
// Workers of the run: `from coordinator tab` needle + manifest time window; pairs tabId like scorecard does.
const workersOf = (transcripts, manifest, win) => transcripts.filter((t) => isWorkerOf(t, manifest.coordTabId) && overlapsWindow(t, win, GRACE));
function pairWorkers(entries, workerPool) {
  const byFile = new Map();
  for (const [tab, pair] of mapEntriesToTranscripts(entries, workerPool).entries()) byFile.set(pair.t.file, { tab, entry: pair.entry });
  return byFile;
}
function buildReport(tag, manifest, manifestFile) {
  const root = manifest.workspaceRoot ?? REPO;
  const transcripts = loadTranscripts(root);
  const win = { start: Date.parse(manifest.startedAt ?? ''), end: Date.parse(manifest.finishedAt ?? '') };
  const pick = pickCoord(transcripts, manifest.coordTabId, win);
  if (!pick.t) throw new Error(`FAIL-LOUD: cannot resolve coordinator transcript for tab ${manifest.coordTabId} — ${pick.reason}`);
  const entries = loadIndexRows(root, manifest.coordTabId);
  const pool = workersOf(transcripts, manifest, win);
  const pairs = pairWorkers(entries, pool);
  const workers = pool.map((t) => workerStats(pairs.get(t.file)?.tab ?? null, t, pairs.get(t.file)?.entry ?? null));
  const coordinator = coordinatorStats(pick.t, manifest.coordTabId);
  const meta = { file: path.relative(REPO, manifestFile).replace(/\\/g, '/'), coordTabId: manifest.coordTabId, startedAt: manifest.startedAt ?? null, finishedAt: manifest.finishedAt ?? null, workerCount: manifest.workerCount ?? null };
  return {
    schema: 'sa4e-445-tier2-worker-stats', tag, generatedAt: new Date().toISOString(), workspaceRoot: root,
    manifest: meta, coordinatorMatchedBy: pick.by, coordinator, workers, ...totalsOf(workers, coordinator),
  };
}
function totalsOf(workers, coordinator) {
  const sum = (key) => workers.reduce((s, w) => s + (w[key] ?? 0), 0);
  const maxOf = (key) => Math.max(coordinator[key] ?? 0, ...workers.map((w) => w[key] ?? 0));
  const count = (key) => workers.filter((w) => w[key]).length;
  return {
    workerCount: workers.length, naturalFinishCount: count('naturalFinish'), workingNaturalFinishCount: count('workingNaturalFinish'), forcedTurnCount: count('forcedTurn'),
    guardAbortCount: sum('guardAbort'), dupReadTotal: sum('dupRead'), epemTotal: sum('epem'),
    xmlRepairTriggeredCount: count('xmlRepairTriggered'), xmlRepairRescuedCount: count('xmlRepairRescued'),
    incompleteSynthesisCount: count('incompleteSynthesis'), summary: { maxInAll: maxOf('maxIn'), maxCacheReadAll: maxOf('maxCacheRead') },
  };
}
const WORKER_HEAD = ['tabId', 'transcript', 'toolCalls', 'naturalFinish', 'lastStop', 'workingStop', 'forcedTurn', 'guardAbort', 'dupRead', 'epem', 'xmlToolCall', 'xmlRescued', 'maxIn', 'maxCacheRead', 'finalText', 'incomplete'];
function workerRows(workers) {
  return workers.map((w) => [clean(w.tabId?.slice(0, 8)), clean(w.transcriptFile), w.toolCalls, String(w.naturalFinish), clean(w.lastStop), clean(w.workingLastStop), String(w.forcedTurn), w.guardAbort, w.dupRead, w.epem, w.xmlToolCall, String(w.xmlRepairRescued), w.maxIn, w.maxCacheRead, w.finalTextChars, String(w.incompleteSynthesis)]);
}
const mdTable = (head, rows) => [`|${head.join('|')}|`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `|${r.join('|')}|`)].join('\n');
const workerTable = (workers) => mdTable(WORKER_HEAD, workerRows(workers));
function totalsLines(r) {
  const s = r.coordinator.staticSections;
  return [
    `- workerCount: ${r.workerCount} (manifest workerCount=${r.manifest.workerCount}, naturalFinish=${r.naturalFinishCount}, workingNaturalFinish=${r.workingNaturalFinishCount}, forcedTurn=${r.forcedTurnCount})`,
    `- guardAbortCount: ${r.guardAbortCount} · dupReadTotal: ${r.dupReadTotal} · epemTotal: ${r.epemTotal}`,
    `- xmlRepairTriggeredCount: ${r.xmlRepairTriggeredCount} · xmlRepairRescuedCount: ${r.xmlRepairRescuedCount} · incompleteSynthesisCount: ${r.incompleteSynthesisCount}`,
    `- coordinator static: staticTotalChars=${s.staticTotalChars} · preambleChars=${s.preambleChars} · addendumChars=${s.addendumChars} · projectContextChars=${s.projectContextChars}`,
    `- coordinator usage: maxIn=${r.coordinator.maxIn} · maxCacheRead=${r.coordinator.maxCacheRead} · maxInAll=${r.summary.maxInAll} · maxCacheReadAll=${r.summary.maxCacheReadAll}`,
  ];
}
function markdown(r) {
  const c = r.coordinator; const s = c.staticSections;
  const coord = mdTable(['metric', 'value'], [
    ['staticTotalChars', s.staticTotalChars], ['preambleChars', s.preambleChars], ['addendumChars', s.addendumChars], ['projectContextChars', s.projectContextChars],
    ['maxIn', c.maxIn], ['maxCacheRead', c.maxCacheRead], ['finalTextChars', c.finalTextChars], ['thinkingCharsTotal', c.thinkingCharsTotal], ['stopReasons', clean(c.stopReasons.join(','))],
  ]);
  const head = [`# SA4E-445 — Worker stats (Tier-2) — tag \`${r.tag}\``, '', `- Generated: ${r.generatedAt} · Manifest: \`${r.manifest.file}\` · coordTabId: \`${r.manifest.coordTabId}\``,
    `- Window: ${r.manifest.startedAt} → ${r.manifest.finishedAt} · resolver: \`${r.coordinatorMatchedBy}\``,
    `- Coordinator transcript: \`${c.transcriptFile}\``, '', '## Coordinator', '', coord, '', '## Workers', '', workerTable(r.workers), '', '## Totals', '', ...totalsLines(r), ''];
  return head.join('\n');
}
function printConsole(r) {
  const c = r.coordinator;
  console.log('─'.repeat(100));
  console.log(`SA4E-445 WORKER STATS tag=${r.tag} coord=${r.manifest.coordTabId} resolver=${r.coordinatorMatchedBy}`);
  console.log(`COORD static=${c.staticSections.staticTotalChars} maxIn=${c.maxIn} maxCacheRead=${c.maxCacheRead} finalText=${c.finalTextChars} thinking=${c.thinkingCharsTotal}`);
  console.log(workerTable(r.workers));
  console.log('─'.repeat(100));
  for (const line of totalsLines(r)) console.log(line);
  console.log('─'.repeat(100));
}
function main() {
  const { tag } = parseArgs(process.argv.slice(2));
  const { file, m } = loadManifest(tag);
  const report = buildReport(tag, m, file);
  const jsonFile = path.join(HERE, `worker-stats-${tag}.json`);
  const mdFile = path.join(HERE, `worker-stats-${tag}.md`);
  fs.writeFileSync(jsonFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdFile, markdown(report), 'utf8');
  printConsole(report);
  console.log(`Wrote ${jsonFile} · ${mdFile}`);
}
try { main(); } catch (err) { console.error(`ERROR: ${err.message}`); process.exit(1); }