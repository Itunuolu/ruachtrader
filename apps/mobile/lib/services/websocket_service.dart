import 'dart:async';

class WebSocketEvent {
  final String type;
  final Map<String, dynamic> data;

  const WebSocketEvent({required this.type, required this.data});
}

typedef WebSocketEventHandler = void Function(WebSocketEvent);

class WebSocketService {
  final _controller = StreamController<WebSocketEvent>.broadcast();
  Timer? _mockTimer;
  int _counter = 0;

  Stream<WebSocketEvent> get events => _controller.stream;

  void connect() {
    _mockTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      _counter++;
      _controller.add(
        WebSocketEvent(
          type: 'heartbeat',
          data: {
            'deploymentId': 'dep1',
            'terminalStatus': 'online',
            'eaStatus': 'running',
            'timestamp': DateTime.now().toIso8601String(),
          },
        ),
      );
      if (_counter % 6 == 0) {
        _controller.add(
          WebSocketEvent(
            type: 'account_snapshot',
            data: {
              'accountId': 'acct1',
              'balance': '10450.32',
              'equity': '10380.15',
              'dailyPnl': '-120.45',
              'timestamp': DateTime.now().toIso8601String(),
            },
          ),
        );
      }
    });
  }

  void disconnect() {
    _mockTimer?.cancel();
    _mockTimer = null;
  }

  void dispose() {
    disconnect();
    _controller.close();
  }
}
