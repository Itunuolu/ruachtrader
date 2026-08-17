import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/formatters.dart';

void main() {
  // A fixed reference point, so these assertions do not depend on the clock.
  final now = DateTime.utc(2026, 8, 16, 12, 0, 0);

  group('formatRelativeTime', () {
    test('reports sub-minute ages as "just now" by default', () {
      expect(
        formatRelativeTime(now.subtract(const Duration(seconds: 5)), now: now),
        'just now',
      );
      expect(
        formatRelativeTime(now.subtract(const Duration(seconds: 59)), now: now),
        'just now',
      );
    });

    test('keeps second-level precision for liveness readouts', () {
      expect(
        formatRelativeTime(
          now.subtract(const Duration(seconds: 12)),
          now: now,
          withSeconds: true,
        ),
        '12s ago',
      );
    });

    test('climbs the ladder from minutes to days', () {
      expect(
        formatRelativeTime(now.subtract(const Duration(minutes: 1)), now: now),
        '1m ago',
      );
      expect(
        formatRelativeTime(now.subtract(const Duration(minutes: 59)), now: now),
        '59m ago',
      );
      expect(
        formatRelativeTime(now.subtract(const Duration(hours: 1)), now: now),
        '1h ago',
      );
      expect(
        formatRelativeTime(now.subtract(const Duration(hours: 23)), now: now),
        '23h ago',
      );
      expect(
        formatRelativeTime(now.subtract(const Duration(days: 1)), now: now),
        '1d ago',
      );
      expect(
        formatRelativeTime(now.subtract(const Duration(days: 6)), now: now),
        '6d ago',
      );
    });

    // The old per-screen copies stopped at hours or days, so a year-old
    // snapshot read "400d ago" and a three-day-old heartbeat read "72h ago".
    test('falls back to an absolute date past a week', () {
      final old = DateTime(2026, 3, 4, 9, 30);
      expect(formatRelativeTime(old, now: now), formatDisplayDate(old));
      expect(formatRelativeTime(old, now: now), contains('2026'));
    });

    test('does not render a future timestamp as negative elapsed time', () {
      expect(
        formatRelativeTime(now.add(const Duration(minutes: 5)), now: now),
        'just now',
      );
    });
  });

  group('formatDisplayDate', () {
    // The per-screen copies rendered '${dt.day}/${dt.month}/${dt.year}' —
    // "4/3/2026" is unpadded and ambiguous between day- and month-first.
    test('names the month so the order cannot be misread', () {
      expect(formatDisplayDate(DateTime(2026, 3, 4)), 'Mar 4, 2026');
    });
  });

  group('pluralize / countLabel', () {
    test('agrees with the count instead of hedging with "(s)"', () {
      expect(countLabel(1, 'version'), '1 version');
      expect(countLabel(0, 'version'), '0 versions');
      expect(countLabel(3, 'version'), '3 versions');
    });

    test('honours an irregular plural', () {
      expect(pluralize(1, 'entry', plural: 'entries'), 'entry');
      expect(pluralize(2, 'entry', plural: 'entries'), 'entries');
    });
  });
}
