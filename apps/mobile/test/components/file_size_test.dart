import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/file_size.dart';

void main() {
  test('does not display a non-empty sub-kilobyte artifact as zero', () {
    expect(formatArtifactFileSize(1), '<1 KB');
    expect(formatArtifactFileSize(1023), '<1 KB');
  });

  test('preserves whole-kilobyte artifact labels', () {
    expect(formatArtifactFileSize(0), '0 KB');
    expect(formatArtifactFileSize(1024), '1 KB');
    expect(formatArtifactFileSize(1536), '2 KB');
  });
}
