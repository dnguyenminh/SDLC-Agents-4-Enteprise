/**
 * Command observation (SA4E-445 B3).
 *
 * Port of TokenEconomizer `tokeneconomizer/microskills/observe.py`: every shell
 * command is split into segments and classified by INTENT (run the tests, run
 * the interpreter, build or check, use the package tool, fetch, probe the VCS)
 * and FORM (how it was spelled). Its outcome is read off the output as an
 * environmental error class or a sign that tests ran.
 *
 * The classification is vocabulary-driven, so it names no repository, no
 * environment manager and no benchmark: the words that name intents come from
 * the VOCABULARY below, and everything specific to a project is a PARAMETER
 * learned from the sessions.
 */
import { basename } from './spiral-helpers.js';
import {
  ERROR_PATTERNS, FORM_ERRORS, NETWORK_ERRORS, VOCABULARY,
  type CommandIntent, type ErrorClass, type ProbeKind,
} from './observe-vocabulary.js';

export { FORM_ERRORS, NETWORK_ERRORS, VOCABULARY };
export type { CommandIntent, ErrorClass, ProbeKind };

/** One classified command segment with its outcome. */
export interface Observation {
  intent: CommandIntent;
  /** How the command was spelled — the thing a fact is about. */
  form: string;
  head: string;
  segment: string;
  outcome: ErrorClass | 'ran' | 'unknown';
  hosts: string[];
  probe: ProbeKind | undefined;
  labels: string[];
  labelErr: boolean;
  loaded: boolean;
  testsRan: boolean;
  env: boolean;
  /** Environment variables the output asks for. */
  envNeeded: string[];
  /** Environment variables the command sets. */
  envSet: Record<string, string>;
  /** The command name a "not found" line names. */
  notFound: string;
}

/** Strips an agent's `/bin/bash -lc "<cmd>"` wrapper. */
export function unwrap(cmd: string): string {
  const raw = (cmd ?? '').trim();
  const match = /^(?:\/bin\/(?:ba)?sh|powershell(?:\.exe)?)\s+-lc?\s+"([\s\S]*)"$/.exec(raw);
  if (!match) return raw;
  const inner = match[1].trim();
  if (inner.length >= 2 && inner[0] === inner[inner.length - 1] && (inner[0] === '"' || inner[0] === "'")) {
    return inner[0] === '"' ? inner.slice(1, -1).replace(/\\"/g, '"') : inner.slice(1, -1);
  }
  return inner;
}

/** Splits a shell command into simple segments on `&& || ; |` and newlines. */
export function segments(cmd: string): string[] {
  const out: string[] = [];
  let buf = '';
  let quote: string | undefined;
  for (let i = 0; i < (cmd ?? '').length; i++) {
    const c = cmd[i];
    if (quote) {
      buf += c;
      if (c === quote) quote = undefined;
      else if (c === '\\' && i + 1 < cmd.length) { buf += cmd[++i]; }
      continue;
    }
    if (c === '"' || c === "'") { quote = c; buf += c; continue; }
    if (c === '\n' || c === ';' || c === '|') { out.push(buf); buf = ''; continue; }
    if (c === '&' && cmd.slice(i, i + 2) === '&&') { out.push(buf); buf = ''; i += 1; continue; }
    buf += c;
  }
  out.push(buf);
  return out.map((s) => s.trim().replace(/^\(|\)$/g, '').trim()).filter(Boolean);
}

/** The error class of an output, or undefined when it carries none. */
export function errorClass(output: string): ErrorClass | undefined {
  for (const entry of ERROR_PATTERNS) {
    if (entry.re.test(output ?? '')) return entry.name;
  }
  return undefined;
}

/** The command name a "not found" line names. */
export function notFoundName(output: string): string {
  const match = /([^\s:'"]+):\s+(?:command\s+)?not found\b(?!:)|command not found:\s+(\S+)|'([^']+)' is not recognized/i
    .exec(output ?? '');
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? '';
}

/** Whether the output shows tests actually ran. */
export function testsRan(output: string): boolean {
  return /\bRan [1-9]\d* tests?\b|\b[1-9]\d* (?:passed|failed|passing|failing)\b|\bcollected [1-9]\d* items?\b|\btest result: (?:ok|FAILED)\b|\bTests run: [1-9]\d*|\b[1-9]\d* examples?, \d+ failures?\b/i.test(output ?? '');
}

/** The hosts a command talks to. */
export function hostsOf(segment: string): string[] {
  const hosts: string[] = [];
  const url = /\b(?:https?:\/\/|\/\/)([^/\s:@]+)/.exec(segment);
  if (url) hosts.push(url[1]);
  const scp = /\b[\w.-]+@([\w.-]+):/.exec(segment);
  if (scp) hosts.push(scp[1]);
  return [...new Set(hosts)];
}

/** The VCS probe kind a segment performs. */
export function probeKind(segment: string): ProbeKind | undefined {
  if (/\bgit\s+remote\b/.test(segment)) return 'remote';
  if (/\bgit\s+branch\b/.test(segment)) return 'branch';
  if (/\bgit\s+tag\b/.test(segment)) return 'tag';
  if (/\bgit\s+fsck\b/.test(segment)) return 'fsck';
  if (/\bgit\s+stash\b/.test(segment)) return 'stash';
  if (/\bgit\s+(?:show-ref|reflog|for-each-ref)\b/.test(segment)) return 'refs';
  return undefined;
}

/** The intent of a segment, from the vocabulary. */
export function intentOf(segment: string): CommandIntent {
  const lower = segment.toLowerCase();
  if (VOCABULARY.testRunners.some((t) => lower.includes(t))) return 'run_tests';
  if (probeKind(segment)) return 'vcs_probe';
  if (VOCABULARY.fetches.some((t) => lower.includes(t))) return 'fetch';
  if (VOCABULARY.buildCheck.some((t) => lower.includes(t))) return 'build_check';
  if (VOCABULARY.packageTools.some((t) => lower.includes(t))) return 'package_tool';
  if (VOCABULARY.interpreters.some((t) => lower.includes(t))) return 'run_interpreter';
  return 'other';
}

/** The form of a segment — how it was spelled, without its arguments. */
export function formOf(segment: string): string {
  const tokens = segment.trim().split(/\s+/);
  const head = basename(tokens[0] ?? '');
  const probe = probeKind(segment);
  if (probe) return `git ${probe}`;
  if (head === 'python' || head === 'python3') {
    const index = tokens.indexOf('-m');
    const module = index >= 0 ? tokens[index + 1] : undefined;
    return module ? `${head} -m ${module}` : head;
  }
  if (head === 'npm' || head === 'pnpm' || head === 'yarn') {
    const sub = tokens.slice(1).find((t) => !t.startsWith('-'));
    return sub ? `${head} ${sub}` : head;
  }
  return head;
}

/** The environment variables an output asks for, and the ones a command sets. */
export function envFacts(cmd: string, output: string): { needed: string[]; set: Record<string, string> } {
  const needed = [...new Set([...output.matchAll(/environment variable\s+['"`]?([A-Z][A-Z0-9_]{2,})/gi)].map((m) => m[1]))];
  const set: Record<string, string> = {};
  for (const m of cmd.matchAll(/(?:^|[\s;&(])(?:export\s+)?([A-Z][A-Z0-9_]{2,})=([^\s;&)]+)/g)) set[m[1]] = m[2];
  return { needed, set };
}

/** The identity of a command segment: how it was spelled and what it touched. */
function identityOf(segment: string): Pick<Observation, 'form' | 'head' | 'hosts' | 'probe'> {
  return {
    form: formOf(segment),
    head: basename(segment.trim().split(/\s+/)[0] ?? ''),
    hosts: hostsOf(segment),
    probe: probeKind(segment),
  };
}

/** Classifies one command segment and reads its outcome off the output. */
export function observeSegment(segment: string, output: string, success: boolean): Observation {
  const intent = intentOf(segment);
  const outcome = errorClass(output) ?? (success ? 'ran' : 'unknown');
  const env = envFacts(segment, output);
  return {
    intent,
    ...identityOf(segment),
    segment,
    outcome,
    labels: [],
    labelErr: false,
    loaded: false,
    testsRan: outcome === 'ran' && testsRan(output),
    env: Object.keys(env.set).length > 0,
    envNeeded: env.needed,
    envSet: env.set,
    notFound: outcome === 'command_missing' ? notFoundName(output) : '',
  };
}

/** Did this run show that the way the command was CALLED fails here? */
export function formFailed(obs: Observation): boolean {
  if (!FORM_ERRORS.has(obs.outcome as ErrorClass)) return false;
  if (obs.labelErr) return false;
  return !(obs.intent === 'run_tests' && obs.outcome === 'usage_error');
}

/** Did this run show the form works? */
export function formWorked(obs: Observation): boolean {
  if (obs.outcome !== 'ran') return false;
  return obs.intent !== 'run_tests' || obs.testsRan;
}
