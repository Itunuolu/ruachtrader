import 'package:flutter/foundation.dart';
import '../models/chart_analysis.dart';
import '../services/api_service.dart';

class ChartAnalysisProvider extends ChangeNotifier {
  final ApiService _api;
  List<ChartAnalysis> _analyses = [];
  ChartAnalysis? _selected;
  bool _loading = false;
  String? _error;

  ChartAnalysisProvider(this._api);

  List<ChartAnalysis> get analyses => List.unmodifiable(_analyses);
  ChartAnalysis? get selected => _selected;
  bool get loading => _loading;
  String? get error => _error;

  Future<void> loadAnalyses() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _analyses = await _api.getChartAnalyses();
    } catch (error) {
      _error = error.toString();
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<ChartUploadIntent> createUpload({
    required String fileName,
    required int fileSizeBytes,
    required String mimeType,
  }) async {
    _error = null;
    try {
      return await _api.createChartAnalysisUpload(
        fileName: fileName,
        fileSizeBytes: fileSizeBytes,
        mimeType: mimeType,
      );
    } catch (error) {
      _error = error.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<ChartAnalysis> analyze(String id) async {
    _error = null;
    try {
      final analysis = await _api.analyzeChart(id);
      _selected = analysis;
      final index = _analyses.indexWhere((item) => item.id == analysis.id);
      if (index >= 0) {
        _analyses[index] = analysis;
      } else {
        _analyses.insert(0, analysis);
      }
      notifyListeners();
      return analysis;
    } catch (error) {
      _error = error.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<void> select(String id) async {
    _error = null;
    try {
      _selected = await _api.getChartAnalysis(id);
      notifyListeners();
    } catch (error) {
      _error = error.toString();
      notifyListeners();
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
