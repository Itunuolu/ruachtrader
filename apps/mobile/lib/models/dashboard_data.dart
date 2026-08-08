import 'trading_account.dart';
import 'deployment.dart';

class DashboardData {
  final int activeDeployments;
  final int totalAccounts;
  final int totalEas;
  final int pendingScans;
  final int openPositionsCount;
  final String? totalEquity;
  final String? totalBalance;
  final String? totalDailyPnl;
  final String? totalDrawdown;
  final List<TradingAccount> recentAccounts;
  final List<Deployment> activeDeploymentsList;
  final DateTime timestamp;

  const DashboardData({
    this.activeDeployments = 0,
    this.totalAccounts = 0,
    this.totalEas = 0,
    this.pendingScans = 0,
    this.openPositionsCount = 0,
    this.totalEquity,
    this.totalBalance,
    this.totalDailyPnl,
    this.totalDrawdown,
    this.recentAccounts = const [],
    this.activeDeploymentsList = const [],
    required this.timestamp,
  });

  factory DashboardData.initial() => DashboardData(timestamp: DateTime.now());

  factory DashboardData.fromJson(Map<String, dynamic> json) => DashboardData(
    activeDeployments: json['activeDeployments'] as int? ?? 0,
    totalAccounts: json['totalAccounts'] as int? ?? 0,
    totalEas: json['totalEas'] as int? ?? 0,
    pendingScans: json['pendingScans'] as int? ?? 0,
    openPositionsCount: json['openPositionsCount'] as int? ?? 0,
    totalEquity: json['totalEquity'] as String?,
    totalBalance: json['totalBalance'] as String?,
    totalDailyPnl: json['totalDailyPnl'] as String?,
    totalDrawdown: json['totalDrawdown'] as String?,
    recentAccounts:
        (json['recentAccounts'] as List<dynamic>?)
            ?.map((a) => TradingAccount.fromJson(a as Map<String, dynamic>))
            .toList() ??
        [],
    activeDeploymentsList:
        (json['activeDeploymentsList'] as List<dynamic>?)
            ?.map((d) => Deployment.fromJson(d as Map<String, dynamic>))
            .toList() ??
        [],
    timestamp: DateTime.now(),
  );
}
