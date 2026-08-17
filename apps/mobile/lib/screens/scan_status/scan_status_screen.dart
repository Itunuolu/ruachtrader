import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../components/file_size.dart';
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
    // A rejected artifact (malicious verdict, integrity failure, or a scan that
    // could not be completed) is delivered as 'rejected'; 'malicious' is kept
    // for backward compatibility with the QUARANTINED mapping. Both are a
    // terminal failure state — without handling 'rejected' the screen fell
    // through to the perpetual "Scanning..." hourglass.
    final isRejected = s == 'rejected' || s == 'malicious';
    final isScanning = s == 'scanning' || s == 'pending';
    final isDeleted = s == 'deleted';

    return Scaffold(
      appBar: AppBar(title: Text(art.name)),
      body: Padding(
        padding: const EdgeInsets.all(RuachSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // The verdict scrolls, the action stays put. This column had no
            // scroll view at all, so at a large system font the detail card ran
            // off the bottom of the screen with no way to reach it.
            Expanded(
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: RuachSpacing.xxl),
                    Icon(
                      isClean
                          ? Icons.check_circle
                          : (isRejected
                                ? Icons.error
                                : (isDeleted
                                      ? Icons.delete
                                      : Icons.hourglass_empty)),
                      size: 64,
                      color: isClean
                          ? RuachColors.success
                          : (isRejected
                                ? RuachColors.error
                                : (isDark
                                      ? RuachColors.warmGold
                                      : RuachColors.midnightBlue)),
                    ),
                    const SizedBox(height: RuachSpacing.lg),
                    Text(
                      isClean
                          ? 'Scan Passed'
                          : (isRejected
                                ? 'File Rejected'
                                : (isDeleted ? 'File Deleted' : 'Scanning...')),
                      style: RuachTypography.headlineLarge(isDark),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: RuachSpacing.sm),
                    Text(
                      isRejected
                          ? (art.scanResult ??
                                'This file was rejected by the security scan.')
                          : (isScanning
                                ? 'File is being analyzed for threats'
                                : ''),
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
                          RuachDetailRow(label: 'File', value: art.fileName),
                          RuachDetailRow(
                            label: 'Size',
                            value: formatArtifactFileSize(art.fileSize),
                          ),
                          RuachDetailRow(
                            label: 'Status',
                            value: s.toUpperCase(),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: RuachSpacing.xl),
                  ],
                ),
              ),
            ),
            if (isClean)
              RuachPrimaryButton(
                label: 'Deploy EA',
                onPressed: () => Navigator.pushNamed(
                  context,
                  '/deployment-wizard',
                  arguments: {'artifactId': artifactId},
                ),
              ),
            if (isRejected)
              RuachDestructiveButton(
                label: 'Delete File',
                onPressed: () async {
                  final confirmed = await showRuachConfirmation(
                    context: context,
                    title: 'Delete Rejected File',
                    message:
                        'This file was rejected by the security scan and cannot be deployed. Delete it?',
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
}
