# RuachTrader Staging — Rollback Procedure

## Scope

Procedures for rolling back a staging deployment when a release causes
unexpected behavior, test failures, or service degradation.

## Trigger Conditions

Rollback is initiated when:

| Condition                           | Severity | Action                             |
| ----------------------------------- | -------- | ---------------------------------- |
| API health check fails after deploy | Critical | Immediate rollback                 |
| Worker fails to process queue jobs  | Critical | Immediate rollback                 |
| >5% of API requests return 5xx      | High     | Rollback within 30 minutes         |
| Risk monitoring reports anomalies   | High     | Investigate, rollback if confirmed |
| Database migration errors           | Critical | Immediate rollback                 |
| Credential access failures          | Critical | Immediate rollback                 |

## Rollback Methods

### Method 1: Image Tag Rollback

Rolls back the API and worker to a previous Docker image tag. The database is
NOT modified.

```bash
# List recent tags
aws ecr list-images --repository-name ruachtrader-staging-api --query 'imageIds[].imageTag' | head -20

# Rollback to a specific tag
./infrastructure/scripts/rollback.sh --to-tag 20260724T120000
```

**When to use:** The new code has a bug but the database schema is unchanged.

### Method 2: Terraform State Rollback

Rolls back the entire infrastructure to a previous Terraform state file.

```bash
# List available state versions
./infrastructure/scripts/rollback.sh --list-states

# Rollback to a specific state version
./infrastructure/scripts/rollback.sh --to-state "VERSION_ID"
```

**When to use:** Infrastructure changes (security groups, environment variables,
service configuration) caused the issue.

### Method 3: Database Rollback

If a database migration caused the issue, the database must be restored
separately. See `restoration-procedure.md`.

```bash
./infrastructure/scripts/restore.sh --from-snapshot ruachtrader-staging-pre-deploy-20260724T120000
```

**When to use:** A Prisma migration changed the schema in an incompatible way
or caused data loss.

## Rollback Procedure

### Immediate (First 5 Minutes)

1. **Identify the rollback target:**

   ```bash
   # For image rollback - identify the last known-good tag
   aws ecr batch-get-image \
     --repository-name ruachtrader-staging-api \
     --image-ids imageTag=latest \
     --query 'images[0].imageManifest' | sha256sum

   # For state rollback - list available state versions
   ./infrastructure/scripts/rollback.sh --list-states
   ```

2. **Stop new traffic:**

   ```bash
   # Deregister the current target group
   aws elbv2 modify-target-group-attributes \
     --target-group-arn "$TG_ARN" \
     --attributes Key=deregistration_delay.timeout_seconds,Value=0
   ```

3. **Notify affected users:**
   Post in the team communication channel that a rollback is in progress.

### Short-term (5–15 Minutes)

4. **Execute the rollback:**

   ```bash
   # Image tag rollback (no infra changes)
   ./infrastructure/scripts/rollback.sh --to-tag 20260724T120000

   # OR full Terraform rollback
   ./infrastructure/scripts/rollback.sh
   ```

5. **Monitor deployment:**
   ```bash
   # Watch ECS service deployment
   aws ecs describe-services \
     --cluster ruachtrader-staging-cluster \
     --services ruachtrader-staging-api \
     --query 'services[0].deployments'

   # Watch health checks
   watch -n 5 curl -s https://staging.api.ruachtrader.com/health/ready
   ```

### Recovery (15–60 Minutes)

6. **Verify full health:**

   ```bash
   # API health
   curl -s https://staging.api.ruachtrader.com/health/live | jq .
   curl -s https://staging.api.ruachtrader.com/health/ready | jq .

   # Worker health
   curl -s https://staging.worker.ruachtrader.com/health/live | jq .

   # Verify database connectivity
   psql "$DATABASE_URL" -c "SELECT 1;"
   ```

7. **Verify risk monitoring:**

   ```bash
   # Check risk policy status
   curl -s https://staging.api.ruachtrader.com/v1/risk/policies \
     -H "Authorization: Bearer $ADMIN_TOKEN" | jq .
   ```

8. **Verify pilot deployments:**
   ```bash
   # Check deployment statuses
   curl -s https://staging.api.ruachtrader.com/v1/deployments \
     -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.items[] | {id, status}'
   ```

### Post-Rollback

9. **Document the rollback:**
   - Timestamp of rollback
   - Rollback method used
   - Root cause (known or suspected)
   - Changes deployed since last-good state
   - Any data loss or user impact

10. **Blame-free post-mortem:**
    - What was the trigger?
    - Why wasn't it caught in CI?
    - What process change prevents recurrence?
    - What test or check should be added?

## Rollback Safety

- **Database migrations must be backward-compatible** for at least one
  deployment cycle. If a migration cannot be reversed (e.g., destructive DDL),
  a `rollback.sql` must be committed alongside the migration.
- **Application code must support the previous N-1 database schema** for at
  least 15 minutes to allow rollback without data loss.
- **Feature flags** should be preferred over schema changes for risky
  functionality.

## Rollback Testing

The rollback procedure should be tested:

- During staging environment acceptance (see checklist)
- After any database migration that adds a rollback.sql
- After any infrastructure change
- At least once per quarter as a drill

## Automated Rollback

CI/CD pipelines can be configured to automatically initiate a rollback if
post-deployment health checks fail for 5 consecutive attempts.
Automatic rollback is **not enabled** for the staging environment to allow
human judgment. Enable it only after proven reliable in staging drills.
