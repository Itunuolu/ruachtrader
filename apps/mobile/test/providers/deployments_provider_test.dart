import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/models/deployment_command.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

DeploymentCommand _reading(
  String status, {
  String? errorMessage,
  String id = 'cmd-1',
  String type = 'STOP_EA',
}) => DeploymentCommand(
  id: id,
  deploymentId: 'dep-1',
  commandType: type,
  status: status,
  errorMessage: errorMessage,
);

/// A fake server whose answers about a command are scripted by the test.
class _ScriptedApi extends MockApiService {
  /// What reading a command back answers, in order; the last answer repeats.
  /// `null` makes the read fail.
  final List<DeploymentCommand?> readings = [];

  /// The commands the server holds for the deployment, newest first.
  List<DeploymentCommand> held = [];

  int deploymentReads = 0;
  int commandReads = 0;
  bool refuseStop = false;

  @override
  Future<DeploymentCommand> stopDeployment(String id) async {
    if (refuseStop) throw Exception('EA is not running');
    return _reading('created');
  }

  @override
  Future<DeploymentCommand> startDeployment(String id) async =>
      _reading('created', id: 'cmd-2', type: 'START_EA');

  @override
  Future<DeploymentCommand> getCommand(
    String deploymentId,
    String commandId,
  ) async {
    commandReads++;
    final reading = readings.isEmpty
        ? null
        : (readings.length == 1 ? readings.first : readings.removeAt(0));
    // A failed read: the network dropped, or the command is not there.
    if (reading == null) throw Exception('Command not found');
    return reading;
  }

  @override
  Future<List<DeploymentCommand>> getCommands(String deploymentId) async =>
      held;

  @override
  Future<Deployment> getDeployment(String id) async {
    deploymentReads++;
    return Deployment(
      id: id,
      status: 'running',
      accountId: 'acct1',
      accountLabel: 'Deriv Demo',
      artifactId: 'ea1',
      artifactName: 'GridScalper Pro',
      terminalStatus: 'online',
      eaStatus: 'running',
      createdAt: DateTime.utc(2026, 12, 21),
      updatedAt: DateTime.utc(2026, 12, 21),
    );
  }
}

DeploymentsProvider _provider(_ScriptedApi api, {int? readLimit}) =>
    DeploymentsProvider(
      api,
      commandPollInterval: const Duration(milliseconds: 1),
      commandReadLimit: readLimit ?? 20,
    );

/// Real time: long enough for several 1 ms reads, short enough to keep the
/// suite quick.
Future<void> _settle([int milliseconds = 60]) =>
    Future<void>.delayed(Duration(milliseconds: milliseconds));

void main() {
  group('Following a command to its outcome', () {
    test(
      'describes an admitted command as unconfirmed until it is final',
      () async {
        final api = _ScriptedApi()
          ..readings.addAll([
            _reading('created'),
            _reading('executing'),
            _reading('succeeded'),
          ]);
        final provider = _provider(api);
        addTearDown(provider.dispose);

        await provider.selectDeployment('dep-1');
        expect(await provider.stopDeployment('dep-1'), isTrue);

        final admitted = provider.trackedCommand('dep-1')!;
        expect(admitted.command.commandType, 'STOP_EA');
        expect(admitted.command.status, 'created');
        expect(admitted.isSettled, isFalse);

        await _settle();

        final settled = provider.trackedCommand('dep-1')!;
        expect(settled.command.status, 'succeeded');
        expect(settled.isSettled, isTrue);
        expect(settled.waitingGaveUp, isFalse);
        // The deployment is re-read once the outcome is in, so the screen shows
        // the state the terminal reported with it (read twice in all: once
        // when it was opened).
        expect(api.deploymentReads, 2);
      },
    );

    test('carries the server explanation of a failure', () async {
      final api = _ScriptedApi()
        ..readings.addAll([
          _reading('created'),
          _reading('failed', errorMessage: 'EA is not running on the terminal'),
        ]);
      final provider = _provider(api);
      addTearDown(provider.dispose);

      await provider.stopDeployment('dep-1');
      await _settle();

      final settled = provider.trackedCommand('dep-1')!;
      expect(settled.command.status, 'failed');
      expect(settled.command.errorMessage, 'EA is not running on the terminal');
    });

    test('stops waiting and says the outcome is unconfirmed', () async {
      // The terminal never answers.
      final api = _ScriptedApi()..readings.add(_reading('created'));
      final provider = _provider(api, readLimit: 3);
      addTearDown(provider.dispose);

      await provider.stopDeployment('dep-1');
      await _settle();

      final settled = provider.trackedCommand('dep-1')!;
      // Nothing is inferred from the passage of time: the command is still
      // only requested, and it is the app's patience that ran out.
      expect(settled.command.status, 'created');
      expect(settled.waitingGaveUp, isTrue);
      expect(settled.isSettled, isTrue);
      expect(api.commandReads, 3);
    });

    test('keeps following a command across a failed read', () async {
      final api = _ScriptedApi()
        ..readings.addAll([null, _reading('succeeded')]);
      final provider = _provider(api);
      addTearDown(provider.dispose);

      await provider.stopDeployment('dep-1');
      await _settle();

      expect(provider.trackedCommand('dep-1')!.command.status, 'succeeded');
      expect(api.commandReads, greaterThan(1));
    });

    test(
      'follows a newer command in place of the one it was following',
      () async {
        final api = _ScriptedApi()
          ..readings.addAll([
            _reading('created'),
            _reading('created', id: 'cmd-2', type: 'START_EA'),
            _reading('succeeded', id: 'cmd-2', type: 'START_EA'),
          ]);
        final provider = _provider(api);
        addTearDown(provider.dispose);

        await provider.stopDeployment('dep-1');
        await provider.startDeployment('dep-1');
        await _settle();

        final tracked = provider.trackedCommand('dep-1')!;
        expect(tracked.command.id, 'cmd-2');
        expect(tracked.command.commandType, 'START_EA');
        expect(tracked.command.status, 'succeeded');
      },
    );

    test('does not follow a command the server refused', () async {
      final api = _ScriptedApi()..refuseStop = true;
      final provider = _provider(api);
      addTearDown(provider.dispose);

      expect(await provider.stopDeployment('dep-1'), isFalse);

      expect(provider.error, contains('EA is not running'));
      expect(provider.trackedCommand('dep-1'), isNull);
      expect(api.commandReads, 0);
    });

    test(
      'picks up a command the server still has open for the deployment',
      () async {
        final api = _ScriptedApi()
          ..held = [_reading('created', type: 'PROVISION', id: 'cmd-open')]
          ..readings.addAll([
            _reading('executing', id: 'cmd-open'),
            _reading('succeeded', id: 'cmd-open'),
          ]);
        final provider = _provider(api);
        addTearDown(provider.dispose);

        await provider.selectDeployment('dep-1');
        expect(
          provider.trackedCommand('dep-1')!.command.commandType,
          'PROVISION',
        );

        await _settle();

        expect(provider.trackedCommand('dep-1')!.command.status, 'succeeded');
      },
    );

    test(
      'forgets a shown outcome when it is dismissed or the screen reopens',
      () async {
        final api = _ScriptedApi()
          ..readings.addAll([_reading('created'), _reading('succeeded')]);
        final provider = _provider(api);
        addTearDown(provider.dispose);

        await provider.stopDeployment('dep-1');
        await _settle();
        expect(provider.trackedCommand('dep-1'), isNotNull);

        provider.dismissTrackedCommand('dep-1');
        expect(provider.trackedCommand('dep-1'), isNull);

        await provider.stopDeployment('dep-1');
        await _settle();
        expect(provider.trackedCommand('dep-1'), isNotNull);

        // Opening the deployment again forgets an outcome that was shown.
        await provider.selectDeployment('dep-1');
        expect(provider.trackedCommand('dep-1'), isNull);
      },
    );

    test('stops reading a command once it is disposed', () async {
      // The terminal never answers, so the follow would keep reading.
      final api = _ScriptedApi()..readings.add(_reading('created'));
      final provider = _provider(api);
      await provider.stopDeployment('dep-1');

      provider.dispose();
      final readsAtDisposal = api.commandReads;
      await _settle();

      expect(api.commandReads, readsAtDisposal);
    });
  });
}
