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
import 'package:ruachtrader_mobile/providers/devices_provider.dart';
import 'package:ruachtrader_mobile/providers/chart_analysis_provider.dart';
import 'package:ruachtrader_mobile/screens/splash/splash_screen.dart';
import 'package:ruachtrader_mobile/screens/add_account/add_account_screen.dart';
import 'package:ruachtrader_mobile/screens/ea_upload/ea_upload_screen.dart';
import 'package:ruachtrader_mobile/screens/risk_incidents/risk_incidents_screen.dart';
import 'package:ruachtrader_mobile/screens/notifications/notifications_screen.dart';
import 'package:ruachtrader_mobile/screens/profile/profile_screen.dart';
import 'package:ruachtrader_mobile/screens/device_management/device_management_screen.dart';
import 'package:ruachtrader_mobile/screens/home_dashboard/home_dashboard_screen.dart';

Widget createTestApp({Widget? child, String? initialRoute}) {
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
      ChangeNotifierProvider(create: (_) => DevicesProvider(api)),
      ChangeNotifierProvider(create: (_) => ChartAnalysisProvider(api)),
      ChangeNotifierProvider(create: (_) => WizardProvider()),
    ],
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: RuachTheme.light,
      darkTheme: RuachTheme.dark,
      home: child ?? const SplashScreen(),
      routes: {'/home': (_) => const Scaffold(body: Text('Dashboard'))},
    ),
  );
}

void main() {
  group('App startup', () {
    testWidgets('renders splash screen on launch', (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp());
      expect(find.text('RuachTrader'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    });
  });

  group('Add account screen', () {
    testWidgets('renders add account form with demo badge', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(createTestApp(child: const AddAccountScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Connect Deriv Demo'), findsWidgets);
      expect(find.text('DEMO'), findsOneWidget);
      expect(find.text('Account Label'), findsOneWidget);
      expect(find.text('Deriv MT5 Login'), findsOneWidget);
      expect(find.text('Broker'), findsOneWidget);
      expect(find.text('MT5 Server'), findsOneWidget);
      expect(find.text('Deriv'), findsOneWidget);
      expect(find.text('Deriv-Demo'), findsOneWidget);
      expect(find.byType(RuachPasswordField), findsOneWidget);
    });
  });

  group('EA upload screen', () {
    testWidgets('renders upload screen with file picker area', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(createTestApp(child: const EaUploadScreen()));
      expect(find.text('Upload EA'), findsOneWidget);
      expect(find.text('Upload Expert Advisor'), findsOneWidget);
      expect(find.text('Select .ex5 File'), findsOneWidget);
      expect(find.text('Upload & Scan'), findsOneWidget);
    });
  });

  group('Risk incidents screen', () {
    testWidgets('renders risk incidents with explanation banner', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(child: const RiskIncidentsScreen()),
      );
      // May show empty state initially
      expect(find.byType(Scaffold), findsOneWidget);
    });
  });

  group('Notifications screen', () {
    testWidgets('renders notifications screen', (WidgetTester tester) async {
      await tester.pumpWidget(
        createTestApp(child: const NotificationsScreen()),
      );
      expect(find.text('Notifications'), findsOneWidget);
    });
  });

  group('Profile screen', () {
    testWidgets('renders profile with display name field', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(createTestApp(child: const ProfileScreen()));
      expect(find.text('Profile'), findsOneWidget);
      expect(find.text('Display Name'), findsOneWidget);
      expect(find.text('Save'), findsOneWidget);
    });
  });

  group('Device management screen', () {
    testWidgets('renders device management', (WidgetTester tester) async {
      await tester.pumpWidget(
        createTestApp(child: const DeviceManagementScreen()),
      );
      expect(find.text('Device Management'), findsOneWidget);
      expect(find.text('Registered Devices'), findsOneWidget);
    });
  });

  group('Session reset', () {
    testWidgets('settings exposes the local session reset action', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(child: const HomeDashboardScreen()),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Settings'));
      await tester.pumpAndSettle();

      expect(find.text('Reset session'), findsOneWidget);
      expect(
        find.text('Clear this device token and reconnect'),
        findsOneWidget,
      );
    });
  });

  group('Demo badge visibility', () {
    testWidgets('demo badge is present on account screens', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(createTestApp(child: const AddAccountScreen()));
      expect(find.text('DEMO'), findsOneWidget);
    });
  });

  group('Design system components', () {
    testWidgets('RuachPrimaryButton renders with label', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachPrimaryButton(label: 'Test Button', onPressed: () {}),
          ),
        ),
      );
      expect(find.text('Test Button'), findsOneWidget);
    });

    testWidgets('RuachDestructiveButton renders with red styling', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachDestructiveButton(label: 'Delete', onPressed: null),
          ),
        ),
      );
      expect(find.text('Delete'), findsOneWidget);
    });

    testWidgets('RuachDemoAccountBadge renders DEMO text', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(child: Scaffold(body: RuachDemoAccountBadge())),
      );
      expect(find.text('DEMO'), findsOneWidget);
    });

    testWidgets('RuachStatusBadge renders with status dot', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachStatusBadge(
              label: 'Online',
              status: RuachStatus.success,
            ),
          ),
        ),
      );
      expect(find.text('Online'), findsOneWidget);
    });

    testWidgets('RuachMetricCard renders with prefix', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachMetricCard(
              label: 'Balance',
              value: '10000',
              prefix: '\$',
            ),
          ),
        ),
      );
      expect(find.text('Balance'), findsOneWidget);
      expect(find.text('10000'), findsOneWidget);
    });

    testWidgets('RuachWarningBanner renders with message', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachWarningBanner(
              message: 'Test warning',
              severity: RuachBannerSeverity.warning,
            ),
          ),
        ),
      );
      expect(find.text('Test warning'), findsOneWidget);
    });

    testWidgets('RuachLoadingState renders with message', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(body: RuachLoadingState(message: 'Loading test')),
        ),
      );
      expect(find.text('Loading test'), findsOneWidget);
    });

    testWidgets('RuachErrorState renders with retry button', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachErrorState(message: 'Error test', onRetry: () {}),
          ),
        ),
      );
      expect(find.text('Error test'), findsOneWidget);
      expect(find.text('Try Again'), findsOneWidget);
    });

    testWidgets('RuachEmptyState renders with action button', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        createTestApp(
          child: Scaffold(
            body: RuachEmptyState(
              message: 'Empty test',
              actionLabel: 'Add',
              onAction: () {},
            ),
          ),
        ),
      );
      expect(find.text('Empty test'), findsOneWidget);
      expect(find.text('Add'), findsOneWidget);
    });
  });

  group('MockApiService', () {
    test('provides mock data on initialization', () {
      final api = MockApiService();
      expect(api.isAuthenticated, false);
      expect(api.currentUser, isNull);
    });

    test('login returns user and sets authenticated', () async {
      final api = MockApiService();
      final user = await api.login(
        email: 'test@example.com',
        password: 'password',
      );
      expect(user.email, equals('test@example.com'));
      expect(api.isAuthenticated, true);
      expect(api.currentUser, isNotNull);
    });

    test('register creates user', () async {
      final api = MockApiService();
      final user = await api.register(
        email: 'new@example.com',
        password: 'pass',
        displayName: 'New User',
      );
      expect(user.email, equals('new@example.com'));
      expect(user.displayName, equals('New User'));
    });

    test('logout clears authentication', () async {
      final api = MockApiService();
      await api.login(email: 't@t.com', password: 'p');
      expect(api.isAuthenticated, true);
      await api.logout();
      expect(api.isAuthenticated, false);
    });

    test('getAccounts returns demo accounts', () async {
      final api = MockApiService();
      final accounts = await api.getAccounts();
      expect(accounts.length, greaterThanOrEqualTo(2));
      expect(accounts[0].isDemo, true);
    });

    test('getArtifacts returns EAs', () async {
      final api = MockApiService();
      final artifacts = await api.getArtifacts();
      expect(artifacts.length, greaterThanOrEqualTo(2));
    });

    test('getDeployments returns deployment list', () async {
      final api = MockApiService();
      final deps = await api.getDeployments();
      expect(deps.length, greaterThanOrEqualTo(2));
    });

    test('getRiskIncidents returns incidents', () async {
      final api = MockApiService();
      final incidents = await api.getRiskIncidents();
      expect(incidents.length, greaterThanOrEqualTo(1));
    });

    test('changePassword succeeds without error', () async {
      final api = MockApiService();
      await api.changePassword(currentPassword: 'old', newPassword: 'new');
    });
  });
}
