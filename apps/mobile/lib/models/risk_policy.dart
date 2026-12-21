import 'server_enums.dart';

class RiskPolicy {
  final String id;
  final String? name;
  final String status;
  final String? maxDrawdown;
  final String? maxDailyLoss;
  final String? maxPositionSize;
  final String? maxLeverage;
  final bool stopOnDrawdown;
  final bool stopOnDailyLoss;
  final DateTime createdAt;
  final DateTime updatedAt;

  const RiskPolicy({
    required this.id,
    this.name,
    this.status = 'active',
    this.maxDrawdown,
    this.maxDailyLoss,
    this.maxPositionSize,
    this.maxLeverage,
    this.stopOnDrawdown = true,
    this.stopOnDailyLoss = true,
    required this.createdAt,
    required this.updatedAt,
  });

  factory RiskPolicy.fromJson(Map<String, dynamic> json) => RiskPolicy(
    id: json['id'] as String,
    name: json['name'] as String?,
    status: serverEnum(json['status']) ?? 'active',
    maxDrawdown:
        json['maxAccountDrawdown'] as String? ?? json['maxDrawdown'] as String?,
    maxDailyLoss: json['maxDailyLoss'] as String?,
    maxPositionSize:
        json['maxTotalOpenVolume'] as String? ??
        json['maxPositionSize'] as String?,
    maxLeverage: json['maxLeverage'] as String?,
    stopOnDrawdown: json['stopOnDrawdown'] as bool? ?? true,
    stopOnDailyLoss: json['stopOnDailyLoss'] as bool? ?? true,
    createdAt: DateTime.parse(json['createdAt'] as String),
    updatedAt: DateTime.parse(json['updatedAt'] as String),
  );
}

class RiskIncident {
  final String id;
  final String severity;
  final String incidentType;
  final String status;
  final String description;
  final String? deploymentId;
  final String? deploymentLabel;
  final String? thresholdValue;
  final String? actualValue;
  final DateTime createdAt;

  const RiskIncident({
    required this.id,
    required this.severity,
    required this.incidentType,
    required this.status,
    required this.description,
    this.deploymentId,
    this.deploymentLabel,
    this.thresholdValue,
    this.actualValue,
    required this.createdAt,
  });

  factory RiskIncident.fromJson(Map<String, dynamic> json) => RiskIncident(
    id: json['id'] as String,
    // Both are enumerations (`CRITICAL`, `OPEN`), and the screens choose the
    // colour by comparing them with lower-case names.
    severity: (json['severity'] as String).toLowerCase(),
    incidentType: json['incidentType'] as String,
    status: (json['status'] as String).toLowerCase(),
    description:
        json['message'] as String? ?? json['description'] as String? ?? '',
    deploymentId: json['deploymentId'] as String?,
    deploymentLabel: json['deploymentLabel'] as String?,
    thresholdValue: json['thresholdValue'] as String?,
    actualValue: json['actualValue'] as String?,
    createdAt: DateTime.parse(json['createdAt'] as String),
  );
}
