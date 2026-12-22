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

abstract class ApiService {
  User? get currentUser;
  bool get isAuthenticated;

  Future<User> bootstrapDeviceWorkspace();
  Future<User> register({
    required String email,
    required String password,
    required String displayName,
  });
  Future<User> login({required String email, required String password});
  Future<void> logout();
  Future<void> verifyEmail(String code);
  Future<void> resendVerificationEmail();
  Future<void> registerDevice(String deviceId, String deviceName);
  Future<void> refreshTokens();

  Future<User> getProfile();
  Future<User> updateProfile({String? displayName});
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  });
  Future<void> updateSecuritySettings({bool? biometricEnabled});

  Future<DashboardData> getDashboard();

  Future<List<TradingAccount>> getAccounts();
  Future<TradingAccount> getAccount(String id);
  Future<TradingAccount> addAccount({
    required String label,
    required String mt5AccountNumber,
    required String broker,
    required String server,
    required String password,
  });
  Future<void> removeAccount(String id);
  Future<void> requestDemoVerification({
    required String accountId,
    required String deploymentId,
  });

  Future<List<EaArtifact>> getArtifacts();
  Future<EaArtifact> getArtifact(String id);
  Future<String> getPresignedUploadUrl({
    required String fileName,
    required int fileSize,
  });
  Future<String> getPresignedSettingsUploadUrl({
    required String fileName,
    required int fileSize,
  });
  Future<void> confirmSettingsUpload({
    required String fileName,
    required int fileSize,
  });
  Future<EaArtifact> confirmUpload({
    required String fileName,
    required int fileSize,
  });
  Future<void> deleteArtifact(String id);

  Future<ChartUploadIntent> createChartAnalysisUpload({
    required String fileName,
    required int fileSizeBytes,
    required String mimeType,
  });
  Future<ChartAnalysis> analyzeChart(String id);
  Future<List<ChartAnalysis>> getChartAnalyses();
  Future<ChartAnalysis> getChartAnalysis(String id);

  Future<List<Deployment>> getDeployments();
  Future<Deployment> getDeployment(String id);
  Future<Deployment> createDeployment({
    required String accountId,
    required String artifactId,
    String? versionId,
    String? setFileName,
    required String symbol,
    required String timeframe,
  });
  Future<RiskPolicy> createRiskPolicy(
    String deploymentId, {
    required String maxDailyLoss,
    required String maxAccountDrawdown,
  });
  // Every control action answers with the command the server admitted. It has
  // only been requested at that point: the command's own state, read back
  // until it is final, says what the terminal did with it.
  Future<DeploymentCommand> startDeployment(String id);
  Future<DeploymentCommand> stopDeployment(String id);
  Future<DeploymentCommand> restartTerminal(String id);
  Future<DeploymentCommand> disableAutomatedTrading(String id);
  Future<DeploymentCommand> closePosition(
    String deploymentId,
    String positionId,
  );
  Future<DeploymentCommand> closeAllPositions(String deploymentId);
  Future<DeploymentCommand> terminateDeployment(String id);

  /// The server's commands for a deployment, newest first.
  Future<List<DeploymentCommand>> getCommands(String deploymentId);
  Future<DeploymentCommand> getCommand(String deploymentId, String commandId);

  Future<List<Position>> getPositions(String deploymentId);
  Future<List<Order>> getOrders(String deploymentId);
  Future<List<TradeHistoryItem>> getTradeHistory(String deploymentId);
  Future<List<DeploymentLog>> getDeploymentLogs(String deploymentId);

  Future<List<RiskPolicy>> getRiskPolicies({String? deploymentId});
  Future<RiskPolicy> updateRiskPolicy(
    String deploymentId, {
    String? maxDrawdown,
    String? maxDailyLoss,
    bool? stopOnDrawdown,
    bool? stopOnDailyLoss,
  });

  Future<List<RiskIncident>> getRiskIncidents({String? deploymentId});
  Future<RiskIncident> getRiskIncident(String deploymentId, String incidentId);
  Future<List<NotificationItem>> getNotifications();
  Future<void> markNotificationRead(String id);

  Future<List<Map<String, String>>> getDevices();
  Future<void> removeDevice(String deviceId);

  Future<List<Map<String, dynamic>>> getBrokers();
  Future<List<Map<String, dynamic>>> getBrokerServers(String brokerId);
}

class MockApiService implements ApiService {
  User? _currentUser;
  final _accounts = <TradingAccount>[];
  final _artifacts = <EaArtifact>[];
  final _deployments = <Deployment>[];
  final _commands = <DeploymentCommand>[];
  final _riskPolicies = <RiskPolicy>[];
  final _incidents = <RiskIncident>[];
  final _notifications = <NotificationItem>[];
  final _chartAnalyses = <ChartAnalysis>[];
  String _nextId = '1';

  @override
  User? get currentUser => _currentUser;

  @override
  bool get isAuthenticated => _currentUser != null;

  String get _id => (_nextId = (int.parse(_nextId) + 1).toString());

  MockApiService() {
    _riskPolicies.add(
      RiskPolicy(
        id: 'rp1',
        name: 'Conservative',
        status: 'active',
        maxDrawdown: '15.00',
        maxDailyLoss: '5.00',
        maxPositionSize: '1.00',
        createdAt: DateTime.now().subtract(const Duration(days: 30)),
        updatedAt: DateTime.now(),
      ),
    );
    _riskPolicies.add(
      RiskPolicy(
        id: 'rp2',
        name: 'Moderate',
        status: 'active',
        maxDrawdown: '25.00',
        maxDailyLoss: '10.00',
        maxPositionSize: '2.00',
        createdAt: DateTime.now().subtract(const Duration(days: 25)),
        updatedAt: DateTime.now(),
      ),
    );
    _riskPolicies.add(
      RiskPolicy(
        id: 'rp3',
        name: 'Aggressive',
        status: 'active',
        maxDrawdown: '40.00',
        maxDailyLoss: '20.00',
        maxPositionSize: '5.00',
        createdAt: DateTime.now().subtract(const Duration(days: 20)),
        updatedAt: DateTime.now(),
      ),
    );

    _accounts.add(
      TradingAccount(
        id: 'acct1',
        label: 'Demo EUR',
        mt5AccountNumber: '12345678',
        broker: 'Deriv',
        server: 'Deriv-Demo',
        accountType: 'hedge',
        accountStatus: 'connected',
        currency: 'EUR',
        balance: '10450.32',
        equity: '10380.15',
        margin: '450.00',
        freeMargin: '9930.15',
        marginLevel: '2306.70',
        dailyPnl: '-120.45',
        drawdown: '2.15',
        openPositions: 3,
        lastHeartbeat: DateTime.now().subtract(const Duration(seconds: 45)),
        lastSnapshot: DateTime.now().subtract(const Duration(minutes: 5)),
        createdAt: DateTime.now().subtract(const Duration(days: 14)),
      ),
    );
    _accounts.add(
      TradingAccount(
        id: 'acct2',
        label: 'Demo USD',
        mt5AccountNumber: '87654321',
        broker: 'Deriv',
        server: 'Deriv-Demo',
        accountType: 'hedge',
        accountStatus: 'connected',
        currency: 'USD',
        balance: '25000.00',
        equity: '25120.50',
        margin: '800.00',
        freeMargin: '24320.50',
        marginLevel: '3140.06',
        dailyPnl: '+155.75',
        drawdown: '0.85',
        openPositions: 2,
        lastHeartbeat: DateTime.now().subtract(const Duration(seconds: 30)),
        lastSnapshot: DateTime.now().subtract(const Duration(minutes: 4)),
        createdAt: DateTime.now().subtract(const Duration(days: 10)),
      ),
    );

    _artifacts.add(
      EaArtifact(
        id: 'ea1',
        name: 'GridScalper Pro',
        fileName: 'GridScalper_Pro.ex5',
        fileSize: 245760,
        scanStatus: 'clean',
        scanResult: 'No threats detected',
        versions: [
          EaVersion(
            id: 'v1',
            version: '1.2.0',
            fileName: 'GridScalper_Pro_v1.2.0.ex5',
            fileSize: 245760,
            createdAt: DateTime.now().subtract(const Duration(days: 7)),
          ),
        ],
        createdAt: DateTime.now().subtract(const Duration(days: 7)),
        updatedAt: DateTime.now().subtract(const Duration(days: 7)),
      ),
    );
    _artifacts.add(
      EaArtifact(
        id: 'ea2',
        name: 'TrendFollower',
        fileName: 'TrendFollower.ex5',
        fileSize: 182400,
        scanStatus: 'clean',
        versions: [
          EaVersion(
            id: 'v2',
            version: '0.9.1',
            fileName: 'TrendFollower_v0.9.1.ex5',
            fileSize: 182400,
            createdAt: DateTime.now().subtract(const Duration(days: 3)),
          ),
        ],
        createdAt: DateTime.now().subtract(const Duration(days: 3)),
        updatedAt: DateTime.now().subtract(const Duration(days: 3)),
      ),
    );
    _artifacts.add(
      EaArtifact(
        id: 'ea3',
        name: 'MartingaleBot',
        fileName: 'MartingaleBot.ex5',
        fileSize: 198000,
        scanStatus: 'scanning',
        createdAt: DateTime.now().subtract(const Duration(minutes: 10)),
        updatedAt: DateTime.now(),
      ),
    );

    _deployments.add(
      Deployment(
        id: 'dep1',
        status: 'running',
        accountId: 'acct1',
        accountLabel: 'Demo EUR',
        artifactId: 'ea1',
        artifactName: 'GridScalper Pro',
        versionId: 'v1',
        versionLabel: '1.2.0',
        symbol: 'EURUSD',
        timeframe: 'H1',
        riskPolicyId: 'rp1',
        riskPolicyName: 'Conservative',
        terminalStatus: 'online',
        eaStatus: 'running',
        createdAt: DateTime.now().subtract(const Duration(days: 5)),
        updatedAt: DateTime.now().subtract(const Duration(seconds: 30)),
      ),
    );
    _deployments.add(
      Deployment(
        id: 'dep2',
        status: 'running',
        accountId: 'acct2',
        accountLabel: 'Demo USD',
        artifactId: 'ea2',
        artifactName: 'TrendFollower',
        versionId: 'v2',
        versionLabel: '0.9.1',
        symbol: 'GBPUSD',
        timeframe: 'H4',
        riskPolicyId: 'rp2',
        riskPolicyName: 'Moderate',
        terminalStatus: 'online',
        eaStatus: 'running',
        createdAt: DateTime.now().subtract(const Duration(days: 2)),
        updatedAt: DateTime.now().subtract(const Duration(seconds: 15)),
      ),
    );
    _deployments.add(
      Deployment(
        id: 'dep3',
        status: 'stopped',
        accountId: 'acct1',
        accountLabel: 'Demo EUR',
        artifactId: 'ea1',
        artifactName: 'GridScalper Pro',
        versionId: 'v1',
        versionLabel: '1.2.0',
        symbol: 'EURUSD',
        timeframe: 'H1',
        terminalStatus: 'online',
        eaStatus: 'stopped',
        createdAt: DateTime.now().subtract(const Duration(days: 1)),
        updatedAt: DateTime.now().subtract(const Duration(hours: 6)),
      ),
    );

    _incidents.add(
      RiskIncident(
        id: 'inc1',
        severity: 'high',
        incidentType: 'drawdown_approaching',
        status: 'acknowledged',
        description:
            'Account Demo EUR approaching max drawdown threshold (12.15% / 15.00%)',
        deploymentId: 'dep1',
        deploymentLabel: 'GridScalper Pro',
        thresholdValue: '15.00',
        actualValue: '12.15',
        createdAt: DateTime.now().subtract(const Duration(hours: 2)),
      ),
    );

    _notifications.add(
      NotificationItem(
        id: 'notif1',
        type: 'deployment_started',
        title: 'EA Deployed',
        body: 'GridScalper Pro deployed on Demo EUR (EURUSD, H1)',
        deploymentId: 'dep1',
        createdAt: DateTime.now().subtract(const Duration(days: 5)),
      ),
    );
    _notifications.add(
      NotificationItem(
        id: 'notif2',
        type: 'risk_warning',
        title: 'Drawdown Warning',
        body: 'Account Demo EUR approaching max drawdown threshold',
        deploymentId: 'dep1',
        createdAt: DateTime.now().subtract(const Duration(hours: 2)),
      ),
    );
    _notifications.add(
      NotificationItem(
        id: 'notif3',
        type: 'heartbeat_lost',
        title: 'Terminal Offline',
        body: 'Terminal for Demo EUR has not reported in 5 minutes',
        deploymentId: 'dep1',
        createdAt: DateTime.now().subtract(const Duration(minutes: 10)),
      ),
    );
  }

  @override
  Future<User> bootstrapDeviceWorkspace() async {
    _currentUser = const User(
      id: 'device-workspace',
      email: '',
      displayName: 'Mobile Trader',
      emailVerified: true,
      deviceId: 'test-device',
      deviceRegistered: true,
    );
    return _currentUser!;
  }

  @override
  Future<User> register({
    required String email,
    required String password,
    required String displayName,
  }) async {
    _currentUser = User(
      id: _id,
      email: email,
      displayName: displayName,
      emailVerified: false,
    );
    return _currentUser!;
  }

  @override
  Future<User> login({required String email, required String password}) async {
    _currentUser = User(
      id: 'u1',
      email: email,
      displayName: 'Trader',
      emailVerified: true,
      deviceRegistered: true,
    );
    return _currentUser!;
  }

  @override
  Future<void> logout() async => _currentUser = null;

  @override
  Future<void> verifyEmail(String code) async {
    _currentUser = _currentUser?.copyWith(emailVerified: true);
  }

  @override
  Future<void> resendVerificationEmail() async {}

  @override
  Future<void> registerDevice(String deviceId, String deviceName) async {
    _currentUser = _currentUser?.copyWith(
      deviceId: deviceId,
      deviceRegistered: true,
    );
  }

  @override
  Future<void> refreshTokens() async {}

  @override
  Future<User> getProfile() async => _currentUser!;

  @override
  Future<User> updateProfile({String? displayName}) async {
    _currentUser = _currentUser?.copyWith(displayName: displayName);
    return _currentUser!;
  }

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {}

  @override
  Future<void> updateSecuritySettings({bool? biometricEnabled}) async {
    _currentUser = _currentUser?.copyWith(biometricEnabled: biometricEnabled);
  }

  @override
  Future<DashboardData> getDashboard() async => DashboardData(
    activeDeployments: _deployments.where((d) => d.isActive).length,
    totalAccounts: _accounts.length,
    totalEas: _artifacts.length,
    pendingScans: _artifacts
        .where((a) => a.scanStatus == 'scanning' || a.scanStatus == 'pending')
        .length,
    openPositionsCount: _accounts.fold<int>(
      0,
      (sum, a) => sum + (a.openPositions ?? 0),
    ),
    totalEquity: '35500.65',
    totalBalance: '35450.32',
    totalDailyPnl: '+35.30',
    totalDrawdown: '1.50',
    recentAccounts: _accounts,
    activeDeploymentsList: _deployments.where((d) => d.isActive).toList(),
    timestamp: DateTime.now(),
  );

  @override
  Future<List<TradingAccount>> getAccounts() async => List.from(_accounts);

  @override
  Future<TradingAccount> getAccount(String id) async =>
      _accounts.firstWhere((a) => a.id == id);

  @override
  Future<TradingAccount> addAccount({
    required String label,
    required String mt5AccountNumber,
    required String broker,
    required String server,
    required String password,
  }) async {
    final acct = TradingAccount(
      id: _id,
      label: label,
      mt5AccountNumber: mt5AccountNumber,
      broker: broker,
      server: server,
      accountStatus: 'connecting',
      isDemo: true,
      createdAt: DateTime.now(),
    );
    _accounts.add(acct);
    return acct;
  }

  @override
  Future<void> removeAccount(String id) async =>
      _accounts.removeWhere((a) => a.id == id);

  @override
  Future<void> requestDemoVerification({
    required String accountId,
    required String deploymentId,
  }) async {
    final index = _accounts.indexWhere((account) => account.id == accountId);
    if (index < 0) throw Exception('Trading account not found');
    _accounts[index] = _accounts[index].copyWith(
      accountStatus: 'PENDING',
      verificationStatus: 'verifying',
    );
  }

  @override
  Future<List<EaArtifact>> getArtifacts() async => List.from(_artifacts);

  @override
  Future<EaArtifact> getArtifact(String id) async =>
      _artifacts.firstWhere((a) => a.id == id);

  @override
  Future<String> getPresignedUploadUrl({
    required String fileName,
    required int fileSize,
  }) async => 'https://storage.example.com/upload/${_id}_$fileName';

  @override
  Future<String> getPresignedSettingsUploadUrl({
    required String fileName,
    required int fileSize,
  }) async => 'https://storage.example.com/settings/${_id}_$fileName';

  @override
  Future<void> confirmSettingsUpload({
    required String fileName,
    required int fileSize,
  }) async {}

  @override
  Future<EaArtifact> confirmUpload({
    required String fileName,
    required int fileSize,
  }) async {
    final artifact = EaArtifact(
      id: _id,
      name: fileName.replaceAll(RegExp(r'\.ex5$'), ''),
      fileName: fileName,
      fileSize: fileSize,
      scanStatus: 'pending',
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    _artifacts.add(artifact);
    return artifact;
  }

  @override
  Future<void> deleteArtifact(String id) async =>
      _artifacts.removeWhere((a) => a.id == id);

  @override
  Future<ChartUploadIntent> createChartAnalysisUpload({
    required String fileName,
    required int fileSizeBytes,
    required String mimeType,
  }) async {
    return ChartUploadIntent(
      id: _id,
      uploadUrl: 'https://storage.example.com/chart-upload/$fileName',
      expiresAt: DateTime.now().add(const Duration(minutes: 5)),
    );
  }

  @override
  Future<ChartAnalysis> analyzeChart(String id) async {
    final now = DateTime.now();
    final analysis = ChartAnalysis(
      id: id,
      originalFilename: 'demo-chart.png',
      fileSizeBytes: 2048,
      mimeType: 'image/png',
      status: 'COMPLETED',
      schemaVersion: 'RT-CHART-ANALYSIS-1',
      isForexChart: true,
      instrument: 'EUR/USD',
      timeframe: 'H1',
      signal: 'WAIT',
      confidence: 52,
      summary:
          'The visible chart is consolidating; wait for clearer confirmation.',
      patterns: const [
        ChartPattern(
          name: 'Range consolidation',
          direction: 'NEUTRAL',
          evidence: 'Price reacts around both visible range boundaries.',
        ),
      ],
      supportLevels: const ['1.0800'],
      resistanceLevels: const ['1.0860'],
      invalidation: 'A decisive close outside the visible range.',
      riskNotes: const [
        'This screenshot-only signal does not include live market conditions.',
      ],
      limitations: const ['Only the submitted chart window was analyzed.'],
      analyzedAt: now,
      createdAt: now,
      updatedAt: now,
      version: 2,
    );
    _chartAnalyses.removeWhere((item) => item.id == id);
    _chartAnalyses.insert(0, analysis);
    return analysis;
  }

  @override
  Future<List<ChartAnalysis>> getChartAnalyses() async =>
      List.from(_chartAnalyses);

  @override
  Future<ChartAnalysis> getChartAnalysis(String id) async =>
      _chartAnalyses.firstWhere((item) => item.id == id);

  @override
  Future<List<Deployment>> getDeployments() async => List.from(_deployments);

  @override
  Future<Deployment> getDeployment(String id) async =>
      _deployments.firstWhere((d) => d.id == id);

  @override
  Future<Deployment> createDeployment({
    required String accountId,
    required String artifactId,
    String? versionId,
    String? setFileName,
    required String symbol,
    required String timeframe,
  }) async {
    final account = _accounts.firstWhere((a) => a.id == accountId);
    final artifact = _artifacts.firstWhere((a) => a.id == artifactId);
    final dep = Deployment(
      id: _id,
      status: 'pending',
      accountId: accountId,
      accountLabel: account.label,
      artifactId: artifactId,
      artifactName: artifact.name,
      versionId: versionId,
      setFileName: setFileName,
      symbol: symbol,
      timeframe: timeframe,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    _deployments.add(dep);
    return dep;
  }

  @override
  Future<RiskPolicy> createRiskPolicy(
    String deploymentId, {
    required String maxDailyLoss,
    required String maxAccountDrawdown,
  }) async {
    final policy = RiskPolicy(
      id: _id,
      name: 'Deployment limits',
      status: 'active',
      maxDrawdown: maxAccountDrawdown,
      maxDailyLoss: maxDailyLoss,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    _riskPolicies.add(policy);
    return policy;
  }

  /// Records an admitted command as the fake server would: already finished.
  DeploymentCommand _admit(String deploymentId, String type) {
    final now = DateTime.now();
    final command = DeploymentCommand(
      id: _id,
      deploymentId: deploymentId,
      commandType: type,
      status: 'succeeded',
      issuedAt: now,
      completedAt: now,
    );
    _commands.add(command);
    return command;
  }

  @override
  Future<DeploymentCommand> startDeployment(String id) async {
    final idx = _deployments.indexWhere((d) => d.id == id);
    if (idx >= 0) {
      _deployments[idx] = _deployments[idx].copyWith(
        status: 'provisioning',
        terminalStatus: 'online',
        eaStatus: 'starting',
      );
    }
    return _admit(id, 'START_EA');
  }

  @override
  Future<DeploymentCommand> stopDeployment(String id) async {
    final idx = _deployments.indexWhere((d) => d.id == id);
    if (idx >= 0) {
      _deployments[idx] = _deployments[idx].copyWith(
        status: 'stopped',
        eaStatus: 'stopped',
      );
    }
    return _admit(id, 'STOP_EA');
  }

  @override
  Future<DeploymentCommand> restartTerminal(String id) async {
    final idx = _deployments.indexWhere((d) => d.id == id);
    if (idx >= 0) {
      _deployments[idx] = _deployments[idx].copyWith(
        terminalStatus: 'restarting',
      );
    }
    return _admit(id, 'RESTART_TERMINAL');
  }

  @override
  Future<DeploymentCommand> disableAutomatedTrading(String id) async {
    final idx = _deployments.indexWhere((d) => d.id == id);
    if (idx >= 0) {
      _deployments[idx] = _deployments[idx].copyWith(eaStatus: 'disabled');
    }
    return _admit(id, 'DISABLE_AUTOMATED_TRADING');
  }

  @override
  Future<DeploymentCommand> closePosition(
    String deploymentId,
    String positionId,
  ) async => _admit(deploymentId, 'CLOSE_POSITION');

  @override
  Future<DeploymentCommand> closeAllPositions(String deploymentId) async =>
      _admit(deploymentId, 'CLOSE_ALL');

  @override
  Future<DeploymentCommand> terminateDeployment(String id) async {
    final idx = _deployments.indexWhere((d) => d.id == id);
    if (idx >= 0) {
      _deployments[idx] = _deployments[idx].copyWith(
        status: 'terminated',
        eaStatus: 'stopped',
      );
    }
    return _admit(id, 'TERMINATE_DEPLOYMENT');
  }

  @override
  Future<List<DeploymentCommand>> getCommands(String deploymentId) async =>
      _commands.reversed.where((c) => c.deploymentId == deploymentId).toList();

  @override
  Future<DeploymentCommand> getCommand(String deploymentId, String commandId) =>
      Future.value(
        _commands.firstWhere(
          (c) => c.id == commandId && c.deploymentId == deploymentId,
        ),
      );

  @override
  Future<List<Position>> getPositions(String deploymentId) async => [
    Position(
      id: 'pos1',
      ticket: '1001',
      symbol: 'EURUSD',
      type: 'buy',
      volume: 0.1,
      openPrice: '1.0850',
      currentPrice: '1.0875',
      profit: '+25.00',
      swap: '-0.50',
      openTime: DateTime.now().subtract(const Duration(hours: 12)),
    ),
    Position(
      id: 'pos2',
      ticket: '1002',
      symbol: 'GBPUSD',
      type: 'sell',
      volume: 0.15,
      openPrice: '1.2650',
      currentPrice: '1.2620',
      profit: '+45.00',
      swap: '-0.30',
      openTime: DateTime.now().subtract(const Duration(hours: 6)),
    ),
  ];

  @override
  Future<List<Order>> getOrders(String deploymentId) async => [
    Order(
      id: 'ord1',
      ticket: '2001',
      symbol: 'EURUSD',
      type: 'buy_limit',
      status: 'pending',
      volume: 0.1,
      price: '1.0800',
      stopLoss: '1.0750',
      takeProfit: '1.0950',
      createdAt: DateTime.now().subtract(const Duration(hours: 1)),
    ),
  ];

  @override
  Future<List<TradeHistoryItem>> getTradeHistory(String deploymentId) async => [
    TradeHistoryItem(
      id: 'th1',
      ticket: '3001',
      symbol: 'EURUSD',
      type: 'buy',
      volume: 0.1,
      openPrice: '1.0800',
      closePrice: '1.0850',
      profit: '+50.00',
      openTime: DateTime.now().subtract(const Duration(days: 2)),
      closeTime: DateTime.now().subtract(const Duration(days: 1)),
    ),
    TradeHistoryItem(
      id: 'th2',
      ticket: '3002',
      symbol: 'USDJPY',
      type: 'sell',
      volume: 0.05,
      openPrice: '151.50',
      closePrice: '151.00',
      profit: '+25.00',
      openTime: DateTime.now().subtract(const Duration(days: 3)),
      closeTime: DateTime.now().subtract(const Duration(days: 2)),
    ),
  ];

  @override
  Future<List<DeploymentLog>> getDeploymentLogs(String deploymentId) async => [
    DeploymentLog(
      id: 'log1',
      level: 'info',
      message: 'Deployment created',
      timestamp: DateTime.now().subtract(const Duration(days: 5)),
    ),
    DeploymentLog(
      id: 'log2',
      level: 'info',
      message: 'Terminal provisioning started',
      timestamp: DateTime.now()
          .subtract(const Duration(days: 5))
          .add(const Duration(seconds: 10)),
    ),
    DeploymentLog(
      id: 'log3',
      level: 'info',
      message: 'EA file deployed to terminal',
      timestamp: DateTime.now()
          .subtract(const Duration(days: 5))
          .add(const Duration(seconds: 30)),
    ),
    DeploymentLog(
      id: 'log4',
      level: 'info',
      message: 'EA started on EURUSD H1',
      timestamp: DateTime.now()
          .subtract(const Duration(days: 5))
          .add(const Duration(seconds: 45)),
    ),
    DeploymentLog(
      id: 'log5',
      level: 'info',
      message: 'Heartbeat received - terminal online',
      timestamp: DateTime.now().subtract(const Duration(seconds: 45)),
    ),
    DeploymentLog(
      id: 'log6',
      level: 'warning',
      message: 'Drawdown at 12.15% - approaching threshold',
      timestamp: DateTime.now().subtract(const Duration(hours: 2)),
    ),
  ];

  @override
  Future<List<RiskPolicy>> getRiskPolicies({String? deploymentId}) async =>
      List.from(_riskPolicies);

  @override
  Future<RiskPolicy> updateRiskPolicy(
    String deploymentId, {
    String? maxDrawdown,
    String? maxDailyLoss,
    bool? stopOnDrawdown,
    bool? stopOnDailyLoss,
  }) async {
    final idx = _riskPolicies.indexWhere((p) => p.id == deploymentId);
    if (idx >= 0) {
      final p = _riskPolicies[idx];
      _riskPolicies[idx] = RiskPolicy(
        id: p.id,
        name: p.name,
        status: p.status,
        maxDrawdown: maxDrawdown ?? p.maxDrawdown,
        maxDailyLoss: maxDailyLoss ?? p.maxDailyLoss,
        maxPositionSize: p.maxPositionSize,
        maxLeverage: p.maxLeverage,
        stopOnDrawdown: stopOnDrawdown ?? p.stopOnDrawdown,
        stopOnDailyLoss: stopOnDailyLoss ?? p.stopOnDailyLoss,
        createdAt: p.createdAt,
        updatedAt: DateTime.now(),
      );
    }
    return _riskPolicies.firstWhere((p) => p.id == deploymentId);
  }

  @override
  Future<List<RiskIncident>> getRiskIncidents({String? deploymentId}) async =>
      List.from(_incidents.reversed);

  @override
  Future<RiskIncident> getRiskIncident(
    String deploymentId,
    String incidentId,
  ) async => _incidents.firstWhere((i) => i.id == incidentId);

  @override
  Future<List<NotificationItem>> getNotifications() async =>
      List.from(_notifications.reversed);

  @override
  Future<void> markNotificationRead(String id) async {
    final idx = _notifications.indexWhere((n) => n.id == id);
    if (idx >= 0) {
      _notifications[idx] = _notifications[idx].copyWith(read: true);
    }
  }

  @override
  Future<List<Map<String, String>>> getDevices() async => [
    {
      'id': 'dev1',
      'name': 'Pixel 8 Pro',
      'platform': 'Android 15',
      'lastSeen': DateTime.now()
          .subtract(const Duration(minutes: 5))
          .toIso8601String(),
    },
    {
      'id': 'dev2',
      'name': 'Samsung Tablet',
      'platform': 'Android 14',
      'lastSeen': DateTime.now()
          .subtract(const Duration(days: 2))
          .toIso8601String(),
    },
  ];

  @override
  Future<void> removeDevice(String deviceId) async {}

  @override
  Future<List<Map<String, dynamic>>> getBrokers() async => [
    {'id': 'broker-1', 'name': 'Deriv', 'status': 'ACTIVE'},
  ];

  @override
  Future<List<Map<String, dynamic>>> getBrokerServers(String brokerId) async =>
      [
        {'id': 'server-1', 'name': 'Deriv-Demo', 'isDemo': true},
      ];
}
