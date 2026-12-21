import 'server_enums.dart';

/// One command admitted for a deployment, exactly as the API lets a client
/// see it: the command's type, where it is in its life, and — once it has
/// one — the explanation of its outcome.
class DeploymentCommand {
  final String id;
  final String deploymentId;
  final String commandType;

  /// Lower-case: `created`, `queued`, `claimed`, `executing`,
  /// `outcome_unknown`, `reconciling`, `succeeded`, `failed` or `expired`.
  final String status;

  final DateTime? issuedAt;
  final DateTime? expiresAt;
  final DateTime? completedAt;
  final int attemptCount;
  final String? errorMessage;

  const DeploymentCommand({
    required this.id,
    required this.deploymentId,
    required this.commandType,
    required this.status,
    this.issuedAt,
    this.expiresAt,
    this.completedAt,
    this.attemptCount = 0,
    this.errorMessage,
  });

  /// The server writes `succeeded`, `failed` or `expired` last, and nothing
  /// after them. Any other state means the outcome is not known yet.
  bool get isFinal =>
      status == 'succeeded' || status == 'failed' || status == 'expired';

  bool get succeeded => status == 'succeeded';

  /// What the trader asked for, in a sentence.
  String get requestLabel => switch (commandType) {
    'START_EA' => 'Starting the EA',
    'STOP_EA' => 'Stopping the EA',
    'RESTART_TERMINAL' => 'Restarting the terminal',
    'DISABLE_AUTOMATED_TRADING' => 'Disabling automated trading',
    'ENABLE_AUTOMATED_TRADING' => 'Enabling automated trading',
    'TERMINATE_DEPLOYMENT' => 'Terminating the deployment',
    'CLOSE_ALL' => 'Closing all positions',
    'CLOSE_POSITION' => 'Closing the position',
    'CANCEL_PENDING_ORDERS' => 'Cancelling pending orders',
    'PROVISION' => 'Provisioning the terminal',
    'INSTALL_EA' => 'Installing the EA',
    _ => 'Running $commandType',
  };

  factory DeploymentCommand.fromJson(Map<String, dynamic> json) =>
      DeploymentCommand(
        id: json['id'] as String,
        deploymentId: json['deploymentId'] as String,
        commandType: json['commandType'] as String,
        status: serverEnum(json['status']) ?? '',
        issuedAt: _moment(json['issuedAt']),
        expiresAt: _moment(json['expiresAt']),
        completedAt: _moment(json['completedAt']),
        attemptCount: (json['attemptCount'] as int?) ?? 0,
        errorMessage: json['errorMessage'] as String?,
      );

  static DateTime? _moment(Object? value) =>
      value is String ? DateTime.tryParse(value) : null;
}

/// A command the app is following for a deployment.
class TrackedCommand {
  final DeploymentCommand command;

  /// True once the app stopped waiting: the terminal did not report a final
  /// state within the wait limit. That is not a failure and not a success;
  /// the outcome is simply not confirmed.
  final bool waitingGaveUp;

  const TrackedCommand({required this.command, this.waitingGaveUp = false});

  bool get isSettled => command.isFinal || waitingGaveUp;

  TrackedCommand withGaveUp() =>
      TrackedCommand(command: command, waitingGaveUp: true);
}
