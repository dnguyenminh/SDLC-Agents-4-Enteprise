# SA4E-469 — fixture review note

Fixture `vi-paraphrase-30.json`: 40 Vietnamese KB documents about the product (SSO, rate limit, backups, chunking, hybrid search, masking, ...) and 32 questions written to avoid the document wording (paraphrase), each labelled with one relevant document id; the same corpus feeds the SA4E-470 fixture `vi-crag-30.json` (+4 out-of-scope questions).

Author check (DEV): every question has exactly one relevant label; no question copies a document sentence; ids are stable.
QA/SM review: **pending** — QA to confirm labels and paraphrase quality before the gate (status recorded here, not assumed).