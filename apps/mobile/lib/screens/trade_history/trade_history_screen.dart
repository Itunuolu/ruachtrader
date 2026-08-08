import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class TradeHistoryScreen extends StatefulWidget {
  final String deploymentId;
  const TradeHistoryScreen({super.key, required this.deploymentId});

  @override
  State<TradeHistoryScreen> createState() => _TradeHistoryScreenState();
}

class _TradeHistoryScreenState extends State<TradeHistoryScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<DeploymentsProvider>().loadTradeHistory(
        widget.deploymentId,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = context.watch<DeploymentsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Trade History')),
      body: deps.tradeHistory.isEmpty
          ? const RuachEmptyState(message: 'No trade history')
          : ListView(
              padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
              children: deps.tradeHistory
                  .map(
                    (t) => RuachCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(
                                '#${t.ticket}',
                                style: RuachTypography.labelMedium(isDark),
                              ),
                              const Spacer(),
                              RuachStatusBadge(
                                label: t.type.toUpperCase(),
                                status: RuachStatus.neutral,
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.sm),
                          Row(
                            children: [
                              Expanded(child: _row('Symbol', t.symbol, isDark)),
                              Expanded(
                                child: _row(
                                  'Volume',
                                  t.volume.toString(),
                                  isDark,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.xs),
                          Row(
                            children: [
                              Expanded(
                                child: _row('Open', t.openPrice, isDark),
                              ),
                              Expanded(
                                child: _row('Close', t.closePrice, isDark),
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.xs),
                          Row(
                            children: [
                              Expanded(
                                child: _row(
                                  'Profit',
                                  t.profit,
                                  isDark,
                                  valueColor: t.profit.startsWith('+')
                                      ? RuachColors.success
                                      : (t.profit.startsWith('-')
                                            ? RuachColors.error
                                            : null),
                                ),
                              ),
                              if (t.comment != null)
                                Expanded(
                                  child: _row('Comment', t.comment!, isDark),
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

  Widget _row(String label, String value, bool isDark, {Color? valueColor}) =>
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 1),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: RuachTypography.bodySmall(isDark)),
            Text(
              value,
              style: RuachTypography.bodyMedium(
                isDark,
              ).copyWith(color: valueColor),
            ),
          ],
        ),
      );
}
