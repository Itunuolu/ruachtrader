import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/models/deployment_command.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/screens/active_deployment/active_deployment_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

/// A deployment in a chosen state whose every start is refused by the server.
class _FailingStartApi extends MockApiService {
  _FailingStartApi({required this.status, required this.eaStatus});

  static const gateMessage =
      'M7 activation gate: release evidence is not yet approved';

  final String status;
  final String eaStatus;

  @override
  Future<Deployment> getDeployment(String id) async => Deployment(
    id: id,
    status: status,
    accountId: 'acct1',
    accountLabel: 'Deriv Demo',
    artifactId: 'ea1',
    artifactName: 'GridScalper Pro',
    symbol: 'EURUSD',
    timeframe: 'H1',
    terminalStatus: 'online',
    eaStatus: eaStatus,
    createdAt: DateTime.now().subtract(const Duration(days: 1)),
    updatedAt: DateTime.now().subtract(const Duration(minutes: 1)),
  );

  @override
  Future<DeploymentCommand> startDeployment(String id) async {
    throw Exception(gateMessage);
  }
}

Widget _buildApp(ApiService api, String deploymentId) {
  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: api),
      ChangeNotifierProvider(create: (_) => DeploymentsProvider(api)),
    ],
    child: MaterialApp(
      theme: RuachTheme.light,
      home: ActiveDeploymentScreen(deploymentId: deploymentId),
    ),
  );
}

void main() {
  group('Deployment start honest errors', () {
    test(
      'provider reports a refused start instead of succeeding silently',
      () async {
        final provider = DeploymentsProvider(
          _FailingStartApi(status: 'stopped', eaStatus: 'stopped'),
        );
        final started = await provider.startDeployment('dep-gated');
        expect(started, isFalse);
        expect(provider.error, contains('M7 activation gate'));
      },
    );

    testWidgets('Start EA surfaces the server refusal in a SnackBar', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 1600));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      // The server admits START_EA only for a stopped deployment.
      await tester.pumpWidget(
        _buildApp(
          _FailingStartApi(status: 'stopped', eaStatus: 'stopped'),
          'dep-gated',
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Start EA'), findsOneWidget);
      await tester.tap(find.text('Start EA'));
      await tester.pumpAndSettle();

      // The reason as the server gave it, without the exception wrapper.
      expect(find.text(_FailingStartApi.gateMessage), findsOneWidget);
    });

    testWidgets('a running deployment does not offer Start EA', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 1600));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      // The server refuses START_EA outside STOPPED, so offering it here
      // could only ever produce a refusal.
      await tester.pumpWidget(
        _buildApp(
          _FailingStartApi(status: 'running', eaStatus: 'disabled'),
          'dep-live',
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Start EA'), findsNothing);
      expect(find.text('Restart Terminal'), findsOneWidget);
    });
  });
}
