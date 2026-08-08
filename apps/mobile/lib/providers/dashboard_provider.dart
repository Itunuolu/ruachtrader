import 'package:flutter/foundation.dart';
import '../models/dashboard_data.dart';
import '../services/api_service.dart';
import '../services/websocket_service.dart';

class DashboardProvider extends ChangeNotifier {
  final ApiService _api;
  final WebSocketService _ws;
  DashboardData _data;
  bool _loading = false;
  String? _error;

  DashboardProvider(this._api, this._ws) : _data = DashboardData.initial();

  DashboardData get data => _data;
  bool get loading => _loading;
  String? get error => _error;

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

  void subscribeToUpdates() {
    _ws.events.listen((event) {
      if (event.type == 'account_snapshot' || event.type == 'heartbeat') {
        loadDashboard();
      }
    });
  }
}
