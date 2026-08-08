import 'package:flutter/foundation.dart';
import '../services/api_service.dart';

class DevicesProvider extends ChangeNotifier {
  final ApiService _api;
  List<Map<String, String>> _devices = [];
  bool _loading = false;
  String? _error;

  DevicesProvider(this._api);

  List<Map<String, String>> get devices => _devices;
  bool get loading => _loading;
  String? get error => _error;

  Future<void> loadDevices() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _devices = await _api.getDevices();
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    notifyListeners();
  }

  Future<bool> removeDevice(String deviceId) async {
    try {
      await _api.removeDevice(deviceId);
      _devices.removeWhere((d) => d['id'] == deviceId);
      notifyListeners();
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
