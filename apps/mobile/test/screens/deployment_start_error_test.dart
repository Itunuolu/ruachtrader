import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/screens/active_deployment/active_deployment_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

class _FailingStartApi extends MockApiService {
  static const gateMessage =
      'M7 activation gate: release evidence is not yet approved';

  @override
  Future<Deployment> getDeployment(String id) async {
    // Active deployment whose EA is stopped: the Start EA control renders.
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

  @override
  Future<void> startDeployment(String id) async {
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
        final provider = DeploymentsProvider(_FailingStartApi());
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

      await tester.pumpWidget(_buildApp(_FailingStartApi(), 'dep-gated'));
      await tester.pumpAndSettle();

      expect(find.text('Start EA'), findsOneWidget);
      await tester.tap(find.text('Start EA'));
      await tester.pumpAndSettle();

      expect(
        find.text('Exception: ${_FailingStartApi.gateMessage}'),
        findsOneWidget,
      );
    });
  });
}
