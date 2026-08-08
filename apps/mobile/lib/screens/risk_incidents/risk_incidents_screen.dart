import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/notifications_provider.dart';

class RiskIncidentsScreen extends StatefulWidget {
  final String? deploymentId;
  const RiskIncidentsScreen({super.key, this.deploymentId});

  @override
  State<RiskIncidentsScreen> createState() => _RiskIncidentsScreenState();
}

class _RiskIncidentsScreenState extends State<RiskIncidentsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<NotificationsProvider>().loadIncidents(
        deploymentId: widget.deploymentId,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final notif = context.watch<NotificationsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Risk Incidents')),
      body: notif.incidents.isEmpty
          ? const RuachEmptyState(
              message: 'No risk incidents',
              icon: Icons.shield_outlined,
            )
          : RefreshIndicator(
              onRefresh: () => context
                  .read<NotificationsProvider>()
                  .loadIncidents(deploymentId: widget.deploymentId),
              child: ListView(
                padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
                children: [
                  RuachWarningBanner(
                    severity: RuachBannerSeverity.info,
                    message:
                        'Supervisory risk monitoring evaluates drawdown, daily loss, and equity thresholds. Breaches may trigger automatic actions.',
                  ),
                  const SizedBox(height: RuachSpacing.md),
                  ...notif.incidents.map(
                    (inc) => RuachCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              _severityIcon(inc.severity),
                              const SizedBox(width: RuachSpacing.sm),
                              Expanded(
                                child: Text(
                                  inc.incidentType.replaceAll('_', ' '),
                                  style: RuachTypography.titleMedium(isDark),
                                ),
                              ),
                              RuachStatusBadge(
                                label: inc.status,
                                status: inc.status == 'open'
                                    ? RuachStatus.error
                                    : inc.status == 'acknowledged'
                                    ? RuachStatus.warning
                                    : RuachStatus.success,
                              ),
                            ],
                          ),
                          const SizedBox(height: RuachSpacing.sm),
                          Text(
                            inc.description,
                            style: RuachTypography.bodyMedium(isDark),
                          ),
                          if (inc.deploymentLabel != null) ...[
                            const SizedBox(height: RuachSpacing.xs),
                            Text(
                              'Deployment: ${inc.deploymentLabel}',
                              style: RuachTypography.bodySmall(isDark),
                            ),
                          ],
                          if (inc.thresholdValue != null &&
                              inc.actualValue != null) ...[
                            const SizedBox(height: RuachSpacing.xs),
                            Text(
                              'Threshold: ${inc.thresholdValue}% | Actual: ${inc.actualValue}%',
                              style: RuachTypography.bodySmall(isDark),
                            ),
                          ],
                          const SizedBox(height: RuachSpacing.sm),
                          Text(
                            _formatTime(inc.createdAt),
                            style: RuachTypography.bodySmall(isDark).copyWith(
                              color: isDark
                                  ? RuachColors.textSecondaryDark
                                  : RuachColors.textSecondaryLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
    );
  }

  Widget _severityIcon(String severity) {
    switch (severity) {
      case 'critical':
        return const Icon(Icons.error, color: RuachColors.error, size: 24);
      case 'warning':
        return const Icon(
          Icons.warning_amber_rounded,
          color: RuachColors.warning,
          size: 24,
        );
      default:
        return const Icon(
          Icons.info_outline,
          color: RuachColors.info,
          size: 24,
        );
    }
  }

  String _formatTime(DateTime dt) {
    final diff = DateTime.now().difference(dt);
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    return '${diff.inDays}d ago';
  }
}
