import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class StopConfirmationScreen extends StatefulWidget {
  final String deploymentId;
  const StopConfirmationScreen({super.key, required this.deploymentId});

  @override
  State<StopConfirmationScreen> createState() => _StopConfirmationScreenState();
}

class _StopConfirmationScreenState extends State<StopConfirmationScreen> {
  String? _actionError;

  // Leaving this screen is the only signal that the stop was accepted, so a
  // refusal has to stay here with the server's reason rather than pop as if
  // the EA were stopping.
  Future<void> _stopDeployment() async {
    final requested = await context.read<DeploymentsProvider>().stopDeployment(
      widget.deploymentId,
    );
    if (!mounted) return;
    if (requested) {
      Navigator.pop(context);
      return;
    }
    final error = context
        .read<DeploymentsProvider>()
        .error
        ?.replaceFirst('Exception: ', '')
        .trim();
    setState(() {
      _actionError = error == null || error.isEmpty
          ? 'The deployment was not stopped. Try again.'
          : error;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: AppBar(title: const Text('Stop Deployment')),
      body: SingleChildScrollView(
        // Buttons scroll with the consequence list rather than being pinned
        // above it. Unscrolled, the three info rows plus two buttons ran off the
        // bottom at a large system font.
        padding: const EdgeInsets.all(RuachSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: RuachSpacing.xxl),
            Icon(
              Icons.stop_circle_outlined,
              size: 64,
              color: RuachColors.error,
            ),
            const SizedBox(height: RuachSpacing.lg),
            Text(
              'Stop Deployment',
              style: RuachTypography.headlineLarge(isDark),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: RuachSpacing.md),
            Text(
              'Stopping the deployment will halt the Expert Advisor. The terminal will remain online and the deployment configuration will be preserved.\n\nYou can restart the deployment at any time.',
              style: RuachTypography.bodyMedium(isDark),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: RuachSpacing.xxl),
            RuachCard(
              child: Column(
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.info_outline,
                        size: 16,
                        color: RuachColors.info,
                      ),
                      const SizedBox(width: RuachSpacing.sm),
                      Expanded(
                        child: Text(
                          'The EA will stop trading immediately.',
                          style: RuachTypography.bodySmall(isDark),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: RuachSpacing.sm),
                  Row(
                    children: [
                      const Icon(
                        Icons.info_outline,
                        size: 16,
                        color: RuachColors.info,
                      ),
                      const SizedBox(width: RuachSpacing.sm),
                      Expanded(
                        child: Text(
                          'Open positions will remain open.',
                          style: RuachTypography.bodySmall(isDark),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: RuachSpacing.sm),
                  Row(
                    children: [
                      const Icon(
                        Icons.info_outline,
                        size: 16,
                        color: RuachColors.info,
                      ),
                      const SizedBox(width: RuachSpacing.sm),
                      Expanded(
                        child: Text(
                          'You can restart the EA later.',
                          style: RuachTypography.bodySmall(isDark),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            if (_actionError != null) ...[
              const SizedBox(height: RuachSpacing.md),
              RuachWarningBanner(
                severity: RuachBannerSeverity.error,
                message: _actionError!,
              ),
            ],
            const SizedBox(height: RuachSpacing.xxl),
            RuachDestructiveButton(
              label: 'Stop Deployment',
              onPressed: () async {
                final confirmed = await showRuachConfirmation(
                  context: context,
                  title: 'Confirm Stop',
                  message: 'Are you sure you want to stop this deployment?',
                  confirmLabel: 'Stop',
                  destructive: true,
                );
                if (confirmed == true && context.mounted) {
                  await _stopDeployment();
                }
              },
            ),
            const SizedBox(height: RuachSpacing.md),
            RuachSecondaryButton(
              label: 'Cancel',
              onPressed: () => Navigator.pop(context),
            ),
          ],
        ),
      ),
    );
  }
}
