import 'dart:io';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:ruachtrader_mobile/providers/artifacts_provider.dart';
import 'package:ruachtrader_mobile/screens/ea_upload/ea_upload_screen.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

Widget _testApp(
  EaFilePicker pickFiles, {
  EaFilePicker? pickSetFile,
  EaFileReader? readFile,
  ApiService? api,
  http.Client? uploadClient,
}) {
  final app = MaterialApp(
    home: EaUploadScreen(
      pickFiles: pickFiles,
      pickSetFile: pickSetFile,
      readFile: readFile,
      uploadClient: uploadClient,
    ),
    onGenerateRoute: (settings) {
      if (settings.name?.startsWith('/upload-progress/') ?? false) {
        return MaterialPageRoute<void>(
          builder: (_) => const Scaffold(body: Text('Upload complete')),
        );
      }
      return null;
    },
  );
  if (api == null) return app;
  return ChangeNotifierProvider(
    create: (_) => ArtifactsProvider(api),
    child: app,
  );
}

void main() {
  testWidgets('select button accepts an ex5 file from the system picker', (
    tester,
  ) async {
    var pickerCalls = 0;
    await tester.pumpWidget(
      _testApp(() async {
        pickerCalls += 1;
        return FilePickerResult([
          PlatformFile(
            name: 'strategy.EX5',
            size: 1024,
            path: '/test/strategy.EX5',
          ),
        ]);
      }),
    );

    await tester.tap(find.text('Select .ex5 File'));
    await tester.pumpAndSettle();

    expect(pickerCalls, 1);
    expect(find.text('strategy.EX5'), findsOneWidget);
    expect(find.text('1.0 KB'), findsOneWidget);
  });

  testWidgets('selection rejects files that are not ex5 artifacts', (
    tester,
  ) async {
    await tester.pumpWidget(
      _testApp(
        () async => FilePickerResult([
          PlatformFile(name: 'source.mq5', size: 512, path: '/test/source.mq5'),
        ]),
      ),
    );

    await tester.tap(find.text('Select .ex5 File'));
    await tester.pump();

    expect(
      find.text('Only compiled .ex5 Expert Advisor files can be selected.'),
      findsOneWidget,
    );
    expect(find.text('source.mq5'), findsNothing);
  });

  testWidgets('selection reports picker failures without crashing', (
    tester,
  ) async {
    await tester.pumpWidget(
      _testApp(() async {
        throw StateError('picker unavailable');
      }),
    );

    await tester.tap(find.text('Select .ex5 File'));
    await tester.pump();

    expect(
      find.text('Could not select the file. Please try again.'),
      findsOneWidget,
    );
  });

  testWidgets('selects and displays an optional set file', (tester) async {
    await tester.pumpWidget(
      _testApp(
        () async => FilePickerResult([
          PlatformFile(
            name: 'strategy.ex5',
            size: 32,
            path: '/ea/strategy.ex5',
          ),
        ]),
        pickSetFile: () async => FilePickerResult([
          PlatformFile(
            name: 'conservative.SET',
            size: 24,
            path: '/ea/conservative.SET',
          ),
        ]),
      ),
    );

    await tester.tap(find.text('Select .ex5 File'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Attach .set file (optional)'));
    await tester.pumpAndSettle();

    expect(find.text('conservative.SET'), findsOneWidget);
  });

  testWidgets('rejects a non-set optional settings selection', (tester) async {
    await tester.pumpWidget(
      _testApp(
        () async => FilePickerResult([
          PlatformFile(
            name: 'strategy.ex5',
            size: 32,
            path: '/ea/strategy.ex5',
          ),
        ]),
        pickSetFile: () async => FilePickerResult([
          PlatformFile(
            name: 'settings.zip',
            size: 24,
            path: '/ea/settings.zip',
          ),
        ]),
      ),
    );

    await tester.tap(find.text('Select .ex5 File'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Attach .set file (optional)'));
    await tester.pump();

    expect(
      find.text('Only .set settings files can be selected.'),
      findsOneWidget,
    );
    expect(find.text('settings.zip'), findsNothing);
  });

  testWidgets(
    'upload completes presign, storage PUT, verification, and navigation',
    (tester) async {
      final tempDirectory = Directory.systemTemp.createTempSync(
        'ruach-ea-upload-test-',
      );
      addTearDown(() => tempDirectory.deleteSync(recursive: true));
      final file = File('${tempDirectory.path}/strategy.ex5');
      file.writeAsBytesSync(List<int>.filled(32, 0xeb));

      var storagePutCount = 0;
      final uploadClient = MockClient((request) async {
        storagePutCount += 1;
        expect(request.method, 'PUT');
        expect(request.headers['content-type'], 'application/octet-stream');
        expect(request.bodyBytes, List<int>.filled(32, 0xeb));
        return http.Response('', 200);
      });

      await tester.pumpWidget(
        _testApp(
          () async => FilePickerResult([
            PlatformFile(name: 'strategy.ex5', size: 32, path: file.path),
          ]),
          readFile: (_) async => List<int>.filled(32, 0xeb),
          api: MockApiService(),
          uploadClient: uploadClient,
        ),
      );

      await tester.tap(find.text('Select .ex5 File'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Upload & Scan'), 200);
      await tester.tap(find.text('Upload & Scan'));
      await tester.pumpAndSettle();

      expect(storagePutCount, 1);
      expect(find.text('Upload complete'), findsOneWidget);
    },
  );

  testWidgets(
    'uploads and verifies optional settings before finalizing the EA',
    (tester) async {
      final tempDirectory = Directory.systemTemp.createTempSync(
        'ruach-ea-settings-upload-test-',
      );
      addTearDown(() => tempDirectory.deleteSync(recursive: true));
      final eaFile = File('${tempDirectory.path}/strategy.ex5')
        ..writeAsBytesSync(List<int>.filled(32, 0xeb));
      final setFile = File('${tempDirectory.path}/conservative.set')
        ..writeAsStringSync('Lots=0.10\nUseStopLoss=true');

      final uploadedPaths = <String>[];
      final uploadClient = MockClient((request) async {
        uploadedPaths.add(request.url.path);
        expect(request.method, 'PUT');
        expect(request.headers['content-type'], 'application/octet-stream');
        if (request.url.path.startsWith('/upload/')) {
          expect(request.bodyBytes, List<int>.filled(32, 0xeb));
        } else {
          expect(request.url.path, startsWith('/settings/'));
          expect(request.body, 'Lots=0.10\nUseStopLoss=true');
        }
        return http.Response('', 200);
      });

      await tester.pumpWidget(
        _testApp(
          () async => FilePickerResult([
            PlatformFile(name: 'strategy.ex5', size: 32, path: eaFile.path),
          ]),
          pickSetFile: () async => FilePickerResult([
            PlatformFile(
              name: 'conservative.set',
              size: setFile.lengthSync(),
              path: setFile.path,
            ),
          ]),
          readFile: (path) async => path.endsWith('.set')
              ? 'Lots=0.10\nUseStopLoss=true'.codeUnits
              : List<int>.filled(32, 0xeb),
          api: MockApiService(),
          uploadClient: uploadClient,
        ),
      );

      await tester.tap(find.text('Select .ex5 File'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Attach .set file (optional)'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Upload & Scan'), 200);
      await tester.tap(find.text('Upload & Scan'));
      await tester.pumpAndSettle();

      expect(uploadedPaths, hasLength(2));
      expect(uploadedPaths[0], startsWith('/upload/'));
      expect(uploadedPaths[1], startsWith('/settings/'));
      expect(find.text('Upload complete'), findsOneWidget);
    },
  );

  testWidgets('uploads a browser selection supplied as in-memory bytes', (
    tester,
  ) async {
    final bytes = Uint8List.fromList(List<int>.filled(32, 0xeb));
    var storagePutCount = 0;
    final uploadClient = MockClient((request) async {
      storagePutCount += 1;
      expect(request.method, 'PUT');
      expect(request.bodyBytes, bytes);
      return http.Response('', 200);
    });

    await tester.pumpWidget(
      _testApp(
        () async => FilePickerResult([
          PlatformFile(name: 'browser.ex5', size: bytes.length, bytes: bytes),
        ]),
        api: MockApiService(),
        uploadClient: uploadClient,
      ),
    );

    await tester.tap(find.text('Select .ex5 File'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Upload & Scan'), 200);
    await tester.tap(find.text('Upload & Scan'));
    await tester.pumpAndSettle();

    expect(storagePutCount, 1);
    expect(find.text('Upload complete'), findsOneWidget);
  });
}
