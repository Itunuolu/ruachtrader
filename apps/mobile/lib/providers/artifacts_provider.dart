import 'package:flutter/foundation.dart';
import '../models/ea_artifact.dart';
import '../services/api_service.dart';

class ArtifactsProvider extends ChangeNotifier {
  final ApiService _api;
  List<EaArtifact> _artifacts = [];
  EaArtifact? _selected;
  final Set<String> _detailLoadedIds = {};
  bool _loading = false;
  String? _error;

  ArtifactsProvider(this._api);

  List<EaArtifact> get artifacts => _artifacts;
  EaArtifact? get selected => _selected;
  bool get loading => _loading;
  String? get error => _error;

  /// True once [selectArtifact] has fetched the detail for [id]. Only detail
  /// responses carry the settings information, so list data cannot answer
  /// questions like "does this EA have a verified .set file".
  bool isDetailLoaded(String id) => _detailLoadedIds.contains(id);

  Future<void> loadArtifacts() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      _artifacts = await _api.getArtifacts();
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    notifyListeners();
  }

  Future<void> selectArtifact(String id) async {
    try {
      _selected = await _api.getArtifact(id);
      _detailLoadedIds.add(id);
      final index = _artifacts.indexWhere((artifact) => artifact.id == id);
      if (index >= 0) {
        _artifacts[index] = _selected!;
      } else {
        _artifacts.add(_selected!);
      }
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      notifyListeners();
    }
  }

  Future<String> getPresignedUrl({
    required String fileName,
    required int fileSize,
  }) async {
    try {
      return await _api.getPresignedUploadUrl(
        fileName: fileName,
        fileSize: fileSize,
      );
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<EaArtifact> confirmUpload({
    required String fileName,
    required int fileSize,
  }) async {
    try {
      final artifact = await _api.confirmUpload(
        fileName: fileName,
        fileSize: fileSize,
      );
      _artifacts.add(artifact);
      notifyListeners();
      return artifact;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<String> getPresignedSettingsUrl({
    required String fileName,
    required int fileSize,
  }) async {
    try {
      return await _api.getPresignedSettingsUploadUrl(
        fileName: fileName,
        fileSize: fileSize,
      );
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<void> confirmSettingsUpload({
    required String fileName,
    required int fileSize,
  }) async {
    try {
      await _api.confirmSettingsUpload(fileName: fileName, fileSize: fileSize);
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<bool> deleteArtifact(String id) async {
    try {
      await _api.deleteArtifact(id);
      _artifacts.removeWhere((a) => a.id == id);
      if (_selected?.id == id) _selected = null;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return false;
    }
  }

  void updateScanStatus(String artifactId, String status) {
    final idx = _artifacts.indexWhere((a) => a.id == artifactId);
    if (idx >= 0) {
      _artifacts[idx] = _artifacts[idx].copyWith(scanStatus: status);
      if (_selected?.id == artifactId) _selected = _artifacts[idx];
      notifyListeners();
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
