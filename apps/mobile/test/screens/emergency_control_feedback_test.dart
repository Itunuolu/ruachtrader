import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/models/deployment_command.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/screens/active_deployment/active_deployment_screen.dart';
import 'package:ruachtrader_mobile/screens/emergency_close/emergency_close_screen.dart';
import 'package:ruachtrader_mobile/screens/stop_confirmation/stop_confirmation_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

const _gateMessage = 'M7 activation gate: release evidence is not yet approved';
const _notRunning = 'EA is not running';
const _restartRefused =
    'Command RESTART_TERMINAL not allowed in deployment state PENDING';

/// Answers every control action with the server's refusal.
class _RefusingApi extends MockApiService {
  @override
  Future<DeploymentCommand> closeAllPositions(String deploymentId) async {
    throw Exception(_gateMessage);
  }

  @override
  Future<DeploymentCommand> stopDeployment(String id) async {
    throw Exception(_notRunning);
  }

  @override
  Future<DeploymentCommand> restartTerminal(String id) async {
    throw Exception(_restartRefused);
  }

  @override
  Future<Deployment> getDeployment(String id) async {
    return Deployment(
      id: id,
      status: 'running',
      accountId: 'acct1',
      accountLabel: 'Deriv Demo',
      artifactId: 'ea1',
      artifactName: 'GridScalper Pro',
      symbol: 'EURUSD',
      timeframe: 'H1',
      terminalStatus: 'online',
      eaStatus: 'stopped',
      createdAt: DateTime.now().subtract(const Duration(days: 1)),
      updatedAt: DateTime.now().subtract(const Duration(minutes: 1)),
    );
  }
}

/// Accepts a restart and reports it finished.
class _RestartAcceptedApi extends _RefusingApi {
  @override
  Future<DeploymentCommand> restartTerminal(String id) async =>
      DeploymentCommand(
        id: 'cmd-restart',
        deploymentId: id,
        commandType: 'RESTART_TERMINAL',
        status: 'succeeded',
      );
}

const _openLabel = 'open control';

Widget _buildApp(
  ApiService api, {
  String route = '/active',
  DeploymentsProvider Function(ApiService api)? createProvider,
}) {
  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: api),
      ChangeNotifierProvider(
        create: (context) => (createProvider ?? DeploymentsProvider.new)(
          context.read<ApiService>(),
        ),
      ),
    ],
    child: MaterialApp(
      theme: RuachTheme.light,
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: TextButton(
              onPressed: () => Navigator.pushNamed(context, route),
              child: const Text(_openLabel),
            ),
          ),
        ),
      ),
      onGenerateRoute: (settings) => MaterialPageRoute<void>(
        builder: (_) => switch (settings.name) {
          '/stop-confirmation/dep-1' => const StopConfirmationScreen(
            deploymentId: 'dep-1',
          ),
          '/emergency-close/dep-1' => const EmergencyCloseScreen(
            deploymentId: 'dep-1',
          ),
          _ => const ActiveDeploymentScreen(deploymentId: 'dep-1'),
        },
      ),
    ),
  );
}

Future<void> _useLargeSurface(WidgetTester tester) async {
  await tester.binding.setSurfaceSize(const Size(1200, 1600));
  addTearDown(() => tester.binding.setSurfaceSize(null));
}

/// Opens [route], presses the screen's destructive [button] and confirms it.
Future<void> _confirmDestructiveAction(
  WidgetTester tester, {
  required String route,
  required String button,
  required String confirmLabel,
}) async {
  await _useLargeSurface(tester);
  await tester.pumpWidget(_buildApp(_RefusingApi(), route: route));
  await tester.tap(find.text(_openLabel));
  await tester.pumpAndSettle();
  await tester.tap(find.widgetWithText(RuachDestructiveButton, button));
  await tester.pumpAndSettle();
  await tester.tap(find.text(confirmLabel));
  await tester.pumpAndSettle();
}

void main() {
  group('Emergency close-all reports the server answer', () {
    testWidgets('a refused close-all stays on screen with the reason', (
      WidgetTester tester,
    ) async {
      await _confirmDestructiveAction(
        tester,
        route: '/emergency-close/dep-1',
        button: 'Close All Positions',
        confirmLabel: 'Close All',
      );

      // Nothing was closed, so the screen must not leave as if it had been.
      expect(find.byType(EmergencyCloseScreen), findsOneWidget);
      expect(find.text(_openLabel), findsNothing);
      expect(find.text(_gateMessage), findsOneWidget);
    });

    testWidgets('an accepted close-all leaves the screen', (
      WidgetTester tester,
    ) async {
      await _useLargeSurface(tester);
      await tester.pumpWidget(
        _buildApp(MockApiService(), route: '/emergency-close/dep-1'),
      );
      await tester.tap(find.text(_openLabel));
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(RuachDestructiveButton, 'Close All Positions'),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Close All'));
      await tester.pumpAndSettle();

      expect(find.byType(EmergencyCloseScreen), findsNothing);
      expect(find.text(_openLabel), findsOneWidget);
    });
  });

  group('Stop confirmation reports the server answer', () {
    testWidgets('a refused stop stays on screen with the reason', (
      WidgetTester tester,
    ) async {
      await _confirmDestructiveAction(
        tester,
        route: '/stop-confirmation/dep-1',
        button: 'Stop Deployment',
        confirmLabel: 'Stop',
      );

      expect(find.byType(StopConfirmationScreen), findsOneWidget);
      expect(find.text(_openLabel), findsNothing);
      expect(find.text(_notRunning), findsOneWidget);
    });

    testWidgets('an accepted stop leaves the screen', (
      WidgetTester tester,
    ) async {
      await _useLargeSurface(tester);
      await tester.pumpWidget(
        _buildApp(MockApiService(), route: '/stop-confirmation/dep-1'),
      );
      await tester.tap(find.text(_openLabel));
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(RuachDestructiveButton, 'Stop Deployment'),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Stop'));
      await tester.pumpAndSettle();

      expect(find.byType(StopConfirmationScreen), findsNothing);
      expect(find.text(_openLabel), findsOneWidget);
    });
  });

  group('Active deployment control buttons report the server answer', () {
    testWidgets(
      'a refused restart shows the reason instead of staying silent',
      (WidgetTester tester) async {
        await _useLargeSurface(tester);
        await tester.pumpWidget(_buildApp(_RefusingApi()));
        await tester.tap(find.text(_openLabel));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Restart Terminal'));
        await tester.pumpAndSettle();

        expect(find.text(_restartRefused), findsOneWidget);
      },
    );

    testWidgets(
      'an accepted restart is described as requested, not completed',
      (WidgetTester tester) async {
        await _useLargeSurface(tester);
        await tester.pumpWidget(_buildApp(_RestartAcceptedApi()));
        await tester.tap(find.text(_openLabel));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Restart Terminal'));
        await tester.pumpAndSettle();

        expect(
          find.textContaining('Terminal restart requested.'),
          findsOneWidget,
        );
      },
    );
  });

  group('A command outcome comes only from the server', () {
    const pending = 'has not confirmed it yet';
    const confirmed = 'Restarting the terminal was confirmed by the terminal.';

    testWidgets('an accepted command stays unconfirmed until it is final', (
      WidgetTester tester,
    ) async {
      await _useLargeSurface(tester);
      await tester.pumpWidget(
        _buildApp(
          _FollowedRestartApi([_restart('executing'), _restart('succeeded')]),
        ),
      );
      await tester.tap(find.text(_openLabel));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Restart Terminal'));
      await tester.pumpAndSettle();
      expect(find.textContaining(pending), findsOneWidget);
      expect(find.textContaining('confirmed by the terminal'), findsNothing);

      // First read back: the terminal has the command but is not done.
      await tester.pump(const Duration(seconds: 2));
      await tester.pump();
      expect(find.textContaining(pending), findsOneWidget);

      // Second read back: the server reports the final state.
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();
      expect(find.text(confirmed), findsOneWidget);
      expect(find.textContaining(pending), findsNothing);
    });

    testWidgets('a failure is reported with the server explanation', (
      WidgetTester tester,
    ) async {
      await _useLargeSurface(tester);
      await tester.pumpWidget(
        _buildApp(
          _FollowedRestartApi([
            _restart('failed', 'MT5 did not accept the restart'),
          ]),
        ),
      );
      await tester.tap(find.text(_openLabel));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Restart Terminal'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();

      expect(
        find.text(
          'Restarting the terminal failed: MT5 did not accept the restart.',
        ),
        findsOneWidget,
      );
      expect(find.text(confirmed), findsNothing);
    });

    testWidgets('a wait that runs out is reported as unconfirmed, not failed', (
      WidgetTester tester,
    ) async {
      await _useLargeSurface(tester);
      await tester.pumpWidget(
        _buildApp(
          // The server never moves the command on.
          _FollowedRestartApi([_restart('created')]),
          createProvider: (api) =>
              DeploymentsProvider(api, commandReadLimit: 2),
        ),
      );
      await tester.tap(find.text(_openLabel));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Restart Terminal'));
      await tester.pumpAndSettle();

      // First read: the command is still only requested.
      await tester.pump(const Duration(seconds: 2));
      await tester.pump();
      expect(find.textContaining(pending), findsOneWidget);

      // Second read: still nothing final, and that was the last read.
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();

      expect(
        find.textContaining(
          'Restarting the terminal was requested, but the terminal has not '
          'confirmed an outcome.',
        ),
        findsOneWidget,
      );
      expect(find.text(confirmed), findsNothing);
      expect(find.textContaining('failed'), findsNothing);
    });

    testWidgets('a shown outcome can be dismissed, an open request cannot', (
      WidgetTester tester,
    ) async {
      await _useLargeSurface(tester);
      await tester.pumpWidget(
        _buildApp(_FollowedRestartApi([_restart('succeeded')])),
      );
      await tester.tap(find.text(_openLabel));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Restart Terminal'));
      await tester.pumpAndSettle();
      expect(find.textContaining(pending), findsOneWidget);
      // An open request is still unconfirmed, so it cannot be waved away.
      expect(find.widgetWithIcon(IconButton, Icons.close), findsNothing);

      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();
      expect(find.text(confirmed), findsOneWidget);

      await tester.tap(find.widgetWithIcon(IconButton, Icons.close));
      await tester.pumpAndSettle();

      expect(find.text(confirmed), findsNothing);
    });
  });
}

DeploymentCommand _restart(String status, [String? errorMessage]) =>
    DeploymentCommand(
      id: 'cmd-1',
      deploymentId: 'dep-1',
      commandType: 'RESTART_TERMINAL',
      status: status,
      errorMessage: errorMessage,
    );

/// Admits a restart, then answers each read of it from a script whose last
/// answer repeats.
class _FollowedRestartApi extends MockApiService {
  _FollowedRestartApi(this.readings);

  final List<DeploymentCommand> readings;

  @override
  Future<DeploymentCommand> restartTerminal(String id) async =>
      _restart('created');

  @override
  Future<DeploymentCommand> getCommand(
    String deploymentId,
    String commandId,
  ) async => readings.length == 1 ? readings.first : readings.removeAt(0);

  @override
  Future<Deployment> getDeployment(String id) async => Deployment(
    id: id,
    status: 'running',
    accountId: 'acct1',
    accountLabel: 'Deriv Demo',
    artifactId: 'ea1',
    artifactName: 'GridScalper Pro',
    symbol: 'EURUSD',
    timeframe: 'H1',
    terminalStatus: 'online',
    eaStatus: 'running',
    createdAt: DateTime.now().subtract(const Duration(days: 1)),
    updatedAt: DateTime.now().subtract(const Duration(minutes: 1)),
  );
}
