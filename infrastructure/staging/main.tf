# Staging environment —
# RuachTrader demo-only pilot platform.
#
# Manual approval is required BEFORE provisioning Windows terminal VMs.
# Set approved_deployment_ids in terraform.tfvars after approval.

# Bastion host for terminal VM access
resource "aws_instance" "bastion" {
  ami                         = data.aws_ami.amazon_linux_2.id
  instance_type               = "t3.nano"
  subnet_id                   = aws_subnet.public[0].id
  associate_public_ip_address = true
  monitoring                  = true

  vpc_security_group_ids = [aws_security_group.bastion.id]

  root_block_device {
    volume_type = "gp3"
    volume_size = 20
    encrypted   = true
    kms_key_id  = aws_kms_key.staging.arn
  }

  tags = { Name = "ruachtrader-staging-bastion" }
}

data "aws_ami" "amazon_linux_2" {
  most_recent = true
  owners      = ["amazon"]

  filter {
    name   = "name"
    values = ["amzn2-ami-hvm-*-x86_64-gp2"]
  }
}

# Terminal VM deployment slots
# Each slot corresponds to an at-rest subnet. A slot is provisioned only when
# its deployment ID appears in var.approved_deployment_ids.
#
# WARNING: Provisioning requires manual approval. Set
# approved_deployment_ids only after human sign-off.

locals {
  terminal_slots = flatten([
    for idx, cidr in var.terminal_subnet_cidrs : [
      for dep_id in var.approved_deployment_ids : {
        slot_index     = idx
        deployment_id  = dep_id
        subnet_id      = aws_subnet.terminal[idx].id
        security_group = aws_security_group.terminal[idx].id
      }
    ] if idx < length(var.approved_deployment_ids)
  ])
}

resource "aws_instance" "terminal" {
  count = length(local.terminal_slots)

  ami                  = var.terminal_ami_id
  instance_type        = var.terminal_instance_type
  subnet_id            = local.terminal_slots[count.index].subnet_id
  iam_instance_profile = aws_iam_instance_profile.terminal.name

  associate_public_ip_address = false
  monitoring                  = true

  vpc_security_group_ids = [local.terminal_slots[count.index].security_group]

  user_data_base64 = base64encode(templatefile("${path.module}/userdata.tftpl", {
    api_endpoint          = "https://${aws_lb.staging.dns_name}"
    deployment_id         = local.terminal_slots[count.index].deployment_id
    s3_bucket             = aws_s3_bucket.artifacts.id
    s3_region             = var.aws_region
    log_group             = aws_cloudwatch_log_group.terminal_agent.name
    aws_region            = var.aws_region
    agent_token_secret    = aws_secretsmanager_secret.terminal_agent.arn
  }))

  root_block_device {
    volume_type = "gp3"
    volume_size = 100
    encrypted   = true
    kms_key_id  = aws_kms_key.staging.arn
  }

  tags = {
    Name          = "ruachtrader-terminal-${local.terminal_slots[count.index].deployment_id}"
    DeploymentID  = local.terminal_slots[count.index].deployment_id
    Environment   = "staging"
    ProvisionedBy = "manual-approval"
  }
}

# Terminal VM alarms
resource "aws_cloudwatch_metric_alarm" "terminal_cpu" {
  count = length(local.terminal_slots)

  alarm_name          = "terminal-${local.terminal_slots[count.index].deployment_id}-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "CPUUtilization"
  namespace           = "AWS/EC2"
  period              = 300
  statistic           = "Average"
  threshold           = 90
  alarm_description   = "Terminal VM CPU > 90% for 15 minutes"
  alarm_actions       = []

  dimensions = {
    InstanceId = aws_instance.terminal[count.index].id
  }
}

resource "aws_cloudwatch_metric_alarm" "terminal_status" {
  count = length(local.terminal_slots)

  alarm_name          = "terminal-${local.terminal_slots[count.index].deployment_id}-status"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "StatusCheckFailed"
  namespace           = "AWS/EC2"
  period              = 300
  statistic           = "Maximum"
  threshold           = 0
  alarm_description   = "Terminal VM status check failed"
  alarm_actions       = []

  dimensions = {
    InstanceId = aws_instance.terminal[count.index].id
  }
}
