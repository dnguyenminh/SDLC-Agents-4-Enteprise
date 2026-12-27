/**
 * GovernedMasker — the B-19 pre-embed masking gate (TDD §7.2).
 *
 * It is a THIN adapter over the shipped primitives: `PiiDetector`,
 * `CredentialDetector` and `ContentMasker`. No detector pattern is added and
 * no masking semantic is changed — the gate only guarantees the ORDER
 * `detect → mask → embed → persist` and FAILS CLOSED: a detector exception
 * propagates so the caller aborts the set instead of embedding a raw body.
 */
import pino from 'pino';
import { PiiDetector } from '../masking/detectors/PiiDetector.js';
import { CredentialDetector } from '../masking/detectors/CredentialDetector.js';
import { ContentMasker } from '../masking/maskers/ContentMasker.js';
import {
  DetectionResult, PatternType, SensitivityLevel,
} from '../masking/models/MaskingTypes.js';

const logger = pino({ name: 'governed-masking' });

/** The write-path role — never ADMIN (a write path has no reveal semantic). */
const WRITE_PATH_ROLE = 'SYSTEM';

/** The result of the gate — the caller NEVER receives the raw body again. */
export interface MaskResult {
  maskedText: string;
  findings: readonly DetectionResult[];
  maskedPatternTypes: readonly PatternType[];
  findingCount: number;
  sensitivity: SensitivityLevel;
}

/** The fail-closed error of the gate (a detector or masker failure). */
export class MaskingGateError extends Error {
  readonly code = 'KB_MASKING_GATE_FAILED';

  constructor(message: string) {
    super(message);
    this.name = 'MaskingGateError';
  }
}

export class GovernedMasker {
  constructor(
    private readonly piiDetector: PiiDetector,
    private readonly credentialDetector: CredentialDetector,
    private readonly masker: ContentMasker,
  ) {}

  /** The gate — a detection exception PROPAGATES (fail closed). */
  async maskForStorage(rawText: string): Promise<MaskResult> {
    const findings = this.detect(rawText);
    const maskedText = findings.length === 0 ? rawText : this.mask(rawText, findings);
    return {
      maskedText,
      findings,
      maskedPatternTypes: [...new Set(findings.map((finding) => finding.type))],
      findingCount: findings.length,
      sensitivity: sensitivityOf(findings),
    };
  }

  /** Detect with the shipped detectors — an exception is NOT swallowed. */
  private detect(rawText: string): DetectionResult[] {
    const pii = this.piiDetector.detect(rawText);
    const credentials = this.credentialDetector.detect(rawText);
    return [...pii, ...credentials];
  }

  /** Mask with the shipped masker — never ADMIN, never reveal. */
  private mask(rawText: string, findings: DetectionResult[]): string {
    return this.masker.applyMasking(rawText, findings, WRITE_PATH_ROLE, sensitivityOf(findings), false);
  }
}

/** The sensitivity of the findings — NOT the trust tier (TDD §7.5). */
function sensitivityOf(findings: readonly DetectionResult[]): SensitivityLevel {
  if (findings.some((finding) => finding.category === 'credential')) return 'RESTRICTED';
  if (findings.length > 0) return 'INTERNAL';
  return 'PUBLIC';
}

/** Build a masker over the shipped primitives. */
export function createGovernedMasker(): GovernedMasker {
  return new GovernedMasker(new PiiDetector(), new CredentialDetector(), new ContentMasker());
}

let shared: GovernedMasker | null = null;

/** The process-wide masker (the shipped primitives are stateless). */
export function getGovernedMasker(): GovernedMasker {
  if (!shared) shared = createGovernedMasker();
  return shared;
}

/** The masked text of an embed payload — an exception FAILS CLOSED. */
export async function maskForEmbedding(rawText: string): Promise<string> {
  const result = await getGovernedMasker().maskForStorage(rawText);
  return result.maskedText;
}

/** The masked text — `null` when the gate failed (the caller MUST NOT embed). */
export async function safeMaskForEmbedding(rawText: string): Promise<string | null> {
  try {
    return await maskForEmbedding(rawText);
  } catch (err) {
    logger.error({ err, component: 'GovernedMasker' },
      'The masking gate failed — the embed is refused (fail closed)');
    return null;
  }
}
