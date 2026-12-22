import 'package:decimal/decimal.dart';
import 'package:flutter/foundation.dart';

class WizardProvider extends ChangeNotifier {
  /// Same canonical shape the API enforces (`risk-policy.dto.ts`): no leading
  /// zeros, at most 6 fractional digits, no exponent.
  static final RegExp _riskLimitPattern = RegExp(
    r'^(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$',
  );

  String? _selectedAccountId;
  String? _selectedArtifactId;
  String? _selectedVersionId;
  String? _selectedSetFile;
  String _selectedSymbol = 'EURUSD';
  String _selectedTimeframe = 'H1';

  // Risk limits are money amounts in the demo account's currency, kept as the
  // typed text and sent as canonical decimal strings — never as percentages
  // and never through binary floating point.
  String _maxDailyLossInput = '';
  String _maxAccountDrawdownInput = '';
  int _currentStep = 0;

  String? get selectedAccountId => _selectedAccountId;
  String? get selectedArtifactId => _selectedArtifactId;
  String? get selectedVersionId => _selectedVersionId;
  String? get selectedSetFile => _selectedSetFile;
  String get selectedSymbol => _selectedSymbol;
  String get selectedTimeframe => _selectedTimeframe;
  String get maxDailyLossInput => _maxDailyLossInput;
  String get maxAccountDrawdownInput => _maxAccountDrawdownInput;
  int get currentStep => _currentStep;

  /// Returns an error message for a risk-limit input, or null when the value
  /// is a valid positive decimal amount with at most 6 fractional digits.
  static String? riskLimitError(String rawInput) {
    final input = rawInput.trim();
    if (input.isEmpty) return 'Enter an amount.';
    if (!_riskLimitPattern.hasMatch(input)) {
      return 'Use digits only, with at most 6 decimal places (for example 500.00).';
    }
    final value = Decimal.tryParse(input);
    if (value == null || value <= Decimal.zero) {
      return 'The amount must be greater than zero.';
    }
    return null;
  }

  bool get hasValidRiskLimits =>
      riskLimitError(_maxDailyLossInput) == null &&
      riskLimitError(_maxAccountDrawdownInput) == null;

  /// The account, EA, symbol and timeframe selections — everything the wizard
  /// needs except the risk limits.
  bool get hasRequiredSelections =>
      _selectedAccountId != null &&
      _selectedArtifactId != null &&
      _selectedSymbol.isNotEmpty &&
      _selectedTimeframe.isNotEmpty;

  bool get isComplete => hasRequiredSelections && hasValidRiskLimits;

  /// The canonical decimal string for a limit, or null while the typed value
  /// is invalid. The validated input already matches the API's canonical
  /// decimal shape, so it is sent verbatim.
  String? get maxDailyLossValue => riskLimitError(_maxDailyLossInput) == null
      ? _maxDailyLossInput.trim()
      : null;
  String? get maxAccountDrawdownValue =>
      riskLimitError(_maxAccountDrawdownInput) == null
      ? _maxAccountDrawdownInput.trim()
      : null;

  void setAccount(String id) {
    _selectedAccountId = id;
    notifyListeners();
  }

  void setArtifact(String id, {String? versionId}) {
    _selectedArtifactId = id;
    _selectedVersionId = versionId;
    // A settings-file choice belongs to exactly one EA; choosing another EA
    // must never submit the previous EA's choice.
    _selectedSetFile = null;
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

  void setMaxDailyLossInput(String value) {
    _maxDailyLossInput = value;
    notifyListeners();
  }

  void setMaxAccountDrawdownInput(String value) {
    _maxAccountDrawdownInput = value;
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
    _maxDailyLossInput = '';
    _maxAccountDrawdownInput = '';
    _currentStep = 0;
    notifyListeners();
  }
}
