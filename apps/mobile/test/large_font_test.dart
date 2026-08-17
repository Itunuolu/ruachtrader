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
import 'package:ruachtrader_mobile/providers/devices_provider.dart';
import 'package:ruachtrader_mobile/providers/chart_analysis_provider.dart';
import 'package:ruachtrader_mobile/providers/wizard_provider.dart';
import 'package:ruachtrader_mobile/screens/account_details/account_details_screen.dart';
import 'package:ruachtrader_mobile/screens/active_deployment/active_deployment_screen.dart';
import 'package:ruachtrader_mobile/screens/deployment_wizard/deployment_wizard_screen.dart';
import 'package:ruachtrader_mobile/screens/ea_details/ea_details_screen.dart';
import 'package:ruachtrader_mobile/screens/ea_library/ea_library_screen.dart';
import 'package:ruachtrader_mobile/screens/emergency_close/emergency_close_screen.dart';
import 'package:ruachtrader_mobile/screens/home_dashboard/home_dashboard_screen.dart';
import 'package:ruachtrader_mobile/screens/profile/profile_screen.dart';
import 'package:ruachtrader_mobile/screens/scan_status/scan_status_screen.dart';
import 'package:ruachtrader_mobile/screens/security_settings/security_settings_screen.dart';
import 'package:ruachtrader_mobile/screens/stop_confirmation/stop_confirmation_screen.dart';

/// Renders every screen a visual QA pass flagged, at the accessibility font
/// sizes it flagged them at, and fails on any layout error.
///
/// Two classes of defect are caught here that a normal-size test does not see.
/// A `RenderFlex` that overflows logs an exception, so an unconstrained `Text`
/// beside a `Spacer` shows up as soon as the text is wide enough — which a
/// doubled font guarantees. And a container whose height was never bounded
/// asserts during layout: the dashboard's three stat cards used
/// `CrossAxisAlignment.stretch` on a `Row` inside a `ListView`, which resolves
/// the stretch to `h=Infinity`, and that fired 6011 exceptions in a single frame
/// the first time this file ran against it.
///
/// The device the QA pass ran on was 360x800dp, so that is the surface used
/// here; a phone that size at the top accessibility font setting is the tightest
/// realistic case.
const _phone = Size(360, 800);

/// The providers a screen reads, held outside the widget tree so a test can load
/// them before asserting on layout.
///
/// This matters more than it looks. `ScanStatusScreen` never fetches anything
/// itself — it reads whatever the EA library already put in
/// `ArtifactsProvider`. Pumped against empty providers it renders 'Artifact not
/// found', and a test that only checks for overflow would pass while measuring
/// an error state. Every screen here is loaded first so the assertions land on
/// the populated layout.
class _Deps {
  _Deps() {
    api = MockApiService();
    ws = WebSocketService();
    notif = NotificationService();
    auth = AuthProvider(api);
    accounts = AccountsProvider(api);
    artifacts = ArtifactsProvider(api);
    deployments = DeploymentsProvider(api);
    dashboard = DashboardProvider(api, ws);
    notifications = NotificationsProvider(api);
    devices = DevicesProvider(api);
    chart = ChartAnalysisProvider(api);
    wizard = WizardProvider();
  }

  late final MockApiService api;
  late final WebSocketService ws;
  late final NotificationService notif;
  late final AuthProvider auth;
  late final AccountsProvider accounts;
  late final ArtifactsProvider artifacts;
  late final DeploymentsProvider deployments;
  late final DashboardProvider dashboard;
  late final NotificationsProvider notifications;
  late final DevicesProvider devices;
  late final ChartAnalysisProvider chart;
  late final WizardProvider wizard;

  Future<void> loadEverything() async {
    await Future.wait([
      accounts.loadAccounts(),
      artifacts.loadArtifacts(),
      deployments.loadDeployments(),
      dashboard.loadDashboard(),
    ]);
  }
}

Widget _host(Widget screen, {required _Deps deps, required double textScale}) {
  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: deps.api),
      Provider<WebSocketService>.value(value: deps.ws),
      Provider<NotificationService>.value(value: deps.notif),
      ChangeNotifierProvider.value(value: deps.auth),
      ChangeNotifierProvider.value(value: deps.accounts),
      ChangeNotifierProvider.value(value: deps.artifacts),
      ChangeNotifierProvider.value(value: deps.deployments),
      ChangeNotifierProvider.value(value: deps.dashboard),
      ChangeNotifierProvider.value(value: deps.notifications),
      ChangeNotifierProvider.value(value: deps.devices),
      ChangeNotifierProvider.value(value: deps.chart),
      ChangeNotifierProvider.value(value: deps.wizard),
    ],
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: RuachTheme.light,
      darkTheme: RuachTheme.dark,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(textScaler: TextScaler.linear(textScale)),
        child: child!,
      ),
      home: screen,
      // Screens push onto these; a route table keeps a stray tap from
      // exploding rather than exercising layout.
      onGenerateRoute: (settings) => MaterialPageRoute(
        builder: (_) => const Scaffold(body: SizedBox.shrink()),
        settings: settings,
      ),
    ),
  );
}

/// Pumps [screen] on a 360x800 phone at [textScale] with loaded providers.
Future<void> _pumpLoaded(
  WidgetTester tester,
  Widget screen, {
  required double textScale,
}) async {
  await tester.binding.setSurfaceSize(_phone);
  addTearDown(() => tester.binding.setSurfaceSize(null));

  final deps = _Deps();
  await deps.loadEverything();
  await tester.pumpWidget(_host(screen, deps: deps, textScale: textScale));
  // Screens kick their own selectX() off a post-frame callback; settle so the
  // populated layout is what gets measured.
  await tester.pumpAndSettle();
}

/// Every screen that has to survive a doubled font, keyed by name for failures.
final _screens = <String, Widget Function()>{
  'home dashboard': () => const HomeDashboardScreen(),
  'EA library': () => const EaLibraryScreen(),
  'EA details': () => const EaDetailsScreen(artifactId: 'ea1'),
  'scan status': () => const ScanStatusScreen(artifactId: 'ea1'),
  'account details': () => const AccountDetailsScreen(accountId: 'acct1'),
  'active deployment': () => const ActiveDeploymentScreen(deploymentId: 'dep1'),
  'deployment wizard': () => const DeploymentWizardScreen(artifactId: 'ea1'),
  'profile': () => const ProfileScreen(),
  'security settings': () => const SecuritySettingsScreen(),
  'stop confirmation': () => const StopConfirmationScreen(deploymentId: 'dep1'),
  'emergency close': () => const EmergencyCloseScreen(deploymentId: 'dep1'),
};

void main() {
  // 1.0 establishes the screens render at all, so a failure at 2.0 is
  // unambiguously a font-scaling defect and not a broken fixture.
  for (final scale in <double>[1.0, 2.0]) {
    group('layout at ${scale}x font on a 360x800 phone', () {
      _screens.forEach((name, build) {
        testWidgets('$name lays out without overflow', (tester) async {
          await _pumpLoaded(tester, build(), textScale: scale);

          expect(
            tester.takeException(),
            isNull,
            reason:
                '$name threw during layout at ${scale}x font. A RenderFlex '
                'overflow means a Text needs a flex factor or a maxLines; an '
                'infinite-constraint assert means a stretch or a Spacer has no '
                'bounded extent to resolve against.',
          );
        });
      });
    });
  }

  group('scrollability at 2x font', () {
    // A screen can be overflow-free and still trap content off-screen: a
    // bottom-pinned CTA with no scroll view above it renders fine and simply
    // hides the middle of the page. These five had no scroll view at all.
    const mustScroll = <String>[
      'scan status',
      'profile',
      'security settings',
      'stop confirmation',
      'emergency close',
    ];

    for (final name in mustScroll) {
      testWidgets('$name can be scrolled to reach its content', (tester) async {
        await _pumpLoaded(tester, _screens[name]!(), textScale: 2.0);

        expect(
          find.byType(Scrollable),
          findsWidgets,
          reason:
              '$name has no scrollable, so anything past the fold at a large '
              'font is unreachable.',
        );
        expect(tester.takeException(), isNull);
      });
    }
  });

  group('detail rows', () {
    testWidgets('stack label above value once type outgrows a shared line', (
      tester,
    ) async {
      await _pumpLoaded(
        tester,
        const ScanStatusScreen(artifactId: 'ea1'),
        textScale: 2.0,
      );

      // The stacked form is a Column, so the value is no longer end-aligned
      // against its label. Assert on that rather than on pixel positions.
      final value = tester.widget<Text>(
        find
            .descendant(
              of: find.byType(RuachDetailRow).first,
              matching: find.byType(Text),
            )
            .last,
      );
      expect(value.textAlign, isNot(TextAlign.end));
    });

    testWidgets('keep label and value on one line at the default font', (
      tester,
    ) async {
      await _pumpLoaded(
        tester,
        const ScanStatusScreen(artifactId: 'ea1'),
        textScale: 1.0,
      );

      final value = tester.widget<Text>(
        find
            .descendant(
              of: find.byType(RuachDetailRow).first,
              matching: find.byType(Text),
            )
            .last,
      );
      expect(value.textAlign, TextAlign.end);
    });
  });
}
