import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/providers/chart_analysis_provider.dart';
import 'package:ruachtrader_mobile/screens/chart_scanner/chart_scanner_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

Widget _app({
  required ChartFilePicker picker,
  ChartFileReader? reader,
  http.Client? uploadClient,
}) {
  final api = MockApiService();
  return ChangeNotifierProvider(
    create: (_) => ChartAnalysisProvider(api),
    child: MaterialApp(
      home: Scaffold(
        body: ChartScannerView(
          pickFiles: picker,
          readFile: reader,
          uploadClient: uploadClient,
        ),
      ),
    ),
  );
}

void main() {
  testWidgets('accepts a PNG chart and returns a clearly bounded demo signal', (
    tester,
  ) async {
    var uploadCount = 0;
    final uploadClient = MockClient((request) async {
      uploadCount += 1;
      expect(request.method, 'PUT');
      expect(request.headers['content-type'], 'image/png');
      expect(request.bodyBytes, List<int>.filled(256, 0x42));
      return http.Response('', 200);
    });
    await tester.pumpWidget(
      _app(
        picker: () async => FilePickerResult([
          PlatformFile(
            name: 'eurusd-h1.png',
            size: 256,
            path: '/test/eurusd-h1.png',
          ),
        ]),
        reader: (_) async => List<int>.filled(256, 0x42),
        uploadClient: uploadClient,
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Select Chart Image'));
    await tester.pumpAndSettle();
    expect(find.text('eurusd-h1.png'), findsOneWidget);

    await tester.scrollUntilVisible(find.text('Analyze Chart'), 200);
    await tester.tap(find.text('Analyze Chart'));
    await tester.pumpAndSettle();

    expect(uploadCount, 1);
    expect(find.text('WAIT'), findsWidgets);
    expect(find.textContaining('Range consolidation'), findsWidgets);
    expect(find.textContaining('does not place trades'), findsWidgets);
  });

  testWidgets('rejects unsupported file types before upload', (tester) async {
    await tester.pumpWidget(
      _app(
        picker: () async => FilePickerResult([
          PlatformFile(name: 'chart.pdf', size: 256, path: '/test/chart.pdf'),
        ]),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Select Chart Image'));
    await tester.pump();

    expect(find.text('Select a PNG or JPEG chart screenshot.'), findsOneWidget);
    expect(find.text('chart.pdf'), findsNothing);
  });
}
