import 'dart:async';
import '../models/notification_item.dart';

typedef NotificationHandler = void Function(NotificationItem);

class NotificationService {
  final _controller = StreamController<NotificationItem>.broadcast();
  Timer? _mockTimer;
  int _counter = 0;

  static const _eventTypes = [
    ('TERMINAL_OFFLINE', 'Terminal Offline', 'Heartbeat not received'),
    ('RISK_WARNING', 'Risk Warning', 'Approaching risk threshold'),
    ('EA_STARTED', 'EA Started', 'Expert Advisor started trading'),
    ('POSITION_OPENED', 'Position Opened', 'New trading position'),
    ('TERMINAL_RECOVERED', 'Terminal Recovered', 'Terminal is back online'),
  ];

  Stream<NotificationItem> get onNotification => _controller.stream;
  Stream<NotificationItem> get stream => _controller.stream;

  void init() {
    _mockTimer = Timer.periodic(const Duration(minutes: 3), (_) {
      _counter++;
      final event = _eventTypes[_counter % _eventTypes.length];
      _controller.add(
        NotificationItem(
          id: 'push_${DateTime.now().millisecondsSinceEpoch}',
          type: event.$1,
          title: event.$2,
          body: '${event.$3} for Demo EUR',
          read: false,
          deploymentId: 'dep1',
          createdAt: DateTime.now(),
        ),
      );
    });
  }

  void emitLocal({
    required String type,
    required String title,
    required String body,
    String? deploymentId,
    String priority = 'NORMAL',
  }) {
    _controller.add(
      NotificationItem(
        id: 'local_${DateTime.now().millisecondsSinceEpoch}',
        type: type,
        title: title,
        body: body,
        read: false,
        deploymentId: deploymentId,
        priority: priority,
        createdAt: DateTime.now(),
      ),
    );
  }

  void dispose() {
    _mockTimer?.cancel();
    _controller.close();
  }
}
