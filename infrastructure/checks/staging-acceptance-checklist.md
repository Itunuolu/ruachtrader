# RuachTrader Staging — Acceptance Checklist

## Purpose

This checklist must be completed before declaring the staging environment ready
for pilot deployments. Each item must be independently verified by a team
member not involved in the deployment.

## Environment Information

| Item        | Value                                   |
| ----------- | --------------------------------------- |
| Staging URL | `https://staging.api.ruachtrader.com`   |
| Admin URL   | `https://staging.admin.ruachtrader.com` |
| Region      | `us-east-1`                             |
| Deployed by |                                         |
| Verified by |                                         |
| Date        |                                         |

## Infrastructure

- [ ] VPC created with correct CIDR (`10.64.0.0/16`)
- [ ] Public subnets in two AZs
- [ ] Private app subnets in two AZs
- [ ] Private data subnets in two AZs
- [ ] Terminal subnets created and isolated
- [ ] NAT Gateway deployed in public subnet
- [ ] Internet Gateway deployed
- [ ] VPC Endpoints created (S3, ECR, Logs, Monitoring, Secrets Manager)
- [ ] VPC Flow Logs enabled and shipping to CloudWatch

## Networking / Firewall

- [ ] ALB accepts HTTPS on port 443 only
- [ ] No SSH/RDP from internet except to bastion
- [ ] Terminal VMs have no public IP
- [ ] Terminal VMs have no inbound from internet
- [ ] Terminal VMs can reach API on port 3001 (internal)
- [ ] Terminal VMs can reach S3 via VPC Endpoint
- [ ] Terminal VMs can reach NTP on port 123
- [ ] Terminal VMs cannot reach internet except API/S3/NTP
- [ ] Cross-terminal traffic denied
- [ ] All security groups have default-deny egress
- [ ] NACLs configured at subnet level
- [ ] GuardDuty enabled

## Database (RDS PostgreSQL)

- [ ] Multi-AZ deployment
- [ ] Automated backups enabled (35-day retention)
- [ ] Backup window: 03:00–04:00 UTC
- [ ] Deletion protection enabled
- [ ] Storage encrypted with KMS
- [ ] Performance Insights enabled
- [ ] Enhanced Monitoring enabled
- [ ] CloudWatch Logs export enabled (postgresql, upgrade)
- [ ] Connection from API succeeds
- [ ] Connection from worker succeeds
- [ ] Connection from terminal VM (read-only) succeeds
- [ ] Master credentials stored in Secrets Manager

## Cache (ElastiCache Redis)

- [ ] Multi-AZ with automatic failover
- [ ] Encryption at rest (KMS)
- [ ] Encryption in transit
- [ ] Daily snapshot to S3 (35-day retention)
- [ ] AUTH token stored in Secrets Manager
- [ ] Connection from API succeeds
- [ ] Connection from worker succeeds
- [ ] Connection from terminal VM succeeds

## Object Storage (S3)

- [ ] Artifact bucket created with versioning
- [ ] Logs bucket created with versioning
- [ ] Backups bucket created with versioning
- [ ] All buckets have KMS encryption
- [ ] All buckets have public access blocks enabled
- [ ] Artifact bucket lifecycle policy (90-day noncurrent expiration)
- [ ] Logs bucket lifecycle policy (365-day expiration)
- [ ] Bucket policies enforce user isolation (prefix-based access)

## Application Services (ECS Fargate)

- [ ] API service running (desired count: 2)
- [ ] Worker service running (desired count: 1)
- [ ] API health endpoint responds: `/health/live`
- [ ] API readiness endpoint responds: `/health/ready`
- [ ] ALB target group health checks passing
- [ ] Container logs shipping to CloudWatch
- [ ] No secrets in task definition environment variables
- [ ] Task role has least-privilege permissions
- [ ] Execution role has least-privilege permissions
- [ ] Container Insights enabled

## Encryption (KMS)

- [ ] Staging KMS key created with alias `alias/ruachtrader-staging`
- [ ] Key rotation enabled (annual)
- [ ] Key used for RDS encryption
- [ ] Key used for ElastiCache encryption
- [ ] Key used for S3 encryption
- [ ] Key used for Secrets Manager
- [ ] Key used for EBS encryption (terminal VMs)

## Secrets Management

- [ ] Database credentials in Secrets Manager
- [ ] Redis AUTH token in Secrets Manager
- [ ] JWT signing secrets in Secrets Manager
- [ ] Terminal agent credentials in Secrets Manager
- [ ] Application encryption key in Secrets Manager
- [ ] All secrets encrypted with staging KMS key
- [ ] No staging secrets in source code
- [ ] No staging secrets in CI/CD configurations

## Logging and Monitoring

- [ ] API logs in `/ruachtrader/staging/api`
- [ ] Worker logs in `/ruachtrader/staging/worker`
- [ ] Notification worker logs in `/ruachtrader/staging/notification-worker`
- [ ] Admin logs in `/ruachtrader/staging/admin`
- [ ] Terminal agent logs in `/ruachtrader/staging/terminal-agent`
- [ ] VPC Flow Logs in `/ruachtrader/staging/vpc-flow-logs`
- [ ] CloudWatch alarms configured:
  - [ ] RDS CPU > 80%
  - [ ] Redis CPU > 80%
  - [ ] ALB 5xx > 10 in 5 minutes
  - [ ] Terminal VM CPU > 90%
  - [ ] Terminal VM status check failed
- [ ] Container Insights enabled on ECS cluster
- [ ] Log retention: 90 days

## Backups

- [ ] RDS automated backup configured
- [ ] AWS Backup plan created (daily, 90-day retention)
- [ ] Backup vault encrypted with KMS
- [ ] Backup selection covers RDS and ElastiCache
- [ ] Pre-deployment manual snapshot procedure documented
- [ ] S3 versioning verified (object recovery possible)

## Terminal VMs

- [ ] Terminal provisioning requires manual approval (no auto-provision)
- [ ] User data script installs MT5 demo account only
- [ ] CloudWatch agent installed and configured
- [ ] Agent credentials retrieved from Secrets Manager at boot
- [ ] Agent runs as scheduled task
- [ ] No public IP associated
- [ ] EBS volumes encrypted with KMS
- [ ] Instance profile has least-privilege IAM role
- [ ] No direct outbound to internet (except API/S3/NTP)

## Security

- [ ] No live trading account configured anywhere
- [ ] Demo-only flag enforced in API configuration
- [ ] GuardDuty enabled
- [ ] CloudTrail enabled (management events)
- [ ] VPC Flow Logs enabled (ALL traffic)
- [ ] Security groups enforce least privilege
- [ ] No secrets in user data or launch templates
- [ ] All service-to-service communication uses TLS
- [ ] ECR images scanned for vulnerabilities
- [ ] AWS Systems Manager Session Manager available (alternative to SSH)

## Access Control

- [ ] Bastion host deployed (admin-only access)
- [ ] Only authorized team members have AWS Console access
- [ ] IAM roles used instead of long-lived access keys
- [ ] No root user API keys exist
- [ ] Multi-factor authentication required for Console access

## Deployment Pipeline

- [ ] CI pipeline runs all checks before deploy
- [ ] Docker images built and pushed to ECR
- [ ] Terraform plan reviewed before apply
- [ ] Rollback procedure tested and documented
- [ ] Post-deployment health checks automated
- [ ] Deployment notifications configured

## Functional Tests

- [ ] API registration endpoint works
- [ ] JWT authentication flow works (login, refresh, logout)
- [ ] Artifact upload and download works with S3 presigned URLs
- [ ] Malware scan pipeline processes files
- [ ] Risk monitoring evaluates policies
- [ ] Notification delivery works (push and email)
- [ ] Admin dashboard loads and shows correct data
- [ ] E2E Playwright tests pass against staging

## Sign-Off

| Role     | Name | Date | Signature |
| -------- | ---- | ---- | --------- |
| Deployer |      |      |           |
| Reviewer |      |      |           |
| Security |      |      |           |
| Product  |      |      |           |

## Notes

<!-- Add any deviations, observations, or follow-up items below -->
