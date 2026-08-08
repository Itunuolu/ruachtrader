class TradingAccount {
  final String id;
  final String label;
  final String mt5AccountNumber;
  final String broker;
  final String server;
  final String? accountType;
  final String accountStatus;
  final String verificationStatus;
  final String? verificationReason;
  final DateTime? verifiedAt;
  final String? currency;
  final String? balance;
  final String? equity;
  final String? margin;
  final String? freeMargin;
  final String? marginLevel;
  final String? dailyPnl;
  final String? drawdown;
  final int? openPositions;
  final DateTime? lastHeartbeat;
  final DateTime? lastSnapshot;
  final bool isDemo;
  final DateTime createdAt;

  const TradingAccount({
    required this.id,
    required this.label,
    required this.mt5AccountNumber,
    required this.broker,
    required this.server,
    this.accountType,
    this.accountStatus = 'pending',
    this.verificationStatus = 'pending',
    this.verificationReason,
    this.verifiedAt,
    this.currency,
    this.balance,
    this.equity,
    this.margin,
    this.freeMargin,
    this.marginLevel,
    this.dailyPnl,
    this.drawdown,
    this.openPositions,
    this.lastHeartbeat,
    this.lastSnapshot,
    this.isDemo = true,
    required this.createdAt,
  });

  factory TradingAccount.fromJson(Map<String, dynamic> json) => TradingAccount(
    id: json['id'] as String,
    label:
        json['label'] as String? ??
        json['accountLabel'] as String? ??
        'Account ${json['mt5AccountNumber'] ?? json['accountNumber']}',
    mt5AccountNumber: (json['mt5AccountNumber'] ?? json['accountNumber'])
        .toString(),
    broker: json['broker'] as String? ?? '',
    server: json['server'] as String? ?? '',
    accountType: json['accountType'] as String?,
    accountStatus: json['accountStatus'] as String? ?? 'pending',
    verificationStatus: (json['verificationStatus'] as String? ?? 'pending')
        .toLowerCase(),
    verificationReason: json['rejectedReasonCode'] as String?,
    verifiedAt: json['verifiedAt'] != null
        ? DateTime.parse(json['verifiedAt'] as String)
        : null,
    currency: json['currency'] as String?,
    balance: json['balance'] as String?,
    equity: json['equity'] as String?,
    margin: json['margin'] as String?,
    freeMargin: json['freeMargin'] as String?,
    marginLevel: json['marginLevel'] as String?,
    dailyPnl: json['dailyPnl'] as String?,
    drawdown: json['drawdown'] as String?,
    openPositions: json['openPositions'] as int?,
    lastHeartbeat: json['lastHeartbeat'] != null
        ? DateTime.parse(json['lastHeartbeat'] as String)
        : null,
    lastSnapshot: json['lastSnapshot'] != null
        ? DateTime.parse(json['lastSnapshot'] as String)
        : null,
    isDemo: json['isDemo'] as bool? ?? true,
    createdAt: DateTime.parse(json['createdAt'] as String),
  );

  TradingAccount copyWith({
    String? id,
    String? label,
    String? mt5AccountNumber,
    String? broker,
    String? server,
    String? accountType,
    String? accountStatus,
    String? verificationStatus,
    String? verificationReason,
    DateTime? verifiedAt,
    String? currency,
    String? balance,
    String? equity,
    String? margin,
    String? freeMargin,
    String? marginLevel,
    String? dailyPnl,
    String? drawdown,
    int? openPositions,
    DateTime? lastHeartbeat,
    DateTime? lastSnapshot,
    bool? isDemo,
  }) => TradingAccount(
    id: id ?? this.id,
    label: label ?? this.label,
    mt5AccountNumber: mt5AccountNumber ?? this.mt5AccountNumber,
    broker: broker ?? this.broker,
    server: server ?? this.server,
    accountType: accountType ?? this.accountType,
    accountStatus: accountStatus ?? this.accountStatus,
    verificationStatus: verificationStatus ?? this.verificationStatus,
    verificationReason: verificationReason ?? this.verificationReason,
    verifiedAt: verifiedAt ?? this.verifiedAt,
    currency: currency ?? this.currency,
    balance: balance ?? this.balance,
    equity: equity ?? this.equity,
    margin: margin ?? this.margin,
    freeMargin: freeMargin ?? this.freeMargin,
    marginLevel: marginLevel ?? this.marginLevel,
    dailyPnl: dailyPnl ?? this.dailyPnl,
    drawdown: drawdown ?? this.drawdown,
    openPositions: openPositions ?? this.openPositions,
    lastHeartbeat: lastHeartbeat ?? this.lastHeartbeat,
    lastSnapshot: lastSnapshot ?? this.lastSnapshot,
    isDemo: isDemo ?? this.isDemo,
    createdAt: createdAt,
  );
}
