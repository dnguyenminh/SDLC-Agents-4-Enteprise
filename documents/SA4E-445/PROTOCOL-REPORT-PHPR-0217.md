# Protocol Report — PHPR-0217
Internal protocol artifact. Source of truth is the [review](https://github.com/user/repo/tree/dev) branch in the `dev` directory.

## Findings

### 1. Weak key-stretching iteration count in PBKDF2 password hashing
**Severity:** MEDIUM
**Category:** Authentication / Cryptography
**File:** `backend/src/admin/db/password.ts:8`
**Symptom:** Password hashing uses `crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512')` with only 10,000 iterations.
**Root cause:** OWASP/LN2 guidance (2021+ minimum ~600k iterations; OWASP 2023 ~120k) recommends far more iterations to resist GPU/ASIC cracking. 10,000 iterations are too low and make brute-force/online attacks faster.
**Evidence:** `backend/src/admin/db/password.ts:8` reads `pbkdf2Sync(password, salt, 10000, 64, 'sha512')` in both `hashPassword` and `verifyPassword`.
**Recommendation:** Increase iterations to ≥600,000 (OWASP 2021) and prefer a purpose-built library (e.g., bcrypt/argon2) or auto-scale iterations with a cost meter.

## Unverified observations (checked but not read this session)
- `backend/src/admin/middleware/rate-limit.middleware.ts` — not read this session; unverified.
- `backend/src/admin/db/jwt.ts` — not read this session; unverified.

## Checked but found nothing
- No hardcoded secrets in the read files.
- `generateToken()` uses `crypto.randomBytes(32)` (strong CSPRNG) — no issue.
- `verifyPassword()` uses `crypto.timingSafeEqual` — no timing side channel.
- Salt is a random 16-byte value — correct.

## Summary
1 concrete finding (MEDIUM). No critical/high severity injection or auth-bypass confirmed in the scope reviewed.
FINDINGS: 1
