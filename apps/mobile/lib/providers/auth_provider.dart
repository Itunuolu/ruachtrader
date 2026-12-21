import 'package:flutter/foundation.dart';
import '../models/user.dart';
import '../services/api_service.dart';

class AuthProvider extends ChangeNotifier {
  final ApiService _api;
  User? _user;
  bool _loading = false;
  String? _error;

  AuthProvider(this._api);

  User? get user => _user;
  bool get isAuthenticated => _api.isAuthenticated;
  bool get loading => _loading;
  String? get error => _error;
  bool get emailVerified => _user?.emailVerified ?? false;
  bool get deviceRegistered => _user?.deviceRegistered ?? false;

  Future<bool> bootstrapDeviceWorkspace() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _user = await _api.bootstrapDeviceWorkspace();
      _loading = false;
      notifyListeners();
      return true;
    } catch (error) {
      _error = _displayError(error);
      _loading = false;
      notifyListeners();
      return false;
    }
  }

  Future<void> checkSession() async {
    if (_api.isAuthenticated) {
      try {
        _user = await _api.getProfile();
      } catch (_) {
        _user = null;
      }
    }
    notifyListeners();
  }

  Future<bool> register({
    required String email,
    required String password,
    required String displayName,
  }) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _user = await _api.register(
        email: email,
        password: password,
        displayName: displayName,
      );
      _loading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = _displayError(e);
      _loading = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> login({required String email, required String password}) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _user = await _api.login(email: email, password: password);
      _loading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = _displayError(e);
      _loading = false;
      notifyListeners();
      return false;
    }
  }

  Future<void> logout() async {
    try {
      await _api.logout();
    } finally {
      // Keep the UI and in-memory auth state consistent with the local token
      // store even if the revocation request fails due to network downtime.
      _user = null;
      notifyListeners();
    }
  }

  Future<bool> verifyEmail(String code) async {
    try {
      await _api.verifyEmail(code);
      _user = _user?.copyWith(emailVerified: true);
      notifyListeners();
      return true;
    } catch (e) {
      _error = _displayError(e);
      notifyListeners();
      return false;
    }
  }

  Future<bool> resendVerificationEmail() async {
    try {
      await _api.resendVerificationEmail();
      return true;
    } catch (e) {
      _error = _displayError(e);
      notifyListeners();
      return false;
    }
  }

  Future<bool> registerDevice(String deviceId, String deviceName) async {
    try {
      await _api.registerDevice(deviceId, deviceName);
      _user = _user?.copyWith(deviceRegistered: true, deviceId: deviceId);
      notifyListeners();
      return true;
    } catch (e) {
      _error = _displayError(e);
      notifyListeners();
      return false;
    }
  }

  Future<bool> updateSecuritySettings({bool? biometricEnabled}) async {
    try {
      await _api.updateSecuritySettings(biometricEnabled: biometricEnabled);
      _user = _user?.copyWith(biometricEnabled: biometricEnabled);
      notifyListeners();
      return true;
    } catch (e) {
      _error = _displayError(e);
      notifyListeners();
      return false;
    }
  }

  Future<bool> updateProfile({String? displayName}) async {
    try {
      _user = await _api.updateProfile(displayName: displayName);
      notifyListeners();
      return true;
    } catch (e) {
      _error = _displayError(e);
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  String _displayError(Object error) {
    final message = error.toString().replaceFirst(
      RegExp(r'^Exception:\s*'),
      '',
    );
    if (message == 'Invalid credentials') {
      return 'Email or password is incorrect. New testers must create an account first.';
    }
    if (message == 'Email already registered') {
      return 'An account may already exist. Try logging in with the same email.';
    }
    return message;
  }
}
