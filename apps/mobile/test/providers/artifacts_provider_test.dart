import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/models/ea_artifact.dart';
import 'package:ruachtrader_mobile/providers/artifacts_provider.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

class _RefreshingArtifactApi extends MockApiService {
  EaArtifact _artifact(String scanStatus) => EaArtifact(
    id: 'artifact-1',
    name: 'Strategy',
    fileName: 'strategy.ex5',
    fileSize: 128,
    scanStatus: scanStatus,
    createdAt: DateTime.utc(2026, 7, 28),
    updatedAt: DateTime.utc(2026, 7, 28),
  );

  @override
  Future<List<EaArtifact>> getArtifacts() async => [_artifact('scanning')];

  @override
  Future<EaArtifact> getArtifact(String id) async => _artifact('clean');
}

void main() {
  test(
    'selectArtifact refreshes the artifact displayed by status screens',
    () async {
      final provider = ArtifactsProvider(_RefreshingArtifactApi());

      await provider.loadArtifacts();
      expect(provider.artifacts.single.scanStatus, 'scanning');

      await provider.selectArtifact('artifact-1');

      expect(provider.selected?.scanStatus, 'clean');
      expect(provider.artifacts.single.scanStatus, 'clean');
    },
  );
}
