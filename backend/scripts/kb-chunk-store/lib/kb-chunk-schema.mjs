/**
 * kb-chunk-schema.mjs — thin re-export of the live-schema view of the chunk CLI (SA4E-460 / C2).
 * SA4E-479: the READ-ONLY helpers and the boot-path scan live in
 * src/.../console/executors/chunk/{chunk-schema,chunk-boot-scan}.ts (shared with the console).
 */
export {
  canonicalPostgresStatements, canonicalVersion20Statements, createPgSchemaReader, pgColumnExists,
  readPendingTaskColumns, hasVectorExtension, reconcileChunkSchema, countNullProjectRows, chunkVectorTableExists,
} from '../../../src/modules/memory/migrations/console/executors/chunk/chunk-schema.ts';
export {
  BOOT_PATH_FILE, MEMORY_MODULE_DIR, readBootPathSource, listScannedMemoryFiles,
  readScannedMemorySources, checkMemoryModuleReadOnly,
} from '../../../src/modules/memory/migrations/console/executors/chunk/chunk-boot-scan.ts';
