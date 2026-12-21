import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ruachtrader_mobile/services/api_client.dart';
import 'package:ruachtrader_mobile/services/real_api_service.dart';
import 'package:ruachtrader_mobile/services/secure_storage_service.dart';

class MemorySecureStorageService extends SecureStorageService {
  final Map<String, String> values = {};

  @override
  Future<void> write(String key, String value) async {
    values[key] = value;
  }

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> delete(String key) async {
    values.remove(key);
  }

  @override
  Future<void> clear() async {
    values.clear();
  }
}

void main() {
  test('demo verification is idempotent and deployment-bound', () async {
    final httpClient = MockClient((request) async {
      expect(request.method, 'POST');
      expect(
        request.url.path,
        '/v1/trading-accounts/account-1/verification-commands',
      );
      expect(request.headers['idempotency-key'], startsWith('demo-'));
      expect(jsonDecode(request.body), {'deploymentId': 'deployment-1'});
      return http.Response(
        jsonEncode({'id': 'challenge-1', 'status': 'PENDING'}),
        202,
        headers: {'content-type': 'application/json'},
      );
    });
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: SecureStorageService(),
    );

    await service.requestDemoVerification(
      accountId: 'account-1',
      deploymentId: 'deployment-1',
    );
  });

  test('device workspace bootstraps without login or signup input', () async {
    final requestedPaths = <String>[];
    final httpClient = MockClient((request) async {
      requestedPaths.add(request.url.path);
      switch (request.url.path) {
        case '/v1/auth/device-workspaces':
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          expect(
            body['installationSecret'],
            matches(RegExp(r'^[a-f0-9]{64}$')),
          );
          return http.Response(
            jsonEncode({
              'accessToken': 'workspace-access',
              'refreshToken': 'workspace-refresh',
            }),
            200,
          );
        case '/v1/auth/me':
          expect(request.headers['authorization'], 'Bearer workspace-access');
          return http.Response(
            jsonEncode({
              'id': 'workspace-user',
              'email': '',
              'displayName': 'Mobile Trader',
              'emailVerified': true,
            }),
            200,
          );
        case '/v1/devices/current':
          return http.Response(
            jsonEncode({
              'data': {
                'id': 'workspace-device',
                'status': 'ACTIVE',
                'platform': 'android',
              },
            }),
            200,
          );
        default:
          return http.Response('', 404);
      }
    });
    final storage = MemorySecureStorageService();
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: storage,
    );

    final user = await service.bootstrapDeviceWorkspace();

    expect(requestedPaths, [
      '/v1/auth/device-workspaces',
      '/v1/auth/me',
      '/v1/devices/current',
    ]);
    expect(user.displayName, 'Mobile Trader');
    expect(user.deviceRegistered, isTrue);
    expect(storage.values['device_workspace_secret'], hasLength(64));
    expect(storage.values['access_token'], 'workspace-access');
    expect(storage.values['refresh_token'], 'workspace-refresh');
  });

  test('artifact summaries parse when the API omits version IDs', () async {
    final httpClient = MockClient((request) async {
      expect(request.method, 'GET');
      expect(request.url.path, '/v1/artifacts');
      return http.Response(
        jsonEncode([
          {
            'id': 'artifact-1',
            'displayName': 'Strategy',
            'status': 'READY',
            'fileSizeBytes': 419,
            'createdAt': '2026-07-28T15:09:03.662Z',
            'versions': [
              {'versionLabel': 'v1', 'createdAt': '2026-07-28T15:09:05.535Z'},
            ],
          },
        ]),
        200,
        headers: {'content-type': 'application/json'},
      );
    });
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: SecureStorageService(),
    );

    final artifacts = await service.getArtifacts();

    expect(artifacts, hasLength(1));
    expect(artifacts.single.scanStatus, 'clean');
    expect(artifacts.single.versions.single.version, 'v1');
    expect(artifacts.single.versions.single.id, isEmpty);
  });

  test('distinguishes rejected from quarantined artifact status', () async {
    final httpClient = MockClient((request) async {
      return http.Response(
        jsonEncode([
          {
            'id': 'artifact-1',
            'displayName': 'Rejected',
            'status': 'REJECTED',
            'fileSizeBytes': 1,
            'createdAt': '2026-07-28T15:09:03.662Z',
            'versions': [],
          },
          {
            'id': 'artifact-2',
            'displayName': 'Quarantined',
            'status': 'QUARANTINED',
            'fileSizeBytes': 1,
            'createdAt': '2026-07-28T15:09:03.662Z',
            'versions': [],
          },
        ]),
        200,
        headers: {'content-type': 'application/json'},
      );
    });
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: SecureStorageService(),
    );

    final artifacts = await service.getArtifacts();

    expect(artifacts, hasLength(2));
    expect(artifacts[0].scanStatus, 'rejected');
    expect(artifacts[1].scanStatus, 'malicious');
  });

  test('optional settings upload remains bound to the pending EA', () async {
    final requestedPaths = <String>[];
    final httpClient = MockClient((request) async {
      requestedPaths.add(request.url.path);
      switch (request.url.path) {
        case '/v1/artifacts/uploads':
          return http.Response(
            jsonEncode({
              'id': 'artifact-1',
              'uploadUrl': 'http://storage.test/ea',
              'storageKey': 'users/user-1/artifacts/ea.ex5',
            }),
            201,
          );
        case '/v1/artifacts/artifact-1/settings':
          expect(
            jsonDecode(request.body),
            containsPair('originalFilename', 'conservative.set'),
          );
          return http.Response(
            jsonEncode({
              'id': 'settings-1',
              'uploadUrl': 'http://storage.test/settings',
              'storageKey': 'users/user-1/artifacts/settings.set',
            }),
            201,
          );
        case '/v1/artifacts/artifact-1/settings/verify':
          expect(
            jsonDecode(request.body),
            containsPair('storageKey', 'users/user-1/artifacts/settings.set'),
          );
          return http.Response(jsonEncode({'id': 'settings-1'}), 200);
        default:
          return http.Response('', 404);
      }
    });
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: SecureStorageService(),
    );

    await service.getPresignedUploadUrl(fileName: 'strategy.ex5', fileSize: 32);
    final settingsUrl = await service.getPresignedSettingsUploadUrl(
      fileName: 'conservative.set',
      fileSize: 27,
    );
    await service.confirmSettingsUpload(
      fileName: 'conservative.set',
      fileSize: 27,
      storageKey: '',
    );

    expect(settingsUrl, 'http://storage.test/settings');
    expect(requestedPaths, [
      '/v1/artifacts/uploads',
      '/v1/artifacts/artifact-1/settings',
      '/v1/artifacts/artifact-1/settings/verify',
    ]);
  });

  test('registration establishes a pending authenticated session', () async {
    final requestedPaths = <String>[];
    final httpClient = MockClient((request) async {
      requestedPaths.add(request.url.path);
      switch (request.url.path) {
        case '/v1/auth/registrations':
          return http.Response(jsonEncode({'userId': 'user-1'}), 201);
        case '/v1/auth/login':
          return http.Response(
            jsonEncode({
              'accessToken': 'access-token',
              'refreshToken': 'refresh-token',
            }),
            200,
          );
        case '/v1/auth/me':
          expect(request.headers['authorization'], 'Bearer access-token');
          return http.Response(
            jsonEncode({
              'id': 'user-1',
              'email': 'new@example.com',
              'displayName': 'New Trader',
              'emailVerified': false,
            }),
            200,
          );
        case '/v1/devices/current':
          expect(request.headers['authorization'], 'Bearer access-token');
          return http.Response(jsonEncode({'data': null}), 200);
        default:
          return http.Response('', 404);
      }
    });
    final storage = MemorySecureStorageService();
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: storage,
    );

    final user = await service.register(
      email: 'new@example.com',
      password: 'ValidPass123!',
      displayName: 'New Trader',
    );

    expect(requestedPaths, [
      '/v1/auth/registrations',
      '/v1/auth/login',
      '/v1/auth/me',
      '/v1/devices/current',
    ]);
    expect(user.email, 'new@example.com');
    expect(user.emailVerified, isFalse);
    expect(service.isAuthenticated, isTrue);
    expect(storage.values['access_token'], 'access-token');
    expect(storage.values['refresh_token'], 'refresh-token');
  });

  test(
    'login restores the active device and avoids repeated enrollment',
    () async {
      final httpClient = MockClient((request) async {
        switch (request.url.path) {
          case '/v1/auth/login':
            return http.Response(
              jsonEncode({
                'accessToken': 'access-token',
                'refreshToken': 'refresh-token',
              }),
              200,
            );
          case '/v1/auth/me':
            return http.Response(
              jsonEncode({
                'id': 'user-1',
                'email': 'tester@example.com',
                'displayName': 'Tester',
                'emailVerified': true,
              }),
              200,
            );
          case '/v1/devices/current':
            return http.Response(
              jsonEncode({
                'data': {
                  'id': 'device-1',
                  'status': 'ACTIVE',
                  'platform': 'android',
                },
              }),
              200,
            );
          default:
            return http.Response('', 404);
        }
      });
      final service = RealApiService(
        client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
        storage: MemorySecureStorageService(),
      );

      final user = await service.login(
        email: 'tester@example.com',
        password: 'ValidPass123!',
      );

      expect(user.emailVerified, isTrue);
      expect(user.deviceRegistered, isTrue);
      expect(user.deviceId, 'device-1');
    },
  );

  test('automatic refresh persists the rotated token pair', () async {
    var profileRequests = 0;
    final httpClient = MockClient((request) async {
      switch (request.url.path) {
        case '/v1/auth/me':
          profileRequests++;
          if (profileRequests == 1) {
            expect(request.headers['authorization'], 'Bearer expired-access');
            return http.Response('', 401);
          }
          expect(request.headers['authorization'], 'Bearer rotated-access');
          return http.Response(
            jsonEncode({
              'id': 'user-1',
              'email': 'tester@example.com',
              'displayName': 'Tester',
              'emailVerified': true,
            }),
            200,
          );
        case '/v1/auth/refresh':
          return http.Response(
            jsonEncode({
              'accessToken': 'rotated-access',
              'refreshToken': 'rotated-refresh',
            }),
            200,
          );
        case '/v1/devices/current':
          return http.Response(jsonEncode({'data': null}), 200);
        default:
          return http.Response('', 404);
      }
    });
    final storage = MemorySecureStorageService();
    storage.values.addAll({
      'access_token': 'expired-access',
      'refresh_token': 'original-refresh',
    });
    final service = RealApiService(
      client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
      storage: storage,
    );
    await service.restoreTokens();

    final user = await service.getProfile();

    expect(user.email, 'tester@example.com');
    expect(storage.values['access_token'], 'rotated-access');
    expect(storage.values['refresh_token'], 'rotated-refresh');
  });

  test('logout clears local tokens when the API is unreachable', () async {
    final storage = MemorySecureStorageService();
    storage.values.addAll({
      'access_token': 'stale-access',
      'refresh_token': 'stale-refresh',
    });
    final service = RealApiService(
      client: ApiClient(
        baseUrl: 'http://test.local',
        client: MockClient((_) async {
          throw http.ClientException('offline');
        }),
      ),
      storage: storage,
    );
    await service.restoreTokens();

    await expectLater(service.logout(), throwsA(isA<ApiConnectionException>()));

    expect(service.isAuthenticated, isFalse);
    expect(storage.values, isEmpty);
  });

  test(
    'chart scanner uses owner API contracts and parses structured results',
    () async {
      final requestedPaths = <String>[];
      final httpClient = MockClient((request) async {
        requestedPaths.add(request.url.path);
        switch (request.url.path) {
          case '/v1/chart-analyses/uploads':
            expect(request.method, 'POST');
            expect(jsonDecode(request.body), {
              'originalFilename': 'eurusd.png',
              'fileSizeBytes': 2048,
              'mimeType': 'image/png',
            });
            return http.Response(
              jsonEncode({
                'id': 'chart-1',
                'uploadUrl': 'https://storage.example.com/private',
                'expiresAt': '2026-07-30T20:05:00.000Z',
              }),
              201,
            );
          case '/v1/chart-analyses/chart-1/analyze':
            expect(request.method, 'POST');
            return http.Response(jsonEncode(_chartResult()), 200);
          case '/v1/chart-analyses':
            expect(request.method, 'GET');
            return http.Response(jsonEncode([_chartResult()]), 200);
          default:
            return http.Response('', 404);
        }
      });
      final service = RealApiService(
        client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
        storage: MemorySecureStorageService(),
      );

      final intent = await service.createChartAnalysisUpload(
        fileName: 'eurusd.png',
        fileSizeBytes: 2048,
        mimeType: 'image/png',
      );
      final completed = await service.analyzeChart(intent.id);
      final history = await service.getChartAnalyses();

      expect(intent.uploadUrl, contains('storage.example.com'));
      expect(completed.signal, 'WAIT');
      expect(history.single.schemaVersion, 'RT-CHART-ANALYSIS-1');
      expect(requestedPaths, [
        '/v1/chart-analyses/uploads',
        '/v1/chart-analyses/chart-1/analyze',
        '/v1/chart-analyses',
      ]);
    },
  );
}

Map<String, dynamic> _chartResult() => {
  'id': 'chart-1',
  'originalFilename': 'eurusd.png',
  'fileSizeBytes': 2048,
  'mimeType': 'image/png',
  'status': 'COMPLETED',
  'schemaVersion': 'RT-CHART-ANALYSIS-1',
  'isForexChart': true,
  'instrument': 'EUR/USD',
  'timeframe': 'H1',
  'signal': 'WAIT',
  'confidence': 53,
  'summary': 'The visible chart is consolidating.',
  'result': {
    'patterns': [
      {
        'name': 'Range',
        'direction': 'NEUTRAL',
        'evidence': 'Visible reactions at both boundaries.',
      },
    ],
    'supportLevels': ['1.0800'],
    'resistanceLevels': ['1.0860'],
    'invalidation': 'A close outside the range.',
    'riskNotes': ['Screenshot-only observation.'],
    'limitations': ['No live quotes.'],
  },
  'failureCode': null,
  'analyzedAt': '2026-07-30T20:00:01.000Z',
  'createdAt': '2026-07-30T20:00:00.000Z',
  'updatedAt': '2026-07-30T20:00:01.000Z',
  'version': 2,
};
