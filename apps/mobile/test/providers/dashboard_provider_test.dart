import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/models/dashboard_data.dart';
import 'package:ruachtrader_mobile/providers/dashboard_provider.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

/// Counts how often the dashboard is read, and can make a read fail.
class _CountingApi extends MockApiService {
  int dashboardReads = 0;
  bool failNextRead = false;

  @override
  Future<DashboardData> getDashboard() async {
    dashboardReads++;
    if (failNextRead) {
      failNextRead = false;
      throw Exception('Network is unreachable');
    }
    return super.getDashboard();
  }
}

/// Lets one refresh interval pass.
Future<void> _oneInterval(WidgetTester tester) async {
  await tester.pump(const Duration(seconds: 30));
  await tester.pump();
}

void main() {
  group('Dashboard auto-refresh', () {
    testWidgets(
      're-reads the dashboard from the server while it is on screen',
      (WidgetTester tester) async {
        final api = _CountingApi();
        final provider = DashboardProvider(api);

        provider.startAutoRefresh();
        expect(provider.isAutoRefreshing, isTrue);
        expect(api.dashboardReads, 0);

        await _oneInterval(tester);
        expect(api.dashboardReads, 1);
        await _oneInterval(tester);
        expect(api.dashboardReads, 2);
        expect(provider.data.activeDeployments, greaterThan(0));

        provider.dispose();
      },
    );

    testWidgets('stops when asked, and does not start a second loop', (
      WidgetTester tester,
    ) async {
      final api = _CountingApi();
      final provider = DashboardProvider(api);

      provider
        ..startAutoRefresh()
        ..startAutoRefresh();
      await _oneInterval(tester);
      expect(api.dashboardReads, 1);

      provider.stopAutoRefresh();
      expect(provider.isAutoRefreshing, isFalse);
      await _oneInterval(tester);
      await _oneInterval(tester);
      expect(api.dashboardReads, 1);

      provider.dispose();
    });

    testWidgets('a failed read is reported and the next one still happens', (
      WidgetTester tester,
    ) async {
      final api = _CountingApi()..failNextRead = true;
      final provider = DashboardProvider(api);

      provider.startAutoRefresh();
      await _oneInterval(tester);
      expect(provider.error, contains('Network is unreachable'));
      expect(provider.loading, isFalse);

      await _oneInterval(tester);
      expect(provider.error, isNull);
      expect(api.dashboardReads, 2);

      provider.dispose();
    });

    testWidgets('a disposed provider reads nothing more', (
      WidgetTester tester,
    ) async {
      final api = _CountingApi();
      final provider = DashboardProvider(api)..startAutoRefresh();
      await _oneInterval(tester);
      expect(api.dashboardReads, 1);

      provider.dispose();
      await _oneInterval(tester);

      expect(api.dashboardReads, 1);
    });
  });
}
