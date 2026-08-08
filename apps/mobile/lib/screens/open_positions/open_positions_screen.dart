import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class OpenPositionsScreen extends StatefulWidget {
  final String deploymentId;
  const OpenPositionsScreen({super.key, required this.deploymentId});

  @override
  State<OpenPositionsScreen> createState() => _OpenPositionsScreenState();
}

class _OpenPositionsScreenState extends State<OpenPositionsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<DeploymentsProvider>().loadPositions(
        widget.deploymentId,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = context.watch<DeploymentsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Open Positions')),
      body: deps.positions.isEmpty
          ? const RuachEmptyState(message: 'No open positions')
          : ListView(
              padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
              children: deps.positions
                  .map(
                    (p) => RuachCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(
                                '#${p.ticket}',
                                style: RuachTypography.labelMedium(isDark),
                              ),
                              const Spacer(),
                              RuachStatusBadge(
                                label: p.type.toUpperCase(),
                                status: p.type == 'buy'
                                    ? RuachStatus.success
                                    : RuachStatus.error,
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.sm),
                          Row(
                            children: [
                              Expanded(child: _row('Symbol', p.symbol, isDark)),
                              Expanded(
                                child: _row(
                                  'Volume',
                                  p.volume.toString(),
                                  isDark,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.xs),
                          Row(
                            children: [
                              Expanded(
                                child: _row('Open', p.openPrice, isDark),
                              ),
                              Expanded(
                                child: _row('Current', p.currentPrice, isDark),
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.xs),
                          Row(
                            children: [
                              Expanded(
                                child: _row(
                                  'Profit',
                                  p.profit,
                                  isDark,
                                  valueColor: p.profit.startsWith('+')
                                      ? RuachColors.success
                                      : (p.profit.startsWith('-')
                                            ? RuachColors.error
                                            : null),
                                ),
                              ),
                              Expanded(child: _row('Swap', p.swap, isDark)),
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
