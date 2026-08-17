import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../components/formatters.dart';
import '../../design_system.dart';
import '../../providers/accounts_provider.dart';
import '../../providers/deployments_provider.dart';

class AccountDetailsScreen extends StatefulWidget {
  final String accountId;
  const AccountDetailsScreen({super.key, required this.accountId});

  @override
  State<AccountDetailsScreen> createState() => _AccountDetailsScreenState();
}

class _AccountDetailsScreenState extends State<AccountDetailsScreen> {
  bool _requestingVerification = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AccountsProvider>().selectAccount(widget.accountId);
      context.read<DeploymentsProvider>().loadDeployments();
    });
  }

  @override
  Widget build(BuildContext context) {
    final accts = context.watch<AccountsProvider>();
    final deps = context.watch<DeploymentsProvider>();
    final a = accts.selected;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (a == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Account')),
        body: const RuachLoadingState(),
      );
    }

    final accountDeps = deps.deployments
        .where((d) => d.accountId == a.id)
        .toList();
    final eligibleDeployments = accountDeps
        .where((d) => d.status == 'stopped' || d.status == 'quarantined')
        .toList();
    final verificationIsComplete = a.verificationStatus == 'verified_demo';

    return Scaffold(
      appBar: AppBar(title: Text(a.label)),
      body: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          Row(
            children: [
              // Flexed against the DEMO badge: 'Account Status' at titleMedium
              // plus the badge exceeded 328dp at a large font, and a bare Spacer
              // gave the heading nothing to shrink into.
              Expanded(
                child: Text(
                  'Account Status',
                  style: RuachTypography.titleMedium(isDark),
                ),
              ),
              const SizedBox(width: RuachSpacing.sm),
              RuachDemoAccountBadge(),
            ],
          ),
          const SizedBox(height: RuachSpacing.md),
          RuachStatusBadge(
            label: a.accountStatus,
            status: a.accountStatus == 'connected'
                ? RuachStatus.success
                : RuachStatus.warning,
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text('Details', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          RuachCard(
            child: Column(
              children: [
                RuachDetailRow(
                  label: 'Account Number',
                  value: '#${a.mt5AccountNumber}',
                ),
                RuachDetailRow(label: 'Broker', value: a.broker),
                RuachDetailRow(label: 'Server', value: a.server),
                if (a.accountType != null)
                  RuachDetailRow(label: 'Type', value: a.accountType!),
                if (a.currency != null)
                  RuachDetailRow(label: 'Currency', value: a.currency!),
              ],
            ),
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text(
            'Deriv Demo Verification',
            style: RuachTypography.titleMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.sm),
          RuachCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                RuachStatusBadge(
                  label: a.verificationStatus.replaceAll('_', ' '),
                  status: verificationIsComplete
                      ? RuachStatus.success
                      : a.verificationStatus == 'rejected'
                      ? RuachStatus.error
                      : RuachStatus.warning,
                ),
                const SizedBox(height: RuachSpacing.sm),
                Text(
                  verificationIsComplete
                      ? 'The assigned terminal and a separate verifier matched this Deriv demo account.'
                      : 'Two separate MT5 observations must confirm Deriv-Demo, demo trade mode, and hedging mode.',
                  style: RuachTypography.bodySmall(isDark),
                ),
                if (a.verificationReason != null) ...[
                  const SizedBox(height: RuachSpacing.sm),
                  Text(
                    'Reason: ${a.verificationReason!.replaceAll('_', ' ')}',
                    style: RuachTypography.bodySmall(
                      isDark,
                    ).copyWith(color: RuachColors.error),
                  ),
                ],
                if (!verificationIsComplete) ...[
                  const SizedBox(height: RuachSpacing.md),
                  if (eligibleDeployments.isEmpty)
                    const RuachWarningBanner(
                      severity: RuachBannerSeverity.info,
                      message:
                          'Provision this account to a stopped deployment before requesting dual verification.',
                    )
                  else
                    RuachPrimaryButton(
                      label: a.verificationStatus == 'verifying'
                          ? 'Retry Demo Verification'
                          : 'Verify Deriv Demo',
                      loading: _requestingVerification,
                      onPressed: () => _requestVerification(
                        a.id,
                        eligibleDeployments.first.id,
                      ),
                    ),
                ],
              ],
            ),
          ),
          if (a.balance != null) ...[
            const SizedBox(height: RuachSpacing.lg),
            Text('Metrics', style: RuachTypography.titleMedium(isDark)),
            const SizedBox(height: RuachSpacing.sm),
            Wrap(
              spacing: RuachSpacing.sm,
              runSpacing: RuachSpacing.sm,
              children: [
                SizedBox(
                  width: 170,
                  child: RuachMetricCard(
                    label: 'Balance',
                    value: a.balance!,
                    prefix: a.currency == 'EUR' ? '\u20AC' : '\$',
                  ),
                ),
                SizedBox(
                  width: 170,
                  child: RuachMetricCard(
                    label: 'Equity',
                    value: a.equity ?? '—',
                    prefix: a.currency == 'EUR' ? '\u20AC' : '\$',
                  ),
                ),
                SizedBox(
                  width: 170,
                  child: RuachMetricCard(
                    label: 'Margin',
                    value: a.margin ?? '—',
                    prefix: a.currency == 'EUR' ? '\u20AC' : '\$',
                  ),
                ),
                SizedBox(
                  width: 170,
                  child: RuachMetricCard(
                    label: 'Free Margin',
                    value: a.freeMargin ?? '—',
                    prefix: a.currency == 'EUR' ? '\u20AC' : '\$',
                  ),
                ),
                if (a.marginLevel != null)
                  SizedBox(
                    width: 170,
                    child: RuachMetricCard(
                      label: 'Margin Level',
                      value: a.marginLevel!,
                      suffix: '%',
                    ),
                  ),
                if (a.dailyPnl != null)
                  SizedBox(
                    width: 170,
                    child: RuachMetricCard(
                      label: 'Daily P/L',
                      value: a.dailyPnl!,
                      valueColor: (a.dailyPnl ?? '').startsWith('+')
                          ? RuachColors.success
                          : RuachColors.error,
                    ),
                  ),
                if (a.drawdown != null)
                  SizedBox(
                    width: 170,
                    child: RuachMetricCard(
                      label: 'Drawdown',
                      value: a.drawdown!,
                      suffix: '%',
                    ),
                  ),
                if (a.openPositions != null)
                  SizedBox(
                    width: 170,
                    child: RuachMetricCard(
                      label: 'Open Positions',
                      value: '${a.openPositions}',
                    ),
                  ),
              ],
            ),
          ],
          if (a.lastHeartbeat != null || a.lastSnapshot != null) ...[
            const SizedBox(height: RuachSpacing.lg),
            Text('Activity', style: RuachTypography.titleMedium(isDark)),
            const SizedBox(height: RuachSpacing.sm),
            RuachCard(
              child: Column(
                children: [
                  if (a.lastHeartbeat != null)
                    RuachDetailRow(
                      label: 'Last Heartbeat',
                      value: formatRelativeTime(
                        a.lastHeartbeat!,
                        withSeconds: true,
                      ),
                    ),
                  if (a.lastSnapshot != null)
                    RuachDetailRow(
                      label: 'Last Snapshot',
                      value: formatRelativeTime(
                        a.lastSnapshot!,
                        withSeconds: true,
                      ),
                    ),
                ],
              ),
            ),
          ],
          const SizedBox(height: RuachSpacing.lg),
          Text('Deployments', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          if (accountDeps.isEmpty)
            RuachCard(
              child: Text(
                'No deployments on this account',
                style: RuachTypography.bodyMedium(isDark),
              ),
            )
          else
            ...accountDeps.map(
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
                          Text(
                            '${d.symbol} ${d.timeframe}',
                            style: RuachTypography.bodySmall(isDark),
                          ),
                        ],
                      ),
                    ),
                    RuachStatusBadge(
                      label: d.status,
                      status: d.isActive
                          ? RuachStatus.success
                          : d.isFailed
                          ? RuachStatus.error
                          : RuachStatus.neutral,
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: RuachSpacing.xl),
          Text('Account Metrics', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          RuachSecondaryButton(
            label: 'View Account Metrics',
            onPressed: () =>
                Navigator.pushNamed(context, '/account-metrics/${a.id}'),
          ),
          const SizedBox(height: RuachSpacing.xl),
          RuachDestructiveButton(
            label: 'Remove Account',
            onPressed: () async {
              final confirmed = await showRuachConfirmation(
                context: context,
                title: 'Remove Account',
                message: 'Are you sure you want to remove this demo account?',
                confirmLabel: 'Remove',
                destructive: true,
              );
              if (confirmed == true && context.mounted) {
                await context.read<AccountsProvider>().removeAccount(
                  widget.accountId,
                );
                if (context.mounted) Navigator.pop(context);
              }
            },
          ),
        ],
      ),
    );
  }

  Future<void> _requestVerification(
    String accountId,
    String deploymentId,
  ) async {
    setState(() => _requestingVerification = true);
    final accepted = await context
        .read<AccountsProvider>()
        .requestDemoVerification(
          accountId: accountId,
          deploymentId: deploymentId,
        );
    if (!mounted) return;
    setState(() => _requestingVerification = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          accepted
              ? 'Dual Deriv demo verification requested. Both MT5 hosts must respond before the challenge expires.'
              : (context.read<AccountsProvider>().error ??
                    'Demo verification could not be requested.'),
        ),
      ),
    );
  }
}
