import 'package:flutter/foundation.dart';
import '../models/trading_account.dart';
import '../services/api_service.dart';

class AccountsProvider extends ChangeNotifier {
  final ApiService _api;
  List<TradingAccount> _accounts = [];
  TradingAccount? _selected;
  bool _loading = false;
  String? _error;
  List<Map<String, dynamic>> _brokers = [];
  List<Map<String, dynamic>> _servers = [];

  AccountsProvider(this._api);

  List<TradingAccount> get accounts => _accounts;
  TradingAccount? get selected => _selected;
  bool get loading => _loading;
  String? get error => _error;
  List<Map<String, dynamic>> get brokers => _brokers;
  List<Map<String, dynamic>> get servers => _servers;

  Future<void> loadAccounts() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _accounts = await _api.getAccounts();
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    notifyListeners();
  }

  Future<void> selectAccount(String id) async {
    try {
      _selected = await _api.getAccount(id);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> loadBrokers() async {
    _error = null;
    try {
      _brokers = await _api.getBrokers();
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<void> loadBrokerServers(String brokerId) async {
    _error = null;
    try {
      _servers = await _api.getBrokerServers(brokerId);
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<bool> addAccount({
    required String label,
    required String mt5AccountNumber,
    required String broker,
    required String server,
    required String password,
  }) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final acct = await _api.addAccount(
        label: label,
        mt5AccountNumber: mt5AccountNumber,
        broker: broker,
        server: server,
        password: password,
      );
      _accounts.add(acct);
      _loading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _loading = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> removeAccount(String id) async {
    try {
      await _api.removeAccount(id);
      _accounts.removeWhere((a) => a.id == id);
      if (_selected?.id == id) _selected = null;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<bool> requestDemoVerification({
    required String accountId,
    required String deploymentId,
  }) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      await _api.requestDemoVerification(
        accountId: accountId,
        deploymentId: deploymentId,
      );
      _accounts = await _api.getAccounts();
      _selected = await _api.getAccount(accountId);
      _loading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _loading = false;
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
