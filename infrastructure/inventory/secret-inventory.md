# RuachTrader Staging — Secret Inventory

## Principles

1. **No secrets in source code.** All secrets are stored in AWS Secrets Manager
   and referenced by ARN.
2. **Separate secrets from development.** Staging uses unique KMS keys, random
   passwords, and isolated Secrets Manager entries — no overlap with dev.
3. **Access audited.** Every secret retrieval is logged in CloudTrail.
4. **Rotation ready.** Secrets are designed for rotation (KMS key rotation
   enabled, Secrets Manager supports automatic rotation).

## Secret Inventory

| #   | Secret Name                           | Type                                                  | Source                                                    | Used By                                    | Rotation                              |
| --- | ------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------ | ------------------------------------- |
| 1   | `ruachtrader/staging/database/master` | RDS PostgreSQL credentials                            | Terraform `random_password` + `aws_secretsmanager_secret` | API, Worker                                | Manual (via Terraform destroy-create) |
| 2   | `ruachtrader/staging/redis/auth`      | ElastiCache Redis AUTH token                          | Terraform `random_password`                               | API, Worker                                | Manual                                |
| 3   | `ruachtrader/staging/encryption`      | Application envelope encryption key reference         | Terraform `aws_kms_key.staging`                           | API                                        | KMS-managed (auto-rotation)           |
| 4   | `ruachtrader/staging/jwt`             | JWT signing keys (access + refresh)                   | Terraform `random_password`                               | API                                        | Manual                                |
| 5   | `ruachtrader/staging/terminal-agent`  | Terminal agent credentials (token + HMAC signing key) | Terraform `random_password`                               | Terminal VMs                               | Per-provisioning                      |
| 6   | (KMS) `alias/ruachtrader-staging`     | KMS key for envelope encryption                       | Terraform `aws_kms_key.staging`                           | RDS, ElastiCache, S3, Secrets Manager, EBS | Automatic (annual)                    |

## Secret Metadata

### 1. Database Credentials

| Field      | Source                                             | Access                                  |
| ---------- | -------------------------------------------------- | --------------------------------------- |
| `username` | `ruach_staging` (hardcoded in Terraform)           | ECS task role                           |
| `password` | `random_password.rds_master` (32 char, no special) | ECS execution role                      |
| `host`     | RDS writer endpoint                                | Via `DATABASE_URL` environment variable |
| `dbname`   | `ruachtrader`                                      | Via `DATABASE_URL`                      |

**Environment variable:** `DATABASE_URL` constructed as:

```
postgresql://ruach_staging:<password>@<host>:5432/ruachtrader?schema=public
```

### 2. Redis Credentials

| Field              | Source                                 | Access             |
| ------------------ | -------------------------------------- | ------------------ |
| `auth_token`       | `random_password.redis_auth` (32 char) | ECS execution role |
| `primary_endpoint` | ElastiCache replication group          | ECS task role      |

**Environment variable:** `REDIS_URL` constructed as:

```
rediss://:<auth_token>@<primary_endpoint>:6379
```

### 3. JWT Secrets

| Field            | Source                        | Length   |
| ---------------- | ----------------------------- | -------- |
| `access_secret`  | `random_password.jwt_access`  | 64 chars |
| `refresh_secret` | `random_password.jwt_refresh` | 64 chars |

**Environment variables:** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`

### 4. Terminal Agent Credentials

| Field         | Source                                 | Length   | Used By                           |
| ------------- | -------------------------------------- | -------- | --------------------------------- |
| `agent_token` | `random_password.terminal_agent_token` | 48 chars | Agent HTTP Bearer token           |
| `signing_key` | `random_password.terminal_signing_key` | 64 chars | Agent HMAC-SHA256 command signing |

**Stored on terminal VM:** `C:\RuachTrader\agent\config.json` (encrypted at rest via EBS KMS)

### 5. KMS Key

| Field           | Value                                                              |
| --------------- | ------------------------------------------------------------------ |
| Key alias       | `alias/ruachtrader-staging`                                        |
| Key ARN         | Managed by Terraform                                               |
| Key rotation    | Annual (automatic)                                                 |
| Deletion window | 7 days                                                             |
| Usage           | Envelope encryption for RDS, ElastiCache, S3, EBS, Secrets Manager |

## Secret Access Patterns

```
Terminal VM ──→ Secrets Manager ──→ agent_token, signing_key
     │                │
     │                └── KMS decrypt
     │
     └──→ S3 ──→ artifact objects (KMS encrypted)

API ──→ Secrets Manager ──→ DATABASE_URL, REDIS_URL, JWT secrets
 │          │
 │          └── KMS decrypt
 │
 └──→ RDS ──→ PostgreSQL queries
 └──→ ElastiCache ──→ Redis operations
 └──→ S3 ──→ Artifact upload/download (KMS encrypted)
```

## CI/CD Secret Handling

- **No secrets in CI.** CI runs with `NODE_ENV=test` and uses mock/development
  credentials. The `DATABASE_URL` in CI points to a local ephemeral test
  database, never to staging or production.
- **No production secrets in build artifacts.** Docker images do not contain
  secrets. Secrets are injected at runtime via ECS task definitions referencing
  Secrets Manager.
- **No staging secrets in code.** `terraform.tfvars` is in `.gitignore`.
  The example file contains placeholder values only.

## Incident Response

If a secret is suspected compromised:

1. **Rotate the secret immediately:**
   - Database: `terraform taint random_password.rds_master && terraform apply`
   - Redis: `terraform taint random_password.redis_auth && terraform apply`
   - JWT: `terraform taint random_password.jwt_access random_password.jwt_refresh && terraform apply`
   - Terminal: Revoke agent token and re-provision the VM
2. **Audit all access:** Check CloudTrail for `GetSecretValue` calls.
3. **Rotate KMS key:** `aws kms enable-key-rotation --key-id alias/ruachtrader-staging`
   (automated rotation is already enabled).
4. **Notify affected users** if broker credentials may be exposed.
5. **Document incident** with root cause and remediation steps.

## Emergency Access

If the Terraform state is lost and secrets need to be recovered:

1. **RDS password:** Can be reset via AWS Console (RDS → Modify → New master
   password). The secret in Secrets Manager must be updated to match.
2. **Redis AUTH token:** Can be retrieved from the ElastiCache Console or via
   `aws elasticache describe-replication-groups`.
3. **KMS key:** Managed by AWS — no recovery needed.
4. **JWT secrets:** Regenerate and invalidate all current sessions.

## Secret Verification

During the staging acceptance checklist, verify:

- [ ] All secrets are accessible from the API task
- [ ] Database connection succeeds with secret credentials
- [ ] Redis connection succeeds with AUTH token
- [ ] JWT tokens can be signed and verified
- [ ] Terminal agent can retrieve its credentials from Secrets Manager
- [ ] S3 objects can be encrypted and decrypted with KMS
- [ ] No secrets appear in application logs
- [ ] CloudTrail shows `GetSecretValue` calls from expected roles only
