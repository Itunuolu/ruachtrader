import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiClient {
  static const _defaultRequestTimeout = Duration(seconds: 20);

  final String baseUrl;
  final http.Client _client;
  final Duration requestTimeout;
  String? _accessToken;
  String? _refreshToken;
  Future<void> Function()? onRefreshFailed;
  Future<void> Function(String accessToken, String? refreshToken)?
  onTokensRefreshed;

  ApiClient({
    required this.baseUrl,
    http.Client? client,
    this.requestTimeout = _defaultRequestTimeout,
  }) : _client = client ?? http.Client();

  Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
  };

  void setTokens({String? accessToken, String? refreshToken}) {
    if (accessToken != null) _accessToken = accessToken;
    if (refreshToken != null) _refreshToken = refreshToken;
  }

  void clearTokens() {
    _accessToken = null;
    _refreshToken = null;
  }

  bool get hasToken => _accessToken != null;

  Future<ApiResponse> get(
    String path, {
    Map<String, String>? queryParams,
  }) async {
    final uri = Uri.parse(
      '$baseUrl$path',
    ).replace(queryParameters: queryParams);
    return _sendWithRefresh(() => _client.get(uri, headers: _headers));
  }

  Future<ApiResponse> post(
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? headers,
    bool refreshOnUnauthorized = true,
    Duration? requestTimeout,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    return _sendWithRefresh(
      () => _client.post(
        uri,
        headers: {..._headers, ...?headers},
        body: body != null ? jsonEncode(body) : null,
      ),
      refreshOnUnauthorized: refreshOnUnauthorized,
      requestTimeout: requestTimeout,
    );
  }

  Future<ApiResponse> patch(String path, {Map<String, dynamic>? body}) async {
    final uri = Uri.parse('$baseUrl$path');
    return _sendWithRefresh(
      () => _client.patch(
        uri,
        headers: _headers,
        body: body != null ? jsonEncode(body) : null,
      ),
    );
  }

  Future<ApiResponse> put(String path, {Map<String, dynamic>? body}) async {
    final uri = Uri.parse('$baseUrl$path');
    return _sendWithRefresh(
      () => _client.put(
        uri,
        headers: _headers,
        body: body != null ? jsonEncode(body) : null,
      ),
    );
  }

  Future<ApiResponse> delete(String path) async {
    final uri = Uri.parse('$baseUrl$path');
    return _sendWithRefresh(() => _client.delete(uri, headers: _headers));
  }

  Future<ApiResponse> postFormData(
    String path, {
    required Map<String, String> fields,
    required List<http.MultipartFile> files,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    final request = http.MultipartRequest('POST', uri);
    request.headers.addAll(_headers);
    request.fields.addAll(fields);
    request.files.addAll(files);
    final response = await _send(() async {
      final streamed = await _client.send(request);
      return http.Response.fromStream(streamed);
    });
    return _handle(response);
  }

  Future<T> _send<T>(
    Future<T> Function() operation, {
    Duration? timeout,
  }) async {
    try {
      return await operation().timeout(timeout ?? requestTimeout);
    } on TimeoutException {
      throw const ApiConnectionException();
    } on http.ClientException {
      throw const ApiConnectionException();
    }
  }

  Future<ApiResponse> _sendWithRefresh(
    Future<http.Response> Function() operation, {
    bool refreshOnUnauthorized = true,
    Duration? requestTimeout,
  }) async {
    var response = await _send(operation, timeout: requestTimeout);
    if (response.statusCode == 401 &&
        refreshOnUnauthorized &&
        _refreshToken != null) {
      final refreshed = await _tryRefresh();
      if (refreshed) {
        response = await _send(operation, timeout: requestTimeout);
      }
    }

    if (response.statusCode == 401) {
      await onRefreshFailed?.call();
    }

    return ApiResponse(response.statusCode, _parseBody(response.body));
  }

  Future<ApiResponse> _handle(http.Response response) async {
    if (response.statusCode == 401) {
      await onRefreshFailed?.call();
    }
    return ApiResponse(response.statusCode, _parseBody(response.body));
  }

  dynamic _parseBody(String body) {
    if (body.isEmpty) return null;
    try {
      return jsonDecode(body);
    } catch (_) {
      return null;
    }
  }

  Future<bool> _tryRefresh() async {
    try {
      final uri = Uri.parse('$baseUrl/v1/auth/refresh');
      final resp = await _client.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': _refreshToken}),
      );
      if (resp.statusCode == 200) {
        final data = jsonDecode(resp.body) as Map<String, dynamic>;
        _accessToken = data['accessToken'] as String;
        _refreshToken = data['refreshToken'] as String? ?? _refreshToken;
        await onTokensRefreshed?.call(_accessToken!, _refreshToken);
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  void dispose() => _client.close();
}

class ApiConnectionException implements Exception {
  static const message =
      'The RuachTrader test service is unavailable. Connect this phone to '
      'the test computer with USB debugging enabled, then try again.';

  const ApiConnectionException();

  @override
  String toString() => message;
}

class ApiResponse {
  final int statusCode;
  final dynamic data;

  const ApiResponse(this.statusCode, this.data);

  bool get isSuccess => statusCode >= 200 && statusCode < 300;
  String? get errorMessage =>
      data is Map ? (data as Map)['message'] as String? : null;
}
