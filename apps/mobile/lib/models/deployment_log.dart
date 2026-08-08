class DeploymentLog {
  final String id;
  final String level;
  final String message;
  final DateTime timestamp;

  const DeploymentLog({
    required this.id,
    required this.level,
    required this.message,
    required this.timestamp,
  });

  factory DeploymentLog.fromJson(Map<String, dynamic> json) => DeploymentLog(
    id: json['id'] as String,
    level: json['level'] as String,
    message: json['message'] as String,
    timestamp: DateTime.parse(json['timestamp'] as String),
  );
}
