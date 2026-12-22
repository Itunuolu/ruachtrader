import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/deployments_provider.dart';

class EmergencyCloseScreen extends StatefulWidget {
  final String deploymentId;
  const EmergencyCloseScreen({super.key, required this.deploymentId});

  @override
  State<EmergencyCloseScreen> createState() => _EmergencyCloseScreenState();
}

class _EmergencyCloseScreenState extends State<EmergencyCloseScreen> {
  String? _actionError;

  // The server refuses close-all unless the deployment can actually close
  // positions. That refusal is the most important thing this screen can say,
  // so it stays here with the reason instead of popping as if the positions
  // were closed.
  Future<void> _closeAllPositions() async {
    final requested = await context
        .read<DeploymentsProvider>()
        .closeAllPositions(widget.deploymentId);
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
          ? 'Positions were not closed. Try again.'
          : error;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: AppBar(title: const Text('Close All Positions')),
      body: SingleChildScrollView(
        // The whole warning scrolls, buttons included. This screen had no scroll
        // view and four paragraphs of consequence text above two buttons; at a
        // large system font the destructive action fell off the bottom. The
        // buttons deliberately scroll *with* the warning rather than being
        // pinned above it — you should have to pass the text to reach them.
        padding: const EdgeInsets.all(RuachSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: RuachSpacing.xxl),
            Icon(
              Icons.warning_amber_rounded,
              size: 64,
              color: RuachColors.error,
            ),
            const SizedBox(height: RuachSpacing.lg),
            Text(
              'Emergency Close All',
              style: RuachTypography.headlineLarge(isDark),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: RuachSpacing.md),
            Text(
              'This will immediately close ALL open positions for this deployment.\n\nThis action cannot be undone.\n\nConsider whether stopping the EA first is more appropriate.',
              style: RuachTypography.bodyMedium(isDark),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: RuachSpacing.xl),
            RuachWarningBanner(
              severity: RuachBannerSeverity.warning,
              message:
                  'All open positions will be closed at current market price.',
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
              label: 'Close All Positions',
              onPressed: () async {
                final confirmed = await showRuachConfirmation(
                  context: context,
                  title: 'Emergency Close',
                  message:
                      'This will close ALL open positions immediately. Are you absolutely sure?',
                  confirmLabel: 'Close All',
                  destructive: true,
                );
                if (confirmed == true && context.mounted) {
                  await _closeAllPositions();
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
