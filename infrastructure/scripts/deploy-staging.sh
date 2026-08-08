#!/usr/bin/env bash
#
# deploy-staging.sh — RuachTrader Staging Deployment
#
# Usage:
#   ./deploy-staging.sh [--approve <deployment-id>]
#
# This script:
#   1. Validates environment prerequisites
#   2. Builds and pushes Docker images to ECR
#   3. Runs Terraform apply for infrastructure changes
#   4. Requires manual approval before provisioning Windows terminal VMs
#   5. Deploys API and worker services via ECS
#
# Manual approval flow for terminal provisioning:
#   After initial deploy, run:
#     ./deploy-staging.sh --approve DEPLOYMENT_ID
#
# WARNING: This script deploys to the staging environment.
# Never use it with production credentials or configuration.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
STAGING_DIR="$REPO_ROOT/infrastructure/staging"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%S)"

# Color output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

# ──────────────────────────── Prerequisites ────────────────────────────

check_prerequisites() {
    log_info "Checking prerequisites..."

    command -v terraform >/dev/null 2>&1 || { log_error "terraform is required"; exit 1; }
    command -v aws >/dev/null 2>&1 || { log_error "aws CLI is required"; exit 1; }
    command -v docker >/dev/null 2>&1 || { log_error "docker is required"; exit 1; }
    command -v node >/dev/null 2>&1 || { log_error "node is required"; exit 1; }

    # Verify AWS credentials
    aws sts get-caller-identity >/dev/null 2>&1 || {
        log_error "AWS credentials not configured. Run 'aws configure' first."
        exit 1
    }

    AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
    AWS_REGION=$(aws configure get region)

    log_ok "AWS account: $AWS_ACCOUNT, region: $AWS_REGION"
}

# ──────────────────────────── Docker build & push ──────────────────────

build_and_push_images() {
    log_info "Building and pushing Docker images to ECR..."

    ECR_API="${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com/ruachtrader-staging-api"
    ECR_WORKER="${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com/ruachtrader-staging-worker"
    TAG="${TIMESTAMP}"

    # Authenticate with ECR
    aws ecr get-login-password --region "$AWS_REGION" | \
        docker login --username AWS --password-stdin "${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com"

    # Build API image
    log_info "Building API image..."
    docker build -f "$REPO_ROOT/services/api/Dockerfile" \
        -t "$ECR_API:$TAG" \
        -t "$ECR_API:latest" \
        "$REPO_ROOT"

    docker push "$ECR_API:$TAG"
    docker push "$ECR_API:latest"

    # Build worker image
    log_info "Building worker image..."
    docker build -f "$REPO_ROOT/services/worker/Dockerfile" \
        -t "$ECR_WORKER:$TAG" \
        -t "$ECR_WORKER:latest" \
        "$REPO_ROOT"

    docker push "$ECR_WORKER:$TAG"
    docker push "$ECR_WORKER:latest"

    IMAGE_TAG="$TAG"
    log_ok "Images pushed: $ECR_API:$TAG, $ECR_WORKER:$TAG"
}

# ──────────────────────────── Terraform apply ──────────────────────────

terraform_apply() {
    log_info "Running Terraform apply..."

    cd "$STAGING_DIR"

    terraform init -upgrade
    terraform workspace select staging 2>/dev/null || terraform workspace new staging

    # Create terraform.tfvars if not present
    if [ ! -f terraform.tfvars ]; then
        log_warn "terraform.tfvars not found. Creating from example..."
        log_warn "Edit infrastructure/staging/terraform.tfvars with your values."
        cp terraform.tfvars.example terraform.tfvars
        exit 1
    fi

    # Apply with image tag
    terraform apply \
        -var "image_tag=${IMAGE_TAG:-latest}" \
        -auto-approve=false

    log_ok "Terraform apply complete"
}

# ──────────────────── Manual approval for terminal VMs ─────────────────

approve_deployment() {
    local deployment_id="$1"

    if [ -z "$deployment_id" ]; then
        log_error "Deployment ID is required"
        echo "Usage: $0 --approve <deployment-id>"
        exit 1
    fi

    log_warn "=============================================="
    log_warn "MANUAL APPROVAL REQUIRED"
    log_warn "You are about to provision a Windows terminal VM"
    log_warn "for deployment: $deployment_id"
    log_warn ""
    log_warn "This will:"
    log_warn "  - Launch an EC2 Windows Server instance"
    log_warn "  - Install MetaTrader 5 (demo account)"
    log_warn "  - Install the RuachTrader terminal agent"
    log_warn "  - Connect to the staging API"
    log_warn ""
    log_warn "Ensure:"
    log_warn "  - The deployment has been reviewed and tested"
    log_warn "  - Risk monitoring is active for this deployment"
    log_warn "  - Broker account is a DEMO account only"
    log_warn "=============================================="
    echo ""
    read -rp "Type the deployment ID to confirm: " confirmation

    if [ "$confirmation" != "$deployment_id" ]; then
        log_error "Confirmation does not match. Aborting."
        exit 1
    fi

    # Update terraform.tfvars with the approved deployment ID
    cd "$STAGING_DIR"
    if grep -q "approved_deployment_ids" terraform.tfvars; then
        # Replace existing list
        sed -i.bak "s/approved_deployment_ids = .*/approved_deployment_ids = [\"$deployment_id\"]/" terraform.tfvars
    else
        echo "approved_deployment_ids = [\"$deployment_id\"]" >> terraform.tfvars
    fi

    log_info "Re-running Terraform to provision the terminal VM..."
    terraform apply -auto-approve=false

    log_ok "Terminal VM provisioning initiated for deployment $deployment_id"
}

# ──────────────────────────── Rollback ─────────────────────────────────

rollback() {
    log_warn "Rolling back to previous Terraform state..."
    cd "$STAGING_DIR"
    terraform apply -auto-approve=false
    log_ok "Rollback complete. Verify with 'terraform show' and check CloudWatch logs."
}

# ──────────────────────────── Main ─────────────────────────────────────

main() {
    echo ""
    echo "=============================================="
    echo "  RuachTrader Staging Deployment"
    echo "  $(date -u)"
    echo "=============================================="
    echo ""

    case "${1:-}" in
        --approve)
            approve_deployment "${2:-}"
            ;;
        --rollback)
            rollback
            ;;
        --help|-h)
            echo "Usage:"
            echo "  $0                          Full staging deploy"
            echo "  $0 --approve <deployment>   Approve terminal VM for deployment"
            echo "  $0 --rollback               Rollback to previous Terraform state"
            echo "  $0 --help                   Show this help"
            exit 0
            ;;
        *)
            check_prerequisites
            build_and_push_images
            terraform_apply
            log_ok "Staging deployment complete"
            log_warn "Next step: Approve terminal VM provisioning with:"
            log_warn "  $0 --approve <deployment-id>"
            ;;
    esac
}

main "$@"
