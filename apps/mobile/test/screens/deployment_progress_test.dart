import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/models/deployment_command.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/screens/deployment_progress/deployment_progress_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

const _installedNote =
    'The EA is installed and is not running. Start it from its deployment '
    'screen when you are ready.';
const _openLabel = 'open progress';

DeploymentCommand _cmd(String type, String status, {String? errorMessage}) =>
    DeploymentCommand(
      id: 'cmd-$type',
      deploymentId: 'dep-1',
      commandType: type,
      status: status,
      errorMessage: errorMessage,
    );

Deployment _deployment(String status, {String? lastError}) => Deployment(
  id: 'dep-1',
  status: status,
  accountId: 'acct1',
  accountLabel: 'Deriv Demo',
  artifactId: 'ea1',
  artifactName: 'GridScalper Pro',
  symbol: 'EURUSD',
  timeframe: 'H1',
  lastError: lastError,
  createdAt: DateTime.utc(2026, 12, 21),
  updatedAt: DateTime.utc(2026, 12, 21),
);

/// One answer per read: the deployment, and the commands the server holds
/// with it. The last answer repeats.
typedef _Snapshot = ({Deployment deployment, List<DeploymentCommand> commands});

/// A fake server whose answers are scripted by the test.
class _ScriptedApi extends MockApiService {
  _ScriptedApi(this.snapshots);

  final List<_Snapshot> snapshots;
  int _next = 0;
  int startCalls = 0;

  int get reads => _next;

  @override
  Future<Deployment> getDeployment(String id) async {
    final snapshot = snapshots[math.min(_next, snapshots.length - 1)];
    _next++;
    return snapshot.deployment;
  }

  // Both reads within one screen refresh see the same snapshot.
  @override
  Future<List<DeploymentCommand>> getCommands(String deploymentId) async =>
      snapshots[math.min(_next - 1, snapshots.length - 1)].commands;

  @override
  Future<DeploymentCommand> getCommand(String deploymentId, String commandId) =>
      throw Exception('Command not found');

  @override
  Future<DeploymentCommand> startDeployment(String id) async {
    startCalls++;
    return super.startDeployment(id);
  }
}

Widget _buildApp(_ScriptedApi api) {
  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: api),
      ChangeNotifierProvider(create: (_) => DeploymentsProvider(api)),
    ],
    child: MaterialApp(
      theme: RuachTheme.light,
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: TextButton(
              onPressed: () => Navigator.pushNamed(context, '/progress'),
              child: const Text(_openLabel),
            ),
          ),
        ),
      ),
      onGenerateRoute: (settings) => MaterialPageRoute<void>(
        builder: (_) => switch (settings.name) {
          '/progress' => const DeploymentProgressScreen(deploymentId: 'dep-1'),
          _ => Scaffold(body: Text('route: ${settings.name}')),
        },
      ),
    ),
  );
}

Future<_ScriptedApi> _openProgress(
  WidgetTester tester,
  List<_Snapshot> snapshots,
) async {
  final api = _ScriptedApi(snapshots);
  await tester.binding.setSurfaceSize(const Size(1200, 1600));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(_buildApp(api));
  await tester.tap(find.text(_openLabel));
  // Fixed pumps rather than pumpAndSettle: while the deployment is under way
  // the screen shows a spinner, which never stops scheduling frames — and
  // settling would run the clock through every read the screen will ever make.
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 400));
  await tester.pump();
  return api;
}

/// Lets one scheduled read of the server happen.
Future<void> _nextRead(WidgetTester tester) async {
  await tester.pump(const Duration(seconds: 2));
  await tester.pump();
}

void main() {
  group('Deployment progress follows the server', () {
    testWidgets(
      'moves from provisioning to installed as the server reports it, '
      'and never starts the EA',
      (WidgetTester tester) async {
        final api = await _openProgress(tester, [
          (
            deployment: _deployment('provisioning'),
            commands: [
              _cmd('PROVISION', 'created'),
              _cmd('INSTALL_EA', 'created'),
            ],
          ),
          (
            deployment: _deployment('provisioning'),
            commands: [
              _cmd('PROVISION', 'succeeded'),
              _cmd('INSTALL_EA', 'claimed'),
            ],
          ),
          (
            deployment: _deployment('stopped'),
            commands: [
              _cmd('PROVISION', 'succeeded'),
              _cmd('INSTALL_EA', 'succeeded'),
            ],
          ),
        ]);

        // Nothing has moved except by what the server reported.
        expect(find.byType(CircularProgressIndicator), findsOneWidget);
        expect(find.textContaining('Installing the EA'), findsOneWidget);

        await _nextRead(tester);
        expect(find.text('Installing the EA'), findsNWidgets(2));

        await _nextRead(tester);
        expect(find.text('EA installed'), findsOneWidget);
        expect(find.text(_installedNote), findsOneWidget);
        expect(find.byType(CircularProgressIndicator), findsNothing);

        // An outcome ends the reading, and nothing was ever started.
        final readsAtOutcome = api.reads;
        await _nextRead(tester);
        await _nextRead(tester);
        expect(api.reads, readsAtOutcome);
        expect(api.startCalls, 0);
        expect(find.text('route: /deployment/dep-1'), findsNothing);
      },
    );

    testWidgets('a failure is shown with the explanation the server recorded', (
      WidgetTester tester,
    ) async {
      await _openProgress(tester, [
        (
          deployment: _deployment('provisioning'),
          commands: [_cmd('PROVISION', 'claimed')],
        ),
        (
          deployment: _deployment(
            'failed',
            lastError: 'Demo account verification failed',
          ),
          commands: [
            _cmd('PROVISION', 'failed', errorMessage: 'MT5 login failed'),
          ],
        ),
      ]);

      await _nextRead(tester);

      expect(find.text('Deployment failed'), findsOneWidget);
      expect(find.text('Demo account verification failed'), findsOneWidget);
      expect(find.text('EA installed'), findsNothing);
      expect(find.byType(CircularProgressIndicator), findsNothing);
    });

    testWidgets('says so when the server stays silent and the reading stops', (
      WidgetTester tester,
    ) async {
      final api = await _openProgress(tester, [
        (
          deployment: _deployment('provisioning'),
          commands: [_cmd('PROVISION', 'claimed')],
        ),
      ]);

      // One read every two seconds for about ten minutes.
      for (var read = 0; read < 300; read++) {
        await tester.pump(const Duration(seconds: 2));
      }
      await tester.pumpAndSettle();

      expect(find.text('Still setting up the deployment'), findsOneWidget);
      expect(
        find.textContaining('this screen has stopped waiting'),
        findsOneWidget,
      );
      expect(find.byType(CircularProgressIndicator), findsNothing);

      // No claim of success or failure is made, and the reading has stopped.
      expect(find.text('EA installed'), findsNothing);
      expect(find.text('Deployment failed'), findsNothing);
      final readsWhenStopped = api.reads;
      await _nextRead(tester);
      await _nextRead(tester);
      expect(api.reads, readsWhenStopped);
    });

    testWidgets('leaves for the deployment screen on request', (
      WidgetTester tester,
    ) async {
      await _openProgress(tester, [
        (
          deployment: _deployment('stopped'),
          commands: [
            _cmd('PROVISION', 'succeeded'),
            _cmd('INSTALL_EA', 'succeeded'),
          ],
        ),
      ]);

      await tester.tap(find.text('View Deployment'));
      await tester.pumpAndSettle();

      expect(find.text('route: /deployment/dep-1'), findsOneWidget);
    });
  });
}
