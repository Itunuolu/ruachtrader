import 'server_enums.dart';

class Deployment {
  final String id;
  final String status;
  final String accountId;
  final String accountLabel;
  final String artifactId;
  final String artifactName;
  final String? versionId;
  final String? versionLabel;
  final String? setFileName;
  final String symbol;
  final String timeframe;
  final String? riskPolicyId;
  final String? riskPolicyName;
  final String? lastError;
  final String? terminalStatus;
  final String? eaStatus;
  final DateTime createdAt;
  final DateTime updatedAt;

  const Deployment({
    required this.id,
    required this.status,
    required this.accountId,
    required this.accountLabel,
    required this.artifactId,
    required this.artifactName,
    this.versionId,
    this.versionLabel,
    this.setFileName,
    this.symbol = 'EURUSD',
    this.timeframe = 'H1',
    this.riskPolicyId,
    this.riskPolicyName,
    this.lastError,
    this.terminalStatus,
    this.eaStatus,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Deployment.fromJson(Map<String, dynamic> json) => Deployment(
    id: json['id'] as String,
    status: json['status'] as String,
    accountId: json['accountId'] as String,
    accountLabel: json['accountLabel'] as String? ?? '',
    artifactId: json['artifactId'] as String,
    artifactName: json['artifactName'] as String? ?? '',
    versionId: json['versionId'] as String?,
    versionLabel: json['versionLabel'] as String?,
    setFileName: json['setFileName'] as String?,
    symbol: json['symbol'] as String? ?? 'EURUSD',
    timeframe: json['timeframe'] as String? ?? 'H1',
    riskPolicyId: json['riskPolicyId'] as String?,
    riskPolicyName: json['riskPolicyName'] as String?,
    lastError: json['lastError'] as String?,
    terminalStatus: serverEnum(json['terminalStatus']),
    eaStatus: serverEnum(json['eaStatus']),
    createdAt: DateTime.parse(json['createdAt'] as String),
    updatedAt: DateTime.parse(json['updatedAt'] as String),
  );

  Deployment copyWith({
    String? id,
    String? status,
    String? accountId,
    String? accountLabel,
    String? artifactId,
    String? artifactName,
    String? versionId,
    String? versionLabel,
    String? setFileName,
    String? symbol,
    String? timeframe,
    String? riskPolicyId,
    String? riskPolicyName,
    String? lastError,
    String? terminalStatus,
    String? eaStatus,
  }) => Deployment(
    id: id ?? this.id,
    status: status ?? this.status,
    accountId: accountId ?? this.accountId,
    accountLabel: accountLabel ?? this.accountLabel,
    artifactId: artifactId ?? this.artifactId,
    artifactName: artifactName ?? this.artifactName,
    versionId: versionId ?? this.versionId,
    versionLabel: versionLabel ?? this.versionLabel,
    setFileName: setFileName ?? this.setFileName,
    symbol: symbol ?? this.symbol,
    timeframe: timeframe ?? this.timeframe,
    riskPolicyId: riskPolicyId ?? this.riskPolicyId,
    riskPolicyName: riskPolicyName ?? this.riskPolicyName,
    lastError: lastError ?? this.lastError,
    terminalStatus: terminalStatus ?? this.terminalStatus,
    eaStatus: eaStatus ?? this.eaStatus,
    createdAt: createdAt,
    updatedAt: updatedAt,
  );

  bool get isActive => status == 'running';
  bool get isStopped => status == 'stopped' || status == 'terminated';
  bool get isTerminated => status == 'terminated';
  bool get isFailed => status == 'failed';
  bool get isPending => status == 'pending' || status == 'provisioning';

  // Which controls to offer follows the server's own command rules (the
  // API's `COMMAND_STATE_PRECONDITIONS`): an action offered in a state the
  // server refuses can only ever be refused.

  /// `STOP_EA`, `DISABLE_AUTOMATED_TRADING` and `CLOSE_ALL` are admitted while
  /// the deployment is running or quarantined.
  bool get isLive => status == 'running' || status == 'quarantined';

  /// `START_EA` is admitted only for a stopped deployment.
  bool get canStartEa => status == 'stopped';

  /// `RESTART_TERMINAL` is admitted for a running or stopped deployment.
  bool get canRestartTerminal => status == 'running' || status == 'stopped';

  /// A deployment is ended from every state except running (stop it first)
  /// and terminated.
  bool get canTerminate =>
      status == 'pending' ||
      status == 'provisioning' ||
      status == 'stopped' ||
      status == 'quarantined' ||
      status == 'failed';
}

class Position {
  final String id;
  final String ticket;
  final String symbol;
  final String type;
  final double volume;
  final String openPrice;
  final String currentPrice;
  final String profit;
  final String swap;
  final DateTime openTime;

  const Position({
    required this.id,
    required this.ticket,
    required this.symbol,
    required this.type,
    required this.volume,
    required this.openPrice,
    required this.currentPrice,
    required this.profit,
    required this.swap,
    required this.openTime,
  });

  factory Position.fromJson(Map<String, dynamic> json) => Position(
    id: json['id'] as String,
    ticket: json['ticket'] as String,
    symbol: json['symbol'] as String,
    type: json['type'] as String,
    volume: (json['volume'] as num).toDouble(),
    openPrice: json['openPrice'] as String,
    currentPrice: json['currentPrice'] as String,
    profit: json['profit'] as String,
    swap: json['swap'] as String,
    openTime: DateTime.parse(json['openTime'] as String),
  );
}

class Order {
  final String id;
  final String ticket;
  final String symbol;
  final String type;
  final String status;
  final double volume;
  final String price;
  final String? stopLoss;
  final String? takeProfit;
  final DateTime createdAt;

  const Order({
    required this.id,
    required this.ticket,
    required this.symbol,
    required this.type,
    required this.status,
    required this.volume,
    required this.price,
    this.stopLoss,
    this.takeProfit,
    required this.createdAt,
  });

  factory Order.fromJson(Map<String, dynamic> json) => Order(
    id: json['id'] as String,
    ticket: json['ticket'] as String,
    symbol: json['symbol'] as String,
    type: json['type'] as String,
    status: json['status'] as String,
    volume: (json['volume'] as num).toDouble(),
    price: json['price'] as String,
    stopLoss: json['stopLoss'] as String?,
    takeProfit: json['takeProfit'] as String?,
    createdAt: DateTime.parse(json['createdAt'] as String),
  );
}

class TradeHistoryItem {
  final String id;
  final String ticket;
  final String symbol;
  final String type;
  final double volume;
  final String openPrice;
  final String closePrice;
  final String profit;
  final DateTime openTime;
  final DateTime closeTime;
  final String? comment;

  const TradeHistoryItem({
    required this.id,
    required this.ticket,
    required this.symbol,
    required this.type,
    required this.volume,
    required this.openPrice,
    required this.closePrice,
    required this.profit,
    required this.openTime,
    required this.closeTime,
    this.comment,
  });

  factory TradeHistoryItem.fromJson(Map<String, dynamic> json) =>
      TradeHistoryItem(
        id: json['id'] as String,
        ticket: json['ticket'] as String,
        symbol: json['symbol'] as String,
        type: json['type'] as String,
        volume: (json['volume'] as num).toDouble(),
        openPrice: json['openPrice'] as String,
        closePrice: json['closePrice'] as String,
        profit: json['profit'] as String,
        openTime: DateTime.parse(json['openTime'] as String),
        closeTime: DateTime.parse(json['closeTime'] as String),
        comment: json['comment'] as String?,
      );
}
