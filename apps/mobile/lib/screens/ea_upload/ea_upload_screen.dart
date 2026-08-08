import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:http/http.dart' as http;
import 'package:file_picker/file_picker.dart';
import '../../design_system.dart';
import '../../providers/artifacts_provider.dart';

typedef EaFilePicker = Future<FilePickerResult?> Function();
typedef EaFileReader = Future<List<int>> Function(String path);

enum _UploadStage { reading, requesting, transferring, verifying }

class EaUploadScreen extends StatefulWidget {
  const EaUploadScreen({
    super.key,
    this.pickFiles,
    this.readFile,
    this.uploadClient,
  });

  final EaFilePicker? pickFiles;
  final EaFileReader? readFile;
  final http.Client? uploadClient;

  @override
  State<EaUploadScreen> createState() => _EaUploadScreenState();
}

class _EaUploadScreenState extends State<EaUploadScreen> {
  final _pathCtrl = TextEditingController();
  PlatformFile? _pickedFile;
  bool _pickingFile = false;
  bool _uploading = false;

  @override
  void dispose() {
    _pathCtrl.dispose();
    super.dispose();
  }

  String? get _fileName => _pickedFile?.name;

  Future<void> _pickFile() async {
    if (_pickingFile) return;
    setState(() => _pickingFile = true);

    try {
      // Android does not register a MIME type for the proprietary .ex5
      // extension. A custom filter therefore hides valid EAs on some document
      // providers. Open the general document picker and enforce the extension
      // immediately after selection instead.
      final result =
          await widget.pickFiles?.call() ??
          await FilePicker.platform.pickFiles(
            dialogTitle: 'Select an .ex5 Expert Advisor',
            type: FileType.any,
            allowMultiple: false,
            withData: false,
          );

      if (!mounted || result == null || result.files.isEmpty) return;

      final pickedFile = result.files.first;
      final normalizedName = pickedFile.name.trim().toLowerCase();
      if (normalizedName.length <= 4 || !normalizedName.endsWith('.ex5')) {
        _showPickerMessage(
          'Only compiled .ex5 Expert Advisor files can be selected.',
        );
        return;
      }
      if (pickedFile.path == null || pickedFile.path!.isEmpty) {
        _showPickerMessage(
          'The selected file could not be read. Choose it from device storage and try again.',
        );
        return;
      }

      setState(() {
        _pickedFile = pickedFile;
        _pathCtrl.text = pickedFile.path!;
      });
    } on PlatformException {
      if (mounted) {
        _showPickerMessage(
          'Could not open the Android file picker. Please try again.',
        );
      }
    } catch (_) {
      if (mounted) {
        _showPickerMessage('Could not select the file. Please try again.');
      }
    } finally {
      if (mounted) setState(() => _pickingFile = false);
    }
  }

  void _showPickerMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  String _uploadFailureMessage(_UploadStage stage) {
    return switch (stage) {
      _UploadStage.reading =>
        'Could not read the selected file. Select it again and retry.',
      _UploadStage.requesting =>
        'Could not start the upload. Check the test connection and sign in again.',
      _UploadStage.transferring =>
        'The private storage upload failed. Check the test connection and retry.',
      _UploadStage.verifying =>
        'The file reached storage but could not be verified. Start a fresh upload.',
    };
  }

  Future<void> _upload() async {
    if (_pickedFile == null) return;
    final path = _pickedFile!.path;
    final name = _pickedFile!.name;
    if (path == null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('File path not available')));
      return;
    }
    final file = File(path);
    if (!file.existsSync()) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('File not found')));
      return;
    }
    setState(() => _uploading = true);
    final arts = context.read<ArtifactsProvider>();
    var stage = _UploadStage.reading;
    String? uploadedArtifactId;
    try {
      final bytes = await (widget.readFile?.call(path) ?? file.readAsBytes());

      stage = _UploadStage.requesting;
      final url = await arts.getPresignedUrl(
        fileName: name,
        fileSize: bytes.length,
      );

      stage = _UploadStage.transferring;
      final upload =
          widget.uploadClient?.put(
            Uri.parse(url),
            body: bytes,
            headers: {'Content-Type': 'application/octet-stream'},
          ) ??
          http.put(
            Uri.parse(url),
            body: bytes,
            headers: {'Content-Type': 'application/octet-stream'},
          );
      final putResp = await upload.timeout(const Duration(minutes: 2));
      if (putResp.statusCode < 200 || putResp.statusCode >= 300) {
        throw const HttpException('Object storage rejected the upload');
      }

      stage = _UploadStage.verifying;
      final artifact = await arts.confirmUpload(
        fileName: name,
        fileSize: bytes.length,
        storageKey: '',
      );
      uploadedArtifactId = artifact.id;
      if (mounted) {
        _pickedFile = null;
        _pathCtrl.clear();
      }
    } on TimeoutException {
      if (mounted) {
        _showPickerMessage(
          'The upload timed out. Check the test connection and retry.',
        );
      }
    } catch (_) {
      if (mounted) {
        _showPickerMessage(_uploadFailureMessage(stage));
      }
    } finally {
      if (mounted) setState(() => _uploading = false);
    }

    if (mounted && uploadedArtifactId != null) {
      Navigator.pushReplacementNamed(
        context,
        '/upload-progress/$uploadedArtifactId',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: AppBar(title: const Text('Upload EA')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(RuachSpacing.xl),
          children: [
            const SizedBox(height: RuachSpacing.xxl),
            Icon(
              Icons.cloud_upload_outlined,
              size: 48,
              color: isDark ? RuachColors.warmGold : RuachColors.midnightBlue,
            ),
            const SizedBox(height: RuachSpacing.lg),
            Text(
              'Upload Expert Advisor',
              style: RuachTypography.headlineLarge(isDark),
            ),
            const SizedBox(height: RuachSpacing.sm),
            Text(
              'Select an .ex5 file to upload.',
              style: RuachTypography.bodyMedium(isDark),
            ),
            const SizedBox(height: RuachSpacing.lg),
            RuachWarningBanner(
              severity: RuachBannerSeverity.info,
              message:
                  'Only .ex5 files are accepted. .mq5 source files and DLL imports are not supported.',
            ),
            const SizedBox(height: RuachSpacing.xxl),
            RuachPrimaryButton(
              label: 'Select .ex5 File',
              icon: const Icon(Icons.file_present_outlined, size: 20),
              loading: _pickingFile,
              onPressed: _pickingFile ? null : _pickFile,
            ),
            const SizedBox(height: RuachSpacing.lg),
            if (_pickedFile != null)
              RuachCard(
                child: Padding(
                  padding: const EdgeInsets.all(RuachSpacing.md),
                  child: Row(
                    children: [
                      Icon(
                        Icons.insert_drive_file_outlined,
                        color: isDark
                            ? RuachColors.textSecondaryDark
                            : RuachColors.textSecondaryLight,
                      ),
                      const SizedBox(width: RuachSpacing.md),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _fileName!,
                              style: RuachTypography.bodyMedium(isDark),
                            ),
                            Text(
                              '${(_pickedFile!.size / 1024).toStringAsFixed(1)} KB',
                              style: RuachTypography.bodySmall(isDark),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            if (_pickedFile != null) ...[
              const SizedBox(height: RuachSpacing.lg),
              RuachCard(
                child: Row(
                  children: [
                    Icon(
                      Icons.settings_outlined,
                      color: isDark
                          ? RuachColors.textSecondaryDark
                          : RuachColors.textSecondaryLight,
                    ),
                    const SizedBox(width: RuachSpacing.md),
                    Expanded(
                      child: Text(
                        'Attach .set file (optional)',
                        style: RuachTypography.bodyMedium(isDark),
                      ),
                    ),
                    Icon(
                      Icons.add,
                      color: isDark
                          ? RuachColors.warmGold
                          : RuachColors.midnightBlue,
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: RuachSpacing.xxl),
            RuachPrimaryButton(
              label: 'Upload & Scan',
              loading: _uploading,
              onPressed: (_pickedFile != null && !_uploading) ? _upload : null,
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
