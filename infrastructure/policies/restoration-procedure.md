# RuachTrader Staging — Restoration Procedure

## Scope

This document covers restoring the staging environment after data loss,
corruption, or infrastructure failure.

## Types of Restoration

| Type                          | Tool                         | Downtime   | Data Loss                   |
| ----------------------------- | ---------------------------- | ---------- | --------------------------- |
| Database snapshot restore     | `restore.sh --from-snapshot` | 30–120 min | Changes after snapshot      |
| Point-in-time recovery (PITR) | `restore.sh --from-time`     | 30–240 min | Changes after recovery time |
| S3 object recovery            | S3 versioning                | None       | None (instant)              |
| ElastiCache restore           | Snapshot restore             | 30–60 min  | Changes after snapshot      |
| Full environment restore      | Terraform + scripts          | 2–8 hours  | Based on backup age         |

## Pre-Restoration Checklist

- [ ] Incident documented with timestamp, impact, and root cause
- [ ] Backup verified as uncorrupted
- [ ] Current state captured (Terraform state, RDS snapshot before restore)
- [ ] All active deployments paused or quarantined
- [ ] Pilot users notified of expected downtime
- [ ] Restore script and procedure reviewed by two team members
- [ ] Rollback plan prepared if restore fails

## Database Restoration

### From Snapshot

1. **Identify the target snapshot:**

   ```bash
   ./infrastructure/scripts/restore.sh --list-snapshots
   ```

2. **Stop the application:**

   ```bash
   terraform apply -var="desired_count_api=0" -var="desired_count_worker=0"
   ```

3. **Run the restore:**

   ```bash
   ./infrastructure/scripts/restore.sh --from-snapshot ruachtrader-staging-2026-07-24-03-00
   ```

4. **Verify the restored database:**

   ```bash
   # Connect and check latest records
   psql "$DATABASE_URL" -c "SELECT COUNT(*) FROM users;"
   psql "$DATABASE_URL" -c "SELECT MAX(created_at) FROM audit_events;"
   ```

5. **Clear Redis cache:**

   ```bash
   redis-cli -h "$REDIS_ENDPOINT" FLUSHALL
   ```

6. **Start the application:**

   ```bash
   terraform apply -var="desired_count_api=2" -var="desired_count_worker=1"
   ```

7. **Verify application health:**

   ```bash
   curl -s https://staging.api.ruachtrader.com/health/ready | jq .
   curl -s https://staging.api.ruachtrader.com/health/live | jq .
   ```

8. **Post-restoration activities:**
   - Notify pilot users that service is restored
   - Verify all deployments are active
   - Verify credentials still work (RDS restore does not change passwords)
   - Document restoration in incident timeline
   - Schedule root cause analysis

### From Point-in-Time Recovery

Follow the same steps as snapshot restore, but use:

```bash
./infrastructure/scripts/restore.sh --from-time "2026-07-24T14:30:00Z"
```

## S3 Object Recovery

1. **List object versions:**

   ```bash
   aws s3api list-object-versions \
     --bucket ruachtrader-staging-artifacts \
     --prefix "users/${USER_ID}/"
   ```

2. **Restore a specific version:**

   ```bash
   aws s3api get-object \
     --bucket ruachtrader-staging-artifacts \
     --key "users/${USER_ID}/artifacts/ea-file.ex5" \
     --version-id "VERSION_ID" \
     restored-file.ex5
   ```

3. **Copy back to current version:**
   ```bash
   aws s3 cp restored-file.ex5 \
     s3://ruachtrader-staging-artifacts/users/${USER_ID}/artifacts/ea-file.ex5
   ```

## ElastiCache Redis Restoration

1. **Identify the latest snapshot:**

   ```bash
   aws elasticache describe-snapshots \
     --cache-cluster-id ruachtrader-staging-redis-001
   ```

2. **Restore from snapshot:**

   ```bash
   aws elasticache create-cache-cluster \
     --cache-cluster-id ruachtrader-staging-redis-restored \
     --snapshot-name "automatic.ruachtrader-staging-redis-2026-07-24-04-00" \
     --num-cache-nodes 1 \
     --cache-node-type cache.t3.small
   ```

3. **Promote restored cluster** by updating the ElastiCache endpoint in
   Terraform and re-applying.

## Full Environment Restoration

Full restoration is performed by re-running Terraform with the last known-good
state version.

1. **Identify the good state:**

   ```bash
   aws s3api list-object-versions \
     --bucket ruachtrader-staging-terraform-state \
     --prefix terraform.tfstate
   ```

2. **Restore Terraform state:**

   ```bash
   aws s3api get-object \
     --bucket ruachtrader-staging-terraform-state \
     --key terraform.tfstate \
     --version-id "GOOD_VERSION_ID" \
     /tmp/good-state.tfstate
   ```

3. **Apply the restored state:**

   ```bash
   cd infrastructure/staging
   terraform init
   terraform state push /tmp/good-state.tfstate
   terraform apply -auto-approve=false
   ```

4. **Restore the database** from the closest snapshot before the failure.

5. **Restore Redis** from the closest snapshot.

6. **Run full acceptance checklist** (`infrastructure/checks/staging-acceptance-checklist.md`).

## Post-Restoration Verification

- [ ] API health endpoint returns `{"status":"ready"}`
- [ ] Worker begins processing queued jobs
- [ ] Redis cache is warm (data loaded on demand)
- [ ] All pilot deployment credentials are valid
- [ ] S3 objects are accessible (presigned URLs work)
- [ ] Audit events show the restoration activity
- [ ] Risk monitoring is active for all deployments
- [ ] Notifications are flowing

## Rollback of a Failed Restoration

If the restoration itself fails or produces unexpected results:

1. **Promote the pre-restore backup:**
   If the original RDS instance was renamed (e.g., `ruachtrader-staging-prerestore-20260724`),
   rename it back:

   ```bash
   aws rds modify-db-instance \
     --db-instance-identifier ruachtrader-staging-prerestore-20260724 \
     --new-db-instance-identifier ruachtrader-staging \
     --apply-immediately
   ```

2. **Re-apply the previous Terraform state** (before the restoration).

3. **Verify application health** using the checklist above.

## Restoration Without Deployment Scripts

If the deployment scripts are unavailable:

1. Use the AWS Console or CLI to restore RDS manually.
2. Use Terraform from a separate machine with the state downloaded from S3.
3. Use the AWS Console to restore ElastiCache.
4. Enable S3 versioning and recover objects through the Console.
