/**
 * SA4E-445 — the types of the SESSION seam of the dispatch loop: the optional
 * worker markers forwarded from the registry entry to the session host.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */

/** The optional worker markers forwarded from the registry entry to the host. */
export interface SessionWorkerFlags {
  personaBody?: string;
  isPeerWorker?: boolean;
  isVerifier?: boolean;
  readOnly?: boolean;
}
