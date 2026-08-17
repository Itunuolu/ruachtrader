const int _bytesPerKib = 1024;
const int _bytesPerMib = 1024 * 1024;
const int _bytesPerGib = 1024 * 1024 * 1024;

/// Drops a trailing `.0` so a whole number reads as "50" rather than "50.0".
String _trimTrailingZero(double value) {
  final fixed = value.toStringAsFixed(1);
  return fixed.endsWith('.0') ? fixed.substring(0, fixed.length - 2) : fixed;
}

/// Formats an artifact size for display.
///
/// Artifacts run from a 1 KiB floor to the 50 MiB `MAX_EX5_SIZE` ceiling, so a
/// kilobytes-only scale rendered a maximum-size upload as "51200 KB". Sizes at
/// or above a mebibyte get their own unit, keeping one decimal place so
/// neighbouring sizes stay distinguishable.
String formatArtifactFileSize(int bytes) {
  if (bytes <= 0) return '0 KB';
  if (bytes < _bytesPerKib) return '<1 KB';
  if (bytes < _bytesPerMib) {
    return '${(bytes / _bytesPerKib).toStringAsFixed(0)} KB';
  }
  if (bytes < _bytesPerGib) {
    return '${_trimTrailingZero(bytes / _bytesPerMib)} MB';
  }
  return '${_trimTrailingZero(bytes / _bytesPerGib)} GB';
}
