# DB subnet group
resource "aws_db_subnet_group" "staging" {
  name       = "ruachtrader-staging-db-subnet-group"
  subnet_ids = aws_subnet.private_data[*].id

  tags = { Name = "ruachtrader-staging-db-subnet-group" }
}

# Parameter group
resource "aws_db_parameter_group" "staging" {
  name        = "ruachtrader-staging-pg-params"
  family      = "postgres17"
  description = "RuachTrader staging PostgreSQL parameter group"

  parameter {
    name  = "log_min_duration_statement"
    value = "1000"
  }

  parameter {
    name  = "log_connections"
    value = "1"
  }

  parameter {
    name  = "log_disconnections"
    value = "1"
  }

  parameter {
    name  = "shared_preload_libraries"
    value = "pg_stat_statements"
  }

  parameter {
    name  = "pg_stat_statements.track"
    value = "ALL"
  }
}

# RDS PostgreSQL instance
resource "aws_db_instance" "staging" {
  identifier     = "ruachtrader-staging"
  engine         = "postgres"
  engine_version = "17.4"
  instance_class = var.rds_instance_class

  allocated_storage = var.rds_allocated_storage
  storage_type      = "gp3"
  storage_encrypted = true
  kms_key_id        = aws_kms_key.staging.arn

  db_name  = "ruachtrader"
  username = "ruach_staging"
  password = random_password.rds_master.result

  db_subnet_group_name   = aws_db_subnet_group.staging.name
  parameter_group_name   = aws_db_parameter_group.staging.name
  vpc_security_group_ids = [aws_security_group.rds.id]

  multi_az                = true
  backup_retention_period = var.backup_retention_days
  backup_window           = "03:00-04:00"
  maintenance_window      = "sun:05:00-sun:06:00"

  copy_tags_to_snapshot     = true
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "ruachtrader-staging-final-${formatdate("YYYY-MM-DD-hhmm", timestamp())}"

  enabled_cloudwatch_logs_exports = [
    "postgresql",
    "upgrade",
  ]

  performance_insights_enabled          = true
  performance_insights_retention_period = 7
  monitoring_interval                   = 30
  monitoring_role_arn                   = aws_iam_role.rds_enhanced_monitoring.arn

  tags = { Name = "ruachtrader-staging-rds" }
}

# Random password for RDS master
resource "random_password" "rds_master" {
  length  = 32
  special = false
}

# Secret for RDS master credentials
resource "aws_secretsmanager_secret" "rds_master" {
  name                    = "ruachtrader/staging/database/master"
  description             = "RDS PostgreSQL master credentials for staging"
  kms_key_id              = aws_kms_key.staging.arn
  recovery_window_in_days = 7

  tags = { Name = "ruachtrader-staging-rds-secret" }
}

resource "aws_secretsmanager_secret_version" "rds_master" {
  secret_id = aws_secretsmanager_secret.rds_master.id
  secret_string = jsonencode({
    username = aws_db_instance.staging.username
    password = random_password.rds_master.result
    host     = aws_db_instance.staging.endpoint
    port     = 5432
    dbname   = "ruachtrader"
    engine   = "postgres"
  })
}

# IAM role for RDS enhanced monitoring
resource "aws_iam_role" "rds_enhanced_monitoring" {
  name = "ruachtrader-staging-rds-monitor-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "monitoring.rds.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "rds_enhanced_monitoring" {
  role       = aws_iam_role.rds_enhanced_monitoring.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole"
}
