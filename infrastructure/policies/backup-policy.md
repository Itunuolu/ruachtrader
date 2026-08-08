# RuachTrader Staging — Backup Policy

## Scope

This policy covers all staging data: databases, caches, object storage,
configuration, and Terraform state.

## Backup Schedule

| Resource          | Type               | Frequency                  | Retention            | Method                        |
| ----------------- | ------------------ | -------------------------- | -------------------- | ----------------------------- |
| RDS PostgreSQL    | Automated snapshot | Daily (03:00 UTC)          | 35 days              | AWS RDS automated backup      |
| RDS PostgreSQL    | Manual snapshot    | Pre-deployment             | 90 days              | `aws rds create-db-snapshot`  |
| S3 Artifacts      | Versioning         | Continuous                 | 90 days (noncurrent) | S3 versioning + lifecycle     |
| S3 Logs           | Versioning         | Continuous                 | 365 days             | S3 versioning + lifecycle     |
| ElastiCache Redis | Snapshot           | Daily (04:00 UTC)          | 35 days              | ElastiCache snapshot to S3    |
| Terraform State   | Versioning         | On every `terraform apply` | Indefinite           | S3 versioning on state bucket |

## RDS Backup Configuration

- **Automated backups**: Enabled with 35-day retention.
- **Backup window**: 03:00–04:00 UTC.
- **Multi-AZ**: Enabled — failover does not lose backups.
- **Copy tags to snapshot**: Enabled for cost allocation.
- **Final snapshot**: Created on Terraform destroy (deletion protection prevents
  accidental destroy).

## S3 Backup Configuration

- **Artifact bucket** (`ruachtrader-staging-artifacts`):
  - Versioning enabled.
  - Noncurrent version expiration: 90 days.
  - Server-side encryption: KMS (`alias/ruachtrader-staging`).
- **Logs bucket** (`ruachtrader-staging-logs`):
  - Versioning enabled.
  - Expiration: 365 days.
  - Server-side encryption: KMS.
- **Backup bucket** (`ruachtrader-staging-backups`):
  - Versioning enabled.
  - Server-side encryption: KMS.

## ElastiCache Backup Configuration

- **Daily snapshot**: 04:00–05:00 UTC.
- **Retention**: 35 days.
- **Encryption**: At-rest (KMS) and in-transit enabled.
- **Snapshot location**: S3 backup bucket.

## Pre-Deployment Backup Procedure

Before every staging deployment:

1. **Manual RDS snapshot:**

   ```bash
   aws rds create-db-snapshot \
     --db-instance-identifier ruachtrader-staging \
     --db-snapshot-identifier ruachtrader-staging-pre-deploy-$(date -u +%Y%m%dT%H%M%S)
   ```

2. **Verify Terraform state is versioned:**
   The state in S3 is automatically versioned. Verify:
   ```bash
   aws s3api list-object-versions \
     --bucket ruachtrader-staging-terraform-state \
     --prefix terraform.tfstate
   ```

## Backup Monitoring

- **RDS**: CloudWatch alarm on `BackupRetentionPeriod` change.
- **S3**: S3 Inventory reports for bucket contents.
- **ElastiCache**: CloudWatch alarm on `SnapshotFailure`.

## Recovery Point Objectives (RPO)

| Resource          | RPO                               |
| ----------------- | --------------------------------- |
| RDS PostgreSQL    | 24 hours (automated daily backup) |
| S3 Artifacts      | Near-zero (continuous versioning) |
| ElastiCache Redis | 24 hours (daily snapshot)         |
| Terraform State   | Per-deployment                    |

## Recovery Time Objectives (RTO)

| Resource                          | RTO                  |
| --------------------------------- | -------------------- |
| RDS PostgreSQL (snapshot restore) | 2 hours              |
| RDS PostgreSQL (PITR)             | 4 hours              |
| S3 Artifacts                      | Instant (versioning) |
| ElastiCache Redis                 | 1 hour               |
| Full environment                  | 8 hours              |

## Encryption

All backups are encrypted at rest using the staging KMS key
(`alias/ruachtrader-staging`). Key rotation is enabled.

## Compliance

This policy is enforced via Terraform. See:

- `infrastructure/staging/rds.tf` — backup retention, window, final snapshot
- `infrastructure/staging/s3.tf` — versioning, lifecycle rules
- `infrastructure/staging/elasticache.tf` — snapshot configuration
- `infrastructure/staging/backup.tf` — AWS Backup plan and vault
