import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/artifacts_provider.dart';

class ScanStatusScreen extends StatelessWidget {
  final String artifactId;
  const ScanStatusScreen({super.key, required this.artifactId});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final arts = context.watch<ArtifactsProvider>();
    final art = arts.artifacts.where((a) => a.id == artifactId).firstOrNull;

    if (art == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Scan Status')),
        body: const RuachErrorState(message: 'Artifact not found'),
      );
    }

    final s = art.scanStatus;
    final isClean = s == 'clean';
    final isMalicious = s == 'malicious';
    final isScanning = s == 'scanning' || s == 'pending';
    final isDeleted = s == 'deleted';

    return Scaffold(
      appBar: AppBar(title: Text(art.name)),
      body: Padding(
        padding: const EdgeInsets.all(RuachSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: RuachSpacing.xxl),
            Icon(
              isClean
                  ? Icons.check_circle
                  : (isMalicious
                        ? Icons.error
                        : (isDeleted ? Icons.delete : Icons.hourglass_empty)),
              size: 64,
              color: isClean
                  ? RuachColors.success
                  : (isMalicious
                        ? RuachColors.error
                        : (isDark
                              ? RuachColors.warmGold
                              : RuachColors.midnightBlue)),
            ),
            const SizedBox(height: RuachSpacing.lg),
            Text(
              isClean
                  ? 'Scan Passed'
                  : (isMalicious
                        ? 'Threat Detected'
                        : (isDeleted ? 'File Deleted' : 'Scanning...')),
              style: RuachTypography.headlineLarge(isDark),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: RuachSpacing.sm),
            Text(
              isMalicious
                  ? (art.scanResult ?? 'File was rejected by security scan')
                  : (isScanning ? 'File is being analyzed for threats' : ''),
              style: RuachTypography.bodyMedium(isDark),
              textAlign: TextAlign.center,
            ),
            if (art.scanError != null) ...[
              const SizedBox(height: RuachSpacing.md),
              RuachWarningBanner(
                severity: RuachBannerSeverity.error,
                message: art.scanError!,
              ),
            ],
            const SizedBox(height: RuachSpacing.xxl),
            RuachCard(
              child: Column(
                children: [
                  _row('File', art.fileName, isDark),
                  _row(
                    'Size',
                    '${(art.fileSize / 1024).toStringAsFixed(0)} KB',
                    isDark,
                  ),
                  _row('Status', s.toUpperCase(), isDark),
                ],
              ),
            ),
            const Spacer(),
            if (isClean)
              RuachPrimaryButton(
                label: 'Deploy EA',
                onPressed: () => Navigator.pushNamed(
                  context,
                  '/deployment-wizard',
                  arguments: {'artifactId': artifactId},
                ),
              ),
            if (isMalicious)
              RuachDestructiveButton(
                label: 'Delete File',
                onPressed: () async {
                  final confirmed = await showRuachConfirmation(
                    context: context,
                    title: 'Delete Infected File',
                    message:
                        'This file is flagged as a potential threat. Delete it?',
                    confirmLabel: 'Delete',
                    destructive: true,
                  );
                  if (confirmed == true && context.mounted) {
                    await context.read<ArtifactsProvider>().deleteArtifact(
                      artifactId,
                    );
                    if (context.mounted) Navigator.pop(context);
                  }
                },
              ),
            if (isDeleted)
              RuachSecondaryButton(
                label: 'Back to Library',
                onPressed: () => Navigator.pop(context),
              ),
          ],
        ),
      ),
    );
  }

  Widget _row(String label, String value, bool isDark) => Padding(
    padding: const EdgeInsets.symmetric(vertical: RuachSpacing.xs),
    child: Row(
      children: [
        Text(label, style: RuachTypography.bodySmall(isDark)),
        const Spacer(),
        Text(value, style: RuachTypography.bodyMedium(isDark)),
      ],
    ),
  );
}
