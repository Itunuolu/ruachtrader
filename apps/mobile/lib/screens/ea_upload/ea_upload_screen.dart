import 'dart:async';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:http/http.dart' as http;
import 'package:file_picker/file_picker.dart';
import '../../design_system.dart';
import '../../providers/artifacts_provider.dart';

typedef EaFilePicker = Future<FilePickerResult?> Function();
typedef EaFileReader = Future<List<int>> Function(String path);

enum _UploadStage {
  readingEa,
  readingSettings,
  requestingEa,
  transferringEa,
  requestingSettings,
  transferringSettings,
  verifyingSettings,
  verifyingEa,
}

class EaUploadScreen extends StatefulWidget {
  const EaUploadScreen({
    super.key,
    this.pickFiles,
    this.pickSetFile,
    this.readFile,
    this.uploadClient,
  });

  final EaFilePicker? pickFiles;
  final EaFilePicker? pickSetFile;
  final EaFileReader? readFile;
  final http.Client? uploadClient;

  @override
  State<EaUploadScreen> createState() => _EaUploadScreenState();
}

class _EaUploadScreenState extends State<EaUploadScreen> {
  final _pathCtrl = TextEditingController();
  PlatformFile? _pickedFile;
  PlatformFile? _pickedSetFile;
  bool _pickingFile = false;
  bool _pickingSetFile = false;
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
            // Browsers cannot expose a filesystem path. Request bytes there;
            // native platforms continue to use their local file path.
            withData: kIsWeb,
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
      final canRead =
          pickedFile.bytes != null ||
          (pickedFile.path != null && pickedFile.path!.isNotEmpty);
      if (!canRead) {
        _showPickerMessage(
          'The selected file could not be read. Choose it from device storage and try again.',
        );
        return;
      }

      setState(() {
        _pickedFile = pickedFile;
        _pickedSetFile = null;
        _pathCtrl.text = pickedFile.path ?? pickedFile.name;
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

  Future<void> _pickSettingsFile() async {
    if (_pickingSetFile || _uploading) return;
    setState(() => _pickingSetFile = true);

    try {
      final result =
          await widget.pickSetFile?.call() ??
          await FilePicker.platform.pickFiles(
            dialogTitle: 'Select an optional .set settings file',
            type: FileType.any,
            allowMultiple: false,
            withData: kIsWeb,
          );
      if (!mounted || result == null || result.files.isEmpty) return;

      final pickedFile = result.files.first;
      final normalizedName = pickedFile.name.trim().toLowerCase();
      if (normalizedName.length <= 4 || !normalizedName.endsWith('.set')) {
        _showPickerMessage('Only .set settings files can be selected.');
        return;
      }
      final canRead =
          pickedFile.bytes != null ||
          (pickedFile.path != null && pickedFile.path!.isNotEmpty);
      if (!canRead) {
        _showPickerMessage(
          'The selected settings file could not be read. Choose it from device storage and try again.',
        );
        return;
      }
      if (pickedFile.size <= 0 || pickedFile.size > 1024 * 1024) {
        _showPickerMessage('The .set file must be between 1 byte and 1 MB.');
        return;
      }

      setState(() => _pickedSetFile = pickedFile);
    } on PlatformException {
      if (mounted) {
        _showPickerMessage(
          'Could not open the Android file picker. Please try again.',
        );
      }
    } catch (_) {
      if (mounted) {
        _showPickerMessage(
          'Could not select the settings file. Please try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _pickingSetFile = false);
    }
  }

  void _showPickerMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  String _uploadFailureMessage(_UploadStage stage) {
    return switch (stage) {
      _UploadStage.readingEa =>
        'Could not read the selected file. Select it again and retry.',
      _UploadStage.readingSettings =>
        'Could not read the selected .set file. Select it again and retry.',
      _UploadStage.requestingEa =>
        'Could not start the upload. Check the test connection and sign in again.',
      _UploadStage.transferringEa =>
        'The private storage upload failed. Check the test connection and retry.',
      _UploadStage.requestingSettings =>
        'Could not start the .set upload. Check the test connection and retry.',
      _UploadStage.transferringSettings =>
        'The private .set storage upload failed. Check the test connection and retry.',
      _UploadStage.verifyingSettings =>
        'The .set file reached storage but could not be verified. Start a fresh upload.',
      _UploadStage.verifyingEa =>
        'The file reached storage but could not be verified. Start a fresh upload.',
    };
  }

  Future<void> _putObject(String url, List<int> bytes) async {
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
    final response = await upload.timeout(const Duration(minutes: 2));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw const HttpException('Object storage rejected the upload');
    }
  }

  Future<List<int>> _readPickedFile(PlatformFile selected) async {
    if (selected.bytes != null) return selected.bytes!;

    final path = selected.path;
    if (path == null || path.isEmpty) {
      throw const FileSystemException('Selected file bytes are unavailable');
    }
    final file = File(path);
    if (!file.existsSync()) {
      throw const FileSystemException('Selected file does not exist');
    }
    return widget.readFile?.call(path) ?? file.readAsBytes();
  }

  Future<void> _upload() async {
    if (_pickedFile == null) return;
    final selectedFile = _pickedFile!;
    final name = selectedFile.name;
    final settingsSelection = _pickedSetFile;
    final settingsPath = settingsSelection?.path;
    if (settingsSelection != null &&
        !kIsWeb &&
        (settingsPath == null || !File(settingsPath).existsSync())) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Settings file not found')));
      return;
    }
    setState(() => _uploading = true);
    final arts = context.read<ArtifactsProvider>();
    var stage = _UploadStage.readingEa;
    String? uploadedArtifactId;
    try {
      final bytes = await _readPickedFile(selectedFile);
      if (bytes.isEmpty || bytes.length > 50 * 1024 * 1024) {
        throw const FileSystemException('EA size is outside the allowed range');
      }

      List<int>? settingsBytes;
      if (settingsSelection != null) {
        stage = _UploadStage.readingSettings;
        settingsBytes = await _readPickedFile(settingsSelection);
        if (settingsBytes.isEmpty || settingsBytes.length > 1024 * 1024) {
          throw const FileSystemException(
            'Settings size is outside the allowed range',
          );
        }
      }

      stage = _UploadStage.requestingEa;
      final url = await arts.getPresignedUrl(
        fileName: name,
        fileSize: bytes.length,
      );

      stage = _UploadStage.transferringEa;
      await _putObject(url, bytes);

      if (settingsSelection != null && settingsBytes != null) {
        stage = _UploadStage.requestingSettings;
        final settingsUrl = await arts.getPresignedSettingsUrl(
          fileName: settingsSelection.name,
          fileSize: settingsBytes.length,
        );

        stage = _UploadStage.transferringSettings;
        await _putObject(settingsUrl, settingsBytes);

        stage = _UploadStage.verifyingSettings;
        await arts.confirmSettingsUpload(
          fileName: settingsSelection.name,
          fileSize: settingsBytes.length,
          storageKey: '',
        );
      }

      stage = _UploadStage.verifyingEa;
      final artifact = await arts.confirmUpload(
        fileName: name,
        fileSize: bytes.length,
        storageKey: '',
      );
      uploadedArtifactId = artifact.id;
      if (mounted) {
        _pickedFile = null;
        _pickedSetFile = null;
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
                onTap: (_pickingSetFile || _uploading)
                    ? null
                    : _pickSettingsFile,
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
                        _pickedSetFile?.name ?? 'Attach .set file (optional)',
                        style: RuachTypography.bodyMedium(isDark),
                      ),
                    ),
                    if (_pickingSetFile)
                      const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else
                      Icon(
                        _pickedSetFile == null ? Icons.add : Icons.edit,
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
