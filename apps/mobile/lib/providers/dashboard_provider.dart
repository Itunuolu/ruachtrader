import 'dart:async';

import 'package:flutter/foundation.dart';
import '../models/dashboard_data.dart';
import '../services/api_service.dart';

class DashboardProvider extends ChangeNotifier {
  final ApiService _api;
  DashboardData _data;
  bool _loading = false;
  String? _error;
  Timer? _refreshTimer;

  /// How often the dashboard is re-read from the server while it is on
  /// screen. The API offers no push channel, so this is how the screen keeps
  /// current.
  final Duration refreshInterval;

  DashboardProvider(
    this._api, {
    this.refreshInterval = const Duration(seconds: 30),
  }) : _data = DashboardData.initial();

  DashboardData get data => _data;
  bool get loading => _loading;
  String? get error => _error;
  bool get isAutoRefreshing => _refreshTimer != null;

  Future<void> loadDashboard() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _data = await _api.getDashboard();
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    notifyListeners();
  }

  /// Re-reads the dashboard periodically until [stopAutoRefresh].
  void startAutoRefresh() {
    if (_refreshTimer != null) return;
    _refreshTimer = Timer.periodic(refreshInterval, (_) => loadDashboard());
  }

  void stopAutoRefresh() {
    _refreshTimer?.cancel();
    _refreshTimer = null;
  }

  @override
  void dispose() {
    stopAutoRefresh();
    super.dispose();
  }
}
