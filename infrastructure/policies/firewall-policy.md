# RuachTrader Staging — Firewall Policy

## Scope

Applies to all network traffic entering, leaving, or traversing the
`ruachtrader-staging` VPC (`10.64.0.0/16`).

## Principles

1. **Default deny** — all traffic is denied unless explicitly permitted.
2. **Least privilege** — only the minimum required ports and protocols are
   opened, scoped to the smallest necessary CIDR or security group.
3. **No public terminal access** — Windows terminal VMs have no public IP, no
   public DNS record, and no inbound from the internet.
4. **TLS everywhere** — all inter-service communication uses TLS 1.2+.
   Plaintext HTTP is allowed only for health checks within the VPC.
5. **Central logging** — all network flows are logged via VPC Flow Logs to
   CloudWatch Logs with 90-day retention.

## Network Zones

| Zone         | CIDR                             | Description               |
| ------------ | -------------------------------- | ------------------------- |
| Public       | `10.64.0.0/24`, `10.64.1.0/24`   | ALB, NAT Gateway, Bastion |
| Private App  | `10.64.10.0/24`, `10.64.11.0/24` | ECS tasks (API, Workers)  |
| Private Data | `10.64.20.0/24`, `10.64.21.0/24` | RDS, ElastiCache          |
| Terminal     | `10.64.30.0/24`–`10.64.39.0/24`  | Windows terminal VMs      |

## Inbound Rules

### From Internet

| Source      | Destination | Port | Protocol | Purpose                   | Rule Ref |
| ----------- | ----------- | ---- | -------- | ------------------------- | -------- |
| `0.0.0.0/0` | ALB         | 443  | TCP      | HTTPS API + Admin traffic | FW-001   |
| Admin CIDRs | Bastion     | 22   | TCP      | SSH administration        | FW-002   |
| Admin CIDRs | Bastion     | 3389 | TCP      | RDP administration        | FW-003   |

### Between Zones

| Source      | Destination    | Port | Protocol | Purpose                  | Rule Ref |
| ----------- | -------------- | ---- | -------- | ------------------------ | -------- |
| ALB SG      | App SG         | 3001 | TCP      | ALB to API health check  | FW-004   |
| App SG      | RDS SG         | 5432 | TCP      | API/Worker to PostgreSQL | FW-005   |
| App SG      | ElastiCache SG | 6379 | TCP      | API/Worker to Redis      | FW-006   |
| Bastion SG  | Terminal SG    | 3389 | TCP      | Bastion to terminal RDP  | FW-007   |
| Terminal SG | App SG         | 3001 | TCP      | Agent to API             | FW-008   |
| Terminal SG | RDS SG         | 5432 | TCP      | Agent to database        | FW-009   |
| Terminal SG | ElastiCache SG | 6379 | TCP      | Agent to Redis           | FW-010   |

## Outbound Rules

### From Private App Subnets

| Destination       | Port | Protocol | Purpose                        | Rule Ref |
| ----------------- | ---- | -------- | ------------------------------ | -------- |
| Internet (NAT)    | 443  | TCP      | API calls to external services | FW-011   |
| RDS               | 5432 | TCP      | Database connections           | FW-012   |
| ElastiCache       | 6379 | TCP      | Redis connections              | FW-013   |
| S3 (VPC Endpoint) | 443  | TCP      | Artifact storage               | FW-014   |

### From Terminal Subnets

| Destination          | Port | Protocol | Purpose                      | Rule Ref |
| -------------------- | ---- | -------- | ---------------------------- | -------- |
| API (App SG)         | 3001 | TCP      | Agent heartbeat and commands | FW-015   |
| S3 (VPC Endpoint)    | 443  | TCP      | Download artifacts           | FW-016   |
| NTP (0.pool.ntp.org) | 123  | UDP      | Time synchronization         | FW-017   |
| All other            | *    | *        | **DENIED**                   | FW-018   |

> Terminal VMs have **no** internet access except:
>
> - API endpoint on port 3001
> - S3 on port 443 (via VPC Endpoint)
> - NTP on port 123

## Explicit Denies

| Rule Ref | Description                                                  |
| -------- | ------------------------------------------------------------ |
| FW-D001  | No inbound from internet to any private or terminal subnet   |
| FW-D002  | No outbound from terminal to internet except FW-015–FW-017   |
| FW-D003  | No SSH/RDP from internet to any host except the bastion      |
| FW-D004  | No cross-terminal traffic (terminal VMs may not communicate) |
| FW-D005  | No SMTP outbound (email via SES API only)                    |

## VPC Endpoints

The following VPC Endpoints are required in the staging VPC:

| Service                                  | Type      | Purpose                                |
| ---------------------------------------- | --------- | -------------------------------------- |
| `com.amazonaws.${REGION}.s3`             | Gateway   | Private S3 access from private subnets |
| `com.amazonaws.${REGION}.ecr.dkr`        | Interface | ECR Docker image pulls                 |
| `com.amazonaws.${REGION}.ecr.api`        | Interface | ECR API calls                          |
| `com.amazonaws.${REGION}.logs`           | Interface | CloudWatch Logs                        |
| `com.amazonaws.${REGION}.monitoring`     | Interface | CloudWatch Metrics                     |
| `com.amazonaws.${REGION}.secretsmanager` | Interface | Secrets Manager                        |

## Network ACLs (NACLs)

NACLs provide a stateless layer of defense at the subnet boundary.

| Subnet       | Inbound                                                                 | Outbound                                                   |
| ------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| Public       | Allow ephemeral (1024-65535) from ALB traffic, SSH/RDP from admin CIDRs | Allow ephemeral to any                                     |
| Private App  | Allow from ALB SG, ephemeral from within VPC                            | Allow to data subnets, allow ephemeral to internet via NAT |
| Private Data | Allow from App and Terminal SGs                                         | Allow ephemeral to App and Terminal SGs                    |
| Terminal     | Allow from Bastion SG                                                   | Allow to App SG, S3 endpoint, NTP; deny all other          |

## Monitoring

- VPC Flow Logs capture ALL traffic (accepted and rejected) and are sent to
  `/ruachtrader/staging/vpc-flow-logs` in CloudWatch Logs.
- CloudWatch metric filters alert on:
  - Rejected connections to terminal subnets (potential scanning)
  - Outbound connections from terminal subnets to unknown destinations
  - Cross-terminal traffic
- GuardDuty is enabled on the staging account for threat detection.

## Compliance

This policy is enforced via Terraform (see `infrastructure/staging/security-groups.tf`).
Any deviation must be reviewed by the core team and reflected in both the
Terraform configuration and this document.
