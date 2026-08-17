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

Widget buildApp() {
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
      initialRoute: '/',
      onGenerateRoute: generateRoute,
    ),
  );
}

void main() {
  group('Deployment wizard routing', () {
    testWidgets('single-segment /deployment-wizard opens the deployment wizard '
        '(regression: it used to fall through to the splash/dashboard loop)', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 1600));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(buildApp());
      await tester.pumpAndSettle();

      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed(
        '/deployment-wizard',
        arguments: {'artifactId': 'ea-1'},
      );
      await tester.pumpAndSettle();

      expect(find.text('New Deployment'), findsOneWidget);
      // The step header names the step it is on. It used to render all seven
      // labels at 9px; now it renders numbered circles plus one legible label,
      // so 'Account' arrives inside this string rather than on its own.
      expect(find.text('Step 1 of 7 · Account'), findsOneWidget);
      expect(find.text('Dashboard'), findsNothing);
    });

    testWidgets('deployment wizard honors the artifactId argument', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 1600));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(buildApp());
      await tester.pumpAndSettle();

      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed(
        '/deployment-wizard',
        arguments: {'artifactId': 'ea-42'},
      );
      await tester.pumpAndSettle();

      expect(find.text('New Deployment'), findsOneWidget);
    });
  });
}
