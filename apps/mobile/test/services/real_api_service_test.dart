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
            }),
            201,
          );
        case '/v1/artifacts/artifact-1/settings/verify':
          // The API identifies the object through the pending artifact; the
          // client never sends a storage key.
          expect(request.body, isEmpty);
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

  group('Profile update', () {
    test(
      'sends the name and returns the user as the server stored it',
      () async {
        final requested = <String>[];
        final httpClient = MockClient((request) async {
          requested.add('${request.method} ${request.url.path}');
          switch (request.url.path) {
            case '/v1/auth/profile':
              expect(jsonDecode(request.body), {'displayName': 'Ada'});
              return http.Response(
                jsonEncode({'id': 'user-1', 'displayName': 'Ada'}),
                200,
              );
            case '/v1/auth/me':
              return http.Response(
                jsonEncode({
                  'id': 'user-1',
                  'email': 'ada@example.test',
                  'displayName': 'Ada',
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
          storage: SecureStorageService(),
        );

        final user = await service.updateProfile(displayName: 'Ada');

        expect(requested, [
          'PATCH /v1/auth/profile',
          'GET /v1/auth/me',
          'GET /v1/devices/current',
        ]);
        expect(user.id, 'user-1');
        expect(user.displayName, 'Ada');
        expect(user.deviceRegistered, isTrue);
      },
    );

    test(
      'a refused update throws and does not report the old name as saved',
      () async {
        final requested = <String>[];
        final httpClient = MockClient((request) async {
          requested.add(request.url.path);
          return http.Response(
            jsonEncode({
              'error': {'message': 'Display name is not allowed'},
            }),
            400,
          );
        });
        final service = RealApiService(
          client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
          storage: SecureStorageService(),
        );

        await expectLater(
          service.updateProfile(displayName: 'Ada'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Display name is not allowed'),
            ),
          ),
        );
        expect(requested, ['/v1/auth/profile']);
      },
    );
  });

  group('Deployment risk policy', () {
    test(
      'is created against the deployment with both limits as typed',
      () async {
        final httpClient = MockClient((request) async {
          expect(request.method, 'POST');
          expect(request.url.path, '/v1/deployments/dep-1/risk-policy');
          expect(jsonDecode(request.body), {
            'maxDailyLoss': '500.00',
            'maxAccountDrawdown': '1000',
          });
          return http.Response(
            jsonEncode({
              'id': 'policy-1',
              'status': 'ACTIVE',
              'maxDailyLoss': '500.000000',
              'maxAccountDrawdown': '1000.000000',
              'createdAt': '2026-12-21T10:00:00.000Z',
              'updatedAt': '2026-12-21T10:00:00.000Z',
            }),
            201,
          );
        });
        final service = RealApiService(
          client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
          storage: SecureStorageService(),
        );

        final policy = await service.createRiskPolicy(
          'dep-1',
          maxDailyLoss: '500.00',
          maxAccountDrawdown: '1000',
        );

        expect(policy.id, 'policy-1');
        expect(policy.status, 'active');
        expect(policy.maxDailyLoss, '500.000000');
        expect(policy.maxDrawdown, '1000.000000');
      },
    );

    test('a refused policy surfaces the server reason', () async {
      final httpClient = MockClient((request) async {
        return http.Response(
          jsonEncode({
            'error': {'message': 'Deployment not found'},
          }),
          404,
        );
      });
      final service = RealApiService(
        client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
        storage: SecureStorageService(),
      );

      await expectLater(
        service.createRiskPolicy(
          'dep-1',
          maxDailyLoss: '500.00',
          maxAccountDrawdown: '1000',
        ),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Deployment not found'),
          ),
        ),
      );
    });
  });

  group('Artifact settings', () {
    RealApiService serviceWithSettings(dynamic settings) {
      final httpClient = MockClient((request) async {
        return http.Response(
          jsonEncode({
            'id': 'ea-1',
            'displayName': 'GridScalper Pro',
            'originalFilename': 'GridScalper_Pro.ex5',
            'fileSizeBytes': 245760,
            'status': 'READY',
            'createdAt': '2026-12-14T10:00:00.000Z',
            'updatedAt': '2026-12-14T10:00:00.000Z',
            'settings': settings,
          }),
          200,
        );
      });
      return RealApiService(
        client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
        storage: SecureStorageService(),
      );
    }

    const settingsSummary = {
      'id': 'settings-1',
      'fileSizeBytes': 27,
      'createdAt': '2026-12-14T10:05:00.000Z',
    };

    test('a settings file the server verified counts as available', () async {
      final artifact = await serviceWithSettings({
        ...settingsSummary,
        'verified': true,
      }).getArtifact('ea-1');

      expect(artifact.hasSettingsFile, isTrue);
    });

    test('an unverified settings file, or none, does not', () async {
      final unverified = await serviceWithSettings({
        ...settingsSummary,
        'verified': false,
      }).getArtifact('ea-1');
      final absent = await serviceWithSettings(null).getArtifact('ea-1');

      expect(unverified.hasSettingsFile, isFalse);
      expect(absent.hasSettingsFile, isFalse);
    });

    test(
      'a list summary, which never carries settings, reports none',
      () async {
        final httpClient = MockClient((request) async {
          return http.Response(
            jsonEncode([
              {
                'id': 'ea-1',
                'displayName': 'GridScalper Pro',
                'status': 'READY',
                'fileSizeBytes': 245760,
                'createdAt': '2026-12-14T10:00:00.000Z',
                'versions': <Object>[],
              },
            ]),
            200,
          );
        });
        final service = RealApiService(
          client: ApiClient(baseUrl: 'http://test.local', client: httpClient),
          storage: SecureStorageService(),
        );

        final artifact = (await service.getArtifacts()).single;

        expect(artifact.hasSettingsFile, isFalse);
      },
    );
  });

  group('Server enumerations', () {
    RealApiService serviceWith(Object Function(http.Request request) respond) {
      return RealApiService(
        client: ApiClient(
          baseUrl: 'http://test.local',
          client: MockClient((request) async {
            return http.Response(jsonEncode(respond(request)), 200);
          }),
        ),
        storage: SecureStorageService(),
      );
    }

    test(
      'a deployment read as the server sends it drives real state',
      () async {
        final service = serviceWith(
          (_) => [
            {
              'id': 'dep-1',
              'status': 'RUNNING',
              'accountId': 'acct-1',
              'accountLabel': 'Deriv Demo',
              'artifactId': 'ea-1',
              'artifactName': 'GridScalper Pro',
              'symbol': 'EURUSD',
              'timeframe': 'H1',
              'terminalStatus': 'ONLINE',
              'eaStatus': 'RUNNING',
              'createdAt': '2026-12-14T10:00:00.000Z',
              'updatedAt': '2026-12-21T10:00:00.000Z',
            },
          ],
        );

        final deployment = (await service.getDeployments()).single;

        // The screens compare these with lower-case names to decide which
        // controls to offer.
        expect(deployment.status, 'running');
        expect(deployment.terminalStatus, 'online');
        expect(deployment.eaStatus, 'running');
        expect(deployment.isActive, isTrue);
        expect(deployment.isLive, isTrue);
      },
    );

    test('an account without a terminal state still parses', () async {
      final service = serviceWith(
        (_) => [
          {
            'id': 'dep-1',
            'status': 'PROVISIONING',
            'accountId': 'acct-1',
            'artifactId': 'ea-1',
            'symbol': 'EURUSD',
            'timeframe': 'H1',
            'terminalStatus': null,
            'eaStatus': null,
            'createdAt': '2026-12-14T10:00:00.000Z',
            'updatedAt': '2026-12-21T10:00:00.000Z',
          },
        ],
      );

      final deployment = (await service.getDeployments()).single;

      expect(deployment.terminalStatus, isNull);
      expect(deployment.eaStatus, isNull);
      expect(deployment.isPending, isTrue);
    });

    test(
      'account state is reported in the words the screens compare',
      () async {
        const account = {
          'id': 'acct-1',
          'accountLabel': 'Deriv Demo',
          'accountNumber': 12345678,
          'brokerServer': {'name': 'Deriv-Demo'},
          'verificationStatus': 'VERIFIED_DEMO',
          'createdAt': '2026-12-14T10:00:00.000Z',
        };
        for (final entry in {
          'ACTIVE': 'connected',
          'PENDING': 'connecting',
          'ERROR': 'error',
        }.entries) {
          final service = serviceWith(
            (_) => [
              {...account, 'status': entry.key},
            ],
          );

          final loaded = (await service.getAccounts()).single;

          expect(loaded.accountStatus, entry.value, reason: entry.key);
          expect(loaded.verificationStatus, 'verified_demo');
        }
      },
    );

    test(
      'an incident is open and critical in the lower case the screens use',
      () async {
        final service = serviceWith(
          (request) => switch (request.url.path) {
            '/v1/deployments/dep-1/risk-incidents' => [
              {
                'id': 'incident-1',
                'incidentType': 'max_daily_loss',
                'severity': 'CRITICAL',
                'status': 'OPEN',
                'message': 'Daily loss 512.50 exceeds limit 500.00',
                'deploymentId': 'dep-1',
                'createdAt': '2026-12-21T10:00:00.000Z',
              },
            ],
            '/v1/deployments/dep-1/risk-policy' => {
              'id': 'policy-1',
              'status': 'ACTIVE',
              'maxDailyLoss': '500.000000',
              'maxAccountDrawdown': '1000.000000',
              'createdAt': '2026-12-21T09:00:00.000Z',
              'updatedAt': '2026-12-21T09:00:00.000Z',
            },
            _ => <Object>[],
          },
        );

        final incident = (await service.getRiskIncidents(
          deploymentId: 'dep-1',
        )).single;
        final policy = (await service.getRiskPolicies(
          deploymentId: 'dep-1',
        )).single;

        // Shown as an error rather than in the colour of a resolved incident.
        expect(incident.status, 'open');
        expect(incident.severity, 'critical');
        expect(incident.description, 'Daily loss 512.50 exceeds limit 500.00');
        expect(policy.status, 'active');
      },
    );
  });

  group('Commands', () {
    // A command exactly as the API lets a client see it.
    const admitted = {
      'id': 'cmd-1',
      'deploymentId': 'dep-1',
      'commandType': 'RESTART_TERMINAL',
      'status': 'CREATED',
      'actorType': 'USER',
      'issuedAt': '2026-12-21T10:00:00.000Z',
      'notBefore': null,
      'expiresAt': '2026-12-21T11:00:00.000Z',
      'claimedAt': null,
      'executingAt': null,
      'outcomeUnknownAt': null,
      'completedAt': null,
      'createdAt': '2026-12-21T10:00:00.000Z',
      'attemptCount': 0,
      'errorMessage': null,
      'correlationId': '55555555-5555-4555-8555-555555555555',
    };

    RealApiService serviceWith(Object Function(http.Request request) respond) {
      return RealApiService(
        client: ApiClient(
          baseUrl: 'http://test.local',
          client: MockClient((request) async {
            return http.Response(jsonEncode(respond(request)), 202);
          }),
        ),
        storage: SecureStorageService(),
      );
    }

    test(
      'a control action answers with the command the server admitted',
      () async {
        final requested = <String>[];
        final service = serviceWith((request) {
          requested.add('${request.method} ${request.url.path}');
          return admitted;
        });

        final command = await service.stopDeployment('dep-1');

        expect(requested, ['POST /v1/deployments/dep-1/stop']);
        expect(command.id, 'cmd-1');
        expect(command.commandType, 'RESTART_TERMINAL');
        expect(command.status, 'created');
        expect(command.isFinal, isFalse);
        expect(command.expiresAt, DateTime.parse('2026-12-21T11:00:00.000Z'));
        expect(command.requestLabel, 'Restarting the terminal');
      },
    );

    test(
      'commands are read back, newest first, with their explanation',
      () async {
        final service = serviceWith(
          (request) => switch (request.url.path) {
            '/v1/deployments/dep-1/commands' => [
              admitted,
              {...admitted, 'id': 'cmd-0', 'commandType': 'START_EA'},
            ],
            '/v1/deployments/dep-1/commands/cmd-1' => {
              ...admitted,
              'status': 'FAILED',
              'errorMessage': 'MT5 did not accept the restart',
              'completedAt': '2026-12-21T10:00:05.000Z',
            },
            _ => <Object>[],
          },
        );

        final commands = await service.getCommands('dep-1');
        final command = await service.getCommand('dep-1', 'cmd-1');

        expect(commands.map((c) => c.commandType), [
          'RESTART_TERMINAL',
          'START_EA',
        ]);
        expect(command.status, 'failed');
        expect(command.isFinal, isTrue);
        expect(command.errorMessage, 'MT5 did not accept the restart');
        expect(command.completedAt, DateTime.parse('2026-12-21T10:00:05.000Z'));
      },
    );

    test('a refused command throws the reason the server gave', () async {
      final service = RealApiService(
        client: ApiClient(
          baseUrl: 'http://test.local',
          client: MockClient(
            (request) async => http.Response(
              jsonEncode({
                'error': {'message': 'EA is not running'},
              }),
              409,
            ),
          ),
        ),
        storage: SecureStorageService(),
      );

      await expectLater(
        service.stopDeployment('dep-1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('EA is not running'),
          ),
        ),
      );
    });
  });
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
