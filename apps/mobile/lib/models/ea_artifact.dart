class EaArtifact {
  final String id;
  final String name;
  final String fileName;
  final int fileSize;
  final String scanStatus;
  final String? scanResult;
  final String? scanError;
  final List<EaVersion> versions;

  /// True only when a detail response proves the EA carries a *verified*
  /// settings artifact. List responses never include the `settings` object, so
  /// this is false there and cannot be trusted until the detail is fetched.
  final bool hasSettingsFile;

  final DateTime createdAt;
  final DateTime updatedAt;

  const EaArtifact({
    required this.id,
    required this.name,
    required this.fileName,
    required this.fileSize,
    this.scanStatus = 'pending',
    this.scanResult,
    this.scanError,
    this.versions = const [],
    this.hasSettingsFile = false,
    required this.createdAt,
    required this.updatedAt,
  });

  /// Mirrors the server's own deployment rule: `setFileName` is accepted only
  /// when the artifact's settings object reports `verified`, which is true once
  /// the server has hashed the uploaded file.
  static bool hasVerifiedSettings(Map<String, dynamic> json) {
    final settings = json['settings'];
    return settings is Map && settings['verified'] == true;
  }

  factory EaArtifact.fromJson(Map<String, dynamic> json) => EaArtifact(
    id: json['id'] as String,
    name: json['name'] as String,
    fileName: json['fileName'] as String,
    fileSize: json['fileSize'] as int,
    scanStatus: json['scanStatus'] as String? ?? 'pending',
    scanResult: json['scanResult'] as String?,
    scanError: json['scanError'] as String?,
    versions:
        (json['versions'] as List<dynamic>?)
            ?.map((v) => EaVersion.fromJson(v as Map<String, dynamic>))
            .toList() ??
        [],
    hasSettingsFile: hasVerifiedSettings(json),
    createdAt: DateTime.parse(json['createdAt'] as String),
    updatedAt: DateTime.parse(json['updatedAt'] as String),
  );

  EaArtifact copyWith({
    String? id,
    String? name,
    String? fileName,
    int? fileSize,
    String? scanStatus,
    String? scanResult,
    String? scanError,
    List<EaVersion>? versions,
    bool? hasSettingsFile,
  }) => EaArtifact(
    id: id ?? this.id,
    name: name ?? this.name,
    fileName: fileName ?? this.fileName,
    fileSize: fileSize ?? this.fileSize,
    scanStatus: scanStatus ?? this.scanStatus,
    scanResult: scanResult ?? this.scanResult,
    scanError: scanError ?? this.scanError,
    versions: versions ?? this.versions,
    hasSettingsFile: hasSettingsFile ?? this.hasSettingsFile,
    createdAt: createdAt,
    updatedAt: updatedAt,
  );
}

class EaVersion {
  final String id;
  final String version;
  final String fileName;
  final int fileSize;
  final String? setFileName;
  final DateTime createdAt;

  const EaVersion({
    required this.id,
    required this.version,
    required this.fileName,
    required this.fileSize,
    this.setFileName,
    required this.createdAt,
  });

  factory EaVersion.fromJson(Map<String, dynamic> json) => EaVersion(
    id: json['id'] as String,
    version: json['version'] as String,
    fileName: json['fileName'] as String,
    fileSize: json['fileSize'] as int,
    setFileName: json['setFileName'] as String?,
    createdAt: DateTime.parse(json['createdAt'] as String),
  );
}
