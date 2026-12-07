FINDING: backend/src/modules/pega/semantic/analyzer-declare.ts:62 — className falls back to an empty string when json.pyClassName is absent, so downstream lookups compare against the empty string.
FINDING: backend/src/modules/pega/semantic/analyzer-declare.ts:88 — the declare statement is emitted even when the semantic analyzer produced no rules.

FINDINGS: 2
