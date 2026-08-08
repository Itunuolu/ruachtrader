# RuachTrader Staging Infrastructure

## Overview

RuachTrader's staging environment supports pilot deployments of the EA-trading
platform using **MT5 demo accounts only**. Every resource is isolated from
production and development.

### Architecture

```
Internet
   │
   ├── ALB (HTTPS) ──── ECS/Fargate ──── API + Workers
   │                                    │
   │                                    ├── RDS PostgreSQL (managed, encrypted)
   │                                    ├── ElastiCache Redis (managed, encrypted)
   │                                    ├── S3 (private, encrypted, user-isolated)
   │                                    └── KMS (envelope encryption)
   │
   ├── Admin Dashboard (Next.js) ──── CloudFront + S3 or ECS
   │
   └── Bastion Host (SSH) ──── Private subnet ──── Windows Terminal VM(s)
                                                    ├── MT5 demo account
                                                    ├── Python terminal agent
                                                    └── No public endpoint
```

### Network topology

| Layer                    | CIDR                             | Description               |
| ------------------------ | -------------------------------- | ------------------------- |
| VPC                      | `10.64.0.0/16`                   | Staging VPC               |
| Public subnets           | `10.64.0.0/24`, `10.64.1.0/24`   | ALB, NAT Gateway, Bastion |
| Private app subnets      | `10.64.10.0/24`, `10.64.11.0/24` | API, Workers, Admin       |
| Private data subnets     | `10.64.20.0/24`, `10.64.21.0/24` | RDS, ElastiCache          |
| Private terminal subnets | `10.64.30.0/24`–`10.64.39.0/24`  | Windows Terminal VMs      |

### Key principles

1. **Demo only** — all broker accounts are MT5 demo. No live-trading path exists.
2. **Isolation** — each Windows terminal VM is in its own `/24` subnet with
   dedicated security group.
3. **No public terminal agent** — terminal VMs have no public IP, no public DNS,
   no inbound from internet. Outbound restricted to API endpoint + S3 + NTP.
4. **Encryption at rest and in transit** — KMS for envelope encryption, TLS for
   all service-to-service communication.
5. **Central logging** — all services ship structured JSON logs to CloudWatch
   Logs with 90-day retention.
6. **Automated backups** — RDS automated backups (35-day retention), S3
   versioning, ElastiCache snapshot to S3.
7. **Manual approval** — Windows terminal provisioning requires a human to
   approve via the deployment script.
8. **No production secrets** — separate KMS keys, separate S3 bucket, separate
   RDS instance, separate encryption keys for all staging resources.

### Related documents

| Document                     | Path                                                    |
| ---------------------------- | ------------------------------------------------------- |
| Terraform configuration      | `infrastructure/staging/`                               |
| Deployment script            | `infrastructure/scripts/deploy-staging.sh`              |
| Rollback procedure           | `infrastructure/policies/rollback-procedure.md`         |
| Restoration procedure        | `infrastructure/policies/restoration-procedure.md`      |
| Firewall policy              | `infrastructure/policies/firewall-policy.md`            |
| Backup policy                | `infrastructure/policies/backup-policy.md`              |
| Secret inventory             | `infrastructure/inventory/secret-inventory.md`          |
| Staging acceptance checklist | `infrastructure/checks/staging-acceptance-checklist.md` |
