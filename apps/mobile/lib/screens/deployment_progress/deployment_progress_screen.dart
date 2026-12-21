import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class DeploymentProgressScreen extends StatefulWidget {
  final String deploymentId;
  const DeploymentProgressScreen({super.key, required this.deploymentId});

  @override
  State<DeploymentProgressScreen> createState() =>
      _DeploymentProgressScreenState();
}

class _DeploymentProgressScreenState extends State<DeploymentProgressScreen> {
  int _progress = 0;
  String? _startError;

  @override
  void initState() {
    super.initState();
    _simulate();
  }

  Future<void> _simulate() async {
    await Future.delayed(const Duration(seconds: 2));
    if (!mounted) return;
    setState(() => _progress = 1);
    await Future.delayed(const Duration(seconds: 2));
    if (!mounted) return;
    setState(() => _progress = 2);
    await Future.delayed(const Duration(seconds: 2));
    if (!mounted) return;
    setState(() => _progress = 3);
    await Future.delayed(const Duration(seconds: 2));
    if (!mounted) return;
    final started = await context.read<DeploymentsProvider>().startDeployment(
      widget.deploymentId,
    );
    if (!mounted) return;
    if (started) {
      Navigator.pushReplacementNamed(
        context,
        '/deployment/${widget.deploymentId}',
      );
    } else {
      // Honest outcome: a refused start (unverified account, M7 activation
      // gate, stale telemetry) must not silently land on the deployment
      // screen. Stay here with the server message so the trader knows why
      // the EA did not start and can still open the deployment.
      final message = context.read<DeploymentsProvider>().error?.trim();
      setState(
        () => _startError = message == null || message.isEmpty
            ? 'The EA could not be started. Open the deployment to review its status, then try again.'
            : message,
      );
    }
  }

  static const _steps = [
    'Creating deployment',
    'Provisioning terminal',
    'Copying EA files',
    'Starting EA',
  ];

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: AppBar(title: const Text('Deploying...')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xxl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(
                width: 64,
                height: 64,
                child: CircularProgressIndicator(strokeWidth: 3),
              ),
              const SizedBox(height: RuachSpacing.xl),
              Text(
                _steps[_progress.clamp(0, _steps.length - 1)],
                style: RuachTypography.titleLarge(isDark),
              ),
              if (_startError != null) ...[
                const SizedBox(height: RuachSpacing.lg),
                RuachWarningBanner(
                  severity: RuachBannerSeverity.error,
                  message: _startError!,
                  onDismiss: () => setState(() => _startError = null),
                ),
                const SizedBox(height: RuachSpacing.md),
                RuachSecondaryButton(
                  label: 'View Deployment',
                  onPressed: () => Navigator.pushReplacementNamed(
                    context,
                    '/deployment/${widget.deploymentId}',
                  ),
                ),
              ],
              const SizedBox(height: RuachSpacing.xl),
              ...List.generate(
                _steps.length,
                (i) => Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: RuachSpacing.xs,
                  ),
                  child: Row(
                    children: [
                      Icon(
                        i < _progress
                            ? Icons.check_circle
                            : (i == _progress
                                  ? Icons.hourglass_top
                                  : Icons.radio_button_unchecked),
                        size: 20,
                        color: i < _progress
                            ? RuachColors.success
                            : (i == _progress
                                  ? (isDark
                                        ? RuachColors.warmGold
                                        : RuachColors.midnightBlue)
                                  : (isDark
                                        ? RuachColors.textDisabledDark
                                        : RuachColors.textDisabledLight)),
                      ),
                      const SizedBox(width: RuachSpacing.md),
                      // Flexed so a step name wraps instead of running past the
                      // icon column: 'Provisioning terminal' needs more than the
                      // 264dp left over at a doubled system font.
                      Expanded(
                        child: Text(
                          _steps[i],
                          style: RuachTypography.bodyMedium(isDark),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
