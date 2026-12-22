import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/models/deployment_command.dart';
import 'package:ruachtrader_mobile/models/deployment_progress.dart';

DeploymentCommand _command(
  String type,
  String status, {
  String? errorMessage,
}) => DeploymentCommand(
  id: 'cmd-$type',
  deploymentId: 'dep-1',
  commandType: type,
  status: status,
  errorMessage: errorMessage,
);

void main() {
  DeploymentProgressView view(
    String status,
    List<DeploymentCommand> commands, {
    String? lastError,
  }) => deploymentProgress(
    status: status,
    commands: commands,
    lastError: lastError,
  );

  List<ProgressStepState> statesOf(DeploymentProgressView view) =>
      view.steps.map((step) => step.state).toList();

  group('Deployment progress from server state', () {
    test('a new deployment is provisioning its terminal', () {
      final progress = view('provisioning', [
        _command('PROVISION', 'created'),
        _command('INSTALL_EA', 'created'),
      ]);

      expect(progress.outcome, isNull);
      expect(progress.message, isNull);
      expect(statesOf(progress), [
        ProgressStepState.inProgress,
        ProgressStepState.waiting,
      ]);
      expect(progress.currentStep?.label, 'Provisioning terminal');
    });

    test(
      'installation is under way only once the terminal was provisioned',
      () {
        final progress = view('provisioning', [
          _command('PROVISION', 'succeeded'),
          _command('INSTALL_EA', 'claimed'),
        ]);

        expect(statesOf(progress), [
          ProgressStepState.done,
          ProgressStepState.inProgress,
        ]);
        expect(progress.outcome, isNull);
        expect(progress.currentStep?.label, 'Installing the EA');
      },
    );

    test('a pending deployment reads the same as one being provisioned', () {
      final progress = view('pending', [_command('PROVISION', 'created')]);

      expect(statesOf(progress), [
        ProgressStepState.inProgress,
        ProgressStepState.waiting,
      ]);
    });

    test('nothing is inferred while the server reports no commands', () {
      final progress = view('provisioning', []);

      expect(statesOf(progress), [
        ProgressStepState.inProgress,
        ProgressStepState.waiting,
      ]);
      expect(progress.outcome, isNull);
    });

    test('a failed command fails its step and explains why', () {
      final progress = view('failed', [
        _command('PROVISION', 'succeeded'),
        _command(
          'INSTALL_EA',
          'failed',
          errorMessage:
              'Terminal did not provide a valid trusted runtime manifest result',
        ),
      ]);

      expect(statesOf(progress), [
        ProgressStepState.done,
        ProgressStepState.failed,
      ]);
      expect(progress.outcome, DeploymentSetup.failed);
      expect(
        progress.message,
        'Terminal did not provide a valid trusted runtime manifest result',
      );
    });

    test('a failed provisioning leaves installation waiting', () {
      final progress = view('failed', [
        _command('PROVISION', 'failed', errorMessage: 'MT5 login failed'),
        _command('INSTALL_EA', 'created'),
      ]);

      expect(statesOf(progress), [
        ProgressStepState.failed,
        ProgressStepState.waiting,
      ]);
      expect(progress.outcome, DeploymentSetup.failed);
      expect(progress.message, 'MT5 login failed');
    });

    test('an expired command is a failure too', () {
      final progress = view('failed', [
        _command('PROVISION', 'expired'),
        _command('INSTALL_EA', 'created'),
      ]);

      expect(progress.outcome, DeploymentSetup.failed);
      expect(statesOf(progress).first, ProgressStepState.failed);
    });

    test('the deployment state explains a failure with no failed command', () {
      final explained = view('failed', [
        _command('PROVISION', 'succeeded'),
        _command('INSTALL_EA', 'claimed'),
      ], lastError: 'Demo account verification failed');
      final bare = view('failed', []);

      expect(explained.outcome, DeploymentSetup.failed);
      expect(explained.message, 'Demo account verification failed');
      expect(bare.message, 'The deployment could not be set up.');
      // The step that had not succeeded is the one reported as failed.
      expect(statesOf(bare), [
        ProgressStepState.failed,
        ProgressStepState.waiting,
      ]);
    });

    test('a stopped deployment is installed and is not started', () {
      final progress = view('stopped', [
        _command('PROVISION', 'succeeded'),
        _command('INSTALL_EA', 'succeeded'),
      ]);

      expect(statesOf(progress), [
        ProgressStepState.done,
        ProgressStepState.done,
      ]);
      expect(progress.outcome, DeploymentSetup.installed);
      expect(progress.currentStep, isNull);
      expect(
        progress.message,
        'The EA is installed and is not running. Start it from its deployment '
        'screen when you are ready.',
      );
    });

    test('a state the server reaches only after installation is installed, '
        'even when its commands are no longer listed', () {
      for (final status in ['stopped', 'running', 'quarantined']) {
        final progress = view(status, []);

        expect(progress.outcome, DeploymentSetup.installed, reason: status);
        expect(statesOf(progress), [
          ProgressStepState.done,
          ProgressStepState.done,
        ]);
      }
    });

    test('running and quarantined say what the EA is doing', () {
      expect(view('running', []).message, 'The EA is running.');
      expect(view('quarantined', []).message, contains('quarantined'));
    });

    test('a terminated deployment is ended, not installed or failed', () {
      final progress = view('terminated', [_command('PROVISION', 'created')]);

      expect(progress.outcome, DeploymentSetup.ended);
      expect(progress.message, 'This deployment was terminated.');
      // A command that never finished never will.
      expect(statesOf(progress), [
        ProgressStepState.waiting,
        ProgressStepState.waiting,
      ]);
    });

    test('a state this app does not know claims no outcome', () {
      final progress = view('archived', []);

      expect(progress.outcome, isNull);
      expect(progress.message, isNull);
    });
  });
}
