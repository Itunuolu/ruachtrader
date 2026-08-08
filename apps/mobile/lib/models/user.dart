class User {
  final String id;
  final String email;
  final String displayName;
  final bool emailVerified;
  final String? deviceId;
  final bool deviceRegistered;
  final bool biometricEnabled;

  const User({
    required this.id,
    required this.email,
    required this.displayName,
    this.emailVerified = false,
    this.deviceId,
    this.deviceRegistered = false,
    this.biometricEnabled = false,
  });

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'] as String,
    email: json['email'] as String,
    displayName: json['displayName'] as String? ?? '',
    emailVerified: json['emailVerified'] as bool? ?? false,
    deviceId: json['deviceId'] as String?,
    deviceRegistered: json['deviceRegistered'] as bool? ?? false,
    biometricEnabled: json['biometricEnabled'] as bool? ?? false,
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'email': email,
    'displayName': displayName,
    'emailVerified': emailVerified,
    'deviceId': deviceId,
    'deviceRegistered': deviceRegistered,
    'biometricEnabled': biometricEnabled,
  };

  User copyWith({
    String? id,
    String? email,
    String? displayName,
    bool? emailVerified,
    String? deviceId,
    bool? deviceRegistered,
    bool? biometricEnabled,
  }) => User(
    id: id ?? this.id,
    email: email ?? this.email,
    displayName: displayName ?? this.displayName,
    emailVerified: emailVerified ?? this.emailVerified,
    deviceId: deviceId ?? this.deviceId,
    deviceRegistered: deviceRegistered ?? this.deviceRegistered,
    biometricEnabled: biometricEnabled ?? this.biometricEnabled,
  );
}
