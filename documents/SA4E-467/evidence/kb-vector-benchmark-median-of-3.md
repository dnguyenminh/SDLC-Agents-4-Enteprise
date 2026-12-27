# AC-A.4 — median-of-3 (SA4E-467, UAT `sa4e_db_uat`)

Generated: 2026-12-16T16:39:48.326Z

| Run | exact p95 (ms) | ANN p95 (ms) | p95Ratio | p95RatioNet | recall@10 | recallMin | perQuery nulls | cleanup |
|-----|---------------|--------------|-----------|--------------|-----------|-----------|-----------------|---------|
| run1 | 51 | 9 | 5.67 | 9 | 0.988 | 0.8 | 0 | 12000 |
| run2 | 48 | 9 | 5.33 | 8.4 | 0.992 | 0.8 | 0 | 12000 |
| run3 | 49 | 9 | 5.44 | 8.8 | 0.9945 | 0.9 | 0 | 12000 |
| **median** | **49** | **9** | **5.44** | **8.8** | **0.992** | **0.8** | **0** | — |

## The ef_search trade-off (median of the 3 runs)

| ef_search | ANN p95 (ms) | exact p95 (ms) | p95Ratio | p95RatioNet | recall@10 | recallMin | recallP5 |
|-----------|--------------|----------------|-----------|--------------|-----------|-----------|----------|
| 40 | 8 | 49 | 6.38 | 11.25 | 0.9525 | 0.7 | 0.8 |
| 80 | 9 | 49 | 5.33 | 8.4 | 0.99 | 0.8 | 0.9 |
| 100 | 9 | 49 | 5.44 | 8.8 | 0.9945 | 0.9 | 0.9 |
| 200 | 11 | 49 | 4.64 | 6.43 | 0.9995 | 0.9 | 1 |

## The measured transaction overhead (median of the 3 runs)

- exact shape (BEGIN + 2×SET LOCAL + COMMIT): p95 **6 ms**
- ANN shape (BEGIN + SET LOCAL + COMMIT): p95 **4 ms**
- common shape: p95 **4 ms**

