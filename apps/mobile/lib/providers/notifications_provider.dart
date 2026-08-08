import 'package:flutter/foundation.dart';
import '../models/notification_item.dart';
import '../models/risk_policy.dart';
import '../services/api_service.dart';

class NotificationsProvider extends ChangeNotifier {
  final ApiService _api;
  List<NotificationItem> _notifications = [];
  List<RiskIncident> _incidents = [];
  List<RiskPolicy> _riskPolicies = [];
  int _unreadCount = 0;
  bool _loading = false;
  String? _error;

  NotificationsProvider(this._api);

  List<NotificationItem> get notifications => _notifications;
  List<RiskIncident> get incidents => _incidents;
  List<RiskPolicy> get riskPolicies => _riskPolicies;
  int get unreadCount => _unreadCount;
  bool get loading => _loading;
  String? get error => _error;

  Future<void> loadNotifications() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _notifications = await _api.getNotifications();
      _unreadCount = _notifications.where((n) => !n.read).length;
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    notifyListeners();
  }

  Future<void> loadIncidents({String? deploymentId}) async {
    try {
      _incidents = await _api.getRiskIncidents(deploymentId: deploymentId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> loadRiskPolicies({String? deploymentId}) async {
    try {
      _riskPolicies = await _api.getRiskPolicies(deploymentId: deploymentId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> markRead(String id) async {
    await _api.markNotificationRead(id);
    await loadNotifications();
  }

  Future<bool> updateRiskPolicy(
    String deploymentId, {
    String? maxDrawdown,
    String? maxDailyLoss,
    bool? stopOnDrawdown,
    bool? stopOnDailyLoss,
  }) async {
    try {
      await _api.updateRiskPolicy(
        deploymentId,
        maxDrawdown: maxDrawdown,
        maxDailyLoss: maxDailyLoss,
        stopOnDrawdown: stopOnDrawdown,
        stopOnDailyLoss: stopOnDailyLoss,
      );
      await loadRiskPolicies(deploymentId: deploymentId);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
