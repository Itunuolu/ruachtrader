import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../components/file_size.dart';
import '../../design_system.dart';
import '../../providers/artifacts_provider.dart';

class UploadProgressScreen extends StatefulWidget {
  final String artifactId;
  const UploadProgressScreen({super.key, required this.artifactId});

  @override
  State<UploadProgressScreen> createState() => _UploadProgressScreenState();
}

class _UploadProgressScreenState extends State<UploadProgressScreen> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _poll();
  }

  void _poll() {
    _timer = Timer.periodic(const Duration(seconds: 2), (_) async {
      if (!mounted) return;
      final artifactsProvider = context.read<ArtifactsProvider>();
      await artifactsProvider.selectArtifact(widget.artifactId);
      if (!mounted) return;
      final art = artifactsProvider.selected;
      if (art != null &&
          art.scanStatus != 'pending' &&
          art.scanStatus != 'scanning') {
        _timer?.cancel();
        Navigator.pushReplacementNamed(
          context,
          '/scan-status/${widget.artifactId}',
        );
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final arts = context.watch<ArtifactsProvider>();
    final art = arts.artifacts
        .where((a) => a.id == widget.artifactId)
        .firstOrNull;
    final statusText = art?.scanStatus ?? 'pending';

    return Scaffold(
      appBar: AppBar(title: const Text('Uploading')),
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
              // Filenames are unbounded and this is the largest type on the
              // screen; capped so a long one can't grow the column past the
              // viewport at a doubled system font.
              Text(
                'Uploading ${art?.fileName ?? 'file'}',
                style: RuachTypography.titleLarge(isDark),
                textAlign: TextAlign.center,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              const SizedBox(height: RuachSpacing.sm),
              Text(
                statusText == 'pending'
                    ? 'Uploading...'
                    : 'Scanning for threats...',
                style: RuachTypography.bodyMedium(isDark),
              ),
              if (art != null) ...[
                const SizedBox(height: RuachSpacing.lg),
                Text(
                  formatArtifactFileSize(art.fileSize),
                  style: RuachTypography.bodySmall(isDark),
                ),
              ],
              const SizedBox(height: RuachSpacing.xl),
              Text(
                'This may take a moment.',
                style: RuachTypography.bodySmall(isDark).copyWith(
                  color: isDark
                      ? RuachColors.textSecondaryDark
                      : RuachColors.textSecondaryLight,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
