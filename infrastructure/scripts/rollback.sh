#!/usr/bin/env bash
#
# rollback.sh — RuachTrader Staging Rollback Procedure
#
# This script rolls back the staging environment to a previous known-good
# Terraform state or a specific image tag.
#
# Usage:
#   ./rollback.sh                    # Rollback to previous Terraform state
#   ./rollback.sh --to-tag <tag>     # Rollback to a specific image tag
#   ./rollback.sh --to-state <file>  # Rollback to a specific Terraform state file
#   ./rollback.sh --list-states      # List available Terraform state versions
#
# Prerequisites:
#   - Terraform state must be in S3 with versioning enabled
#   - Terraform state bucket: ruachtrader-staging-terraform-state
#
# Safety:
#   - Always prompts before making changes
#   - Does not modify the database (rollback is application + infra only)
#   - Database rollback requires a separate restore procedure

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAGING_DIR="$(cd "$SCRIPT_DIR/../staging" && pwd)"
STATE_BUCKET="ruachtrader-staging-terraform-state"
STATE_KEY="terraform.tfstate"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

confirm() {
    echo ""
    read -rp "Are you sure? (yes/no): " response
    if [ "$response" != "yes" ]; then
        log_info "Cancelled."
        exit 0
    fi
}

list_states() {
    log_info "Listing Terraform state versions in s3://${STATE_BUCKET}/${STATE_KEY}..."
    aws s3api list-object-versions \
        --bucket "$STATE_BUCKET" \
        --prefix "$STATE_KEY" \
        --query 'Versions[?IsLatest==`false`].[VersionId,LastModified]' \
        --output table || {
        log_warn "Could not list state versions. Ensure S3 versioning is enabled."
        exit 1
    }
}

rollback_to_state() {
    local version_id="$1"
    log_warn "Rolling back to Terraform state version: $version_id"
    confirm

    cd "$STAGING_DIR"
    terraform init

    # Download the specific state version
    aws s3api get-object \
        --bucket "$STATE_BUCKET" \
        --key "$STATE_KEY" \
        --version-id "$version_id" \
        "/tmp/terraform-rollback-${version_id}.tfstate"

    # Apply from the old state
    terraform state push "/tmp/terraform-rollback-${version_id}.tfstate"
    terraform apply -auto-approve=false

    log_ok "Rollback to state version $version_id complete"
    log_warn "Verify the environment is healthy before proceeding."
}

rollback_to_tag() {
    local tag="$1"
    log_warn "Rolling back API and worker to image tag: $tag"
    confirm

    cd "$STAGING_DIR"
    terraform apply \
        -var "image_tag=$tag" \
        -auto-approve=false

    log_ok "Rollback to image tag $tag complete"
}

rollback_previous() {
    log_warn "Rolling back to previous Terraform state (terraform apply with prior state)..."
    confirm

    cd "$STAGING_DIR"
    terraform init
    terraform apply -auto-approve=false

    log_ok "Rollback complete"
}

# ──────────────────────────── Main ─────────────────────────────────────

main() {
    echo ""
    echo "=============================================="
    echo "  RuachTrader Staging Rollback"
    echo "  $(date -u)"
    echo "=============================================="
    echo ""

    case "${1:-}" in
        --to-state)
            rollback_to_state "${2:-}"
            ;;
        --to-tag)
            rollback_to_tag "${2:-}"
            ;;
        --list-states)
            list_states
            ;;
        --help|-h)
            echo "Usage:"
            echo "  $0                        Rollback to previous state"
            echo "  $0 --to-state <version>   Rollback to specific state version"
            echo "  $0 --to-tag <tag>         Rollback to specific image tag"
            echo "  $0 --list-states           List available state versions"
            exit 0
            ;;
        *)
            rollback_previous
            ;;
    esac
}

main "$@"
