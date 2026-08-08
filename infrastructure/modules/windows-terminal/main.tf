resource "aws_instance" "terminal" {
  ami                  = var.ami_id
  instance_type        = var.instance_type
  subnet_id            = var.subnet_id
  iam_instance_profile = var.iam_instance_profile_name

  associate_public_ip_address = false
  monitoring                  = true

  vpc_security_group_ids = [var.security_group_id]

  user_data_base64 = base64encode(templatefile("${path.module}/userdata.tftpl", {
    api_endpoint        = var.api_endpoint
    deployment_id       = var.deployment_id
    s3_bucket           = var.s3_bucket
    s3_region           = var.s3_region
    log_group           = var.cloudwatch_log_group
    aws_region          = var.aws_region
    agent_token_secret  = var.agent_token_secret_arn
  }))

  root_block_device {
    volume_type = "gp3"
    volume_size = 100
    encrypted   = true
    kms_key_id  = var.kms_key_arn

    tags = {
      Name = "${var.deployment_id}-root"
    }
  }

  tags = {
    Name          = "ruachtrader-terminal-${var.deployment_id}"
    DeploymentID  = var.deployment_id
    Environment   = "staging"
    ProvisionedBy = "manual-approval"
  }
}

resource "aws_cloudwatch_metric_alarm" "terminal_cpu" {
  alarm_name          = "terminal-${var.deployment_id}-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "CPUUtilization"
  namespace           = "AWS/EC2"
  period              = 300
  statistic           = "Average"
  threshold           = 90
  alarm_description   = "Terminal VM ${var.deployment_id} CPU > 90% for 15 min"
  alarm_actions       = var.alarm_sns_topic_arns

  dimensions = {
    InstanceId = aws_instance.terminal.id
  }

  tags = { DeploymentID = var.deployment_id }
}

resource "aws_cloudwatch_metric_alarm" "terminal_status" {
  alarm_name          = "terminal-${var.deployment_id}-status-check"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "StatusCheckFailed"
  namespace           = "AWS/EC2"
  period              = 300
  statistic           = "Maximum"
  threshold           = 0
  alarm_description   = "Terminal VM ${var.deployment_id} status check failed"
  alarm_actions       = var.alarm_sns_topic_arns

  dimensions = {
    InstanceId = aws_instance.terminal.id
  }

  tags = { DeploymentID = var.deployment_id }
}
