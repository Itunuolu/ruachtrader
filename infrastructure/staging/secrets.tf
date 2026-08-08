# Staging encryption key (managed in Secrets Manager)
resource "aws_secretsmanager_secret" "staging_encryption" {
  name                    = "ruachtrader/staging/encryption"
  description             = "Envelope encryption key for staging credentials"
  kms_key_id              = aws_kms_key.staging.arn
  recovery_window_in_days = 7

  tags = { Name = "ruachtrader-staging-encryption-secret" }
}

resource "aws_secretsmanager_secret_version" "staging_encryption" {
  secret_id = aws_secretsmanager_secret.staging_encryption.id
  secret_string = jsonencode({
    key_id      = aws_kms_key.staging.key_id
    description = "Staging envelope encryption key (separate from dev and prod)"
  })
}

# Terminal agent credentials (per-agent HMAC key)
resource "aws_secretsmanager_secret" "terminal_agent" {
  name                    = "ruachtrader/staging/terminal-agent"
  description             = "Credentials for terminal agent API authentication"
  kms_key_id              = aws_kms_key.staging.arn
  recovery_window_in_days = 7

  tags = { Name = "ruachtrader-staging-terminal-secret" }
}

resource "aws_secretsmanager_secret_version" "terminal_agent" {
  secret_id = aws_secretsmanager_secret.terminal_agent.id
  secret_string = jsonencode({
    agent_token  = random_password.terminal_agent_token.result
    signing_key  = random_password.terminal_signing_key.result
  })
}

resource "random_password" "terminal_agent_token" {
  length  = 48
  special = false
}

resource "random_password" "terminal_signing_key" {
  length  = 64
  special = false
}

# JWT signing secrets (separate from dev)
resource "aws_secretsmanager_secret" "jwt" {
  name                    = "ruachtrader/staging/jwt"
  description             = "JWT signing secrets for staging"
  kms_key_id              = aws_kms_key.staging.arn
  recovery_window_in_days = 7

  tags = { Name = "ruachtrader-staging-jwt-secret" }
}

resource "aws_secretsmanager_secret_version" "jwt" {
  secret_id = aws_secretsmanager_secret.jwt.id
  secret_string = jsonencode({
    access_secret  = random_password.jwt_access.result
    refresh_secret = random_password.jwt_refresh.result
  })
}

resource "random_password" "jwt_access" {
  length  = 64
  special = false
}

resource "random_password" "jwt_refresh" {
  length  = 64
  special = false
}
