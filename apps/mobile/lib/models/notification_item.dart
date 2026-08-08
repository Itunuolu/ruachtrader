class NotificationItem {
  final String id;
  final String type;
  final String title;
  final String body;
  final bool read;
  final String? deploymentId;
  final String priority;
  final String? deepLink;
  final DateTime createdAt;

  const NotificationItem({
    required this.id,
    required this.type,
    required this.title,
    required this.body,
    this.read = false,
    this.deploymentId,
    this.priority = 'NORMAL',
    this.deepLink,
    required this.createdAt,
  });

  factory NotificationItem.fromJson(Map<String, dynamic> json) =>
      NotificationItem(
        id: json['id'] as String,
        type: (json['notificationType'] ?? json['type']) as String,
        title: json['title'] as String,
        body: json['body'] as String,
        read: json['read'] as bool? ?? false,
        deploymentId: json['deploymentId'] as String?,
        priority: (json['priority'] as String?) ?? 'NORMAL',
        deepLink: json['deepLink'] as String?,
        createdAt: DateTime.parse(json['createdAt'] as String),
      );

  NotificationItem copyWith({bool? read, String? priority}) => NotificationItem(
    id: id,
    type: type,
    title: title,
    body: body,
    read: read ?? this.read,
    deploymentId: deploymentId,
    priority: priority ?? this.priority,
    deepLink: deepLink,
    createdAt: createdAt,
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'notificationType': type,
    'title': title,
    'body': body,
    'read': read,
    'deploymentId': deploymentId,
    'priority': priority,
    'deepLink': deepLink,
    'createdAt': createdAt.toIso8601String(),
  };
}

class NotificationPreferences {
  final bool inAppEnabled;
  final bool pushEnabled;
  final bool emailEnabled;
  final String? quietHoursStart;
  final String? quietHoursEnd;
  final bool quietHoursEnabled;
  final bool highSeverityBypassQuiet;
  final bool dailyDigestEnabled;

  const NotificationPreferences({
    this.inAppEnabled = true,
    this.pushEnabled = true,
    this.emailEnabled = true,
    this.quietHoursStart,
    this.quietHoursEnd,
    this.quietHoursEnabled = false,
    this.highSeverityBypassQuiet = true,
    this.dailyDigestEnabled = false,
  });

  factory NotificationPreferences.fromJson(Map<String, dynamic> json) =>
      NotificationPreferences(
        inAppEnabled: json['inAppEnabled'] as bool? ?? true,
        pushEnabled: json['pushEnabled'] as bool? ?? true,
        emailEnabled: json['emailEnabled'] as bool? ?? true,
        quietHoursStart: json['quietHoursStart'] as String?,
        quietHoursEnd: json['quietHoursEnd'] as String?,
        quietHoursEnabled: json['quietHoursEnabled'] as bool? ?? false,
        highSeverityBypassQuiet:
            json['highSeverityBypassQuiet'] as bool? ?? true,
        dailyDigestEnabled: json['dailyDigestEnabled'] as bool? ?? false,
      );

  Map<String, dynamic> toJson() => {
    'inAppEnabled': inAppEnabled,
    'pushEnabled': pushEnabled,
    'emailEnabled': emailEnabled,
    'quietHoursStart': quietHoursStart,
    'quietHoursEnd': quietHoursEnd,
    'quietHoursEnabled': quietHoursEnabled,
    'highSeverityBypassQuiet': highSeverityBypassQuiet,
    'dailyDigestEnabled': dailyDigestEnabled,
  };
}
