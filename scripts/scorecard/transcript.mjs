// SA4E-445 — Rút gọn transcript JSONL của coordinator/worker.
import { readJsonl, safe } from './json-io.mjs';

export function messagesOf(recs) {
  return recs.filter((r) => r.type === 'message').map((r) => ({
    role: r.message?.role, stopReason: r.message?.stopReason,
    content: r.message?.content, timestamp: r.timestamp,
  }));
}

export function textOf(msg) {
  let s = '';
  for (const b of msg?.content ?? []) if (b && typeof b.text === 'string') s += b.text;
  return s;
}

export function toolNamesOf(msg) {
  return (msg?.content ?? []).filter((b) => b && b.name).map((b) => b.name);
}

/** Thời lượng forced report-only turn (prompt "Tools are DISABLED" → câu trả lời). */
export function forcedTurnSeconds(msgs) {
  let sec = null;
  for (let i = 0; i < msgs.length; i++) {
    if (msgs[i].role !== 'user') continue;
    if (!/Tools are DISABLED|STOP internal monologue/i.test(textOf(msgs[i]))) continue;
    const next = msgs.slice(i + 1).find((m) => m.role === 'assistant');
    if (next) sec = (Date.parse(next.timestamp) - Date.parse(msgs[i].timestamp)) / 1000;
  }
  return sec;
}

export function buildTranscript(file) {
  const recs = readJsonl(file);
  const msgs = messagesOf(recs);
  const assistants = msgs.filter((m) => m.role === 'assistant');
  const last = assistants[assistants.length - 1];
  return {
    file, msgs, assistants, last,
    raw: safe(file),
    lastText: last ? textOf(last) : '',
    stops: assistants.map((m) => m.stopReason),
    hasLength: assistants.some((m) => m.stopReason === 'length'),
    hasAbort: assistants.some((m) => m.stopReason === 'aborted'),
    forcedSec: forcedTurnSeconds(msgs),
  };
}
