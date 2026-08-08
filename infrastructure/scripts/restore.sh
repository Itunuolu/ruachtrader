#!/usr/bin/env bash
#
# restore.sh — RuachTrader Staging Database Restoration Procedure
#
# This script restores the staging PostgreSQL database from an RDS snapshot
# or a point-in-time recovery.
#
# Usage:
#   ./restore.sh --from-snapshot <snapshot-id>
#   ./restore.sh --from-time <timestamp>
#   ./restore.sh --list-snapshots
#
# WARNING:
#   - Restoring the database will cause data loss for changes made after the
#     snapshot or recovery time.
#   - The staging API and workers must be stopped during restore.
#   - After restore, the API will serve stale data until re-synced.
#   - This does NOT restore ElastiCache Redis — Redis is repopulated from
#     the database as the application runs.
#   - Verify all deployments and credentials after restoration.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAGING_DIR="$(cd "$SCRIPT_DIR/../staging" && pwd)"
RDS_INSTANCE="ruachtrader-staging"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

confirm_destructive() {
    local action="$1"
    echo ""
    log_warn "=============================================="
    log_warn "DESTRUCTIVE ACTION: $action"
    log_warn "This will cause data loss and downtime."
    log_warn "=============================================="
    echo ""
    read -rp "Type 'restore' to confirm: " response
    if [ "$response" != "restore" ]; then
        log_info "Cancelled."
        exit 0
    fi
}

list_snapshots() {
    log_info "Listing RDS snapshots for $RDS_INSTANCE..."
    aws rds describe-db-snapshots \
        --db-instance-identifier "$RDS_INSTANCE" \
        --query 'DBSnapshots[*].[DBSnapshotIdentifier,SnapshotCreateTime,Status]' \
        --output table

    log_info "Automated snapshots (system-managed):"
    aws rds describe-db-snapshots \
        --db-instance-identifier "$RDS_INSTANCE" \
        --snapshot-type automated \
        --query 'DBSnapshots[*].[DBSnapshotIdentifier,SnapshotCreateTime,Status]' \
        --output table
}

stop_application() {
    log_warn "Stopping application services..."
    cd "$STAGING_DIR"
    terraform apply -var="desired_count_api=0" -var="desired_count_worker=0" -auto-approve=false
    log_info "Application services stopped."
}

start_application() {
    log_info "Starting application services..."
    cd "$STAGING_DIR"
    terraform apply -var="desired_count_api=2" -var="desired_count_worker=1" -auto-approve=false
    log_info "Application services started."
}

restore_from_snapshot() {
    local snapshot_id="$1"
    local restore_identifier="${RDS_INSTANCE}-restored-$(date -u +%Y%m%d%H%M%S)"

    confirm_destructive "Restore RDS from snapshot $snapshot_id"

    stop_application

    log_info "Restoring RDS from snapshot: $snapshot_id"
    aws rds restore-db-instance-from-db-snapshot \
        --db-instance-identifier "$restore_identifier" \
        --db-snapshot-identifier "$snapshot_id" \
        --db-instance-class "db.t3.medium" \
        --storage-type "gp3" \
        --multi-az \
        --publicly-accessible false \
        --db-subnet-group-name "ruachtrader-staging-db-subnet-group" \
        --vpc-security-group-ids "$(terraform output -raw rds_security_group_id)" \
        --copy-tags-to-snapshot

    log_info "Waiting for restore to complete..."
    aws rds wait db-instance-available --db-instance-identifier "$restore_identifier"

    # Rename the original instance and promote the restored one
    log_info "Renaming original instance to ${RDS_INSTANCE}-prerestore-$(date -u +%Y%m%d)"
    aws rds modify-db-instance \
        --db-instance-identifier "$RDS_INSTANCE" \
        --new-db-instance-identifier "${RDS_INSTANCE}-prerestore-$(date -u +%Y%m%d)" \
        --apply-immediately

    aws rds wait db-instance-available \
        --db-instance-identifier "${RDS_INSTANCE}-prerestore-$(date -u +%Y%m%d)"

    aws rds modify-db-instance \
        --db-instance-identifier "$restore_identifier" \
        --new-db-instance-identifier "$RDS_INSTANCE" \
        --apply-immediately

    aws rds wait db-instance-available --db-instance-identifier "$RDS_INSTANCE"

    log_info "Database restored from snapshot $snapshot_id"

    start_application

    log_warn "Post-restore checklist:"
    log_warn "  1. Update DATABASE_URL secret in Secrets Manager if endpoint changed"
    log_warn "  2. Verify API health: curl https://staging.api.ruachtrader.com/health/ready"
    log_warn "  3. Verify worker is processing jobs"
    log_warn "  4. Check CloudWatch logs for errors"
    log_warn "  5. Verify all deployments and their credentials"
    log_warn "  6. Clear Redis cache if data may be stale"
    log_warn "  7. Notify pilot users of the restoration"
}

restore_from_time() {
    local restore_time="$1"
    local restore_identifier="${RDS_INSTANCE}-pitr-$(date -u +%Y%m%d%H%M%S)"

    confirm_destructive "Point-in-time recovery to $restore_time"

    stop_application

    log_info "Restoring RDS to point in time: $restore_time"
    aws rds restore-db-instance-to-point-in-time \
        --source-db-instance-identifier "$RDS_INSTANCE" \
        --target-db-instance-identifier "$restore_identifier" \
        --restore-time "$restore_time" \
        --db-instance-class "db.t3.medium" \
        --storage-type "gp3" \
        --multi-az \
        --copy-tags-to-snapshot

    log_info "Waiting for restore to complete..."
    aws rds wait db-instance-available --db-instance-identifier "$restore_identifier"

    # Same rename/promote flow as snapshot restore
    aws rds modify-db-instance \
        --db-instance-identifier "$RDS_INSTANCE" \
        --new-db-instance-identifier "${RDS_INSTANCE}-prerestore-$(date -u +%Y%m%d)" \
        --apply-immediately

    aws rds wait db-instance-available \
        --db-instance-identifier "${RDS_INSTANCE}-prerestore-$(date -u +%Y%m%d)"

    aws rds modify-db-instance \
        --db-instance-identifier "$restore_identifier" \
        --new-db-instance-identifier "$RDS_INSTANCE" \
        --apply-immediately

    aws rds wait db-instance-available --db-instance-identifier "$RDS_INSTANCE"

    log_info "Database restored to point in time: $restore_time"

    start_application

    log_warn "Post-restore checklist (same as snapshot restore)"
}

# ──────────────────────────── Main ─────────────────────────────────────

main() {
    echo ""
    echo "=============================================="
    echo "  RuachTrader Staging Database Restore"
    echo "  $(date -u)"
    echo "=============================================="
    echo ""

    case "${1:-}" in
        --from-snapshot)
            restore_from_snapshot "${2:-}"
            ;;
        --from-time)
            restore_from_time "${2:-}"
            ;;
        --list-snapshots)
            list_snapshots
            ;;
        --help|-h)
            echo "Usage:"
            echo "  $0 --from-snapshot <id>  Restore from a specific snapshot"
            echo "  $0 --from-time <time>    Point-in-time recovery"
            echo "  $0 --list-snapshots      List available snapshots"
            exit 0
            ;;
        *)
            echo "Usage: $0 --from-snapshot <id> | --from-time <time> | --list-snapshots"
            exit 1
            ;;
    esac
}

main "$@"
