import 'deployment_command.dart';

enum ProgressStepState { waiting, inProgress, done, failed }

class ProgressStep {
  final String label;
  final ProgressStepState state;

  const ProgressStep({required this.label, required this.state});

  bool get isDone => state == ProgressStepState.done;
}

/// How the setup of a deployment ended, once it is no longer under way.
enum DeploymentSetup {
  /// The EA is installed and waits for the trader to start it.
  installed,

  /// A command failed, or the server moved the deployment to `failed`.
  failed,

  /// The deployment was terminated before or after installation.
  ended,
}

/// What the deployment progress screen shows, derived only from what the
/// server reports: the deployment's own state and the commands it holds.
class DeploymentProgressView {
  /// Provisioning the terminal and installing the EA, in that order.
  final List<ProgressStep> steps;

  /// Null while the setup is still under way.
  final DeploymentSetup? outcome;

  /// What the screen says once the setup has an outcome: the server's
  /// explanation of a failure, or what state the EA is in.
  final String? message;

  const DeploymentProgressView({
    required this.steps,
    required this.outcome,
    this.message,
  });

  /// The step the server is currently working on, if any.
  ProgressStep? get currentStep => steps.where((s) => !s.isDone).firstOrNull;
}

const _provisioning = 'Provisioning terminal';
const _installing = 'Installing the EA';

/// Builds the progress of a deployment's setup from its state and commands.
///
/// Nothing here infers progress from time or order: a step is done only when
/// its command succeeded (or the deployment is in a state it could only reach
/// after that), it failed only when its command failed or the server failed
/// the deployment, and it is otherwise still under way.
DeploymentProgressView deploymentProgress({
  required String status,
  required List<DeploymentCommand> commands,
  String? lastError,
}) {
  DeploymentCommand? of(String type) =>
      commands.where((c) => c.commandType == type).firstOrNull;

  // A command's step from its state; null while the server reports no such
  // command among the ones it returned.
  ProgressStepState? stateOf(DeploymentCommand? command) => switch (command) {
    null => null,
    DeploymentCommand(succeeded: true) => ProgressStepState.done,
    DeploymentCommand(isFinal: true) => ProgressStepState.failed,
    _ => ProgressStepState.inProgress,
  };

  final provision = of('PROVISION');
  final install = of('INSTALL_EA');
  final provisionState = stateOf(provision);
  // Installation is under way only once the terminal was provisioned.
  final installState = provisionState == ProgressStepState.done
      ? (stateOf(install) ?? ProgressStepState.inProgress)
      : ProgressStepState.waiting;
  final steps = [
    ProgressStep(
      label: _provisioning,
      state: provisionState ?? ProgressStepState.inProgress,
    ),
    ProgressStep(label: _installing, state: installState),
  ];

  // The explanation the server recorded for the failed command, if any.
  String? failureOf(DeploymentCommand? command) =>
      command != null && command.isFinal && !command.succeeded
      ? command.errorMessage
      : null;
  final failure =
      lastError ??
      failureOf(provision) ??
      failureOf(install) ??
      'The deployment could not be set up.';

  const bothDone = [
    ProgressStep(label: _provisioning, state: ProgressStepState.done),
    ProgressStep(label: _installing, state: ProgressStepState.done),
  ];

  switch (status) {
    case 'pending':
    case 'provisioning':
      return DeploymentProgressView(steps: steps, outcome: null);
    case 'failed':
      // A deployment is failed by its PROVISION or INSTALL_EA command. When
      // the failed command is not among those the server returned, the step
      // that had not succeeded is the one reported as failed.
      final provisionFailed = provisionState != ProgressStepState.done;
      return DeploymentProgressView(
        steps: [
          ProgressStep(
            label: _provisioning,
            state: provisionFailed
                ? ProgressStepState.failed
                : ProgressStepState.done,
          ),
          ProgressStep(
            label: _installing,
            state: provisionFailed
                ? ProgressStepState.waiting
                : ProgressStepState.failed,
          ),
        ],
        outcome: DeploymentSetup.failed,
        message: failure,
      );
    case 'terminated':
      return DeploymentProgressView(
        // Whatever had not finished never will.
        steps: [
          for (final step in steps)
            ProgressStep(
              label: step.label,
              state: step.state == ProgressStepState.inProgress
                  ? ProgressStepState.waiting
                  : step.state,
            ),
        ],
        outcome: DeploymentSetup.ended,
        message: 'This deployment was terminated.',
      );
    // The server moves a deployment to stopped, running or quarantined only
    // after the EA was installed.
    case 'running':
      return DeploymentProgressView(
        steps: bothDone,
        outcome: DeploymentSetup.installed,
        message: 'The EA is running.',
      );
    case 'quarantined':
      return DeploymentProgressView(
        steps: bothDone,
        outcome: DeploymentSetup.installed,
        message:
            'The EA is installed. Risk monitoring has quarantined the '
            'deployment, so it is not running.',
      );
    case 'stopped':
      return DeploymentProgressView(
        steps: bothDone,
        outcome: DeploymentSetup.installed,
        message:
            'The EA is installed and is not running. Start it from its '
            'deployment screen when you are ready.',
      );
    default:
      // A state this app does not know: show the steps as the server reports
      // them and claim no outcome.
      return DeploymentProgressView(steps: steps, outcome: null);
  }
}
