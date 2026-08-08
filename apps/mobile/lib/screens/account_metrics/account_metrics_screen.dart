import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/accounts_provider.dart';

class AccountMetricsScreen extends StatefulWidget {
  final String accountId;
  const AccountMetricsScreen({super.key, required this.accountId});

  @override
  State<AccountMetricsScreen> createState() => _AccountMetricsScreenState();
}

class _AccountMetricsScreenState extends State<AccountMetricsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<AccountsProvider>().selectAccount(widget.accountId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final accts = context.watch<AccountsProvider>();
    final a = accts.selected;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (a == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Account Metrics')),
        body: const RuachLoadingState(),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text('${a.label} Metrics')),
      body: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          Row(
            children: [
              Text(
                'Terminal Status',
                style: RuachTypography.titleMedium(isDark),
              ),
              const Spacer(),
              RuachDemoAccountBadge(),
            ],
          ),
          const SizedBox(height: RuachSpacing.sm),
          Row(
            children: [
              RuachStatusBadge(
                label: 'Terminal: ${a.accountStatus}',
                status: a.accountStatus == 'connected'
                    ? RuachStatus.success
                    : RuachStatus.error,
              ),
              const SizedBox(width: RuachSpacing.sm),
              if (a.lastHeartbeat != null)
                Text(
                  'Last heartbeat: ${_formatTime(a.lastHeartbeat!)}',
                  style: RuachTypography.bodySmall(isDark),
                ),
            ],
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text('Account', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          RuachCard(
            child: Column(
              children: [
                _row('Type', a.accountType ?? '—', isDark),
                _row('Broker', a.broker, isDark),
                _row('Currency', a.currency ?? '—', isDark),
              ],
            ),
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text('Financial Metrics', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          Wrap(
            spacing: RuachSpacing.sm,
            runSpacing: RuachSpacing.sm,
            children: [
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Balance',
                  value: a.balance ?? '—',
                  prefix: '\$',
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Equity',
                  value: a.equity ?? '—',
                  prefix: '\$',
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Margin',
                  value: a.margin ?? '—',
                  prefix: '\$',
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Free Margin',
                  value: a.freeMargin ?? '—',
                  prefix: '\$',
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
            ],
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text('Performance', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          Wrap(
            spacing: RuachSpacing.sm,
            runSpacing: RuachSpacing.sm,
            children: [
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Daily P/L',
                  value: a.dailyPnl ?? '—',
                  valueColor: (a.dailyPnl ?? '').startsWith('+')
                      ? RuachColors.success
                      : (a.dailyPnl ?? '').startsWith('-')
                      ? RuachColors.error
                      : null,
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Drawdown',
                  value: a.drawdown ?? '—',
                  suffix: '%',
                ),
              ),
              SizedBox(
                width: 170,
                child: RuachMetricCard(
                  label: 'Open Positions',
                  value: '${a.openPositions ?? 0}',
                ),
              ),
            ],
          ),
          if (a.lastSnapshot != null) ...[
            const SizedBox(height: RuachSpacing.lg),
            Text('Last Snapshot', style: RuachTypography.titleMedium(isDark)),
            const SizedBox(height: RuachSpacing.sm),
            RuachCard(
              child: Text(
                _formatTime(a.lastSnapshot!),
                style: RuachTypography.bodyMedium(isDark),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _row(String label, String value, bool isDark) => Padding(
    padding: const EdgeInsets.symmetric(vertical: RuachSpacing.xxs),
    child: Row(
      children: [
        Text(label, style: RuachTypography.bodySmall(isDark)),
        const Spacer(),
        Text(value, style: RuachTypography.bodyMedium(isDark)),
      ],
    ),
  );

  String _formatTime(DateTime dt) {
    final diff = DateTime.now().difference(dt);
    if (diff.inSeconds < 60) return '${diff.inSeconds}s ago';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    return '${diff.inDays}d ago';
  }
}
