import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class ActiveDeploymentScreen extends StatefulWidget {
  final String deploymentId;
  const ActiveDeploymentScreen({super.key, required this.deploymentId});

  @override
  State<ActiveDeploymentScreen> createState() => _ActiveDeploymentScreenState();
}

class _ActiveDeploymentScreenState extends State<ActiveDeploymentScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<DeploymentsProvider>().selectDeployment(
        widget.deploymentId,
      ),
    );
  }

  // Trading-control buttons report the server's answer. A refusal (wrong
  // state, activation gate, ownership) is shown instead of doing nothing
  // silently, and an accepted request is described as requested, never as
  // completed: only the deployment's own state confirms an outcome.
  Future<void> _runControlAction(
    Future<bool> Function() action, {
    required String label,
  }) async {
    final requested = await action();
    if (!mounted) return;
    final refusal = context
        .read<DeploymentsProvider>()
        .error
        ?.replaceFirst('Exception: ', '')
        .trim();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          requested
              ? '$label requested. It is not confirmed until the deployment reports it.'
              : (refusal == null || refusal.isEmpty
                    ? '$label was refused by the server.'
                    : refusal),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = context.watch<DeploymentsProvider>();
    final d = deps.selected;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (d == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Deployment')),
        body: const RuachLoadingState(),
      );
    }

    final isOnline = d.terminalStatus == 'online';
    final isRunning = d.eaStatus == 'running';
    // Which controls to offer follows the server's own command rules: one
    // offered in a state the server refuses can only ever be refused.
    final stoppable = isRunning && d.isLive;
    final startable = d.canStartEa && !isRunning;

    return Scaffold(
      appBar: AppBar(title: Text(d.artifactName)),
      body: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          if (!isOnline)
            RuachWarningBanner(
              severity: RuachBannerSeverity.warning,
              message: 'Terminal is offline. Deployment may not be active.',
            ),
          if (d.status == 'terminated')
            RuachWarningBanner(
              severity: RuachBannerSeverity.error,
              message: 'This deployment has been terminated.',
            ),
          const SizedBox(height: RuachSpacing.md),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Status',
                  style: RuachTypography.titleMedium(isDark),
                ),
              ),
              RuachDemoAccountBadge(),
            ],
          ),
          const SizedBox(height: RuachSpacing.sm),
          // Wrapped, not a Row: 'Terminal: online' and 'EA: running' together
          // need 407dp of the 328dp available and overflowed by 79px even at the
          // default font. They drop onto separate lines instead.
          Wrap(
            spacing: RuachSpacing.sm,
            runSpacing: RuachSpacing.sm,
            children: [
              RuachStatusBadge(
                label: 'Terminal: ${d.terminalStatus ?? 'unknown'}',
                status: isOnline ? RuachStatus.success : RuachStatus.error,
              ),
              RuachStatusBadge(
                label: 'EA: ${d.eaStatus ?? d.status}',
                status: isRunning ? RuachStatus.success : RuachStatus.neutral,
              ),
            ],
          ),
          const SizedBox(height: RuachSpacing.lg),
          RuachCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                RuachDetailRow(label: 'Account', value: d.accountLabel),
                RuachDetailRow(label: 'EA', value: d.artifactName),
                RuachDetailRow(
                  label: 'Version',
                  value: d.versionLabel ?? 'latest',
                ),
                RuachDetailRow(label: 'Symbol', value: d.symbol),
                RuachDetailRow(label: 'Timeframe', value: d.timeframe),
                if (d.riskPolicyName != null)
                  RuachDetailRow(
                    label: 'Risk Policy',
                    value: d.riskPolicyName!,
                  ),
                if (d.setFileName != null)
                  RuachDetailRow(label: '.set File', value: d.setFileName!),
              ],
            ),
          ),
          if (d.lastError != null) ...[
            const SizedBox(height: RuachSpacing.sm),
            RuachWarningBanner(
              severity: RuachBannerSeverity.error,
              message: d.lastError!,
            ),
          ],
          const SizedBox(height: RuachSpacing.lg),
          // A terminated deployment keeps no terminal resources, so there is
          // nothing left to stop, start, restart or terminate.
          if (d.isTerminated)
            Text(
              'Nothing left to stop: this deployment has been terminated.',
              style: RuachTypography.bodyMedium(isDark),
            )
          else ...[
            if (stoppable || startable || d.canRestartTerminal) ...[
              Text('Controls', style: RuachTypography.titleMedium(isDark)),
              const SizedBox(height: RuachSpacing.sm),
              if (stoppable) ...[
                RuachSecondaryButton(
                  label: 'Stop EA',
                  icon: const Icon(Icons.stop, size: 18),
                  onPressed: () async {
                    final confirmed = await showRuachConfirmation(
                      context: context,
                      title: 'Stop EA',
                      message: 'Stop the Expert Advisor on this deployment?',
                      confirmLabel: 'Stop',
                    );
                    if (confirmed == true && context.mounted) {
                      await _runControlAction(
                        () => context
                            .read<DeploymentsProvider>()
                            .stopDeployment(widget.deploymentId),
                        label: 'Stop',
                      );
                    }
                  },
                ),
                const SizedBox(height: RuachSpacing.sm),
              ],
              if (startable)
                RuachPrimaryButton(
                  label: 'Start EA',
                  icon: const Icon(Icons.play_arrow, size: 18),
                  onPressed: () => _runControlAction(
                    () => context.read<DeploymentsProvider>().startDeployment(
                      widget.deploymentId,
                    ),
                    label: 'Start',
                  ),
                ),
              if (startable) const SizedBox(height: RuachSpacing.sm),
              if (d.canRestartTerminal)
                RuachSecondaryButton(
                  label: 'Restart Terminal',
                  icon: const Icon(Icons.restart_alt, size: 18),
                  onPressed: () => _runControlAction(
                    () => context.read<DeploymentsProvider>().restartTerminal(
                      widget.deploymentId,
                    ),
                    label: 'Terminal restart',
                  ),
                ),
              if (d.canRestartTerminal) const SizedBox(height: RuachSpacing.sm),
              if (stoppable)
                RuachSecondaryButton(
                  label: 'Disable Automated Trading',
                  icon: const Icon(Icons.pause, size: 18),
                  onPressed: () => _runControlAction(
                    () => context
                        .read<DeploymentsProvider>()
                        .disableAutomatedTrading(widget.deploymentId),
                    label: 'Disabling automated trading',
                  ),
                ),
            ],
            if (d.isLive) ...[
              const SizedBox(height: RuachSpacing.xl),
              Text(
                'Position Actions',
                style: RuachTypography.titleMedium(isDark),
              ),
              const SizedBox(height: RuachSpacing.sm),
              RuachSecondaryButton(
                label: 'Close All Positions',
                icon: const Icon(Icons.close, size: 18),
                onPressed: () => Navigator.pushNamed(
                  context,
                  '/emergency-close/${widget.deploymentId}',
                ),
              ),
            ],
            const SizedBox(height: RuachSpacing.xl),
            Text(
              'Danger Zone',
              style: RuachTypography.titleMedium(
                isDark,
              ).copyWith(color: RuachColors.error),
            ),
            const SizedBox(height: RuachSpacing.sm),
            if (stoppable) ...[
              RuachDestructiveButton(
                label: 'Stop Deployment',
                onPressed: () => Navigator.pushNamed(
                  context,
                  '/stop-confirmation/${widget.deploymentId}',
                ),
              ),
              const SizedBox(height: RuachSpacing.sm),
            ],
            // The server ends a deployment from every state but running, and
            // never straight from running: that one is stopped first.
            if (d.canTerminate)
              RuachDestructiveButton(
                label: 'Terminate Deployment',
                onPressed: () async {
                  final confirmed = await showRuachConfirmation(
                    context: context,
                    title: 'Terminate Deployment',
                    message:
                        'This will permanently terminate the deployment and remove it from the terminal. This action cannot be undone.',
                    confirmLabel: 'Terminate',
                    destructive: true,
                  );
                  if (confirmed == true && context.mounted) {
                    await _runControlAction(
                      () => context
                          .read<DeploymentsProvider>()
                          .terminateDeployment(widget.deploymentId),
                      label: 'Termination',
                    );
                  }
                },
              ),
          ],
        ],
      ),
    );
  }
}
