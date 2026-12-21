import 'dart:math';

import 'package:decimal/decimal.dart';
import '../models/user.dart';
import '../models/trading_account.dart';
import '../models/ea_artifact.dart';
import '../models/deployment.dart';
import '../models/deployment_command.dart';
import '../models/risk_policy.dart';
import '../models/dashboard_data.dart';
import '../models/notification_item.dart';
import '../models/deployment_log.dart';
import '../models/chart_analysis.dart';
import '../models/server_enums.dart';
import 'api_service.dart';
import 'api_client.dart';
import 'secure_storage_service.dart';

class RealApiService implements ApiService {
  static const _installationSecretKey = 'device_workspace_secret';

  final ApiClient _client;
  final SecureStorageService _storage;
  User? _currentUser;

  factory RealApiService({
    required ApiClient client,
    required SecureStorageService storage,
  }) => RealApiService._(client, storage);

  RealApiService._(this._client, this._storage) {
    _client.onRefreshFailed = _onRefreshFailed;
    _client.onTokensRefreshed = _storeTokens;
  }

  Future<void> restoreTokens() async {
    final access = await _storage.read('access_token');
    final refresh = await _storage.read('refresh_token');
    if (access != null) {
      _client.setTokens(accessToken: access, refreshToken: refresh);
    }
  }

  @override
  Future<User> bootstrapDeviceWorkspace() async {
    if (isAuthenticated) {
      try {
        return await getProfile();
      } catch (_) {
        if (isAuthenticated) {
          rethrow;
        }
      }
    }

    var installationSecret = await _storage.read(_installationSecretKey);
    if (installationSecret == null || installationSecret.length != 64) {
      installationSecret = _randomHex(32);
      await _storage.write(_installationSecretKey, installationSecret);
    }

    final resp = await _client.post(
      '/v1/auth/device-workspaces',
      body: {'installationSecret': installationSecret},
      refreshOnUnauthorized: false,
    );
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));

    final accessToken = resp.data?['accessToken'] as String;
    final refreshToken = resp.data?['refreshToken'] as String?;
    await _storeTokens(accessToken, refreshToken);
    return getProfile();
  }

  String _randomHex(int byteCount) {
    final random = Random.secure();
    final buffer = StringBuffer();
    for (var index = 0; index < byteCount; index++) {
      buffer.write(random.nextInt(256).toRadixString(16).padLeft(2, '0'));
    }
    return buffer.toString();
  }

  @override
  User? get currentUser => _currentUser;

  @override
  bool get isAuthenticated => _client.hasToken;

  Future<void> _storeTokens(String accessToken, String? refreshToken) async {
    await _storage.write('access_token', accessToken);
    if (refreshToken != null) {
      await _storage.write('refresh_token', refreshToken);
    }
    _client.setTokens(accessToken: accessToken, refreshToken: refreshToken);
  }

  Future<void> _clearTokens() async {
    await _storage.delete('access_token');
    await _storage.delete('refresh_token');
    _client.clearTokens();
    _currentUser = null;
  }

  Future<void> _onRefreshFailed() async {
    await _clearTokens();
  }

  List<dynamic>? _list(ApiResponse resp) {
    final d = resp.data;
    if (d == null) return null;
    if (d is List) return d;
    if (d is Map) {
      if (d.containsKey('data')) {
        final v = d['data'];
        if (v is List) return v;
      }
      if (d.containsKey('items')) {
        final v = d['items'];
        if (v is List) return v;
      }
    }
    return null;
  }

  String _err(ApiResponse resp) {
    final d = resp.data;
    if (d is Map) {
      if (d.containsKey('error') && d['error'] is Map) {
        return (d['error'] as Map)['message'] as String? ?? 'Request failed';
      }
      return d['message'] as String? ?? 'Request failed';
    }
    return 'Request failed';
  }

  @override
  Future<User> register({
    required String email,
    required String password,
    required String displayName,
  }) async {
    final resp = await _client.post(
      '/v1/auth/registrations',
      body: {'email': email, 'password': password, 'displayName': displayName},
      refreshOnUnauthorized: false,
    );
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    await _storage.write('cached_email', email);
    await _storage.write('cached_display_name', displayName);
    // A pending authenticated session is required for verification resends
    // and the later device-enrollment calls.
    return login(email: email, password: password);
  }

  @override
  Future<User> login({required String email, required String password}) async {
    final resp = await _client.post(
      '/v1/auth/login',
      body: {'email': email, 'password': password},
      refreshOnUnauthorized: false,
    );
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    final accessToken = resp.data?['accessToken'] as String;
    final refreshToken = resp.data?['refreshToken'] as String;
    await _storeTokens(accessToken, refreshToken);
    return getProfile();
  }

  @override
  Future<void> logout() async {
    // Local credentials must be discarded even when the server cannot be
    // reached. Otherwise a failed logout leaves the app stuck retrying the
    // same invalid session and prevents a fresh device-workspace bootstrap.
    try {
      await _client.post('/v1/auth/logout');
    } finally {
      await _clearTokens();
    }
  }

  @override
  Future<void> verifyEmail(String code) async {
    final resp = await _client.post(
      '/v1/auth/email-verifications',
      body: {'token': code},
      refreshOnUnauthorized: false,
    );
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    _currentUser = _currentUser?.copyWith(emailVerified: true);
  }

  @override
  Future<void> resendVerificationEmail() async {
    final resp = await _client.post('/v1/auth/email-verifications/resend');
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
  }

  @override
  Future<void> registerDevice(String deviceId, String deviceName) async {
    final resp = await _client.post(
      '/v1/devices',
      body: {
        'platform': 'android',
        'deviceLabel': deviceName,
        'appInstallationId': deviceId,
      },
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    _currentUser = _currentUser?.copyWith(
      deviceRegistered: true,
      deviceId: deviceId,
    );
  }

  @override
  Future<void> refreshTokens() async {
    final refresh = await _storage.read('refresh_token');
    if (refresh == null) throw Exception('No refresh token');
    final resp = await _client.post(
      '/v1/auth/refresh',
      body: {'refreshToken': refresh},
      refreshOnUnauthorized: false,
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    final accessToken = resp.data?['accessToken'] as String;
    final newRefresh = resp.data?['refreshToken'] as String;
    await _storeTokens(accessToken, newRefresh);
  }

  @override
  Future<User> getProfile() async {
    final resp = await _client.get('/v1/auth/me');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final d = resp.data as Map<String, dynamic>;
    String? deviceId;
    var deviceRegistered = false;
    final deviceResp = await _client.get('/v1/devices/current');
    if (deviceResp.isSuccess && deviceResp.data is Map) {
      final deviceEnvelope = deviceResp.data as Map<String, dynamic>;
      final device = deviceEnvelope['data'];
      if (device is Map) {
        deviceId = device['id'] as String?;
        deviceRegistered = deviceId != null && deviceId.isNotEmpty;
      }
    }
    _currentUser = User(
      id: d['id'] as String,
      email: d['email'] as String,
      displayName: d['displayName'] as String? ?? '',
      emailVerified: d['emailVerified'] as bool? ?? false,
      deviceId: deviceId,
      deviceRegistered: deviceRegistered,
    );
    return _currentUser!;
  }

  @override
  Future<User> updateProfile({String? displayName}) async {
    // The request carried an empty body, so the server saved nothing and the
    // new name lived only until the app restarted. It is sent, and the user
    // is read back from the server so the app shows what was actually stored.
    final resp = await _client.patch(
      '/v1/auth/profile',
      body: {'displayName': ?displayName},
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    return getProfile();
  }

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    final resp = await _client.post(
      '/v1/auth/change-password',
      body: {'currentPassword': currentPassword, 'newPassword': newPassword},
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
  }

  @override
  Future<void> updateSecuritySettings({bool? biometricEnabled}) async {
    _currentUser = _currentUser?.copyWith(biometricEnabled: biometricEnabled);
  }

  @override
  Future<DashboardData> getDashboard() async {
    final accounts = await getAccounts();
    final deps = await getDeployments();
    final activeDeps = deps.where((d) => d.isActive).toList();

    Decimal totalBalance = Decimal.zero;
    Decimal totalEquity = Decimal.zero;
    Decimal totalPnl = Decimal.zero;
    int accountsWithDrawdown = 0;
    Decimal totalDrawdown = Decimal.zero;

    for (final a in accounts) {
      final bal = Decimal.tryParse(a.balance ?? '');
      final eq = Decimal.tryParse(a.equity ?? '');
      final pnl = Decimal.tryParse(a.dailyPnl ?? '');
      final dd = Decimal.tryParse(a.drawdown ?? '');

      if (bal != null) totalBalance += bal;
      if (eq != null) totalEquity += eq;
      if (pnl != null) totalPnl += pnl;
      if (dd != null) {
        totalDrawdown += dd;
        accountsWithDrawdown++;
      }
    }

    return DashboardData(
      activeDeployments: activeDeps.length,
      totalAccounts: accounts.length,
      totalEas: (await getArtifacts()).length,
      pendingScans: 0,
      totalBalance: totalBalance.toString(),
      totalEquity: totalEquity.toString(),
      totalDailyPnl: totalPnl.toString(),
      totalDrawdown: accountsWithDrawdown > 0
          ? (totalDrawdown / Decimal.fromInt(accountsWithDrawdown)).toString()
          : null,
      openPositionsCount: 0,
      recentAccounts: accounts,
      activeDeploymentsList: activeDeps,
      timestamp: DateTime.now(),
    );
  }

  @override
  Future<List<TradingAccount>> getAccounts() async {
    final resp = await _client.get('/v1/trading-accounts');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items.map((j) {
      final m = j as Map<String, dynamic>;
      final serverObj = m['brokerServer'] as Map<String, dynamic>?;
      final brokerObj = serverObj?['broker'] as Map<String, dynamic>?;
      return TradingAccount(
        id: m['id'] as String,
        label: m['accountLabel'] as String? ?? 'Account ${m['accountNumber']}',
        mt5AccountNumber: m['accountNumber']?.toString() ?? '',
        broker:
            brokerObj?['name'] as String? ??
            serverObj?['brokerName'] as String? ??
            '',
        server: serverObj?['name'] as String? ?? '',
        accountStatus: accountStatusFromServer(m['status']),
        verificationStatus: (m['verificationStatus'] as String? ?? 'pending')
            .toLowerCase(),
        verificationReason: m['rejectedReasonCode'] as String?,
        verifiedAt: m['verifiedAt'] != null
            ? DateTime.parse(m['verifiedAt'] as String)
            : null,
        isDemo: true,
        createdAt: DateTime.parse(m['createdAt'] as String),
      );
    }).toList();
  }

  @override
  Future<TradingAccount> getAccount(String id) async {
    final resp = await _client.get('/v1/trading-accounts/$id');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final m = resp.data as Map<String, dynamic>;
    final serverObj = m['brokerServer'] as Map<String, dynamic>?;
    final brokerObj = serverObj?['broker'] as Map<String, dynamic>?;
    return TradingAccount(
      id: m['id'] as String,
      label: m['accountLabel'] as String? ?? 'Account ${m['accountNumber']}',
      mt5AccountNumber: m['accountNumber']?.toString() ?? '',
      broker:
          brokerObj?['name'] as String? ??
          serverObj?['brokerName'] as String? ??
          '',
      server: serverObj?['name'] as String? ?? '',
      accountStatus: accountStatusFromServer(m['status']),
      verificationStatus: (m['verificationStatus'] as String? ?? 'pending')
          .toLowerCase(),
      verificationReason: m['rejectedReasonCode'] as String?,
      verifiedAt: m['verifiedAt'] != null
          ? DateTime.parse(m['verifiedAt'] as String)
          : null,
      isDemo: true,
      createdAt: DateTime.parse(m['createdAt'] as String),
    );
  }

  @override
  Future<TradingAccount> addAccount({
    required String label,
    required String mt5AccountNumber,
    required String broker,
    required String server,
    required String password,
  }) async {
    final resp = await _client.post(
      '/v1/trading-accounts',
      body: {
        'brokerServerId': server,
        'accountNumber': mt5AccountNumber,
        'accountLabel': label,
        'password': password,
      },
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    final m = resp.data as Map<String, dynamic>;
    final serverObj = m['brokerServer'] as Map<String, dynamic>?;
    final brokerObj = serverObj?['broker'] as Map<String, dynamic>?;
    return TradingAccount(
      id: m['id'] as String,
      label: m['accountLabel'] as String? ?? label,
      mt5AccountNumber: m['accountNumber']?.toString() ?? mt5AccountNumber,
      broker:
          brokerObj?['name'] as String? ??
          serverObj?['brokerName'] as String? ??
          broker,
      server: serverObj?['name'] as String? ?? server,
      accountStatus: accountStatusFromServer(m['status']),
      verificationStatus: (m['verificationStatus'] as String? ?? 'pending')
          .toLowerCase(),
      isDemo: true,
      createdAt: DateTime.parse(m['createdAt'] as String),
    );
  }

  @override
  Future<void> removeAccount(String id) async {
    final resp = await _client.delete('/v1/trading-accounts/$id');
    if (!resp.isSuccess) throw Exception(_err(resp));
  }

  @override
  Future<void> requestDemoVerification({
    required String accountId,
    required String deploymentId,
  }) async {
    final idempotencyKey =
        'demo-${DateTime.now().microsecondsSinceEpoch}-$accountId';
    final resp = await _client.post(
      '/v1/trading-accounts/$accountId/verification-commands',
      headers: {'Idempotency-Key': idempotencyKey},
      body: {'deploymentId': deploymentId},
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
  }

  @override
  Future<List<EaArtifact>> getArtifacts() async {
    final resp = await _client.get('/v1/artifacts');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items.map((j) {
      final m = j as Map<String, dynamic>;
      return _buildArtifact(m, m['versions'] as List<dynamic>?);
    }).toList();
  }

  @override
  Future<EaArtifact> getArtifact(String id) async {
    final resp = await _client.get('/v1/artifacts/$id');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final m = resp.data as Map<String, dynamic>;
    return _buildArtifact(m, m['versions'] as List<dynamic>?);
  }

  EaArtifact _buildArtifact(
    Map<String, dynamic> json,
    List<dynamic>? versionsJson,
  ) {
    return EaArtifact(
      id: json['id'] as String,
      name: json['displayName'] as String,
      fileName:
          json['originalFilename'] as String? ?? '${json['displayName']}.ex5',
      fileSize: json['fileSizeBytes'] as int? ?? 0,
      scanStatus: _mapArtifactStatus(json['status'] as String? ?? 'PENDING'),
      scanResult: json['rejectReason'] as String?,
      // Detail responses carry the `settings` object; list responses never do,
      // so a summary artifact always reports false until the detail is loaded.
      hasSettingsFile: EaArtifact.hasVerifiedSettings(json),
      versions: (versionsJson ?? [])
          .map(
            (v) => EaVersion(
              // Artifact summaries omit version IDs; detail responses include
              // them. The library only needs the version count.
              id: v['id'] as String? ?? '',
              version: v['versionLabel'] as String,
              // Deliberately not `storageKey`: that is the internal object
              // path (`users/<uuid>/artifacts/<uuid>.ex5`) and must not reach
              // the UI. `EaVersion` has no filename column of its own — the
              // filename belongs to the artifact — so there is nothing safe to
              // put here and the version card shows the size instead.
              fileName: '',
              fileSize: v['fileSizeBytes'] as int? ?? 0,
              createdAt: DateTime.parse(v['createdAt'] as String),
            ),
          )
          .toList(),
      createdAt: DateTime.parse(json['createdAt'] as String),
      // Artifact summaries currently omit updatedAt.
      updatedAt: DateTime.parse(
        json['updatedAt'] as String? ?? json['createdAt'] as String,
      ),
    );
  }

  String _mapArtifactStatus(String status) {
    switch (status) {
      case 'PENDING':
      case 'UPLOADING':
        return 'pending';
      case 'SCANNING':
        return 'scanning';
      case 'READY':
        return 'clean';
      case 'QUARANTINED':
        return 'malicious';
      case 'REJECTED':
        return 'rejected';
      case 'DELETED':
        return 'deleted';
      default:
        return 'pending';
    }
  }

  String? _pendingArtifactId;

  @override
  Future<String> getPresignedUploadUrl({
    required String fileName,
    required int fileSize,
  }) async {
    final resp = await _client.post(
      '/v1/artifacts/uploads',
      body: {
        'displayName': fileName.replaceAll(RegExp(r'\.ex5$'), ''),
        'originalFilename': fileName,
        'declarationAccepted': true,
        'fileSizeBytes': fileSize,
      },
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    final m = resp.data as Map<String, dynamic>;
    _pendingArtifactId = m['id'] as String;
    return m['uploadUrl'] as String;
  }

  @override
  Future<String> getPresignedSettingsUploadUrl({
    required String fileName,
    required int fileSize,
  }) async {
    final id = _pendingArtifactId;
    if (id == null) {
      throw Exception('No pending upload — start the EA upload first');
    }
    final resp = await _client.post(
      '/v1/artifacts/$id/settings',
      body: {'originalFilename': fileName, 'fileSizeBytes': fileSize},
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    final m = resp.data as Map<String, dynamic>;
    return m['uploadUrl'] as String;
  }

  // The API finds the uploaded object through the pending artifact, so the
  // request carries no storage key and the upload responses return none.
  @override
  Future<void> confirmSettingsUpload({
    required String fileName,
    required int fileSize,
  }) async {
    final id = _pendingArtifactId;
    if (id == null) {
      throw Exception('No pending upload — start the EA upload first');
    }
    final resp = await _client.post('/v1/artifacts/$id/settings/verify');
    if (!resp.isSuccess) throw Exception(_err(resp));
  }

  @override
  Future<EaArtifact> confirmUpload({
    required String fileName,
    required int fileSize,
  }) async {
    final id = _pendingArtifactId;
    if (id == null) {
      throw Exception('No pending upload — call getPresignedUploadUrl first');
    }
    _pendingArtifactId = null;
    final resp = await _client.post('/v1/artifacts/$id/verify');
    if (!resp.isSuccess) throw Exception(_err(resp));
    return getArtifact(id);
  }

  @override
  Future<void> deleteArtifact(String id) async {
    final resp = await _client.delete('/v1/artifacts/$id');
    if (!resp.isSuccess) throw Exception(_err(resp));
  }

  @override
  Future<ChartUploadIntent> createChartAnalysisUpload({
    required String fileName,
    required int fileSizeBytes,
    required String mimeType,
  }) async {
    final resp = await _client.post(
      '/v1/chart-analyses/uploads',
      body: {
        'originalFilename': fileName,
        'fileSizeBytes': fileSizeBytes,
        'mimeType': mimeType,
      },
    );
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    return ChartUploadIntent.fromJson(
      Map<String, dynamic>.from(resp.data as Map),
    );
  }

  @override
  Future<ChartAnalysis> analyzeChart(String id) async {
    final resp = await _client.post(
      '/v1/chart-analyses/$id/analyze',
      requestTimeout: const Duration(seconds: 90),
    );
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    return ChartAnalysis.fromJson(Map<String, dynamic>.from(resp.data as Map));
  }

  @override
  Future<List<ChartAnalysis>> getChartAnalyses() async {
    final resp = await _client.get('/v1/chart-analyses');
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    return (_list(resp) ?? const [])
        .whereType<Map>()
        .map((item) => ChartAnalysis.fromJson(Map<String, dynamic>.from(item)))
        .toList();
  }

  @override
  Future<ChartAnalysis> getChartAnalysis(String id) async {
    final resp = await _client.get('/v1/chart-analyses/$id');
    if (!resp.isSuccess) throw ApiRequestException(_err(resp));
    return ChartAnalysis.fromJson(Map<String, dynamic>.from(resp.data as Map));
  }

  @override
  Future<List<Deployment>> getDeployments() async {
    final resp = await _client.get('/v1/deployments');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items
        .map((j) => _buildDeployment(j as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<Deployment> getDeployment(String id) async {
    final resp = await _client.get('/v1/deployments/$id');
    if (!resp.isSuccess) throw Exception(_err(resp));
    return _buildDeployment(resp.data as Map<String, dynamic>);
  }

  @override
  Future<Deployment> createDeployment({
    required String accountId,
    required String artifactId,
    String? versionId,
    String? setFileName,
    required String symbol,
    required String timeframe,
  }) async {
    final body = <String, dynamic>{
      'accountId': accountId,
      'artifactId': artifactId,
      'symbol': symbol,
      'timeframe': timeframe,
    };
    if (versionId != null) body['versionId'] = versionId;
    if (setFileName != null) body['setFileName'] = setFileName;
    final resp = await _client.post('/v1/deployments', body: body);
    if (!resp.isSuccess) throw Exception(_err(resp));
    return _buildDeployment(resp.data as Map<String, dynamic>);
  }

  @override
  Future<RiskPolicy> createRiskPolicy(
    String deploymentId, {
    required String maxDailyLoss,
    required String maxAccountDrawdown,
  }) async {
    // Both values are amounts in the demo account's currency (the risk engine
    // compares them with money values), already canonical Decimal strings.
    final resp = await _client.post(
      '/v1/deployments/$deploymentId/risk-policy',
      body: {
        'maxDailyLoss': maxDailyLoss,
        'maxAccountDrawdown': maxAccountDrawdown,
      },
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    return RiskPolicy.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<DeploymentCommand> startDeployment(String id) =>
      _admit('/v1/deployments/$id/start');

  @override
  Future<DeploymentCommand> stopDeployment(String id) =>
      _admit('/v1/deployments/$id/stop');

  @override
  Future<DeploymentCommand> restartTerminal(String id) =>
      _admit('/v1/deployments/$id/restart-terminal');

  @override
  Future<DeploymentCommand> disableAutomatedTrading(String id) =>
      _admit('/v1/deployments/$id/disable-automated-trading');

  @override
  Future<DeploymentCommand> closePosition(
    String deploymentId,
    String positionId,
  ) => _admit('/v1/deployments/$deploymentId/positions/$positionId/close');

  @override
  Future<DeploymentCommand> closeAllPositions(String deploymentId) =>
      _admit('/v1/deployments/$deploymentId/positions/close-all');

  @override
  Future<DeploymentCommand> terminateDeployment(String id) =>
      _admit('/v1/deployments/$id/terminate');

  /// Admits a command and returns what the server recorded for it. A `202`
  /// means the command was accepted for delivery, never that it ran: only
  /// reading the command back until it is final says what the terminal did.
  Future<DeploymentCommand> _admit(String path) async {
    final resp = await _client.post(path);
    if (!resp.isSuccess) throw Exception(_err(resp));
    return DeploymentCommand.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<List<DeploymentCommand>> getCommands(String deploymentId) async {
    final resp = await _client.get('/v1/deployments/$deploymentId/commands');
    if (!resp.isSuccess) throw Exception(_err(resp));
    return (_list(resp) ?? [])
        .map((j) => DeploymentCommand.fromJson(j as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<DeploymentCommand> getCommand(
    String deploymentId,
    String commandId,
  ) async {
    final resp = await _client.get(
      '/v1/deployments/$deploymentId/commands/$commandId',
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    return DeploymentCommand.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<List<Position>> getPositions(String deploymentId) async {
    final resp = await _client.get('/v1/deployments/$deploymentId/positions');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items
        .map((j) => Position.fromJson(j as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<List<Order>> getOrders(String deploymentId) async {
    final resp = await _client.get('/v1/deployments/$deploymentId/orders');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items.map((j) => Order.fromJson(j as Map<String, dynamic>)).toList();
  }

  @override
  Future<List<TradeHistoryItem>> getTradeHistory(String deploymentId) async {
    final resp = await _client.get(
      '/v1/deployments/$deploymentId/trade-history',
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items
        .map((j) => TradeHistoryItem.fromJson(j as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<List<DeploymentLog>> getDeploymentLogs(String deploymentId) async {
    final resp = await _client.get('/v1/deployments/$deploymentId/logs');
    if (!resp.isSuccess) throw Exception(_err(resp));
    final items = _list(resp) ?? [];
    return items
        .map((j) => DeploymentLog.fromJson(j as Map<String, dynamic>))
        .toList();
  }

  Deployment _buildDeployment(Map<String, dynamic> json) {
    return Deployment(
      id: json['id'] as String,
      status: (json['status'] as String).toLowerCase(),
      accountId: json['accountId'] as String,
      accountLabel: json['accountLabel'] as String? ?? '',
      artifactId: json['artifactId'] as String,
      artifactName:
          json['artifactName'] as String? ??
          json['originalFilename'] as String? ??
          '',
      versionId: json['versionId'] as String?,
      setFileName: json['setFileName'] as String?,
      symbol: json['symbol'] as String? ?? 'EURUSD',
      timeframe: json['timeframe'] as String? ?? 'H1',
      riskPolicyId: json['riskPolicyId'] as String?,
      lastError: json['lastError'] as String?,
      // Enumerations arrive as `ONLINE` / `RUNNING`; the screens compare
      // lower-case names.
      terminalStatus: serverEnum(json['terminalStatus']),
      eaStatus: serverEnum(json['eaStatus']),
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }

  @override
  Future<List<RiskPolicy>> getRiskPolicies({String? deploymentId}) async {
    if (deploymentId == null) return [];
    try {
      final resp = await _client.get(
        '/v1/deployments/$deploymentId/risk-policy',
      );
      if (!resp.isSuccess) return [];
      final d = resp.data as Map<String, dynamic>?;
      if (d == null) return [];
      return [RiskPolicy.fromJson(d)];
    } catch (_) {
      return [];
    }
  }

  @override
  Future<RiskPolicy> updateRiskPolicy(
    String deploymentId, {
    String? maxDrawdown,
    String? maxDailyLoss,
    bool? stopOnDrawdown,
    bool? stopOnDailyLoss,
  }) async {
    final body = <String, dynamic>{};
    if (maxDrawdown != null) body['maxAccountDrawdown'] = maxDrawdown;
    if (maxDailyLoss != null) body['maxDailyLoss'] = maxDailyLoss;
    final resp = await _client.post(
      '/v1/deployments/$deploymentId/risk-policy/update',
      body: body,
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    return RiskPolicy.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<List<RiskIncident>> getRiskIncidents({String? deploymentId}) async {
    if (deploymentId == null) return [];
    try {
      final resp = await _client.get(
        '/v1/deployments/$deploymentId/risk-incidents',
      );
      if (!resp.isSuccess) return [];
      final items = _list(resp) ?? [];
      return items
          .map((j) => RiskIncident.fromJson(j as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }

  @override
  Future<RiskIncident> getRiskIncident(
    String deploymentId,
    String incidentId,
  ) async {
    final resp = await _client.get(
      '/v1/deployments/$deploymentId/risk-incidents/$incidentId',
    );
    if (!resp.isSuccess) throw Exception(_err(resp));
    return RiskIncident.fromJson(resp.data as Map<String, dynamic>);
  }

  @override
  Future<List<NotificationItem>> getNotifications() async {
    final resp = await _client.get('/v1/notifications');
    if (!resp.isSuccess) return [];
    final items = _list(resp) ?? [];
    return items.map((j) {
      final m = j as Map<String, dynamic>;
      final deliveries = m['deliveries'] as List<dynamic>?;
      final read =
          deliveries?.any((d) {
            final dd = d as Map<String, dynamic>;
            return dd['status'] == 'READ';
          }) ??
          false;
      final deploymentId =
          (m['metadataSafe'] as Map<String, dynamic>?)?['deploymentId']
              as String?;
      return NotificationItem(
        id: m['id'] as String,
        type: m['notificationType'] as String,
        title: m['title'] as String,
        body: m['body'] as String,
        read: read,
        deploymentId: deploymentId,
        priority: (m['priority'] as String?) ?? 'NORMAL',
        deepLink: m['deepLink'] as String?,
        createdAt: DateTime.parse(m['createdAt'] as String),
      );
    }).toList();
  }

  @override
  Future<void> markNotificationRead(String id) async {
    await _client.post('/v1/notifications/$id/read');
  }

  @override
  Future<List<Map<String, String>>> getDevices() async {
    final resp = await _client.get('/v1/devices/current');
    if (!resp.isSuccess) return [];
    final d = resp.data;
    if (d is! Map) return [];
    final dataObj = d['data'] as Map<String, dynamic>?;
    if (dataObj == null) return [];
    return [
      {
        'id': dataObj['id'] as String? ?? '',
        'name': dataObj['deviceLabel'] as String? ?? '',
        'platform': dataObj['platform'] as String? ?? 'android',
        'lastSeen': dataObj['lastSeenAt'] as String? ?? '',
      },
    ];
  }

  @override
  Future<void> removeDevice(String deviceId) async {
    await _client.delete('/v1/devices/current');
  }

  @override
  Future<List<Map<String, dynamic>>> getBrokers() async {
    final resp = await _client.get('/v1/brokers');
    if (!resp.isSuccess) return [];
    return (_list(resp) ?? []).cast<Map<String, dynamic>>();
  }

  @override
  Future<List<Map<String, dynamic>>> getBrokerServers(String brokerId) async {
    final resp = await _client.get('/v1/brokers/$brokerId/servers');
    if (!resp.isSuccess) return [];
    return (_list(resp) ?? []).cast<Map<String, dynamic>>();
  }
}

class ApiRequestException implements Exception {
  final String message;

  const ApiRequestException(this.message);

  @override
  String toString() => message;
}
