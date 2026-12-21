import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../models/deployment_progress.dart';
import '../../providers/deployments_provider.dart';

class DeploymentProgressScreen extends StatefulWidget {
  final String deploymentId;
  const DeploymentProgressScreen({super.key, required this.deploymentId});

  @override
  State<DeploymentProgressScreen> createState() =>
      _DeploymentProgressScreenState();
}

class _DeploymentProgressScreenState extends State<DeploymentProgressScreen> {
  // The server is read every two seconds, and nothing on this screen moves
  // except by what those reads report. Provisioning can wait a long time for
  // a terminal, so the screen keeps reading for about ten minutes and then
  // stops and says so. It never starts the EA: a deployment is started only
  // by the trader, from its deployment screen.
  static const _readInterval = Duration(seconds: 2);
  static const _readsBeforeStopping = 300;

  Timer? _pollTimer;
  int _readsLeft = _readsBeforeStopping;

  @override
  void initState() {
    super.initState();
    _refresh();
    _pollTimer = Timer.periodic(_readInterval, (_) => _refresh());
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }

  Future<void> _refresh() async {
    final deps = context.read<DeploymentsProvider>();
    await deps.selectDeployment(widget.deploymentId);
    if (!mounted) return;
    await deps.loadCommands(widget.deploymentId);
    if (!mounted) return;
    setState(() {
      if (_readsLeft > 0) _readsLeft--;
      // Once the server reports an outcome there is nothing left to wait for.
      if (_readsLeft == 0 || _view(deps)?.outcome != null) _pollTimer?.cancel();
    });
  }

  DeploymentProgressView? _view(DeploymentsProvider deps) {
    final deployment = deps.selected;
    if (deployment == null) return null;
    return deploymentProgress(
      status: deployment.status,
      commands: deps.commands,
      lastError: deployment.lastError,
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = context.watch<DeploymentsProvider>();
    final view = _view(deps);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (view == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Deploying...')),
        body: const RuachLoadingState(),
      );
    }

    final steps = [
      const ProgressStep(
        label: 'Creating deployment',
        state: ProgressStepState.done,
      ),
      ...view.steps,
    ];
    final underway = view.outcome == null;
    final (
      String title,
      String? message,
      RuachBannerSeverity? severity,
    ) = switch (view.outcome) {
      null when _readsLeft == 0 => (
        'Still setting up the deployment',
        'The server is still setting up this deployment, and this screen '
            'has stopped waiting. Its deployment screen shows the current '
            'state.',
        RuachBannerSeverity.warning,
      ),
      null => (view.currentStep?.label ?? 'Deploying...', null, null),
      DeploymentSetup.installed => (
        'EA installed',
        view.message,
        RuachBannerSeverity.success,
      ),
      DeploymentSetup.failed => (
        'Deployment failed',
        view.message,
        RuachBannerSeverity.error,
      ),
      DeploymentSetup.ended => (
        'Deployment terminated',
        view.message,
        RuachBannerSeverity.info,
      ),
    };

    return Scaffold(
      appBar: AppBar(title: Text(underway ? 'Deploying...' : 'Deployment')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xxl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (underway && _readsLeft > 0) ...[
                const SizedBox(
                  width: 64,
                  height: 64,
                  child: CircularProgressIndicator(strokeWidth: 3),
                ),
                const SizedBox(height: RuachSpacing.xl),
              ],
              Text(title, style: RuachTypography.titleLarge(isDark)),
              if (message != null && severity != null) ...[
                const SizedBox(height: RuachSpacing.lg),
                RuachWarningBanner(severity: severity, message: message),
              ],
              const SizedBox(height: RuachSpacing.xl),
              ...steps.map(
                (step) => Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: RuachSpacing.xs,
                  ),
                  child: Row(
                    children: [
                      Icon(
                        _icon(step.state),
                        size: 20,
                        color: _color(step.state, isDark),
                      ),
                      const SizedBox(width: RuachSpacing.md),
                      // Flexed so a step name wraps instead of running past the
                      // icon column: 'Provisioning terminal' needs more than
                      // the 264dp left over at a doubled system font.
                      Expanded(
                        child: Text(
                          step.label,
                          style: RuachTypography.bodyMedium(isDark),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: RuachSpacing.xl),
              RuachSecondaryButton(
                label: 'View Deployment',
                onPressed: () => Navigator.pushReplacementNamed(
                  context,
                  '/deployment/${widget.deploymentId}',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  IconData _icon(ProgressStepState state) => switch (state) {
    ProgressStepState.done => Icons.check_circle,
    ProgressStepState.inProgress => Icons.hourglass_top,
    ProgressStepState.failed => Icons.error,
    ProgressStepState.waiting => Icons.radio_button_unchecked,
  };

  Color _color(ProgressStepState state, bool isDark) => switch (state) {
    ProgressStepState.done => RuachColors.success,
    ProgressStepState.failed => RuachColors.error,
    ProgressStepState.inProgress =>
      isDark ? RuachColors.warmGold : RuachColors.midnightBlue,
    ProgressStepState.waiting =>
      isDark ? RuachColors.textDisabledDark : RuachColors.textDisabledLight,
  };
}
