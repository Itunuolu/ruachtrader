variable "aws_region" {
  description = "AWS region for staging resources"
  type        = string
  default     = "us-east-1"
}

variable "vpc_cidr" {
  description = "CIDR block for the staging VPC"
  type        = string
  default     = "10.64.0.0/16"
}

variable "availability_zones" {
  description = "AZs for multi-AZ deployment"
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]
}

variable "public_subnet_cidrs" {
  description = "CIDR blocks for public subnets"
  type        = list(string)
  default     = ["10.64.0.0/24", "10.64.1.0/24"]
}

variable "private_app_subnet_cidrs" {
  description = "CIDR blocks for private application subnets"
  type        = list(string)
  default     = ["10.64.10.0/24", "10.64.11.0/24"]
}

variable "private_data_subnet_cidrs" {
  description = "CIDR blocks for private data subnets"
  type        = list(string)
  default     = ["10.64.20.0/24", "10.64.21.0/24"]
}

variable "terminal_subnet_cidrs" {
  description = "CIDR blocks for Windows terminal VMs (one /24 per pilot)"
  type        = list(string)
  default = [
    "10.64.30.0/24",
    "10.64.31.0/24",
    "10.64.32.0/24",
    "10.64.33.0/24",
    "10.64.34.0/24",
  ]
}

variable "rds_instance_class" {
  description = "RDS instance type"
  type        = string
  default     = "db.t3.medium"
}

variable "rds_allocated_storage" {
  description = "RDS allocated storage in GB"
  type        = number
  default     = 100
}

variable "elasticache_node_type" {
  description = "ElastiCache node type"
  type        = string
  default     = "cache.t3.small"
}

variable "terminal_ami_id" {
  description = "AMI ID for Windows Server terminal VMs"
  type        = string
  # Windows Server 2022 with GUI - update per region
  default = "ami-0f2a5e7f8c9d0e1a2"
}

variable "terminal_instance_type" {
  description = "EC2 instance type for Windows terminal VMs"
  type        = string
  default     = "t3.large"
}

variable "approved_deployment_ids" {
  description = "Set of deployment IDs approved for Windows VM provisioning"
  type        = set(string)
  default     = []
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention in days"
  type        = number
  default     = 90
}

variable "backup_retention_days" {
  description = "RDS backup retention in days"
  type        = number
  default     = 35
}

variable "allowed_admin_cidrs" {
  description = "CIDR blocks allowed to access bastion and admin endpoints"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "acm_certificate_arn" {
  description = "ARN of the ACM certificate for the ALB HTTPS listener"
  type        = string
}

variable "ecr_repository_api" {
  description = "ECR repository URL for the API image"
  type        = string
}

variable "ecr_repository_worker" {
  description = "ECR repository URL for the worker image"
  type        = string
}

variable "image_tag" {
  description = "Docker image tag to deploy"
  type        = string
  default     = "latest"
}
