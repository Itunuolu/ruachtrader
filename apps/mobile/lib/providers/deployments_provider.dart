import 'package:flutter/foundation.dart';
import '../models/deployment.dart';
import '../models/deployment_log.dart';
import '../services/api_service.dart';

class DeploymentsProvider extends ChangeNotifier {
  final ApiService _api;
  List<Deployment> _deployments = [];
  Deployment? _selected;
  List<Position> _positions = [];
  List<Order> _orders = [];
  List<TradeHistoryItem> _tradeHistory = [];
  List<DeploymentLog> _logs = [];
  bool _loading = false;
  String? _error;

  DeploymentsProvider(this._api);

  List<Deployment> get deployments => _deployments;
  Deployment? get selected => _selected;
  List<Position> get positions => _positions;
  List<Order> get orders => _orders;
  List<TradeHistoryItem> get tradeHistory => _tradeHistory;
  List<DeploymentLog> get logs => _logs;
  bool get loading => _loading;
  String? get error => _error;

  Future<void> loadDeployments() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _deployments = await _api.getDeployments();
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    notifyListeners();
  }

  Future<void> selectDeployment(String id) async {
    try {
      _selected = await _api.getDeployment(id);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<Deployment?> createDeployment({
    required String accountId,
    required String artifactId,
    String? versionId,
    String? setFileName,
    required String symbol,
    required String timeframe,
    String? riskPolicyId,
    double? maxDrawdown,
    double? maxDailyLoss,
  }) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final dep = await _api.createDeployment(
        accountId: accountId,
        artifactId: artifactId,
        versionId: versionId,
        setFileName: setFileName,
        symbol: symbol,
        timeframe: timeframe,
        riskPolicyId: riskPolicyId,
        maxDrawdown: maxDrawdown,
        maxDailyLoss: maxDailyLoss,
      );
      _deployments.add(dep);
      _loading = false;
      notifyListeners();
      return dep;
    } catch (e) {
      _error = e.toString();
      _loading = false;
      notifyListeners();
      return null;
    }
  }

  Future<bool> startDeployment(String id) async {
    try {
      await _api.startDeployment(id);
      await selectDeployment(id);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> stopDeployment(String id) async {
    try {
      await _api.stopDeployment(id);
      await selectDeployment(id);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> restartTerminal(String id) async {
    try {
      await _api.restartTerminal(id);
      await selectDeployment(id);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> disableAutomatedTrading(String id) async {
    try {
      await _api.disableAutomatedTrading(id);
      await selectDeployment(id);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> closePosition(String deploymentId, String positionId) async {
    try {
      await _api.closePosition(deploymentId, positionId);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> closeAllPositions(String deploymentId) async {
    try {
      await _api.closeAllPositions(deploymentId);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> terminateDeployment(String id) async {
    try {
      await _api.terminateDeployment(id);
      await selectDeployment(id);
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<void> loadPositions(String deploymentId) async {
    try {
      _positions = await _api.getPositions(deploymentId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> loadOrders(String deploymentId) async {
    try {
      _orders = await _api.getOrders(deploymentId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> loadTradeHistory(String deploymentId) async {
    try {
      _tradeHistory = await _api.getTradeHistory(deploymentId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> loadLogs(String deploymentId) async {
    try {
      _logs = await _api.getDeploymentLogs(deploymentId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
