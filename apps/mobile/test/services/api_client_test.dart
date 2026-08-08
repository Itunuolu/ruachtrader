import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ruachtrader_mobile/services/api_client.dart';

void main() {
  group('ApiClient connection failures', () {
    test('replaces socket details with a safe recovery message', () async {
      final httpClient = MockClient((request) async {
        throw http.ClientException(
          'Connection refused at http://127.0.0.1:3001',
          request.url,
        );
      });
      final client = ApiClient(
        baseUrl: 'http://127.0.0.1:3001',
        client: httpClient,
      );

      await expectLater(
        client.post('/v1/auth/registrations', body: const {}),
        throwsA(
          isA<ApiConnectionException>()
              .having(
                (error) => error.toString(),
                'message',
                ApiConnectionException.message,
              )
              .having(
                (error) => error.toString(),
                'host details',
                isNot(contains('127.0.0.1')),
              ),
        ),
      );
    });

    test('returns the same safe message when a request times out', () async {
      final httpClient = MockClient((request) async {
        await Completer<http.Response>().future;
        return http.Response('', 200);
      });
      final client = ApiClient(
        baseUrl: 'http://127.0.0.1:3001',
        client: httpClient,
        requestTimeout: const Duration(milliseconds: 10),
      );

      await expectLater(
        client.get('/health/live'),
        throwsA(
          isA<ApiConnectionException>().having(
            (error) => error.toString(),
            'message',
            ApiConnectionException.message,
          ),
        ),
      );
    });

    test(
      'allows an explicit bounded timeout for long-running analysis',
      () async {
        final httpClient = MockClient((request) async {
          await Future<void>.delayed(const Duration(milliseconds: 25));
          return http.Response('{}', 200);
        });
        final client = ApiClient(
          baseUrl: 'http://test.local',
          client: httpClient,
          requestTimeout: const Duration(milliseconds: 5),
        );

        final response = await client.post(
          '/v1/chart-analyses/chart-1/analyze',
          requestTimeout: const Duration(milliseconds: 100),
        );

        expect(response.isSuccess, isTrue);
      },
    );
  });
}
