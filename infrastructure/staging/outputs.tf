output "vpc_id" {
  description = "Staging VPC ID"
  value       = aws_vpc.staging.id
}

output "private_app_subnet_ids" {
  description = "Private application subnet IDs"
  value       = aws_subnet.private_app[*].id
}

output "private_data_subnet_ids" {
  description = "Private data subnet IDs"
  value       = aws_subnet.private_data[*].id
}

output "rds_endpoint" {
  description = "RDS PostgreSQL writer endpoint"
  value       = aws_db_instance.staging.endpoint
  sensitive   = true
}

output "rds_reader_endpoint" {
  description = "RDS PostgreSQL reader endpoint"
  value       = aws_db_instance.staging.reader_endpoint
  sensitive   = true
}

output "elasticache_endpoint" {
  description = "ElastiCache Redis primary endpoint"
  value       = aws_elasticache_replication_group.staging.primary_endpoint_address
  sensitive   = true
}

output "s3_artifact_bucket" {
  description = "S3 bucket for user artifacts"
  value       = aws_s3_bucket.artifacts.id
}

output "s3_logs_bucket" {
  description = "S3 bucket for access logs"
  value       = aws_s3_bucket.logs.id
}

output "s3_backup_bucket" {
  description = "S3 bucket for ElastiCache and manual backups"
  value       = aws_s3_bucket.backups.id
}

output "kms_key_arn" {
  description = "ARN of the staging KMS key"
  value       = aws_kms_key.staging.arn
}

output "ecs_cluster_name" {
  description = "ECS cluster name"
  value       = aws_ecs_cluster.staging.name
}

output "cloudwatch_log_group_api" {
  description = "API CloudWatch log group name"
  value       = aws_cloudwatch_log_group.api.name
}

output "cloudwatch_log_group_worker" {
  description = "Worker CloudWatch log group name"
  value       = aws_cloudwatch_log_group.worker.name
}

output "terminal_security_group_ids" {
  description = "Security group IDs for terminal VM subnets"
  value = {
    for idx, sg in aws_security_group.terminal : idx => sg.id
  }
}
