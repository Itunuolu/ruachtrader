import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'design_system.dart';
import 'services/api_service.dart';
import 'services/api_client.dart';
import 'services/real_api_service.dart';
import 'services/secure_storage_service.dart';
import 'services/websocket_service.dart';
import 'services/notification_service.dart';
import 'providers/auth_provider.dart';
import 'providers/accounts_provider.dart';
import 'providers/artifacts_provider.dart';
import 'providers/deployments_provider.dart';
import 'providers/dashboard_provider.dart';
import 'providers/notifications_provider.dart';
import 'providers/wizard_provider.dart';
import 'providers/devices_provider.dart';
import 'providers/chart_analysis_provider.dart';
import 'router.dart';

String _defaultBaseUrl() {
  // Allow override via --dart-define=API_BASE_URL=http://...
  const define = String.fromEnvironment('API_BASE_URL');
  if (define.isNotEmpty) return define;
  // Debug devices and emulators reach the local API through `adb reverse`.
  return 'http://127.0.0.1:3001';
}

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final storage = SecureStorageService();
  final api = RealApiService(
    client: ApiClient(baseUrl: _defaultBaseUrl()),
    storage: storage,
  );
  await api.restoreTokens();
  final ws = WebSocketService();
  final notificationService = NotificationService();

  runApp(
    MultiProvider(
      providers: [
        Provider<ApiService>.value(value: api),
        Provider<WebSocketService>.value(value: ws),
        Provider<NotificationService>.value(value: notificationService),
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
      child: const RuachTraderApp(),
    ),
  );

  ws.connect();
  notificationService.init();
}

class RuachTraderApp extends StatelessWidget {
  const RuachTraderApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'RuachTrader',
      theme: RuachTheme.light,
      darkTheme: RuachTheme.dark,
      themeMode: ThemeMode.system,
      initialRoute: '/',
      onGenerateRoute: generateRoute,
    );
  }
}
