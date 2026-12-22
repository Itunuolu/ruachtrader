import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../components/file_size.dart';
import '../../components/formatters.dart';
import '../../design_system.dart';
import '../../providers/artifacts_provider.dart';

class EaDetailsScreen extends StatefulWidget {
  final String artifactId;
  const EaDetailsScreen({super.key, required this.artifactId});

  @override
  State<EaDetailsScreen> createState() => _EaDetailsScreenState();
}

class _EaDetailsScreenState extends State<EaDetailsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) =>
          context.read<ArtifactsProvider>().selectArtifact(widget.artifactId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final arts = context.watch<ArtifactsProvider>();
    final a = arts.selected;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final stackVersionMetadata =
        MediaQuery.textScalerOf(context).scale(1) > 1.3;

    if (a == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('EA Details')),
        body: const RuachLoadingState(),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(a.name)),
      body: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          RuachCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      Icons.auto_fix_high,
                      color: isDark
                          ? RuachColors.warmGold
                          : RuachColors.midnightBlue,
                    ),
                    const SizedBox(width: RuachSpacing.sm),
                    // Display names are user-supplied and unbounded; without a
                    // flex factor a long one overflowed this Row by 294px.
                    Expanded(
                      child: Text(
                        a.name,
                        style: RuachTypography.titleLarge(isDark),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: RuachSpacing.md),
                RuachDetailRow(label: 'File', value: a.fileName),
                RuachDetailRow(
                  label: 'Size',
                  value: formatArtifactFileSize(a.fileSize),
                ),
                RuachDetailRow(
                  label: 'Uploaded',
                  value: formatDisplayDate(a.createdAt),
                ),
                const SizedBox(height: RuachSpacing.sm),
                RuachScanStatusBadge(scanStatus: a.scanStatus),
              ],
            ),
          ),
          const SizedBox(height: RuachSpacing.lg),
          Text('Versions', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          if (a.versions.isEmpty)
            RuachCard(
              child: Text(
                'No version history',
                style: RuachTypography.bodyMedium(isDark),
              ),
            )
          else
            ...a.versions.map((v) {
              final versionInfo = Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // The API's versionLabel already carries the "v" prefix,
                  // so prepending another rendered "vv1".
                  Text(v.version, style: RuachTypography.titleSmall(isDark)),
                  // Version summaries carry no filename of their own, so the
                  // size is the useful per-version fact.
                  if (v.fileSize > 0)
                    Text(
                      formatArtifactFileSize(v.fileSize),
                      style: RuachTypography.bodySmall(isDark),
                    ),
                ],
              );
              final date = Text(
                formatDisplayDate(v.createdAt),
                style: RuachTypography.bodySmall(isDark),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                textAlign: stackVersionMetadata
                    ? TextAlign.start
                    : TextAlign.end,
              );

              return RuachCard(
                child: stackVersionMetadata
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          versionInfo,
                          const SizedBox(height: RuachSpacing.xs),
                          date,
                        ],
                      )
                    : Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(child: versionInfo),
                          const SizedBox(width: RuachSpacing.md),
                          Flexible(child: date),
                        ],
                      ),
              );
            }),
          const SizedBox(height: RuachSpacing.xl),
          // The deployment wizard only ever lists artifacts whose scan came
          // back clean, so offering this unconditionally sent the user into a
          // wizard that silently discarded the EA they had just picked. State
          // the reason here instead of failing quietly two screens later.
          if (a.scanStatus == 'clean')
            RuachPrimaryButton(
              label: 'Deploy This EA',
              onPressed: () => Navigator.pushNamed(
                context,
                '/deployment-wizard',
                arguments: {'artifactId': widget.artifactId},
              ),
            )
          else
            RuachWarningBanner(
              message: _deployBlockedReason(a.scanStatus),
              severity: _deployBlockedSeverity(a.scanStatus),
            ),
          const SizedBox(height: RuachSpacing.md),
          RuachDestructiveButton(
            label: 'Delete EA',
            onPressed: () async {
              final confirmed = await showRuachConfirmation(
                context: context,
                title: 'Delete EA',
                message: 'Delete ${a.name} and all its versions?',
                confirmLabel: 'Delete',
                destructive: true,
              );
              if (confirmed == true && context.mounted) {
                await context.read<ArtifactsProvider>().deleteArtifact(
                  widget.artifactId,
                );
                if (context.mounted) Navigator.pop(context);
              }
            },
          ),
        ],
      ),
    );
  }

  /// A label/value row.
  ///
  /// A bare `Spacer()` between two unconstrained `Text`s collapses to zero once
  /// the value is wide, so a long filename both overflowed by 182px and ran
  /// straight into its label ("FileInstitutional Grade..."). A fixed gap plus a
  /// flexed, end-aligned value keeps the alignment and wraps instead.

  /// Why this EA cannot be deployed, phrased for the person who uploaded it.
  String _deployBlockedReason(String scanStatus) {
    switch (scanStatus) {
      case 'pending':
      case 'scanning':
        return 'This EA is still being scanned. Deployment unlocks once the '
            'security scan finishes.';
      case 'rejected':
        return 'This EA did not pass its security scan, so it cannot be '
            'deployed. Upload a replacement to try again.';
      case 'malicious':
      case 'quarantined':
        return 'This EA was blocked by the security scan and cannot be '
            'deployed.';
      default:
        return 'This EA cannot be deployed until its security scan reports a '
            'clean result.';
    }
  }

  /// A scan still in progress is information; anything else is a refusal.
  RuachBannerSeverity _deployBlockedSeverity(String scanStatus) =>
      switch (scanStatus) {
        'pending' || 'scanning' => RuachBannerSeverity.info,
        _ => RuachBannerSeverity.error,
      };
}
