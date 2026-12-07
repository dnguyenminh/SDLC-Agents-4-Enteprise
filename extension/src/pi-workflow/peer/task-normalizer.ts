/**
 * Group C (design-c §6.2): deterministic text normalisation for the responsibility matcher.
 * No LLM. `needsExecution` is a strict imperative rule evaluated per segment so that
 * "review how the pipeline runs" does NOT count but "Context: ...\nTask: run npm test" does.
 */

/** Vietnamese / variant phrase folds, applied to de-accented lower-case text. */
const SYNONYMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bkiem thu\b/g, 'test'], [/\bthiet ke\b/g, 'design'], [/\bbao mat\b/g, 'security'],
  [/\btrien khai\b/g, 'deploy'], [/\bsau do\b/g, 'then'], [/\bchay\b/g, 'run'],
  [/\bviet\b/g, 'write'], [/\btao\b/g, 'write'], [/\bva\b/g, 'and'],
];

const STOPWORDS: ReadonlySet<string> = new Set(['the', 'a', 'an', 'of', 'to', 'for', 'and', 'in', 'on', 'with', 'all', 'it']);
/** Verbs that, as the first token of a segment, make it an execution command. Never stemmed. */
const EXEC_VERBS: ReadonlySet<string> = new Set(['run', 'execute', 'exec', 'start', 'launch', 'build', 'compile', 'install', 'lint']);
const LONE_COMMANDS: ReadonlySet<string> = new Set(['build', 'install', 'lint', 'compile']);
const DETERMINERS: ReadonlySet<string> = new Set(['the', 'all', 'it']);
const LEAD_MARKERS: ReadonlySet<string> = new Set(['task', 'please', 'now', 'hay', 'vui', 'long', 'todo']);
/** Create-verbs used by the out-of-scope rule (also the closed vocabulary of rejection reasons). */
export const CREATE_VERBS: readonly string[] = ['write', 'create', 'draft', 'produce', 'implement', 'author'];
const EXEC_OBJECT_WORDS = [
  'test', 'tests', 'suite', 'npm', 'npx', 'tsc', 'lint', 'build', 'install', 'script', 'command', 'pipeline',
  'vitest', 'jest', 'e2e', 'deps', 'dependencies', 'packages', 'extension', 'app', 'project',
];

/** Light stemmer: trailing `ing` and `s` only. Applied to objects and keywords, never to EXEC_VERBS. */
export function stem(token: string): string {
  if (token.length > 4 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

const EXEC_OBJECTS: ReadonlySet<string> = new Set(EXEC_OBJECT_WORDS.map(stem));

/** Lower-case, strip combining marks, fold synonyms. Sentence punctuation is kept. */
export function fold(text: string): string {
  let t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  for (const [re, to] of SYNONYMS) t = t.replace(re, to);
  return t;
}

/** Folded, UNSTEMMED tokens (path-like pieces `a/b.c-d_e` stay whole). */
export function rawTokens(text: string): string[] {
  return fold(text).split(/[^a-z0-9._/-]+/).filter((t) => t.length > 0);
}

/** Folded and stemmed alphanumeric tokens. */
export function normalizeTokens(text: string): string[] {
  return fold(text).split(/[^a-z0-9]+/).filter((t) => t.length > 0).map(stem);
}

/** Normalised keyword phrase as a token array; stopwords dropped, duplicates removed. */
export function keywordTokens(phrase: string): string[] {
  const out = normalizeTokens(phrase).filter((t) => !STOPWORDS.has(t));
  return out.filter((t, i) => out.indexOf(t) === i);
}

/** Splits one sentence piece on standalone `then` / `and` (not after a lone exec verb). */
function splitConnectors(tokens: string[]): string[][] {
  const segs: string[][] = [[]];
  for (const tok of tokens) {
    const cur = segs[segs.length - 1];
    const loneVerb = cur.length === 1 && EXEC_VERBS.has(cur[0]);
    if (tok === 'then' || (tok === 'and' && !loneVerb)) segs.push([]);
    else cur.push(tok);
  }
  return segs;
}

/** Sentence/line split, then connector split. A dot splits only before whitespace or end of text. */
export function splitSegments(text: string): string[][] {
  const pieces = fold(text).split(/[!?;\n]+|\.(?=\s|$)/);
  return pieces.flatMap((p) => splitConnectors(p.split(/[^a-z0-9._/-]+/).filter((t) => t.length > 0)));
}

/** Drops list markers (`1`, `-`, `a`) and lead-in words (`task`, `please`, ...) at the start of a segment. */
function stripLead(seg: string[]): string[] {
  let i = 0;
  while (i < seg.length && (/^\d+$/.test(seg[i]) || /^[-*]+$/.test(seg[i]) || /^[a-z]$/.test(seg[i]) || LEAD_MARKERS.has(seg[i]))) i++;
  return seg.slice(i);
}

/** True when the segment is a lone complete command ("build", "install the"). */
function isLoneCommand(seg: string[]): boolean {
  return seg.length > 0 && LONE_COMMANDS.has(seg[0]) && seg.slice(1).every((t) => DETERMINERS.has(t));
}

/** First token is an exec verb AND (an exec object within the next 3 tokens OR a lone command). */
function segmentNeedsExecution(raw: string[]): boolean {
  const seg = stripLead(raw);
  if (seg.length === 0 || !EXEC_VERBS.has(seg[0])) return false;
  if (isLoneCommand(seg)) return true;
  return seg.slice(1, 4).some((t) => EXEC_OBJECTS.has(stem(t)));
}

/** Strict imperative rule: any segment matches. Safe default is false. */
export function needsExecution(task: string): boolean {
  return splitSegments(task).some(segmentNeedsExecution);
}
