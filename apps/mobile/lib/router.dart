import 'package:flutter/material.dart';
import 'screens/splash/splash_screen.dart';
import 'screens/security_settings/security_settings_screen.dart';
import 'screens/home_dashboard/home_dashboard_screen.dart';
import 'screens/add_account/add_account_screen.dart';
import 'screens/account_details/account_details_screen.dart';
import 'screens/ea_library/ea_library_screen.dart';
import 'screens/ea_upload/ea_upload_screen.dart';
import 'screens/upload_progress/upload_progress_screen.dart';
import 'screens/scan_status/scan_status_screen.dart';
import 'screens/ea_details/ea_details_screen.dart';
import 'screens/deployment_wizard/deployment_wizard_screen.dart';
import 'screens/deployment_progress/deployment_progress_screen.dart';
import 'screens/active_deployment/active_deployment_screen.dart';
import 'screens/account_metrics/account_metrics_screen.dart';
import 'screens/open_positions/open_positions_screen.dart';
import 'screens/orders/orders_screen.dart';
import 'screens/trade_history/trade_history_screen.dart';
import 'screens/risk_incidents/risk_incidents_screen.dart';
import 'screens/notifications/notifications_screen.dart';
import 'screens/deployment_logs/deployment_logs_screen.dart';
import 'screens/stop_confirmation/stop_confirmation_screen.dart';
import 'screens/emergency_close/emergency_close_screen.dart';
import 'screens/profile/profile_screen.dart';
import 'screens/device_management/device_management_screen.dart';
import 'screens/chart_scanner/chart_scanner_screen.dart';

Route<dynamic>? generateRoute(RouteSettings settings) {
  final uri = Uri.parse(settings.name ?? '/');
  final path = uri.pathSegments;
  final args = settings.arguments;

  switch (path.length) {
    case 0:
    case 1 when path[0] == '':
      return MaterialPageRoute(builder: (_) => const SplashScreen());
    case 1 when path[0] == 'security-settings':
      return MaterialPageRoute(builder: (_) => const SecuritySettingsScreen());
    case 1 when path[0] == 'home':
      return MaterialPageRoute(builder: (_) => const HomeDashboardScreen());
    case 1 when path[0] == 'add-account':
      return MaterialPageRoute(builder: (_) => const AddAccountScreen());
    case 1 when path[0] == 'ea-library':
      return MaterialPageRoute(builder: (_) => const EaLibraryScreen());
    case 1 when path[0] == 'ea-upload':
      return MaterialPageRoute(builder: (_) => const EaUploadScreen());
    case 1 when path[0] == 'risk-incidents':
      return MaterialPageRoute(builder: (_) => const RiskIncidentsScreen());
    case 1 when path[0] == 'notifications':
      return MaterialPageRoute(builder: (_) => const NotificationsScreen());
    case 1 when path[0] == 'profile':
      return MaterialPageRoute(builder: (_) => const ProfileScreen());
    case 1 when path[0] == 'devices':
      return MaterialPageRoute(builder: (_) => const DeviceManagementScreen());
    case 1 when path[0] == 'chart-scanner':
      return MaterialPageRoute(builder: (_) => const ChartScannerScreen());
    case 2 when path[0] == 'account':
      return MaterialPageRoute(
        builder: (_) => AccountDetailsScreen(accountId: path[1]),
      );
    case 2 when path[0] == 'upload-progress':
      return MaterialPageRoute(
        builder: (_) => UploadProgressScreen(artifactId: path[1]),
      );
    case 2 when path[0] == 'scan-status':
      return MaterialPageRoute(
        builder: (_) => ScanStatusScreen(artifactId: path[1]),
      );
    case 2 when path[0] == 'ea':
      return MaterialPageRoute(
        builder: (_) => EaDetailsScreen(artifactId: path[1]),
      );
    case 2 when path[0] == 'deployment-progress':
      return MaterialPageRoute(
        builder: (_) => DeploymentProgressScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'deployment':
      return MaterialPageRoute(
        builder: (_) => ActiveDeploymentScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'account-metrics':
      return MaterialPageRoute(
        builder: (_) => AccountMetricsScreen(accountId: path[1]),
      );
    case 2 when path[0] == 'positions':
      return MaterialPageRoute(
        builder: (_) => OpenPositionsScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'orders':
      return MaterialPageRoute(
        builder: (_) => OrdersScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'trade-history':
      return MaterialPageRoute(
        builder: (_) => TradeHistoryScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'deployment-logs':
      return MaterialPageRoute(
        builder: (_) => DeploymentLogsScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'stop-confirmation':
      return MaterialPageRoute(
        builder: (_) => StopConfirmationScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'emergency-close':
      return MaterialPageRoute(
        builder: (_) => EmergencyCloseScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'risk-incidents':
      return MaterialPageRoute(
        builder: (_) => RiskIncidentsScreen(deploymentId: path[1]),
      );
    case 2 when path[0] == 'deployment-wizard':
      final artifactId = (args is Map) ? args['artifactId'] as String? : null;
      return MaterialPageRoute(
        builder: (_) => DeploymentWizardScreen(artifactId: artifactId),
      );
    default:
      return MaterialPageRoute(builder: (_) => const SplashScreen());
  }
}
