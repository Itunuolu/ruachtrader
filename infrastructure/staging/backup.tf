# RDS automated backup is configured in rds.tf via backup_retention_period.
# This file adds additional backup infrastructure.

# GuardDuty for monitoring (optional but recommended)
resource "aws_guardduty_detector" "staging" {
  enable                       = true
  finding_publishing_frequency = "FIFTEEN_MINUTES"

  tags = { Name = "ruachtrader-staging-guardduty" }
}

# AWS Backup plan
resource "aws_backup_plan" "staging" {
  name = "ruachtrader-staging-backup-plan"

  rule {
    rule_name         = "daily-backup"
    target_vault_name = aws_backup_vault.staging.name
    schedule          = "cron(0 3 * * ? *)"
    start_window      = 60
    completion_window = 180

    lifecycle {
      delete_after = 90
    }

    recovery_point_tags = {
      Environment = "staging"
      Type        = "scheduled-backup"
    }
  }

  tags = { Name = "ruachtrader-staging-backup-plan" }
}

resource "aws_backup_vault" "staging" {
  name        = "ruachtrader-staging-backup-vault"
  kms_key_arn = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-backup-vault" }
}

# Backup selection: tag-based
resource "aws_backup_selection" "staging" {
  name         = "ruachtrader-staging-backup-selection"
  plan_id      = aws_backup_plan.staging.id
  resources    = [
    aws_db_instance.staging.arn,
    aws_elasticache_replication_group.staging.arn,
  ]

  selection_tag {
    type  = "STRING_EQUALS"
    key   = "Environment"
    value = "staging"
  }
}
