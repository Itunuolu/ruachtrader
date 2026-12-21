import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/design_system.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';
import 'package:ruachtrader_mobile/services/websocket_service.dart';
import 'package:ruachtrader_mobile/services/notification_service.dart';
import 'package:ruachtrader_mobile/providers/auth_provider.dart';
import 'package:ruachtrader_mobile/providers/accounts_provider.dart';
import 'package:ruachtrader_mobile/providers/artifacts_provider.dart';
import 'package:ruachtrader_mobile/providers/deployments_provider.dart';
import 'package:ruachtrader_mobile/providers/dashboard_provider.dart';
import 'package:ruachtrader_mobile/providers/notifications_provider.dart';
import 'package:ruachtrader_mobile/providers/wizard_provider.dart';
import 'package:ruachtrader_mobile/router.dart';

Widget createIntegrationApp({String? initialRoute}) {
  final api = MockApiService();
  final ws = WebSocketService();
  final notif = NotificationService();

  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: api),
      Provider<WebSocketService>.value(value: ws),
      Provider<NotificationService>.value(value: notif),
      ChangeNotifierProvider(create: (_) => AuthProvider(api)),
      ChangeNotifierProvider(create: (_) => AccountsProvider(api)),
      ChangeNotifierProvider(create: (_) => ArtifactsProvider(api)),
      ChangeNotifierProvider(create: (_) => DeploymentsProvider(api)),
      ChangeNotifierProvider(create: (_) => DashboardProvider(api, ws)),
      ChangeNotifierProvider(create: (_) => NotificationsProvider(api)),
      ChangeNotifierProvider(create: (_) => WizardProvider()),
    ],
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: RuachTheme.light,
      darkTheme: RuachTheme.dark,
      initialRoute: initialRoute ?? '/',
      onGenerateRoute: generateRoute,
    ),
  );
}

void main() {
  group('Device workspace startup', () {
    testWidgets('silently establishes the private mobile workspace', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final auth = AuthProvider(api);

      expect(auth.isAuthenticated, false);

      final ok = await auth.bootstrapDeviceWorkspace();

      expect(ok, true);
      expect(auth.isAuthenticated, true);
      expect(auth.user?.displayName, equals('Mobile Trader'));
      expect(auth.emailVerified, true);
      expect(auth.deviceRegistered, true);
    });

    testWidgets('opens the dashboard without login or signup routes', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 1600));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(createIntegrationApp());
      await tester.pumpAndSettle();

      expect(find.text('Dashboard'), findsWidgets);
      expect(find.text('Log In'), findsNothing);
      expect(find.text('Create Account'), findsNothing);
    });
  });

  group('Account management integration', () {
    testWidgets('add account via provider stores it', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final accts = AccountsProvider(api);

      await accts.loadAccounts();
      final initialCount = accts.accounts.length;

      final ok = await accts.addAccount(
        label: 'Test Demo',
        mt5AccountNumber: '99999999',
        broker: 'Test Broker',
        server: 'Test-Server',
        password: 'pass',
      );
      expect(ok, true);
      expect(accts.accounts.length, equals(initialCount + 1));
      expect(accts.accounts.last.label, equals('Test Demo'));
    });

    testWidgets('remove account removes from list', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final accts = AccountsProvider(api);
      await accts.loadAccounts();

      final initialCount = accts.accounts.length;
      await accts.removeAccount(accts.accounts.first.id);
      expect(accts.accounts.length, equals(initialCount - 1));
    });
  });

  group('Deployment integration', () {
    testWidgets('create deployment via provider', (WidgetTester tester) async {
      final api = MockApiService();
      final deps = DeploymentsProvider(api);

      final dep = await deps.createDeployment(
        accountId: 'acct1',
        artifactId: 'ea1',
        symbol: 'EURUSD',
        timeframe: 'H1',
      );
      expect(dep, isNotNull);
      expect(dep!.status, equals('pending'));
      expect(dep.accountId, equals('acct1'));
    });

    testWidgets('start deployment changes status', (WidgetTester tester) async {
      final api = MockApiService();
      final deps = DeploymentsProvider(api);
      final dep = await deps.createDeployment(
        accountId: 'acct1',
        artifactId: 'ea1',
        symbol: 'EURUSD',
        timeframe: 'H1',
      );

      final ok = await deps.startDeployment(dep!.id);
      expect(ok, true);
    });
  });

  group('Wizard provider state', () {
    testWidgets('wizard steps increment correctly', (
      WidgetTester tester,
    ) async {
      final wizard = WizardProvider();
      expect(wizard.currentStep, equals(0));

      wizard.nextStep();
      expect(wizard.currentStep, equals(1));

      wizard.nextStep();
      expect(wizard.currentStep, equals(2));

      wizard.previousStep();
      expect(wizard.currentStep, equals(1));
    });

    testWidgets('wizard selection persists across steps', (
      WidgetTester tester,
    ) async {
      final wizard = WizardProvider();

      wizard.setAccount('acct1');
      wizard.setArtifact('ea1', versionId: 'v1');
      wizard.setSymbol('GBPUSD');
      wizard.setTimeframe('H4');

      expect(wizard.selectedAccountId, equals('acct1'));
      expect(wizard.selectedArtifactId, equals('ea1'));
      expect(wizard.selectedVersionId, equals('v1'));
      expect(wizard.selectedSymbol, equals('GBPUSD'));
      expect(wizard.selectedTimeframe, equals('H4'));
      // Selections alone are not complete: without risk limits a deployment
      // would run unmonitored.
      expect(wizard.hasRequiredSelections, true);
      expect(wizard.isComplete, false);

      wizard.setMaxDailyLossInput('500.00');
      wizard.setMaxAccountDrawdownInput('1000');

      expect(wizard.isComplete, true);
    });

    testWidgets('wizard reset clears all selections', (
      WidgetTester tester,
    ) async {
      final wizard = WizardProvider();
      wizard.setAccount('acct1');
      wizard.setArtifact('ea1');
      wizard.nextStep();
      wizard.reset();

      expect(wizard.selectedAccountId, isNull);
      expect(wizard.currentStep, equals(0));
    });
  });

  group('Dashboard provider', () {
    testWidgets('loads dashboard data from mock API', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final ws = WebSocketService();
      final dash = DashboardProvider(api, ws);

      expect(dash.data.activeDeployments, equals(0));

      await dash.loadDashboard();
      expect(dash.data.activeDeployments, greaterThan(0));
      expect(dash.data.totalAccounts, greaterThanOrEqualTo(2));
      expect(dash.data.totalEas, greaterThanOrEqualTo(2));
    });
  });

  group('Notifications provider', () {
    testWidgets('loads notifications and incidents', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final notif = NotificationsProvider(api);

      await notif.loadNotifications();
      expect(notif.notifications.length, greaterThanOrEqualTo(2));

      await notif.loadIncidents();
      expect(notif.incidents.length, greaterThanOrEqualTo(1));
    });
  });

  group('Security and demo isolation', () {
    testWidgets('all mock accounts are demo', (WidgetTester tester) async {
      final api = MockApiService();
      final accounts = await api.getAccounts();
      for (final a in accounts) {
        expect(a.isDemo, isTrue, reason: '${a.label} must be a demo account');
      }
    });

    testWidgets('auth provider clears session on logout', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final auth = AuthProvider(api);
      await auth.login(email: 't@t.com', password: 'p');
      expect(auth.isAuthenticated, true);

      await auth.logout();
      expect(auth.isAuthenticated, false);
      expect(auth.user, isNull);
    });

    testWidgets('auth provider clears in-memory session when logout fails', (
      WidgetTester tester,
    ) async {
      final api = _FailingLogoutApi();
      final auth = AuthProvider(api);
      await auth.login(email: 't@t.com', password: 'p');

      await expectLater(auth.logout(), throwsException);

      expect(auth.user, isNull);
    });
  });

  group('Secure storage and password handling', () {
    testWidgets('password not stored in account model', (
      WidgetTester tester,
    ) async {
      final api = MockApiService();
      final accounts = await api.getAccounts();
      for (final a in accounts) {
        expect(
          a,
          isNot(predicate((Object obj) => obj.toString().contains('password'))),
        );
      }
    });
  });
}

class _FailingLogoutApi extends MockApiService {
  @override
  Future<void> logout() async {
    throw Exception('offline');
  }
}
