class ChartUploadIntent {
  final String id;
  final String uploadUrl;
  final DateTime expiresAt;

  const ChartUploadIntent({
    required this.id,
    required this.uploadUrl,
    required this.expiresAt,
  });

  factory ChartUploadIntent.fromJson(Map<String, dynamic> json) {
    return ChartUploadIntent(
      id: json['id'] as String,
      uploadUrl: json['uploadUrl'] as String,
      expiresAt: DateTime.parse(json['expiresAt'] as String),
    );
  }
}

class ChartPattern {
  final String name;
  final String direction;
  final String evidence;

  const ChartPattern({
    required this.name,
    required this.direction,
    required this.evidence,
  });

  factory ChartPattern.fromJson(Map<String, dynamic> json) {
    return ChartPattern(
      name: json['name'] as String? ?? 'Observed pattern',
      direction: json['direction'] as String? ?? 'NEUTRAL',
      evidence: json['evidence'] as String? ?? '',
    );
  }
}

class ChartAnalysis {
  final String id;
  final String originalFilename;
  final int fileSizeBytes;
  final String mimeType;
  final String status;
  final String? schemaVersion;
  final bool? isForexChart;
  final String? instrument;
  final String? timeframe;
  final String? signal;
  final int? confidence;
  final String? summary;
  final List<ChartPattern> patterns;
  final List<String> supportLevels;
  final List<String> resistanceLevels;
  final String? invalidation;
  final List<String> riskNotes;
  final List<String> limitations;
  final String? failureCode;
  final DateTime? analyzedAt;
  final DateTime createdAt;
  final DateTime updatedAt;
  final int version;

  const ChartAnalysis({
    required this.id,
    required this.originalFilename,
    required this.fileSizeBytes,
    required this.mimeType,
    required this.status,
    required this.createdAt,
    required this.updatedAt,
    required this.version,
    this.schemaVersion,
    this.isForexChart,
    this.instrument,
    this.timeframe,
    this.signal,
    this.confidence,
    this.summary,
    this.patterns = const [],
    this.supportLevels = const [],
    this.resistanceLevels = const [],
    this.invalidation,
    this.riskNotes = const [],
    this.limitations = const [],
    this.failureCode,
    this.analyzedAt,
  });

  bool get isCompleted => status == 'COMPLETED';
  bool get isRetryable => status == 'FAILED';
  bool get isWaiting => status == 'PENDING' || status == 'ANALYZING';

  factory ChartAnalysis.fromJson(Map<String, dynamic> json) {
    final result = json['result'] is Map
        ? Map<String, dynamic>.from(json['result'] as Map)
        : const <String, dynamic>{};
    final patterns = result['patterns'] is List
        ? (result['patterns'] as List)
              .whereType<Map>()
              .map(
                (item) =>
                    ChartPattern.fromJson(Map<String, dynamic>.from(item)),
              )
              .toList()
        : const <ChartPattern>[];

    return ChartAnalysis(
      id: json['id'] as String,
      originalFilename: json['originalFilename'] as String? ?? 'chart image',
      fileSizeBytes: json['fileSizeBytes'] as int? ?? 0,
      mimeType: json['mimeType'] as String? ?? 'image/png',
      status: json['status'] as String? ?? 'PENDING',
      schemaVersion: json['schemaVersion'] as String?,
      isForexChart: json['isForexChart'] as bool?,
      instrument: json['instrument'] as String?,
      timeframe: json['timeframe'] as String?,
      signal: json['signal'] as String?,
      confidence: json['confidence'] as int?,
      summary: json['summary'] as String?,
      patterns: patterns,
      supportLevels: _stringList(result['supportLevels']),
      resistanceLevels: _stringList(result['resistanceLevels']),
      invalidation: result['invalidation'] as String?,
      riskNotes: _stringList(result['riskNotes']),
      limitations: _stringList(result['limitations']),
      failureCode: json['failureCode'] as String?,
      analyzedAt: _date(json['analyzedAt']),
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
      version: json['version'] as int? ?? 1,
    );
  }

  static List<String> _stringList(dynamic value) {
    return value is List ? value.whereType<String>().toList() : const [];
  }

  static DateTime? _date(dynamic value) {
    return value is String && value.isNotEmpty
        ? DateTime.tryParse(value)
        : null;
  }
}
