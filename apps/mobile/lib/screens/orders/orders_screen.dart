import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class OrdersScreen extends StatefulWidget {
  final String deploymentId;
  const OrdersScreen({super.key, required this.deploymentId});

  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) =>
          context.read<DeploymentsProvider>().loadOrders(widget.deploymentId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = context.watch<DeploymentsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Orders')),
      body: deps.orders.isEmpty
          ? const RuachEmptyState(message: 'No pending orders')
          : ListView(
              padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
              children: deps.orders
                  .map(
                    (o) => RuachCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(
                                '#${o.ticket}',
                                style: RuachTypography.labelMedium(isDark),
                              ),
                              const Spacer(),
                              RuachStatusBadge(
                                label: o.status,
                                status: o.status == 'pending'
                                    ? RuachStatus.warning
                                    : RuachStatus.neutral,
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.sm),
                          Row(
                            children: [
                              Expanded(child: _row('Symbol', o.symbol, isDark)),
                              Expanded(
                                child: _row(
                                  'Type',
                                  o.type.replaceAll('_', ' '),
                                  isDark,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.xs),
                          Row(
                            children: [
                              Expanded(
                                child: _row(
                                  'Volume',
                                  o.volume.toString(),
                                  isDark,
                                ),
                              ),
                              Expanded(child: _row('Price', o.price, isDark)),
                            ],
                          ),
                          if (o.stopLoss != null || o.takeProfit != null) ...[
                            const SizedBox(height: RuachSpacing.xs),
                            Row(
                              children: [
                                if (o.stopLoss != null)
                                  Expanded(
                                    child: _row(
                                      'Stop Loss',
                                      o.stopLoss!,
                                      isDark,
                                    ),
                                  ),
                                if (o.takeProfit != null)
                                  Expanded(
                                    child: _row(
                                      'Take Profit',
                                      o.takeProfit!,
                                      isDark,
                                    ),
                                  ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  )
                  .toList(),
            ),
    );
  }

  Widget _row(String label, String value, bool isDark) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 1),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: RuachTypography.bodySmall(isDark)),
        Text(value, style: RuachTypography.bodyMedium(isDark)),
      ],
    ),
  );
}
