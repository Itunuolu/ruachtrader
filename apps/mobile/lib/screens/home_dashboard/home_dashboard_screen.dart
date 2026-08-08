import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/accounts_provider.dart';
import '../../providers/artifacts_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/dashboard_provider.dart';
import '../../providers/notifications_provider.dart';
import '../chart_scanner/chart_scanner_screen.dart';

class HomeDashboardScreen extends StatefulWidget {
  const HomeDashboardScreen({super.key});

  @override
  State<HomeDashboardScreen> createState() => _HomeDashboardScreenState();
}

class _HomeDashboardScreenState extends State<HomeDashboardScreen> {
  int _navIndex = 0;
  final _screens = const [
    _DashboardTab(),
    _AccountsTab(),
    _EaLibraryTab(),
    _PerformanceTab(),
    _SettingsTab(),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DashboardProvider>().loadDashboard();
      context.read<DashboardProvider>().subscribeToUpdates();
      context.read<NotificationsProvider>().loadNotifications();
    });
  }

  @override
  Widget build(BuildContext context) {
    return RuachNavigationShell(
      currentIndex: _navIndex,
      onDestinationSelected: (i) => setState(() => _navIndex = i),
      body: _screens[_navIndex],
      title: _navIndex == 0 ? 'Dashboard' : null,
    );
  }
}

class _DashboardTab extends StatelessWidget {
  const _DashboardTab();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final dash = context.watch<DashboardProvider>();
    final notif = context.watch<NotificationsProvider>();
    final data = dash.data;

    if (dash.loading) return const RuachLoadingState();
    if (dash.error != null) {
      return RuachErrorState(
        message: dash.error!,
        onRetry: () => context.read<DashboardProvider>().loadDashboard(),
      );
    }

    return RefreshIndicator(
      onRefresh: () => context.read<DashboardProvider>().loadDashboard(),
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Overview',
                  style: RuachTypography.titleLarge(isDark),
                ),
              ),
              RuachDemoAccountBadge(),
            ],
          ),
          const SizedBox(height: RuachSpacing.lg),
          Wrap(
            spacing: RuachSpacing.sm,
            runSpacing: RuachSpacing.sm,
            children: [
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Total Balance',
                  value: data.totalBalance ?? '—',
                  prefix: '\$',
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Total Equity',
                  value: data.totalEquity ?? '—',
                  prefix: '\$',
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Daily P/L',
                  value: data.totalDailyPnl ?? '—',
                  valueColor: (data.totalDailyPnl ?? '').startsWith('+')
                      ? RuachColors.success
                      : RuachColors.error,
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Drawdown',
                  value: data.totalDrawdown ?? '—',
                  suffix: '%',
                ),
              ),
            ],
          ),
          const SizedBox(height: RuachSpacing.lg),
          Row(
            children: [
              Expanded(
                child: RuachCard(
                  child: Column(
                    children: [
                      Text(
                        '${data.totalAccounts}',
                        style: RuachTypography.displayMedium(isDark),
                      ),
                      Text(
                        'Accounts',
                        style: RuachTypography.bodySmall(isDark),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: RuachSpacing.sm),
              Expanded(
                child: RuachCard(
                  child: Column(
                    children: [
                      Text(
                        '${data.totalEas}',
                        style: RuachTypography.displayMedium(isDark),
                      ),
                      Text('EAs', style: RuachTypography.bodySmall(isDark)),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: RuachSpacing.sm),
              Expanded(
                child: RuachCard(
                  child: Column(
                    children: [
                      Text(
                        '${data.activeDeployments}',
                        style: RuachTypography.displayMedium(isDark),
                      ),
                      Text('Active', style: RuachTypography.bodySmall(isDark)),
                    ],
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text(
            'Active Deployments',
            style: RuachTypography.titleMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.sm),
          if (data.activeDeploymentsList.isEmpty)
            RuachCard(
              child: Text(
                'No active deployments',
                style: RuachTypography.bodyMedium(isDark),
              ),
            )
          else
            ...data.activeDeploymentsList.map(
              (d) => RuachCard(
                onTap: () =>
                    Navigator.pushNamed(context, '/deployment/${d.id}'),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            d.artifactName,
                            style: RuachTypography.titleSmall(isDark),
                          ),
                          const SizedBox(height: RuachSpacing.xxs),
                          Text(
                            '${d.accountLabel} · ${d.symbol} ${d.timeframe}',
                            style: RuachTypography.bodySmall(isDark),
                          ),
                        ],
                      ),
                    ),
                    RuachStatusBadge(
                      label: d.eaStatus ?? d.status,
                      status: d.isActive
                          ? RuachStatus.success
                          : RuachStatus.neutral,
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: RuachSpacing.lg),
          Text('Recent Incidents', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          if (notif.incidents.isEmpty)
            RuachCard(
              child: Text(
                'No recent incidents',
                style: RuachTypography.bodyMedium(isDark),
              ),
            )
          else
            ...notif.incidents
                .take(3)
                .map(
                  (inc) => RuachCard(
                    child: Row(
                      children: [
                        Icon(
                          inc.severity == 'critical'
                              ? Icons.error
                              : Icons.warning_amber_rounded,
                          color: inc.severity == 'critical'
                              ? RuachColors.error
                              : RuachColors.warning,
                          size: 20,
                        ),
                        const SizedBox(width: RuachSpacing.sm),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                inc.incidentType.replaceAll('_', ' '),
                                style: RuachTypography.labelMedium(isDark),
                              ),
                              Text(
                                inc.description,
                                style: RuachTypography.bodySmall(isDark),
                                maxLines: 2,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
        ],
      ),
    );
  }
}

class _AccountsTab extends StatelessWidget {
  const _AccountsTab();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Accounts'),
        actions: [
          IconButton(
            icon: const Icon(Icons.add),
            onPressed: () => Navigator.pushNamed(context, '/add-account'),
          ),
        ],
      ),
      body: const _AccountsListBody(),
    );
  }
}

class _AccountsListBody extends StatefulWidget {
  const _AccountsListBody();

  @override
  State<_AccountsListBody> createState() => _AccountsListBodyState();
}

class _AccountsListBodyState extends State<_AccountsListBody> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<AccountsProvider>().loadAccounts(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final accts = context.watch<AccountsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (accts.loading) return const RuachLoadingState();
    if (accts.accounts.isEmpty) {
      return RuachEmptyState(
        message: 'No MT5 demo accounts yet.\nAdd one to get started.',
        actionLabel: 'Add Account',
        onAction: () => Navigator.pushNamed(context, '/add-account'),
      );
    }
    return RefreshIndicator(
      onRefresh: () => context.read<AccountsProvider>().loadAccounts(),
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: accts.accounts
            .map(
              (a) => RuachCard(
                onTap: () => Navigator.pushNamed(context, '/account/${a.id}'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          a.label,
                          style: RuachTypography.titleMedium(isDark),
                        ),
                        const Spacer(),
                        RuachDemoAccountBadge(),
                      ],
                    ),
                    const SizedBox(height: RuachSpacing.xs),
                    Text(
                      '${a.broker} · ${a.server}',
                      style: RuachTypography.bodySmall(isDark),
                    ),
                    const SizedBox(height: RuachSpacing.sm),
                    Row(
                      children: [
                        RuachStatusBadge(
                          label: a.accountStatus,
                          status: a.accountStatus == 'connected'
                              ? RuachStatus.success
                              : RuachStatus.warning,
                        ),
                        const Spacer(),
                        if (a.balance != null)
                          Text(
                            '\$${a.balance}',
                            style: RuachTypography.financialFigureSmall(isDark),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            )
            .toList(),
      ),
    );
  }
}

class _EaLibraryTab extends StatelessWidget {
  const _EaLibraryTab();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('EA Library'),
        actions: [
          IconButton(
            icon: const Icon(Icons.upload_file),
            onPressed: () => Navigator.pushNamed(context, '/ea-upload'),
          ),
        ],
      ),
      body: const _EaLibraryBody(),
    );
  }
}

class _EaLibraryBody extends StatefulWidget {
  const _EaLibraryBody();

  @override
  State<_EaLibraryBody> createState() => _EaLibraryBodyState();
}

class _EaLibraryBodyState extends State<_EaLibraryBody> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<ArtifactsProvider>().loadArtifacts(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final arts = context.watch<ArtifactsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (arts.loading) return const RuachLoadingState();
    if (arts.artifacts.isEmpty) {
      return RuachEmptyState(
        message: 'No Expert Advisors uploaded yet.',
        actionLabel: 'Upload EA',
        onAction: () => Navigator.pushNamed(context, '/ea-upload'),
      );
    }
    return RefreshIndicator(
      onRefresh: () => context.read<ArtifactsProvider>().loadArtifacts(),
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: arts.artifacts
            .map(
              (a) => RuachCard(
                onTap: () => Navigator.pushNamed(context, '/ea/${a.id}'),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            a.name,
                            style: RuachTypography.titleMedium(isDark),
                          ),
                          const SizedBox(height: RuachSpacing.xxs),
                          Text(
                            '${(a.fileSize / 1024).toStringAsFixed(0)} KB · ${a.versions.length} version(s)',
                            style: RuachTypography.bodySmall(isDark),
                          ),
                        ],
                      ),
                    ),
                    _scanBadge(a.scanStatus, isDark),
                  ],
                ),
              ),
            )
            .toList(),
      ),
    );
  }

  Widget _scanBadge(String status, bool isDark) {
    switch (status) {
      case 'clean':
        return RuachStatusBadge(label: 'Clean', status: RuachStatus.success);
      case 'scanning':
        return RuachStatusBadge(label: 'Scanning', status: RuachStatus.warning);
      case 'pending':
        return RuachStatusBadge(label: 'Pending', status: RuachStatus.neutral);
      case 'infected':
        return RuachStatusBadge(label: 'Threat', status: RuachStatus.error);
      case 'error':
        return RuachStatusBadge(label: 'Error', status: RuachStatus.error);
      default:
        return RuachStatusBadge(label: status, status: RuachStatus.neutral);
    }
  }
}

class _PerformanceTab extends StatelessWidget {
  const _PerformanceTab();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Performance')),
      body: const ChartScannerView(),
    );
  }
}

class _SettingsTab extends StatelessWidget {
  const _SettingsTab();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final user = context.watch<AuthProvider>().user;
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          RuachCard(
            child: Column(
              children: [
                CircleAvatar(
                  radius: 28,
                  backgroundColor: isDark
                      ? RuachColors.warmGold
                      : RuachColors.midnightBlue,
                  child: Text(
                    user?.displayName.isNotEmpty == true
                        ? user!.displayName[0].toUpperCase()
                        : 'T',
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(height: RuachSpacing.sm),
                Text(
                  user?.displayName ?? 'Trader',
                  style: RuachTypography.titleLarge(isDark),
                ),
                Text(
                  'Private device workspace',
                  style: RuachTypography.bodySmall(isDark),
                ),
              ],
            ),
          ),
          const SizedBox(height: RuachSpacing.sm),
          _menuItem(
            context,
            Icons.notifications_outlined,
            'Notifications',
            '/notifications',
          ),
          _menuItem(
            context,
            Icons.warning_amber_outlined,
            'Risk Incidents',
            '/risk-incidents',
          ),
        ],
      ),
    );
  }

  Widget _menuItem(
    BuildContext context,
    IconData icon,
    String label,
    String route,
  ) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return RuachCard(
      onTap: () => Navigator.pushNamed(context, route),
      child: Row(
        children: [
          Icon(
            icon,
            color: isDark ? RuachColors.warmGold : RuachColors.midnightBlue,
            size: 20,
          ),
          const SizedBox(width: RuachSpacing.md),
          Expanded(
            child: Text(label, style: RuachTypography.bodyLarge(isDark)),
          ),
          Icon(
            Icons.chevron_right,
            color: isDark
                ? RuachColors.textSecondaryDark
                : RuachColors.textSecondaryLight,
          ),
        ],
      ),
    );
  }
}
