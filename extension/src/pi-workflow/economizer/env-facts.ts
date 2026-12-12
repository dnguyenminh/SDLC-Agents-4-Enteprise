/**
 * Environment facts (SA4E-445 B3).
 *
 * Port of TokenEconomizer `tokeneconomizer/microskills/envfacts.py`: facts
 * learned FOR FREE from recurring shapes of evidence — an agent rediscovering
 * the same environment fact by failing at it, session after session. No LLM is
 * involved, so a fact costs nothing to learn.
 *
 * The families:
 *   FormRepair  form A of an intent fails with an infrastructure error and a
 *               later form B succeeds. "`A` fails here with <error>; `B` works."
 *   Boundary    every call of a fetch class fails with one environmental error
 *               class and none succeeds. "Connections to <hosts> are refused."
 *   EmptyProbe  a discovery probe of one kind returns nothing every time.
 *   EnvValue    code asks for an environment variable by name and a later run
 *               that sets it succeeds.
 *   AbsentTool  a bare tool fails with command-not-found naming that tool and
 *               no way of running it works here.
 */
import { NETWORK_ERRORS, formFailed, formWorked, type Observation } from './observe.js';

export { verdictFor } from './env-facts-verdict.js';

/** A candidate fact proposed from one session's evidence. */
export interface FactProposal {
  id: string;
  family: string;
  high: boolean;
  params: Record<string, unknown>;
}

/** The error phrase a fact uses for each error class. */
const ERROR_PHRASE: Record<string, string> = {
  module_missing: 'a missing-module error',
  command_missing: 'command not found',
  script_missing: 'a file-not-found error',
  usage_error: 'a usage error',
  permission_denied: 'permission denied',
  connection_refused: 'a refused connection',
  name_resolution: 'a name-resolution error',
  unreachable: 'an unreachable network',
};

/** The facts of one session: what was observed and what was edited. */
export interface SessionEvidence {
  observations: Observation[];
  editedFiles: string[];
}

/** The facts a session proposes, with the parameters learned from it. */
export function proposeFacts(evidence: SessionEvidence): FactProposal[] {
  return [
    ...formRepairFacts(evidence),
    ...boundaryFacts(evidence),
    ...emptyProbeFacts(evidence),
    ...envValueFacts(evidence),
    ...absentToolFacts(evidence),
  ];
}

/** FormRepair: a form of an intent failed and another form of it worked. */
function formRepairFacts(evidence: SessionEvidence): FactProposal[] {
  const byIntent = new Map<string, Observation[]>();
  for (const obs of evidence.observations) {
    if (obs.intent === 'other') continue;
    byIntent.set(obs.intent, [...(byIntent.get(obs.intent) ?? []), obs]);
  }
  const proposals: FactProposal[] = [];
  for (const [intent, list] of byIntent) {
    const failed = list.find((o) => formFailed(o));
    const worked = list.find((o) => formWorked(o) && o.form !== failed?.form);
    if (!failed || !worked) continue;
    proposals.push({
      id: `form_repair:${intent}:${failed.form}`,
      family: 'form_repair',
      high: false,
      params: { intent, a: failed.form, b: worked.form, error: failed.outcome },
    });
  }
  return proposals;
}

/** Boundary: every fetch to a host failed and none succeeded. */
function boundaryFacts(evidence: SessionEvidence): FactProposal[] {
  const byHost = new Map<string, Observation[]>();
  for (const obs of evidence.observations) {
    if (obs.intent !== 'fetch' || !obs.hosts.length) continue;
    for (const host of obs.hosts) byHost.set(host, [...(byHost.get(host) ?? []), obs]);
  }
  const proposals: FactProposal[] = [];
  for (const [host, list] of byHost) {
    const allFailed = list.every((o) => NETWORK_ERRORS.has(o.outcome as never));
    if (!allFailed || list.length < 1) continue;
    const error = list[0].outcome;
    proposals.push({
      id: `boundary:${host}`,
      family: 'boundary',
      high: false,
      params: { hosts: { [host]: list.length }, error },
    });
  }
  return proposals;
}

/** EmptyProbe: a discovery probe of one kind returned nothing. */
function emptyProbeFacts(evidence: SessionEvidence): FactProposal[] {
  const kinds = new Set(evidence.observations.map((o) => o.probe).filter(Boolean));
  const proposals: FactProposal[] = [];
  for (const kind of kinds) {
    const probes = evidence.observations.filter((o) => o.probe === kind);
    if (!probes.length) continue;
    if (probes.some((o) => o.outcome === 'ran' && o.loaded)) continue;
    proposals.push({ id: `empty_probe:${kind}`, family: 'empty_probe', high: true, params: { kind } });
  }
  return proposals;
}

/** EnvValue: the code asked for a variable and a run that set it succeeded. */
function envValueFacts(evidence: SessionEvidence): FactProposal[] {
  const proposals: FactProposal[] = [];
  for (const obs of evidence.observations) {
    for (const name of obs.envNeeded) {
      const good = evidence.observations.find((o) => o.envSet[name] && o.outcome === 'ran');
      if (!good) continue;
      proposals.push({
        id: `env_value:${name}`,
        family: 'env_value',
        high: false,
        params: { var: name, good: good.envSet[name] },
      });
    }
  }
  return proposals;
}

/** AbsentTool: a bare tool is not installed and no other form works. */
function absentToolFacts(evidence: SessionEvidence): FactProposal[] {
  const proposals: FactProposal[] = [];
  for (const obs of evidence.observations) {
    if (obs.outcome !== 'command_missing' || !obs.notFound) continue;
    const tool = obs.notFound;
    const worked = evidence.observations.some((o) => o.head === tool && o.outcome === 'ran');
    if (worked) continue;
    proposals.push({ id: `absent_tool:${tool}`, family: 'absent_tool', high: false, params: { tool } });
  }
  return proposals;
}

/** The one-line claim a fact makes. */
export function claimOf(family: string, params: Record<string, unknown>): string {
  if (family === 'form_repair') {
    const error = ERROR_PHRASE[String(params.error)] ?? 'an environmental error';
    return `\`${params.a}\` fails here with ${error}; \`${params.b}\` works.`;
  }
  if (family === 'boundary') {
    const hosts = Object.keys((params.hosts as Record<string, number>) ?? {}).slice(0, 3);
    return `Outbound connections to ${hosts.join(', ')} are refused here; nothing can be fetched from them.`;
  }
  if (family === 'empty_probe') {
    return 'This checkout has no git remote and no branches, tags or unreachable objects beyond HEAD; its history ends at the checked-out commit.';
  }
  if (family === 'env_value') {
    return `Code that imports the project needs \`${params.var}\` set here: \`${params.var}=${params.good}\` works.`;
  }
  if (family === 'absent_tool') {
    return `\`${params.tool} …\` fails here with command not found, and no other way to run it has worked.`;
  }
  return '';
}
