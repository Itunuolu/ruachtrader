# VPC
resource "aws_vpc" "staging" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = { Name = "ruachtrader-staging-vpc" }
}

# Internet Gateway
resource "aws_internet_gateway" "staging" {
  vpc_id = aws_vpc.staging.id
  tags   = { Name = "ruachtrader-staging-igw" }
}

# NAT Gateway — placed in first public subnet
resource "aws_eip" "nat" {
  domain = "vpc"
  tags   = { Name = "ruachtrader-staging-nat-eip" }
}

resource "aws_nat_gateway" "staging" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id
  tags          = { Name = "ruachtrader-staging-nat" }
}

# Public subnets
resource "aws_subnet" "public" {
  count             = length(var.public_subnet_cidrs)
  vpc_id            = aws_vpc.staging.id
  cidr_block        = var.public_subnet_cidrs[count.index]
  availability_zone = var.availability_zones[count.index % length(var.availability_zones)]

  map_public_ip_on_launch = true
  tags                    = { Name = "ruachtrader-staging-public-${count.index}" }
}

# Private application subnets
resource "aws_subnet" "private_app" {
  count             = length(var.private_app_subnet_cidrs)
  vpc_id            = aws_vpc.staging.id
  cidr_block        = var.private_app_subnet_cidrs[count.index]
  availability_zone = var.availability_zones[count.index % length(var.availability_zones)]

  tags = { Name = "ruachtrader-staging-private-app-${count.index}" }
}

# Private data subnets
resource "aws_subnet" "private_data" {
  count             = length(var.private_data_subnet_cidrs)
  vpc_id            = aws_vpc.staging.id
  cidr_block        = var.private_data_subnet_cidrs[count.index]
  availability_zone = var.availability_zones[count.index % length(var.availability_zones)]

  tags = { Name = "ruachtrader-staging-private-data-${count.index}" }
}

# Terminal subnets — one /24 per deployment slot
resource "aws_subnet" "terminal" {
  count             = length(var.terminal_subnet_cidrs)
  vpc_id            = aws_vpc.staging.id
  cidr_block        = var.terminal_subnet_cidrs[count.index]
  availability_zone = var.availability_zones[count.index % length(var.availability_zones)]

  tags = { Name = "ruachtrader-staging-terminal-${count.index}" }
}

# Route tables
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.staging.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.staging.id
  }

  tags = { Name = "ruachtrader-staging-public-rt" }
}

resource "aws_route_table" "private_app" {
  vpc_id = aws_vpc.staging.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.staging.id
  }

  tags = { Name = "ruachtrader-staging-private-app-rt" }
}

resource "aws_route_table" "private_data" {
  vpc_id = aws_vpc.staging.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.staging.id
  }

  tags = { Name = "ruachtrader-staging-private-data-rt" }
}

resource "aws_route_table" "terminal" {
  count  = length(var.terminal_subnet_cidrs)
  vpc_id = aws_vpc.staging.id

  # Default route through NAT for outbound API/S3/NTP access
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.staging.id
  }

  tags = { Name = "ruachtrader-staging-terminal-rt-${count.index}" }
}

# Route table associations
resource "aws_route_table_association" "public" {
  count          = length(var.public_subnet_cidrs)
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "private_app" {
  count          = length(var.private_app_subnet_cidrs)
  subnet_id      = aws_subnet.private_app[count.index].id
  route_table_id = aws_route_table.private_app.id
}

resource "aws_route_table_association" "private_data" {
  count          = length(var.private_data_subnet_cidrs)
  subnet_id      = aws_subnet.private_data[count.index].id
  route_table_id = aws_route_table.private_data.id
}

resource "aws_route_table_association" "terminal" {
  count          = length(var.terminal_subnet_cidrs)
  subnet_id      = aws_subnet.terminal[count.index].id
  route_table_id = aws_route_table.terminal[count.index].id
}
