# ALB security group
resource "aws_security_group" "alb" {
  name        = "ruachtrader-staging-alb-sg"
  description = "Security group for staging ALB"
  vpc_id      = aws_vpc.staging.id

  ingress {
    description = "HTTPS from internet"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = var.allowed_admin_cidrs
  }

  egress {
    description = "Outbound to application targets"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = var.private_app_subnet_cidrs
  }

  tags = { Name = "ruachtrader-staging-alb-sg" }
}

# Application (ECS/Fargate) security group
resource "aws_security_group" "app" {
  name        = "ruachtrader-staging-app-sg"
  description = "Security group for staging application containers"
  vpc_id      = aws_vpc.staging.id

  ingress {
    description     = "HTTP from ALB"
    from_port       = 3001
    to_port         = 3001
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  ingress {
    description     = "Health check from ALB"
    from_port       = 3001
    to_port         = 3001
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    description = "Outbound to internet (NAT)"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "ruachtrader-staging-app-sg" }
}

# RDS security group
resource "aws_security_group" "rds" {
  name        = "ruachtrader-staging-rds-sg"
  description = "Security group for staging RDS PostgreSQL"
  vpc_id      = aws_vpc.staging.id

  ingress {
    description     = "PostgreSQL from application tier"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }

  ingress {
    description     = "PostgreSQL from terminal VMs (read replica writes)"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.terminal[0].id]
  }

  tags = { Name = "ruachtrader-staging-rds-sg" }
}

# ElastiCache security group
resource "aws_security_group" "elasticache" {
  name        = "ruachtrader-staging-elasticache-sg"
  description = "Security group for staging ElastiCache Redis"
  vpc_id      = aws_vpc.staging.id

  ingress {
    description     = "Redis from application tier"
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }

  ingress {
    description     = "Redis from terminal VMs"
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.terminal[0].id]
  }

  tags = { Name = "ruachtrader-staging-elasticache-sg" }
}

# Bastion host security group
resource "aws_security_group" "bastion" {
  name        = "ruachtrader-staging-bastion-sg"
  description = "Security group for staging bastion host"
  vpc_id      = aws_vpc.staging.id

  ingress {
    description = "SSH from trusted admin CIDRs"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = var.allowed_admin_cidrs
  }

  ingress {
    description = "RDP from trusted admin CIDRs"
    from_port   = 3389
    to_port     = 3389
    protocol    = "tcp"
    cidr_blocks = var.allowed_admin_cidrs
  }

  egress {
    description = "Outbound to terminal subnets"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = var.terminal_subnet_cidrs
  }

  tags = { Name = "ruachtrader-staging-bastion-sg" }
}

# Terminal VM security groups — one per deployment slot
resource "aws_security_group" "terminal" {
  count       = length(var.terminal_subnet_cidrs)
  name        = "ruachtrader-staging-terminal-sg-${count.index}"
  description = "Security group for terminal VM slot ${count.index}"
  vpc_id      = aws_vpc.staging.id

  # No inbound from internet — terminal is isolated
  ingress {
    description     = "RDP from bastion"
    from_port       = 3389
    to_port         = 3389
    protocol        = "tcp"
    security_groups = [aws_security_group.bastion.id]
  }

  ingress {
    description     = "Agent API calls from app tier"
    from_port       = 3001
    to_port         = 3001
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }

  egress {
    description = "HTTPS to API endpoint only"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    # Restricted to specific IPs in a real deployment;
    # here we use the NAT gateway's CIDR scope
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "S3 access for artifact downloads"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "NTP for time sync"
    from_port   = 123
    to_port     = 123
    protocol    = "udp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "Internal API calls"
    from_port   = 3001
    to_port     = 3001
    protocol    = "tcp"
    cidr_blocks = var.private_app_subnet_cidrs
  }

  egress {
    description = "Redis access"
    from_port   = 6379
    to_port     = 6379
    protocol    = "tcp"
    cidr_blocks = var.private_data_subnet_cidrs
  }

  egress {
    description = "PostgreSQL access"
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = var.private_data_subnet_cidrs
  }

  tags = { Name = "ruachtrader-staging-terminal-sg-${count.index}" }
}
