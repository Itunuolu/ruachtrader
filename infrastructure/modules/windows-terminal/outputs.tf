output "instance_id" {
  description = "EC2 instance ID"
  value       = aws_instance.terminal.id
}

output "private_ip" {
  description = "Private IP address of the terminal VM"
  value       = aws_instance.terminal.private_ip
}

output "availability_zone" {
  description = "AZ where the terminal VM is deployed"
  value       = aws_instance.terminal.availability_zone
}
