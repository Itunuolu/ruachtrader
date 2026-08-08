import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/artifacts_provider.dart';

class EaLibraryScreen extends StatelessWidget {
  const EaLibraryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('EA Library'),
        actions: [
          IconButton(
            icon: const Icon(Icons.upload_file),
            onPressed: () => Navigator.pushNamed(context, '/ea-upload'),
          ),
        ],
      ),
      body: const _EaLibraryBody(),
    );
  }
}

class _EaLibraryBody extends StatefulWidget {
  const _EaLibraryBody();

  @override
  State<_EaLibraryBody> createState() => _EaLibraryBodyState();
}

class _EaLibraryBodyState extends State<_EaLibraryBody> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<ArtifactsProvider>().loadArtifacts(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final arts = context.watch<ArtifactsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (arts.loading) return const RuachLoadingState();
    if (arts.artifacts.isEmpty) {
      return RuachEmptyState(
        message:
            'No Expert Advisors uploaded yet.\nTap the upload button to add one.',
        icon: Icons.auto_fix_high_outlined,
        actionLabel: 'Upload EA',
        onAction: () => Navigator.pushNamed(context, '/ea-upload'),
      );
    }
    return RefreshIndicator(
      onRefresh: () => context.read<ArtifactsProvider>().loadArtifacts(),
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: arts.artifacts
            .map(
              (a) => RuachCard(
                onTap: () => Navigator.pushNamed(context, '/ea/${a.id}'),
                child: Row(
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: isDark
                            ? RuachColors.midnightBlueLight
                            : RuachColors.midnightBlue.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(RuachRadii.sm),
                      ),
                      child: Icon(
                        Icons.auto_fix_high,
                        size: 20,
                        color: isDark
                            ? RuachColors.warmGold
                            : RuachColors.midnightBlue,
                      ),
                    ),
                    const SizedBox(width: RuachSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            a.name,
                            style: RuachTypography.titleMedium(isDark),
                          ),
                          Text(
                            '${(a.fileSize / 1024).toStringAsFixed(0)} KB · ${a.versions.length} version(s)',
                            style: RuachTypography.bodySmall(isDark),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: RuachSpacing.sm),
                    _scanBadge(a.scanStatus, isDark),
                  ],
                ),
              ),
            )
            .toList(),
      ),
    );
  }

  Widget _scanBadge(String status, bool isDark) {
    switch (status) {
      case 'clean':
        return RuachStatusBadge(label: 'Clean', status: RuachStatus.success);
      case 'scanning':
        return RuachStatusBadge(label: 'Scanning', status: RuachStatus.warning);
      case 'pending':
        return RuachStatusBadge(label: 'Pending', status: RuachStatus.neutral);
      case 'infected':
        return RuachStatusBadge(label: 'Threat', status: RuachStatus.error);
      case 'error':
        return RuachStatusBadge(label: 'Error', status: RuachStatus.error);
      default:
        return RuachStatusBadge(label: status, status: RuachStatus.neutral);
    }
  }
}
