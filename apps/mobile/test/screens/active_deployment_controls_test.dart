import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/screens/active_deployment/active_deployment_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

/// Answers with a deployment in one fixed state.
class _StateApi extends MockApiService {
  _StateApi({required this.status, required this.eaStatus});

  final String status;
  final String? eaStatus;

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
}

Widget _buildApp(_StateApi api, {required Object key}) {
  // Keyed per case so each one starts from its own provider and screen state.
  return KeyedSubtree(
    key: ValueKey(key),
    child: MultiProvider(
      providers: [
        Provider<ApiService>.value(value: api),
        ChangeNotifierProvider(create: (_) => DeploymentsProvider(api)),
      ],
      child: MaterialApp(
        theme: RuachTheme.light,
        home: const ActiveDeploymentScreen(deploymentId: 'dep-1'),
      ),
    ),
  );
}

const _terminatedNote =
    'Nothing left to stop: this deployment has been terminated.';

const _controls = {
  'Stop EA',
  'Start EA',
  'Restart Terminal',
  'Disable Automated Trading',
  'Close All Positions',
  'Stop Deployment',
  'Terminate Deployment',
};

// One row per deployment state, mirroring the API's own command rules
// (`COMMAND_STATE_PRECONDITIONS`): a control is offered exactly when the
// server admits that command from the state shown.
const _cases = <({String status, String? eaStatus, Set<String> offered})>[
  (
    status: 'running',
    eaStatus: 'running',
    offered: {
      'Stop EA',
      'Restart Terminal',
      'Disable Automated Trading',
      'Close All Positions',
      // A running deployment is never terminated directly: stop it first.
      'Stop Deployment',
    },
  ),
  (
    status: 'running',
    eaStatus: 'disabled',
    offered: {'Restart Terminal', 'Close All Positions'},
  ),
  (
    status: 'quarantined',
    eaStatus: 'running',
    offered: {
      'Stop EA',
      'Disable Automated Trading',
      'Close All Positions',
      'Stop Deployment',
      'Terminate Deployment',
    },
  ),
  (
    status: 'quarantined',
    eaStatus: 'disabled',
    offered: {'Close All Positions', 'Terminate Deployment'},
  ),
  (
    status: 'stopped',
    eaStatus: 'stopped',
    offered: {'Start EA', 'Restart Terminal', 'Terminate Deployment'},
  ),
  (status: 'pending', eaStatus: null, offered: {'Terminate Deployment'}),
  (
    status: 'provisioning',
    eaStatus: 'starting',
    offered: {'Terminate Deployment'},
  ),
  (status: 'failed', eaStatus: 'stopped', offered: {'Terminate Deployment'}),
  (status: 'terminated', eaStatus: 'stopped', offered: {}),
];

void main() {
  testWidgets('offers exactly the controls the server admits', (
    WidgetTester tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 2400));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    for (final c in _cases) {
      await tester.pumpWidget(
        _buildApp(
          _StateApi(status: c.status, eaStatus: c.eaStatus),
          key: UniqueKey(),
        ),
      );
      await tester.pumpAndSettle();

      final offered = {
        for (final control in _controls)
          if (find.text(control).evaluate().isNotEmpty) control,
      };
      expect(
        offered,
        c.offered,
        reason: 'controls for a ${c.status} deployment with EA ${c.eaStatus}',
      );
      expect(
        find.text(_terminatedNote),
        c.status == 'terminated' ? findsOneWidget : findsNothing,
      );
    }
  });
}
