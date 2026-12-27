/**
 * kb-vector-onnx.mjs — thin re-export of the REAL ONNX embedding backend loader (SA4E-467).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/vector-onnx.ts (shared with the admin console).
 */
export { loadOnnxEmbedder } from '../../../src/modules/memory/migrations/console/executors/vector/vector-onnx.ts';
