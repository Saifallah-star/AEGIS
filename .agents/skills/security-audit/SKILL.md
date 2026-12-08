---
name: security-audit
description: >-
  Pre-merge security audit covering secrets, injection sinks, auth/permission boundaries, insecure defaults, and dependency hygiene. Use when auditing a diff before merge, hardening a module, or when invoked via /security-audit.
---

# Security Audit

Perform a focused, adversarial security audit of the target diff or module before merge. Lead with concrete exploitability and realistic attack vectors rather than theoretical boilerplate.

## Strict Invariants

- **Anti-Sycophancy**: No flattering adjectives, no apologies. State concrete vulnerabilities and missing controls directly.
- **Evidence First**: Quote the exact file, line range, and vulnerable code hunk for every finding.
- **Severity Classification**:
  - `[BLOCKER]`: Exploitable vulnerability, hardcoded secret/credential, auth/authorization bypass, or unsafe code execution sink.
  - `[MAJOR]`: Missing input validation at a trust boundary, weak cryptography/hashing, overly permissive CORS/permissions, or unsafe error leakage.
  - `[NIT]`: Defense-in-depth hardening opportunity or minor security hygiene improvement.

## Audit Checklist

1. **Secrets & Credential Exposure**
   - Hardcoded API keys, tokens, passwords, private keys, or connection strings in code, tests, fixtures, or config.
   - Secrets logged to stdout, stderr, exception traces, or committed `.env` files.

2. **Injection & Unsafe Sinks**
   - SQL injection (unparameterized queries, string concatenation in SQL).
   - Command injection (`shell=True`, unescaped interpolation into `exec`/`spawn`/`system`).
   - Path traversal (unsanitized user input joined into filesystem paths without canonicalization/containment checks).
   - XSS / template injection / unsafe deserialization (`eval`, `pickle.loads`, `yaml.load` without `SafeLoader`, `dangerouslySetInnerHTML`).

3. **Authentication, Authorization & Trust Boundaries**
   - Missing authentication checks on new endpoints, handlers, or RPCs.
   - Missing object-level authorization (IDOR) or role/tenant isolation checks.
   - Client-supplied identity, roles, or prices trusted without server-side verification.

4. **Insecure Defaults & Data Handling**
   - Weak crypto (`MD5`/`SHA1` for passwords, `Math.random` for security tokens, disabled TLS verification).
   - Overly permissive CORS (`*` with credentials), missing rate limits on auth/expensive endpoints, or sensitive PII leaked in error responses.
   - Missing resource bounds (unbounded file uploads, regex DoS, unbounded pagination/queries).

5. **Dependency & Supply-Chain Hygiene**
   - Newly introduced dependencies: verify necessity, check for unpinned or suspicious packages, and run the repo's native audit tool (`npm audit`, `pip-audit`, `cargo audit`, etc.) if available.

## Output Format

When run standalone, output:
1. **Verdict**: `PASS` (0 Blockers, 0 Majors) or `CHANGES REQUIRED`.
2. **Findings** ordered by severity (`[BLOCKER]` → `[MAJOR]` → `[NIT]`), each with:
   - File and line reference
   - Vulnerable hunk
   - Concrete attack/failure scenario
   - Minimal remediation patch
3. **Automated Scans Run**: Commands executed and their exit codes/results (or explicitly state if none were available).

When invoked inside `code-review`, merge findings directly into the Standards/Security section of `docs/reviews/{YYYY-MM-DD}_{target}_review.md`.
