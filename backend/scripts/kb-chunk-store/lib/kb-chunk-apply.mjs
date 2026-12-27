/**
 * kb-chunk-apply.mjs — thin re-export of the controlled chunk apply (SA4E-460 / C2).
 * SA4E-479: the logic lives in src/.../console/executors/chunk/chunk-apply.ts so the
 * admin Migrations console and this CLI share one implementation.
 */
export { applyChunkSchema } from '../../../src/modules/memory/migrations/console/executors/chunk/chunk-apply.ts';
