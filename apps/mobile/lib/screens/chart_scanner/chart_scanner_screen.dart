import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:provider/provider.dart';

import '../../design_system.dart';
import '../../models/chart_analysis.dart';
import '../../providers/chart_analysis_provider.dart';

typedef ChartFilePicker = Future<FilePickerResult?> Function();
typedef ChartFileReader = Future<List<int>> Function(String path);

enum _ChartStage { reading, requesting, transferring, analyzing }

class ChartScannerScreen extends StatelessWidget {
  const ChartScannerScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('AI Chart Scanner')),
      body: const ChartScannerView(),
    );
  }
}

class ChartScannerView extends StatefulWidget {
  const ChartScannerView({
    super.key,
    this.pickFiles,
    this.readFile,
    this.uploadClient,
  });

  final ChartFilePicker? pickFiles;
  final ChartFileReader? readFile;
  final http.Client? uploadClient;

  @override
  State<ChartScannerView> createState() => _ChartScannerViewState();
}

class _ChartScannerViewState extends State<ChartScannerView> {
  static const _maxBytes = 10 * 1024 * 1024;

  PlatformFile? _pickedFile;
  ChartAnalysis? _result;
  bool _picking = false;
  bool _analyzing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => context.read<ChartAnalysisProvider>().loadAnalyses(),
    );
  }

  String? get _mimeType {
    final name = _pickedFile?.name.toLowerCase();
    if (name?.endsWith('.png') ?? false) return 'image/png';
    if ((name?.endsWith('.jpg') ?? false) ||
        (name?.endsWith('.jpeg') ?? false)) {
      return 'image/jpeg';
    }
    return null;
  }

  Future<void> _pickChart() async {
    if (_picking || _analyzing) return;
    setState(() => _picking = true);
    try {
      final result =
          await widget.pickFiles?.call() ??
          await FilePicker.platform.pickFiles(
            dialogTitle: 'Select a forex chart screenshot',
            type: FileType.image,
            allowMultiple: false,
            withData: false,
          );
      if (!mounted || result == null || result.files.isEmpty) return;

      final file = result.files.first;
      final lower = file.name.trim().toLowerCase();
      final allowed =
          lower.endsWith('.png') ||
          lower.endsWith('.jpg') ||
          lower.endsWith('.jpeg');
      if (!allowed) {
        _message('Select a PNG or JPEG chart screenshot.');
        return;
      }
      if (file.size <= 0 || file.size > _maxBytes) {
        _message('Chart images must be between 1 byte and 10 MB.');
        return;
      }
      if (file.path == null || file.path!.isEmpty) {
        _message('The selected image could not be read from device storage.');
        return;
      }

      setState(() {
        _pickedFile = file;
        _result = null;
      });
    } on PlatformException {
      if (mounted) _message('Could not open the Android image picker.');
    } catch (_) {
      if (mounted) _message('Could not select the chart image.');
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _analyze() async {
    final selected = _pickedFile;
    final mimeType = _mimeType;
    final path = selected?.path;
    if (selected == null || mimeType == null || path == null) return;
    final provider = context.read<ChartAnalysisProvider>();

    setState(() => _analyzing = true);
    var stage = _ChartStage.reading;
    try {
      final file = File(path);
      final bytes = await (widget.readFile?.call(path) ?? file.readAsBytes());
      if (bytes.isEmpty || bytes.length > _maxBytes) {
        throw const FileSystemException('Unsupported chart image size');
      }

      stage = _ChartStage.requesting;
      final intent = await provider.createUpload(
        fileName: selected.name,
        fileSizeBytes: bytes.length,
        mimeType: mimeType,
      );

      stage = _ChartStage.transferring;
      final upload =
          widget.uploadClient?.put(
            Uri.parse(intent.uploadUrl),
            body: bytes,
            headers: {'Content-Type': mimeType},
          ) ??
          http.put(
            Uri.parse(intent.uploadUrl),
            body: bytes,
            headers: {'Content-Type': mimeType},
          );
      final uploadResponse = await upload.timeout(const Duration(minutes: 2));
      if (uploadResponse.statusCode < 200 || uploadResponse.statusCode >= 300) {
        throw const HttpException('Private storage rejected the upload');
      }

      stage = _ChartStage.analyzing;
      final analysis = await provider.analyze(intent.id);
      if (!mounted) return;
      setState(() {
        _result = analysis;
        _pickedFile = null;
      });
    } on TimeoutException {
      if (mounted) {
        _message('Chart analysis timed out. The saved upload can be retried.');
      }
    } catch (_) {
      if (mounted) _message(_failureMessage(stage));
    } finally {
      if (mounted) setState(() => _analyzing = false);
    }
  }

  String _failureMessage(_ChartStage stage) {
    return switch (stage) {
      _ChartStage.reading =>
        'The selected image could not be read. Select it again.',
      _ChartStage.requesting =>
        'Could not start a private chart upload. Check the test connection.',
      _ChartStage.transferring =>
        'The private chart upload failed. Check the test connection and retry.',
      _ChartStage.analyzing =>
        'AI analysis is temporarily unavailable. The chart can be retried.',
    };
  }

  void _message(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final provider = context.watch<ChartAnalysisProvider>();

    return RefreshIndicator(
      onRefresh: provider.loadAnalyses,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
        children: [
          Text(
            'AI Chart Scanner',
            style: RuachTypography.headlineLarge(isDark),
          ),
          const SizedBox(height: RuachSpacing.xs),
          Text(
            'Upload a forex chart screenshot for visible-pattern detection and a demo signal.',
            style: RuachTypography.bodyMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.md),
          const RuachWarningBanner(
            severity: RuachBannerSeverity.info,
            message:
                'AI output is informational, may be wrong, and does not place trades. Use demo accounts only.',
          ),
          const SizedBox(height: RuachSpacing.lg),
          RuachPrimaryButton(
            label: 'Select Chart Image',
            icon: const Icon(Icons.add_photo_alternate_outlined, size: 20),
            loading: _picking,
            onPressed: (_picking || _analyzing) ? null : _pickChart,
          ),
          if (_pickedFile != null) ...[
            const SizedBox(height: RuachSpacing.md),
            RuachCard(
              child: Row(
                children: [
                  const Icon(Icons.image_outlined),
                  const SizedBox(width: RuachSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _pickedFile!.name,
                          style: RuachTypography.titleSmall(isDark),
                        ),
                        Text(
                          '${(_pickedFile!.size / (1024 * 1024)).toStringAsFixed(2)} MB',
                          style: RuachTypography.bodySmall(isDark),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: RuachSpacing.md),
            RuachPrimaryButton(
              label: _analyzing ? 'Analyzing visible chart…' : 'Analyze Chart',
              loading: _analyzing,
              onPressed: _analyzing ? null : _analyze,
            ),
          ],
          if (_result != null) ...[
            const SizedBox(height: RuachSpacing.xl),
            _AnalysisResultCard(analysis: _result!),
          ],
          const SizedBox(height: RuachSpacing.xl),
          Text('Recent scans', style: RuachTypography.titleMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          if (provider.loading && provider.analyses.isEmpty)
            const RuachLoadingState(message: 'Loading chart scans…')
          else if (provider.analyses.isEmpty)
            RuachCard(
              child: Text(
                'No chart scans yet.',
                style: RuachTypography.bodyMedium(isDark),
              ),
            )
          else
            ...provider.analyses
                .take(10)
                .map(
                  (analysis) => Padding(
                    padding: const EdgeInsets.only(bottom: RuachSpacing.sm),
                    child: RuachCard(
                      onTap: analysis.isCompleted
                          ? () => setState(() => _result = analysis)
                          : null,
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  analysis.originalFilename,
                                  style: RuachTypography.titleSmall(isDark),
                                ),
                                const SizedBox(height: RuachSpacing.xxs),
                                Text(
                                  analysis.isCompleted
                                      ? '${analysis.instrument ?? 'Unknown pair'} · ${analysis.timeframe ?? 'Unknown timeframe'}'
                                      : _statusLabel(analysis.status),
                                  style: RuachTypography.bodySmall(isDark),
                                ),
                              ],
                            ),
                          ),
                          _SignalPill(
                            label:
                                analysis.signal ??
                                _statusLabel(analysis.status),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
          const SizedBox(height: RuachSpacing.xxl),
        ],
      ),
    );
  }

  String _statusLabel(String status) {
    return switch (status) {
      'PENDING' => 'Upload pending',
      'ANALYZING' => 'Analyzing',
      'FAILED' => 'Retry available',
      'REJECTED' => 'Rejected',
      _ => status,
    };
  }
}

class _AnalysisResultCard extends StatelessWidget {
  const _AnalysisResultCard({required this.analysis});

  final ChartAnalysis analysis;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return RuachCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${analysis.instrument ?? 'Chart'} · ${analysis.timeframe ?? 'Timeframe not visible'}',
                  style: RuachTypography.titleMedium(isDark),
                ),
              ),
              _SignalPill(label: analysis.signal ?? 'WAIT'),
            ],
          ),
          const SizedBox(height: RuachSpacing.sm),
          Text(
            'Confidence ${analysis.confidence ?? 0}%',
            style: RuachTypography.labelMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.sm),
          Text(
            analysis.summary ?? 'No summary was returned.',
            style: RuachTypography.bodyMedium(isDark),
          ),
          if (analysis.patterns.isNotEmpty) ...[
            const SizedBox(height: RuachSpacing.md),
            Text('Visible patterns', style: RuachTypography.titleSmall(isDark)),
            const SizedBox(height: RuachSpacing.xs),
            ...analysis.patterns.map(
              (pattern) => Padding(
                padding: const EdgeInsets.only(bottom: RuachSpacing.xs),
                child: Text(
                  '• ${pattern.name} (${pattern.direction.toLowerCase()}): ${pattern.evidence}',
                  style: RuachTypography.bodySmall(isDark),
                ),
              ),
            ),
          ],
          if (analysis.supportLevels.isNotEmpty ||
              analysis.resistanceLevels.isNotEmpty) ...[
            const SizedBox(height: RuachSpacing.md),
            Text('Visible levels', style: RuachTypography.titleSmall(isDark)),
            if (analysis.supportLevels.isNotEmpty)
              Text(
                'Support: ${analysis.supportLevels.join(', ')}',
                style: RuachTypography.bodySmall(isDark),
              ),
            if (analysis.resistanceLevels.isNotEmpty)
              Text(
                'Resistance: ${analysis.resistanceLevels.join(', ')}',
                style: RuachTypography.bodySmall(isDark),
              ),
          ],
          if (analysis.invalidation != null) ...[
            const SizedBox(height: RuachSpacing.sm),
            Text(
              'Invalidation: ${analysis.invalidation}',
              style: RuachTypography.bodySmall(isDark),
            ),
          ],
          if (analysis.limitations.isNotEmpty) ...[
            const SizedBox(height: RuachSpacing.md),
            Text('Limitations', style: RuachTypography.titleSmall(isDark)),
            ...analysis.limitations.map(
              (item) =>
                  Text('• $item', style: RuachTypography.bodySmall(isDark)),
            ),
          ],
          const SizedBox(height: RuachSpacing.md),
          const RuachWarningBanner(
            severity: RuachBannerSeverity.warning,
            message:
                'Demo observation only—not investment advice or a guarantee. This signal cannot execute a trade.',
          ),
        ],
      ),
    );
  }
}

class _SignalPill extends StatelessWidget {
  const _SignalPill({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final normalized = label.toUpperCase();
    final color = switch (normalized) {
      'BUY' => RuachColors.success,
      'SELL' => RuachColors.error,
      'WAIT' => RuachColors.warning,
      _ => RuachColors.textSecondaryLight,
    };
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: RuachSpacing.sm,
        vertical: RuachSpacing.xxs,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.5)),
      ),
      child: Text(
        label,
        style: TextStyle(color: color, fontWeight: FontWeight.w700),
      ),
    );
  }
}
