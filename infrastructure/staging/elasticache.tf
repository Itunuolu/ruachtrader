# ElastiCache subnet group
resource "aws_elasticache_subnet_group" "staging" {
  name       = "ruachtrader-staging-redis-subnet-group"
  subnet_ids = aws_subnet.private_data[*].id
}

# ElastiCache parameter group
resource "aws_elasticache_parameter_group" "staging" {
  name        = "ruachtrader-staging-redis-params"
  family      = "redis7"
  description = "RuachTrader staging Redis parameter group"

  parameter {
    name  = "timeout"
    value = "300"
  }

  parameter {
    name  = "tcp-keepalive"
    value = "300"
  }

  parameter {
    name  = "maxmemory-policy"
    value = "allkeys-lru"
  }

  parameter {
    name  = "notify-keyspace-events"
    value = "Ex"
  }
}

# ElastiCache Redis replication group
resource "aws_elasticache_replication_group" "staging" {
  replication_group_id          = "ruachtrader-staging-redis"
  description                   = "RuachTrader staging Redis cluster"
  engine                        = "redis"
  engine_version                = "7.1"
  node_type                     = var.elasticache_node_type
  num_cache_clusters            = 2
  multi_az_enabled              = true
  automatic_failover_enabled    = true

  subnet_group_name             = aws_elasticache_subnet_group.staging.name
  security_group_ids            = [aws_security_group.elasticache.id]
  parameter_group_name          = aws_elasticache_parameter_group.staging.name

  port                          = 6379
  at_rest_encryption_enabled    = true
  transit_encryption_enabled    = true
  kms_key_id                    = aws_kms_key.staging.arn

  auto_minor_version_upgrade    = true
  maintenance_window            = "sun:06:00-sun:07:00"

  snapshot_retention_limit      = var.backup_retention_days
  snapshot_window               = "04:00-05:00"
  snapshot_arns                 = []

  tags = { Name = "ruachtrader-staging-redis" }
}

# Secret for ElastiCache credentials
resource "aws_secretsmanager_secret" "redis_auth" {
  name                    = "ruachtrader/staging/redis/auth"
  description             = "ElastiCache Redis AUTH token for staging"
  kms_key_id              = aws_kms_key.staging.arn
  recovery_window_in_days = 7

  tags = { Name = "ruachtrader-staging-redis-secret" }
}

resource "aws_secretsmanager_secret_version" "redis_auth" {
  secret_id = aws_secretsmanager_secret.redis_auth.id
  secret_string = jsonencode({
    primary_endpoint = aws_elasticache_replication_group.staging.primary_endpoint_address
    reader_endpoint  = aws_elasticache_replication_group.staging.reader_endpoint_address
    port             = 6379
    auth_token       = random_password.redis_auth.result
  })
}

resource "random_password" "redis_auth" {
  length  = 32
  special = false
}
