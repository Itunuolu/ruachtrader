import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/models/ea_artifact.dart';
import 'package:ruachtrader_mobile/models/risk_policy.dart';
import 'package:ruachtrader_mobile/providers/accounts_provider.dart';
import 'package:ruachtrader_mobile/providers/artifacts_provider.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/providers/wizard_provider.dart';
import 'package:ruachtrader_mobile/screens/deployment_wizard/deployment_wizard_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

const _policyRefusal =
    'M7 activation gate: release evidence is not yet approved';
const _deploymentRefusal = 'Demo account limit reached';
const _dailyLossField = 'Max daily loss (account currency)';
const _drawdownField = 'Max account drawdown (account currency)';
const _useUploadedSettings = 'Use the settings file uploaded with this EA';
const _createdNote = 'route: /deployment-progress/dep-new';
const _openLabel = 'open wizard';

/// Records what the wizard asks for, and can refuse either write.
class _WizardApi extends MockApiService {
  _WizardApi({
    this.withSettingsFile = false,
    this.refusePolicy = false,
    this.refuseDeployment = false,
  });

  final bool withSettingsFile;
  final bool refusePolicy;
  final bool refuseDeployment;
  final created = <Map<String, String?>>[];
  final policies = <Map<String, String>>[];
  int detailRequests = 0;

  @override
  Future<EaArtifact> getArtifact(String id) async {
    detailRequests++;
    final listed = await super.getArtifact(id);
    return listed.copyWith(hasSettingsFile: withSettingsFile);
  }

  @override
  Future<Deployment> createDeployment({
    required String accountId,
    required String artifactId,
    String? versionId,
    String? setFileName,
    required String symbol,
    required String timeframe,
  }) async {
    created.add({
      'accountId': accountId,
      'artifactId': artifactId,
      'versionId': versionId,
      'setFileName': setFileName,
      'symbol': symbol,
      'timeframe': timeframe,
    });
    if (refuseDeployment) throw Exception(_deploymentRefusal);
    final now = DateTime.utc(2026, 12, 21);
    return Deployment(
      id: 'dep-new',
      status: 'pending',
      accountId: accountId,
      accountLabel: 'Demo EUR',
      artifactId: artifactId,
      artifactName: 'GridScalper Pro',
      versionId: versionId,
      setFileName: setFileName,
      symbol: symbol,
      timeframe: timeframe,
      createdAt: now,
      updatedAt: now,
    );
  }

  @override
  Future<RiskPolicy> createRiskPolicy(
    String deploymentId, {
    required String maxDailyLoss,
    required String maxAccountDrawdown,
  }) async {
    if (refusePolicy) throw Exception(_policyRefusal);
    policies.add({
      'deploymentId': deploymentId,
      'maxDailyLoss': maxDailyLoss,
      'maxAccountDrawdown': maxAccountDrawdown,
    });
    return super.createRiskPolicy(
      deploymentId,
      maxDailyLoss: maxDailyLoss,
      maxAccountDrawdown: maxAccountDrawdown,
    );
  }
}

Widget _buildApp(_WizardApi api, WizardProvider wizard) {
  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: api),
      ChangeNotifierProvider.value(value: wizard),
      ChangeNotifierProvider(create: (_) => AccountsProvider(api)),
      ChangeNotifierProvider(create: (_) => ArtifactsProvider(api)),
      ChangeNotifierProvider(create: (_) => DeploymentsProvider(api)),
    ],
    child: MaterialApp(
      theme: RuachTheme.light,
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: TextButton(
              onPressed: () => Navigator.pushNamed(context, '/wizard'),
              child: const Text(_openLabel),
            ),
          ),
        ),
      ),
      onGenerateRoute: (settings) => MaterialPageRoute<void>(
        builder: (_) => switch (settings.name) {
          '/wizard' => const DeploymentWizardScreen(),
          _ => Scaffold(body: Text('route: ${settings.name}')),
        },
      ),
    ),
  );
}

/// Opens the wizard with an account and an EA already chosen, as the app does
/// when it starts the wizard for one EA.
Future<_WizardApi> _openWizard(
  WidgetTester tester, {
  bool withSettingsFile = false,
  bool refusePolicy = false,
  bool refuseDeployment = false,
}) async {
  final api = _WizardApi(
    withSettingsFile: withSettingsFile,
    refusePolicy: refusePolicy,
    refuseDeployment: refuseDeployment,
  );
  final wizard = WizardProvider()
    ..setAccount('acct1')
    ..setArtifact('ea1');
  await tester.binding.setSurfaceSize(const Size(1200, 1600));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(_buildApp(api, wizard));
  await tester.tap(find.text(_openLabel));
  await tester.pumpAndSettle();
  return api;
}

Future<void> _next(WidgetTester tester, [int pages = 1]) async {
  for (var i = 0; i < pages; i++) {
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
  }
}

Future<void> _enterLimits(
  WidgetTester tester,
  String dailyLoss,
  String drawdown,
) async {
  await tester.enterText(
    find.widgetWithText(TextField, _dailyLossField),
    dailyLoss,
  );
  await tester.pumpAndSettle();
  await tester.enterText(
    find.widgetWithText(TextField, _drawdownField),
    drawdown,
  );
  await tester.pumpAndSettle();
}

/// Five pages from the account step to the risk policy step.
const _toRiskStep = 5;

void main() {
  group('Deployment wizard creates a monitored deployment', () {
    testWidgets('creates the deployment and then its risk policy', (
      WidgetTester tester,
    ) async {
      final api = await _openWizard(tester);
      await _next(tester, _toRiskStep);
      await _enterLimits(tester, '500.10', '1000');
      await _next(tester);

      // The review shows each limit exactly as typed.
      expect(find.text('500.10'), findsOneWidget);
      expect(find.text('1000'), findsOneWidget);

      await tester.tap(find.text('Create Deployment'));
      await tester.pumpAndSettle();

      expect(api.created, [
        {
          'accountId': 'acct1',
          'artifactId': 'ea1',
          'versionId': null,
          'setFileName': null,
          'symbol': 'EURUSD',
          'timeframe': 'H1',
        },
      ]);
      expect(api.policies, [
        {
          'deploymentId': 'dep-new',
          'maxDailyLoss': '500.10',
          'maxAccountDrawdown': '1000',
        },
      ]);
      expect(find.text(_createdNote), findsOneWidget);
    });

    testWidgets('creates nothing while a limit is missing or invalid', (
      WidgetTester tester,
    ) async {
      final api = await _openWizard(tester);
      await _next(tester, _toRiskStep);
      // Nothing typed yet: no inline error, and the review reports no value.
      expect(find.textContaining('Use digits only'), findsNothing);
      await _next(tester);
      expect(find.text('—'), findsNWidgets(2));

      await tester.tap(find.text('Create Deployment'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining(
          'A deployment without a risk policy is not monitored.',
        ),
        findsOneWidget,
      );
      expect(api.created, isEmpty);

      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      for (final invalid in [
        ('0', '1000'),
        ('500.00', '12.3456789'),
        ('abc', '1000'),
        ('500.00', '-1000'),
      ]) {
        await _enterLimits(tester, invalid.$1, invalid.$2);
        await _next(tester);
        await tester.tap(find.text('Create Deployment'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Back'));
        await tester.pumpAndSettle();
      }

      expect(api.created, isEmpty);
      expect(api.policies, isEmpty);
    });

    testWidgets('explains a rejected limit where it was typed', (
      WidgetTester tester,
    ) async {
      await _openWizard(tester);
      await _next(tester, _toRiskStep);

      await _enterLimits(tester, '0', '12.3456789');

      expect(
        find.text('The amount must be greater than zero.'),
        findsOneWidget,
      );
      expect(
        find.textContaining('Use digits only, with at most 6 decimal places'),
        findsOneWidget,
      );
    });

    testWidgets(
      'a refused deployment shows the reason and asks for no policy',
      (WidgetTester tester) async {
        final api = await _openWizard(tester, refuseDeployment: true);
        await _next(tester, _toRiskStep);
        await _enterLimits(tester, '500.00', '1000');
        await _next(tester);

        await tester.tap(find.text('Create Deployment'));
        await tester.pumpAndSettle();

        expect(find.text(_deploymentRefusal), findsOneWidget);
        expect(find.byType(DeploymentWizardScreen), findsOneWidget);
        expect(api.policies, isEmpty);
      },
    );

    testWidgets(
      'a refused risk policy is reported as an unmonitored deployment',
      (WidgetTester tester) async {
        final api = await _openWizard(tester, refusePolicy: true);
        await _next(tester, _toRiskStep);
        await _enterLimits(tester, '500.00', '1000');
        await _next(tester);

        await tester.tap(find.text('Create Deployment'));
        await tester.pumpAndSettle();

        // The deployment exists, so the user is told what to do about it rather
        // than shown a success that did not happen.
        expect(api.created, hasLength(1));
        expect(
          find.textContaining(
            'The deployment was created but its risk policy was not saved',
          ),
          findsOneWidget,
        );
        expect(find.textContaining('Reason: $_policyRefusal'), findsOneWidget);
        expect(find.byType(DeploymentWizardScreen), findsOneWidget);
        expect(find.text(_createdNote), findsNothing);
      },
    );
  });

  group('Settings file option', () {
    testWidgets('is not offered for an EA without a verified settings file', (
      WidgetTester tester,
    ) async {
      final api = await _openWizard(tester);
      await _next(tester, 2);

      expect(api.detailRequests, 1);
      expect(
        find.textContaining('This EA has no verified settings file'),
        findsOneWidget,
      );
      expect(find.text(_useUploadedSettings), findsNothing);
      expect(find.text('Use default EA parameters'), findsOneWidget);
    });

    testWidgets('is offered, and sent, for an EA that has one when chosen', (
      WidgetTester tester,
    ) async {
      final api = await _openWizard(tester, withSettingsFile: true);
      await _next(tester, 2);

      expect(find.text(_useUploadedSettings), findsOneWidget);

      await tester.tap(find.text(_useUploadedSettings));
      await tester.pumpAndSettle();
      await _next(tester, _toRiskStep - 2);
      await _enterLimits(tester, '500.00', '1000');
      await _next(tester);
      expect(find.text('Settings file uploaded with the EA'), findsOneWidget);

      await tester.tap(find.text('Create Deployment'));
      await tester.pumpAndSettle();

      expect(api.created.single['setFileName'], 'uploaded-settings.set');
      // The detail was read once, not again on every rebuild.
      expect(api.detailRequests, 1);
      expect(find.text(_createdNote), findsOneWidget);
    });

    testWidgets('is not sent when the trader keeps the EA defaults', (
      WidgetTester tester,
    ) async {
      final api = await _openWizard(tester, withSettingsFile: true);
      await _next(tester, 2);

      await tester.tap(find.text('Use default EA parameters'));
      await tester.pumpAndSettle();
      await _next(tester, _toRiskStep - 2);
      await _enterLimits(tester, '500.00', '1000');
      await _next(tester);
      expect(find.text('EA default parameters'), findsOneWidget);

      await tester.tap(find.text('Create Deployment'));
      await tester.pumpAndSettle();

      expect(api.created.single['setFileName'], isNull);
    });
  });
}
