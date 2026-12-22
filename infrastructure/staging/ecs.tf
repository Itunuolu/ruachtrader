# ECS cluster
resource "aws_ecs_cluster" "staging" {
  name = "ruachtrader-staging-cluster"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = { Name = "ruachtrader-staging-ecs-cluster" }
}

# API service
resource "aws_ecs_task_definition" "api" {
  family                   = "ruachtrader-staging-api"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "api"
      image     = "${var.ecr_repository_api}:${var.image_tag}"
      essential = true

      portMappings = [
        {
          containerPort = 3001
          protocol      = "tcp"
        }
      ]

      environment = [
        { name = "NODE_ENV", value = "staging" },
        { name = "LOG_LEVEL", value = "info" },
        { name = "S3_ENDPOINT", value = "https://s3.${var.aws_region}.amazonaws.com" },
        { name = "S3_REGION", value = var.aws_region },
        { name = "S3_BUCKET", value = aws_s3_bucket.artifacts.id },
      ]

      secrets = [
        { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.rds_master.arn}:database_url::" },
        { name = "REDIS_URL", valueFrom = "${aws_secretsmanager_secret.redis_auth.arn}:connection_string::" },
        { name = "ENCRYPTION_KEY_ID", valueFrom = "${aws_secretsmanager_secret.staging_encryption.arn}:key_id::" },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.api.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "api"
        }
      }
    }
  ])

  tags = { Name = "ruachtrader-staging-api-task" }
}

resource "aws_ecs_service" "api" {
  name            = "ruachtrader-staging-api"
  cluster         = aws_ecs_cluster.staging.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 2
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = aws_subnet.private_app[*].id
    security_groups = [aws_security_group.app.id]
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3001
  }

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  health_check_grace_period_seconds = 60

  tags = { Name = "ruachtrader-staging-api-service" }
}

# Worker service
resource "aws_ecs_task_definition" "worker" {
  family                   = "ruachtrader-staging-worker"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "worker"
      image     = "${var.ecr_repository_worker}:${var.image_tag}"
      essential = true

      environment = [
        { name = "NODE_ENV", value = "staging" },
        { name = "LOG_LEVEL", value = "info" },
        { name = "S3_ENDPOINT", value = "https://s3.${var.aws_region}.amazonaws.com" },
        { name = "S3_REGION", value = var.aws_region },
        { name = "S3_BUCKET", value = aws_s3_bucket.artifacts.id },
      ]

      secrets = [
        { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.rds_master.arn}:database_url::" },
        { name = "REDIS_URL", valueFrom = "${aws_secretsmanager_secret.redis_auth.arn}:connection_string::" },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.worker.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "worker"
        }
      }
    }
  ])

  tags = { Name = "ruachtrader-staging-worker-task" }
}

resource "aws_ecs_service" "worker" {
  name            = "ruachtrader-staging-worker"
  cluster         = aws_ecs_cluster.staging.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = aws_subnet.private_app[*].id
    security_groups = [aws_security_group.app.id]
  }

  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 200

  tags = { Name = "ruachtrader-staging-worker-service" }
}
