# Central log groups

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ruachtrader/staging/api"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-api-logs" }
}

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/ruachtrader/staging/worker"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-worker-logs" }
}

resource "aws_cloudwatch_log_group" "notification_worker" {
  name              = "/ruachtrader/staging/notification-worker"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-notification-worker-logs" }
}

resource "aws_cloudwatch_log_group" "admin" {
  name              = "/ruachtrader/staging/admin"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-admin-logs" }
}

resource "aws_cloudwatch_log_group" "terminal_agent" {
  name              = "/ruachtrader/staging/terminal-agent"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-terminal-agent-logs" }
}

resource "aws_cloudwatch_log_group" "vpc_flow_logs" {
  name              = "/ruachtrader/staging/vpc-flow-logs"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.staging.arn

  tags = { Name = "ruachtrader-staging-vpc-flow-logs" }
}

# VPC flow logs
resource "aws_flow_log" "staging" {
  iam_role_arn    = aws_iam_role.vpc_flow_logs.arn
  log_destination = aws_cloudwatch_log_group.vpc_flow_logs.arn
  traffic_type    = "ALL"
  vpc_id          = aws_vpc.staging.id

  tags = { Name = "ruachtrader-staging-vpc-flow-log" }
}

resource "aws_iam_role" "vpc_flow_logs" {
  name = "ruachtrader-staging-vpc-flow-log-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "vpc-flow-logs.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy" "vpc_flow_logs" {
  name = "ruachtrader-staging-vpc-flow-log-policy"
  role = aws_iam_role.vpc_flow_logs.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents",
          "logs:DescribeLogGroups",
          "logs:DescribeLogStreams",
        ]
        Resource = "*"
      }
    ]
  })
}

# CPU utilization alarm
resource "aws_cloudwatch_metric_alarm" "rds_cpu_high" {
  alarm_name          = "ruachtrader-staging-rds-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "CPUUtilization"
  namespace           = "AWS/RDS"
  period              = 300
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "RDS CPU > 80% for 15 minutes"
  alarm_actions       = []  # SNS topic ARN for paging

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.staging.identifier
  }
}

resource "aws_cloudwatch_metric_alarm" "redis_cpu_high" {
  alarm_name          = "ruachtrader-staging-redis-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "CPUUtilization"
  namespace           = "AWS/ElastiCache"
  period              = 300
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "Redis CPU > 80% for 15 minutes"
  alarm_actions       = []

  dimensions = {
    CacheClusterId = aws_elasticache_replication_group.staging.id
  }
}

resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "ruachtrader-staging-alb-5xx"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "HTTPCode_Target_5XX_Count"
  namespace           = "AWS/ApplicationELB"
  period              = 300
  statistic           = "Sum"
  threshold           = 10
  alarm_description   = "ALB 5xx errors > 10 in 5 minutes"
  alarm_actions       = []

  dimensions = {
    LoadBalancer = aws_lb.staging.arn_suffix
  }
}
