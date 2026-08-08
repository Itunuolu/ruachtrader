import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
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
                  children: [
                    Icon(
                      Icons.auto_fix_high,
                      color: isDark
                          ? RuachColors.warmGold
                          : RuachColors.midnightBlue,
                    ),
                    const SizedBox(width: RuachSpacing.sm),
                    Text(a.name, style: RuachTypography.titleLarge(isDark)),
                  ],
                ),
                const SizedBox(height: RuachSpacing.md),
                _row('File', a.fileName, isDark),
                _row(
                  'Size',
                  '${(a.fileSize / 1024).toStringAsFixed(0)} KB',
                  isDark,
                ),
                _row('Uploaded', _formatDate(a.createdAt), isDark),
                const SizedBox(height: RuachSpacing.sm),
                _scanBadge(a.scanStatus, isDark),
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
            ...a.versions.map(
              (v) => RuachCard(
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'v${v.version}',
                            style: RuachTypography.titleSmall(isDark),
                          ),
                          Text(
                            v.fileName,
                            style: RuachTypography.bodySmall(isDark),
                          ),
                        ],
                      ),
                    ),
                    Text(
                      _formatDate(v.createdAt),
                      style: RuachTypography.bodySmall(isDark),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: RuachSpacing.xl),
          RuachPrimaryButton(
            label: 'Deploy This EA',
            onPressed: () => Navigator.pushNamed(
              context,
              '/deployment-wizard',
              arguments: {'artifactId': widget.artifactId},
            ),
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

  Widget _row(String label, String value, bool isDark) => Padding(
    padding: const EdgeInsets.symmetric(vertical: RuachSpacing.xxs),
    child: Row(
      children: [
        Text(label, style: RuachTypography.bodySmall(isDark)),
        const Spacer(),
        Text(value, style: RuachTypography.bodyMedium(isDark)),
      ],
    ),
  );

  Widget _scanBadge(String status, bool isDark) {
    switch (status) {
      case 'clean':
        return RuachStatusBadge(
          label: 'Scan: Clean',
          status: RuachStatus.success,
        );
      case 'scanning':
        return RuachStatusBadge(label: 'Scanning', status: RuachStatus.warning);
      default:
        return RuachStatusBadge(label: status, status: RuachStatus.neutral);
    }
  }

  String _formatDate(DateTime dt) => '${dt.day}/${dt.month}/${dt.year}';
}
