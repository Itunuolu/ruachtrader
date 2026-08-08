variable "ami_id" {
  description = "AMI ID for Windows Server"
  type        = string
}

variable "instance_type" {
  description = "EC2 instance type"
  type        = string
}

variable "subnet_id" {
  description = "Terminal subnet ID"
  type        = string
}

variable "security_group_id" {
  description = "Terminal security group ID"
  type        = string
}

variable "iam_instance_profile_name" {
  description = "IAM instance profile name for terminal role"
  type        = string
}

variable "kms_key_arn" {
  description = "KMS key ARN for EBS encryption"
  type        = string
}

variable "api_endpoint" {
  description = "Internal API endpoint URL"
  type        = string
}

variable "deployment_id" {
  description = "Unique deployment identifier"
  type        = string
}

variable "s3_bucket" {
  description = "Artifact S3 bucket name"
  type        = string
}

variable "s3_region" {
  description = "S3 region"
  type        = string
}

variable "cloudwatch_log_group" {
  description = "CloudWatch log group for terminal agent"
  type        = string
}

variable "aws_region" {
  description = "AWS region"
  type        = string
}

variable "agent_token_secret_arn" {
  description = "ARN of Secrets Manager secret for agent credentials"
  type        = string
}

variable "alarm_sns_topic_arns" {
  description = "SNS topic ARNs for CloudWatch alarms"
  type        = list(string)
  default     = []
}

variable "api_alarm_sns_topic_arns" {
  description = "SNS topic ARNs for alarms"
  type        = list(string)
  default     = []
}
