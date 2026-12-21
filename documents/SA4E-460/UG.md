# User Guide — SA4E-460: Knowledge Chunks API

## Overview

This guide documents the Knowledge Chunks API endpoints introduced in SA4E-460 Wave 1. These endpoints provide REST access to chunk storage, quarantine management, and audit logging functionality.

## Prerequisites

- Backend server running on port 48721 (default)
- JWT authentication token with appropriate permissions
- Project ID with write access to knowledge stores

## API Endpoints

### KB Chunk Stats

**Endpoint:** `GET /api/v1/kb/chunk/stats`

Returns project-scoped chunk statistics including counts of chunks, vectors, and integrity metrics.

**Authentication:** Required (JWT)

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| project_id | string | Optional. Filter to specific project (default: authenticated project) |
| limit | number | Optional. Maximum results (100-1000, default: 100) |

**Response (200 OK):**

```json
{
  "data": {
    "project_id": "string",
    "chunks": number,
    "chunk_vectors": number,
    "entries_with_chunks": number,
    "distinct_models": number,
    "dimension_mismatches": number,
    "needs_reindex": number,
    "quarantined": number,
    "blocked": number,
    "missing_metadata_fields": number,
    "orphan_vectors": number
  },
  "error": null
}
```

**Error Responses:**

| Status | Code | Message |
|--------|------|---------|
| 403 | KB_PROJECT_SCOPE_REQUIRED | Missing project scope |
| 403 | KB_PROJECT_SCOPE_MISMATCH | Cross-project request rejected |

### KB Chunk Health

**Endpoint:** `GET /api/v1/kb/chunk/health`

Returns the schema health verdict and integrity checks for the chunk store.

**Authentication:** Required (JWT)

**Response (200 OK):**

```json
{
  "data": {
    "status": "healthy" | "unhealthy",
    "schema": {
      "ledger_version": number | null,
      "live_version": number | null,
      "verdict": "PASS" | "FAIL" | "ABSENT",
      "reason_code": string | null
    },
    "checks": {
      "chunk_table_present": boolean,
      "chunk_vector_table_present": boolean,
      "quarantine_table_present": boolean,
      "ledger_row_present": boolean,
      "boot_path_is_read_only": boolean,
      "cardinality_ok": boolean,
      "model_space_uniform": boolean
    },
    "counters": { ... }
  },
  "error": null
}
```

### KB Quarantine List

**Endpoint:** `GET /api/v1/kb/quarantine`

Lists quarantined chunks for the project with optional state filtering.

**Authentication:** Required (JWT)

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| state | string | Optional. Filter by state: `quarantined` or `blocked` |
| project_id | string | Optional. Filter to specific project |

**Response (200 OK):**

```json
{
  "data": {
    "rows": [
      {
        "quarantine_id": number,
        "entry_id": number | null,
        "project_id": string | null,
        "state": string | null,
        "reason_code": string | null,
        "trust_tier": string | null,
        "actor": string | null,
        "actor_source": string | null,
        "created_at": string | null,
        "reviewed_by": string | null,
        "reviewed_at": string | null,
        "resolution": string | null
      }
    ],
    "count": number
  },
  "error": null
}
```

### KB Audit Log

**Endpoint:** `GET /api/v1/kb/audit`

Returns the project-scoped audit trail of knowledge operations.

**Authentication:** Required (JWT)

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| project_id | string | Optional. Filter to specific project |

**Response (200 OK):**

```json
{
  "data": {
    "rows": [
      {
        "operation": string,
        "entry_id": number,
        "project_id": string,
        "actor": string,
        "actor_source": string,
        "session_id": string,
        "details": string
      }
    ],
    "count": number
  },
  "error": null
}
```

## Authentication

All KB endpoints require valid JWT authentication. Obtain a token via the authentication endpoints:

- **Token Endpoint:** `POST /auth/login` or `POST /auth/unified`
- **Required Scopes:** `KB_READ` for stats/health endpoints

## Database Schema

Migration 010 creates the following tables:

| Table | Description |
|-------|-------------|
| `knowledge_chunk` | Core chunk storage with masked content |
| `knowledge_chunk_vector` | Embedding vectors for similarity search |
| `knowledge_quarantine` | Quarantined/unverified chunks |
| `kb_schema_ledger` | Migration state tracking |

## B-22 Attribution Columns

All tables include attribution columns for audit trails:

- `project_id` - Project ownership
- `actor` - User/service that performed the action
- `actor_source` - Authentication source (`explicit`, `session`, `sentinel`)

## Test Results Summary

All 10 integration tests passed:

| Test | Status |
|------|--------|
| TS-08: Chunk stats route verification | ✅ PASS |
| TS-09: Chunk vector verification | ✅ PASS |
| TS-11: Stats endpoint verification | ✅ PASS |
| TS-12: Quarantine endpoint verification | ✅ PASS |
| TS-13: Audit endpoint verification | ✅ PASS |
| TS-14: Authorization verification | ✅ PASS |

**Command:**
```bash
cd backend && npm test -- tests/integration/sa4e-460-knowledge-chunks.it.test.ts
```

**Test Output:**
```
Test Files  1 passed (1)
Tests       10 passed (10)
Duration    2.81s
```

## See Also

- TDD §7.6 TS-8..TS-14 for detailed test specifications
- FSD §3.6.6-3.6.10 for API design contracts
- Migration 010 DDL for schema details