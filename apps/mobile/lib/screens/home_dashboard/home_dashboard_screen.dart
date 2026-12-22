import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../components/file_size.dart';
import '../../components/formatters.dart';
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
    _ScannerTab(),
    _SettingsTab(),
  ];

  // Kept from the first frame so the refresh can be stopped on dispose,
  // when the context can no longer be used to look the provider up.
  DashboardProvider? _dashboard;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _dashboard = context.read<DashboardProvider>()
        ..loadDashboard()
        // The dashboard keeps current by being re-read from the server
        // while it is on screen.
        ..startAutoRefresh();
      context.read<NotificationsProvider>().loadNotifications();
    });
  }

  @override
  void dispose() {
    _dashboard?.stopAutoRefresh();
    super.dispose();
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
          // A fixed 170dp card needs 348dp for two across, 20dp more than a
          // 360dp phone leaves after screen padding, so the intended 2x2 grid
          // collapsed to one column with a 158dp dead gutter beside it. Sizing
          // the cards from the real constraints fits two on a phone and up to
          // four on a tablet.
          LayoutBuilder(
            builder: (context, constraints) {
              const minCardWidth = 150.0;
              final columns =
                  (constraints.maxWidth / (minCardWidth + RuachSpacing.sm))
                      .floor()
                      .clamp(2, 4);
              final cardWidth =
                  (constraints.maxWidth - RuachSpacing.sm * (columns - 1)) /
                  columns;
              final cards = <RuachMetricCard>[
                RuachMetricCard(
                  label: 'Total Balance',
                  value: data.totalBalance ?? '—',
                  // A currency symbol on the em-dash placeholder reads as a
                  // broken value rather than an absent one.
                  prefix: data.totalBalance == null ? null : '\$',
                ),
                RuachMetricCard(
                  label: 'Total Equity',
                  value: data.totalEquity ?? '—',
                  prefix: data.totalEquity == null ? null : '\$',
                ),
                RuachMetricCard(
                  label: 'Daily P/L',
                  value: data.totalDailyPnl ?? '—',
                  valueColor: _pnlColor(data.totalDailyPnl),
                ),
                RuachMetricCard(
                  label: 'Drawdown',
                  value: data.totalDrawdown ?? '—',
                  suffix: data.totalDrawdown == null ? null : '%',
                ),
              ];
              return Wrap(
                spacing: RuachSpacing.sm,
                runSpacing: RuachSpacing.sm,
                children: cards
                    .map((c) => SizedBox(width: cardWidth, child: c))
                    .toList(),
              );
            },
          ),
          const SizedBox(height: RuachSpacing.lg),
          // `stretch` gives the three cards a common height so their borders
          // line up when one label wraps and the others don't. It needs a
          // bounded cross-axis extent to stretch to, and a Row inside a ListView
          // has none — without IntrinsicHeight the stretch resolves to
          // h=Infinity and layout asserts.
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: _StatCard(
                    count: data.totalAccounts,
                    label: pluralize(data.totalAccounts, 'Account'),
                  ),
                ),
                const SizedBox(width: RuachSpacing.sm),
                Expanded(
                  child: _StatCard(
                    count: data.totalEas,
                    label: pluralize(data.totalEas, 'EA'),
                  ),
                ),
                const SizedBox(width: RuachSpacing.sm),
                Expanded(
                  child: _StatCard(
                    count: data.activeDeployments,
                    label: 'Active',
                  ),
                ),
              ],
            ),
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

  /// Colours a signed profit-and-loss figure, or leaves it neutral.
  ///
  /// `startsWith('+') ? success : error` was a two-way test on three-way data,
  /// so a flat "0" — and the "—" placeholder — rendered in loss red. Anything
  /// that is not demonstrably a gain or a loss keeps the default text colour.
  Color? _pnlColor(String? raw) {
    final value = raw?.trim() ?? '';
    if (value.isEmpty || value == '—') return null;
    if (value.startsWith('+')) return RuachColors.success;
    if (value.startsWith('-')) return RuachColors.error;
    final parsed = double.tryParse(value.replaceAll(',', ''));
    if (parsed == null || parsed == 0) return null;
    return parsed > 0 ? RuachColors.success : RuachColors.error;
  }
}

/// A count-over-label tile in the dashboard's three-across summary row.
///
/// Each tile gets a third of the screen — about 102dp on a 360dp phone — so at
/// a 1.5x system font scale "Accounts" no longer fits and was clipped by the
/// card. Scaling both lines down to the available width keeps the whole word
/// readable at any font scale, the same guard `RuachMetricCard` already applies
/// to its figure.
class _StatCard extends StatelessWidget {
  const _StatCard({required this.count, required this.label});

  final int count;
  final String label;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return RuachCard(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text('$count', style: RuachTypography.displayMedium(isDark)),
          ),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              label,
              style: RuachTypography.bodySmall(isDark),
              maxLines: 1,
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
                            '${formatArtifactFileSize(a.fileSize)} · '
                            '${countLabel(a.versions.length, 'version')}',
                            style: RuachTypography.bodySmall(isDark),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: RuachSpacing.sm),
                    RuachScanStatusBadge(scanStatus: a.scanStatus),
                  ],
                ),
              ),
            )
            .toList(),
      ),
    );
  }
}

/// Hosts the chart scanner. Named for what it shows: this tab was labelled
/// "Performance" but has never rendered account performance.
class _ScannerTab extends StatelessWidget {
  const _ScannerTab();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Chart Scanner')),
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
          _menuItem(context, Icons.person_outline, 'Profile', '/profile'),
          _menuItem(
            context,
            Icons.notifications_outlined,
            'Notifications',
            '/notifications',
          ),
          // Reachable at last: /devices and /security-settings were routed but
          // had no entry point anywhere in the app, so device revocation and
          // the security controls could only be reached by deep link.
          _menuItem(context, Icons.devices_outlined, 'Devices', '/devices'),
          _menuItem(
            context,
            Icons.shield_outlined,
            'Security',
            '/security-settings',
          ),
          _menuItem(
            context,
            Icons.warning_amber_outlined,
            'Risk Incidents',
            '/risk-incidents',
          ),
          const SizedBox(height: RuachSpacing.sm),
          RuachCard(
            onTap: () => _resetSession(context),
            child: Row(
              children: [
                Icon(
                  Icons.logout,
                  color: isDark
                      ? RuachColors.warmGold
                      : RuachColors.midnightBlue,
                  size: 20,
                ),
                const SizedBox(width: RuachSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Reset session',
                        style: RuachTypography.bodyLarge(isDark),
                      ),
                      Text(
                        'Clear this device token and reconnect',
                        style: RuachTypography.bodySmall(isDark),
                      ),
                    ],
                  ),
                ),
                Icon(
                  Icons.chevron_right,
                  color: isDark
                      ? RuachColors.textSecondaryDark
                      : RuachColors.textSecondaryLight,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _resetSession(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Reset session?'),
        content: const Text(
          'This revokes the current session and reconnects this device. '
          'Your demo accounts and uploaded EAs stay in your workspace.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Reset'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;

    try {
      await context.read<AuthProvider>().logout();
    } catch (_) {
      // The provider has already cleared local state in its finally block.
      // The splash screen will show the connection error and offer Retry.
    }
    if (!context.mounted) return;
    Navigator.pushNamedAndRemoveUntil(context, '/', (_) => false);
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
