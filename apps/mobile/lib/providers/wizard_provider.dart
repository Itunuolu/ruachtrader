import 'package:flutter/foundation.dart';

class WizardProvider extends ChangeNotifier {
  String? _selectedAccountId;
  String? _selectedArtifactId;
  String? _selectedVersionId;
  String? _selectedSetFile;
  String _selectedSymbol = 'EURUSD';
  String _selectedTimeframe = 'H1';
  String? _selectedRiskPolicyId;
  double? _maxDrawdown;
  double? _maxDailyLoss;
  int _currentStep = 0;

  String? get selectedAccountId => _selectedAccountId;
  String? get selectedArtifactId => _selectedArtifactId;
  String? get selectedVersionId => _selectedVersionId;
  String? get selectedSetFile => _selectedSetFile;
  String get selectedSymbol => _selectedSymbol;
  String get selectedTimeframe => _selectedTimeframe;
  String? get selectedRiskPolicyId => _selectedRiskPolicyId;
  double? get maxDrawdown => _maxDrawdown;
  double? get maxDailyLoss => _maxDailyLoss;
  int get currentStep => _currentStep;

  bool get isComplete =>
      _selectedAccountId != null &&
      _selectedArtifactId != null &&
      _selectedSymbol.isNotEmpty &&
      _selectedTimeframe.isNotEmpty;

  void setAccount(String id) {
    _selectedAccountId = id;
    notifyListeners();
  }

  void setArtifact(String id, {String? versionId}) {
    _selectedArtifactId = id;
    _selectedVersionId = versionId;
    notifyListeners();
  }

  void setVersion(String? versionId) {
    _selectedVersionId = versionId;
    notifyListeners();
  }

  void setSetFile(String? fileName) {
    _selectedSetFile = fileName;
    notifyListeners();
  }

  void setSymbol(String symbol) {
    _selectedSymbol = symbol;
    notifyListeners();
  }

  void setTimeframe(String tf) {
    _selectedTimeframe = tf;
    notifyListeners();
  }

  void setRiskPolicy(String? id, {double? maxDrawdown, double? maxDailyLoss}) {
    _selectedRiskPolicyId = id;
    if (maxDrawdown != null) _maxDrawdown = maxDrawdown;
    if (maxDailyLoss != null) _maxDailyLoss = maxDailyLoss;
    notifyListeners();
  }

  void nextStep() {
    if (_currentStep < 6) {
      _currentStep++;
      notifyListeners();
    }
  }

  void previousStep() {
    if (_currentStep > 0) {
      _currentStep--;
      notifyListeners();
    }
  }

  void goToStep(int step) {
    _currentStep = step;
    notifyListeners();
  }

  void reset() {
    _selectedAccountId = null;
    _selectedArtifactId = null;
    _selectedVersionId = null;
    _selectedSetFile = null;
    _selectedSymbol = 'EURUSD';
    _selectedTimeframe = 'H1';
    _selectedRiskPolicyId = null;
    _maxDrawdown = null;
    _maxDailyLoss = null;
    _currentStep = 0;
    notifyListeners();
  }
}
