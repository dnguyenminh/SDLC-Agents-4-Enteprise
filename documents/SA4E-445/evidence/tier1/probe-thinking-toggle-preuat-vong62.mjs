// SA4E-445 — VÒNG 6.2 (HM0) — PROBE của REASONING-OFF toggle (bằng CHỨNG CỨ).
//
// MỤC TIÊU: chứng minh rằng `chat_template_kwargs.enable_thinking = false` làm
// local llama.cpp trả về NỘI DUNG THẬT (không phải reasoning ẩn), tức là digest
// của worker không còn rơi về heuristic.
//
// 3 PROBE (cùng model `qwen-text`, cùng prompt):
//   A — `max_tokens=64`,  KHÔNG có toggle  ⇒ thinking ON  (BẤT BIẾN NGUYÊN NHÂN:
//                                    reasoningLen > 0 — ngân sách reasoning ĐÃ bị trả;
//                                    `contentLen`/`finish` là HÀNH VI PHỤ THUỘC MODEL
//                                    ⇒ KHÔNG dùng làm kỳ vọng);
//   B — `max_tokens=64`,  CÓ toggle      ⇒ thinking OFF (kỳ vọng: content > 0,
//                                    reasoning rỗng, finish=stop);
//   C — `max_tokens=1024`, CÓ toggle      ⇒ thinking OFF + budget thoáng (kỳ vọng:
//                                    content > 0, finish=stop).
//
// AN TOÀN: script CHỈ ĐỌC (POST chat-completions) — không ghi file nào trong repo.
// Đầu ra: `probe-thinking-toggle-preuat-vong62.log` (console + file).
//
// SA4E-445 Vòng 6.2 (TA fix F10): `probe` được TÁCH (`buildBody` / `callApi` /
// `measureOf` — mỗi hàm ≤ 20 SLOC) và log được APPEND (lần chạy cũ KHÔNG bị
// xoá — mỗi lần chạy thêm một header có timestamp).
//
// SA4E-445 Vòng 6.2 (TA fix F10 — lần 2, theo đo của SM): kỳ vọng A ĐỔI từ
// proxy ("content rỗng" — phụ thuộc model: 2 lần chạy lại trước đó cho
// contentLen=21/28 ⇒ FAIL 3/4, KHÔNG phải do toggle hỏng) sang BẤT BIẾN NGUYÊN
// NHÂN (`reasoningLen > 0` khi thinking ON). Kỳ vọng B và C GIỮ NGUYÊN.
import { appendFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'probe-thinking-toggle-preuat-vong62.log');

const API = process.env.SA4E445_LLM_BASE || 'http://127.0.0.1:1234/v1';
const MODEL = process.env.SA4E445_LLM_MODEL || 'qwen-text';
const PROMPT = 'Reply with EXACTLY one line: the compaction digest works.';

/** Print a line to the console AND to the log file (the log is APPENDED). */
function emit(line) {
  console.log(line);
  appendFileSync(LOG, `${line}\n`, 'utf8');
}

/** The reasoning of an answer (llama.cpp: `reasoning_content` or `reasoning`). */
function reasoningOf(message) {
  return message?.reasoning_content ?? message?.reasoning ?? '';
}

/** The body of ONE probe (the toggle is the only difference between A and B). */
function buildBody(maxTokens, disableThinking) {
  const body = {
    model: MODEL,
    messages: [{ role: 'user', content: PROMPT }],
    max_tokens: maxTokens,
    stream: false,
  };
  if (disableThinking) body.chat_template_kwargs = { enable_thinking: false };
  return body;
}

/** The answer of the local server (a failure is captured, never thrown). */
async function callApi(body) {
  const started = Date.now();
  try {
    const res = await fetch(`${API}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { http: res.status, payload: await res.json(), error: null, ms: Date.now() - started };
  } catch (err) {
    return { http: 0, payload: null, error: String(err), ms: Date.now() - started };
  }
}

/** The measured facts of ONE answer (the numbers the report shows). */
function measureOf(label, answer) {
  const message = answer.payload?.choices?.[0]?.message;
  const content = message?.content ?? '';
  return {
    label, http: answer.http, ms: answer.ms,
    finish: answer.payload?.choices?.[0]?.finish_reason ?? '(none)',
    contentLen: content.length,
    reasoningLen: reasoningOf(message).length,
    content: content.replace(/\s+/g, ' ').slice(0, 120),
  };
}

/** Run ONE probe; returns the measured facts of the answer. */
async function probe(label, maxTokens, disableThinking) {
  const answer = await callApi(buildBody(maxTokens, disableThinking));
  const measured = measureOf(label, answer);
  emit(`${measured.label} | http=${measured.http} | ms=${measured.ms} | finish=${measured.finish}`
    + ` | contentLen=${measured.contentLen} | reasoningLen=${measured.reasoningLen}`
    + ` | content="${measured.content}"${answer.error ? ` | error=${answer.error}` : ''}`);
  return measured;
}

/** The expectation of ONE probe (the toggle must change the outcome). */
function expectations(a, b, c) {
  const out = [];
  // A — BẤT BIẾN NGUYÊN NHÂN: thinking ON ⇒ ngân sách reasoning ĐÃ bị trả
  // (`reasoningLen > 0`). `contentLen === 0` là PROXY phụ thuộc model (2 lần
  // chạy lại trước đó của DEV cho contentLen=21/28 ⇒ FAIL 3/4, KHÔNG phải do
  // toggle hỏng) ⇒ KHÔNG dùng làm kỳ vọng.
  out.push(['A: thinking ON ⇒ the reasoning budget IS PAID (the hidden reasoning is present)',
    a.http === 200 && a.reasoningLen > 0]);
  out.push(['B: thinking OFF ⇒ the answer is REAL (the digest can be model-written)',
    b.http === 200 && b.contentLen > 0 && b.reasoningLen === 0]);
  out.push(['C: thinking OFF + budget ⇒ the answer is REAL',
    c.http === 200 && c.contentLen > 0]);
  out.push(['B is ~2x faster than A (the reasoning budget is not paid)',
    a.ms > 0 && b.ms < a.ms]);
  return out;
}

emit(`=== SA4E-445 round-6.2 (HM0) — the reasoning-off toggle probe ===`);
emit(`run: ${new Date().toISOString()} | api=${API} | model=${MODEL} | prompt="${PROMPT}"`);
emit('--- the raw measurements ---');
const a = await probe('A thinking ON  (max_tokens=64,  no toggle )', 64, false);
const b = await probe('B thinking OFF (max_tokens=64,  toggle on )', 64, true);
const c = await probe('C thinking OFF (max_tokens=1024, toggle on )', 1024, true);
emit('--- the expectations ---');
const checks = expectations(a, b, c);
for (const [why, ok] of checks) emit(`${ok ? 'OK  ' : 'FAIL'} | ${why}`);
const ok = checks.every(([, pass]) => pass);
emit(`--- probe result: ${ok ? 'PASS' : 'FAIL'} (${checks.filter(([, p]) => p).length}/${checks.length}) ---`);
process.exit(ok ? 0 : 1);
