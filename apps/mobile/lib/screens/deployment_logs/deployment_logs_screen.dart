import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class DeploymentLogsScreen extends StatefulWidget {
  final String deploymentId;
  const DeploymentLogsScreen({super.key, required this.deploymentId});

  @override
  State<DeploymentLogsScreen> createState() => _DeploymentLogsScreenState();
}

class _DeploymentLogsScreenState extends State<DeploymentLogsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<DeploymentsProvider>().loadLogs(widget.deploymentId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = context.watch<DeploymentsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Deployment Logs')),
      body: deps.logs.isEmpty
          ? const RuachEmptyState(message: 'No logs available')
          : ListView(
              padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
              children: deps.logs
                  .map(
                    (l) => Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: RuachSpacing.xs,
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 60,
                            child: Text(
                              _formatTime(l.timestamp),
                              style: RuachTypography.bodySmall(
                                isDark,
                              ).copyWith(fontFamily: 'monospace', fontSize: 10),
                            ),
                          ),
                          SizedBox(
                            width: 50,
                            child: RuachStatusBadge(
                              label: l.level.toUpperCase(),
                              status: l.level == 'error'
                                  ? RuachStatus.error
                                  : l.level == 'warning'
                                  ? RuachStatus.warning
                                  : RuachStatus.neutral,
                            ),
                          ),
                          const SizedBox(width: RuachSpacing.sm),
                          Expanded(
                            child: Text(
                              l.message,
                              style: RuachTypography.bodySmall(
                                isDark,
                              ).copyWith(fontFamily: 'monospace', fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                  .toList(),
            ),
    );
  }

  String _formatTime(DateTime dt) =>
      '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}:${dt.second.toString().padLeft(2, '0')}';
}
