import 'package:intl/intl.dart';

/// Formats a timestamp as an unambiguous date.
///
/// Screens each grew their own `'${dt.day}/${dt.month}/${dt.year}'`, which
/// rendered "15/8/2026": unpadded, and ambiguous between day-first and
/// month-first readings. A named month cannot be misread either way.
String formatDisplayDate(DateTime dt) =>
    DateFormat.yMMMd().format(dt.toLocal());

/// Formats a timestamp as elapsed time, falling back to an absolute date.
///
/// Six screens carried private copies of this with five different ladders: two
/// fell back to an ambiguous `d/m/yyyy`, one stopped at hours (so a three-day-old
/// heartbeat read "72h ago") and one stopped at days (so a year-old snapshot read
/// "400d ago"). Past a week, elapsed time stops being the useful framing and a
/// date takes over.
///
/// Set [withSeconds] for liveness readouts — a heartbeat "12s ago" says
/// something "just now" does not. `now` is injectable so the thresholds can be
/// tested without waiting for the clock.
String formatRelativeTime(
  DateTime dt, {
  DateTime? now,
  bool withSeconds = false,
}) {
  final diff = (now ?? DateTime.now()).difference(dt);
  if (diff.isNegative) return 'just now';
  if (diff.inMinutes < 1) {
    return withSeconds ? '${diff.inSeconds}s ago' : 'just now';
  }
  if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
  if (diff.inHours < 24) return '${diff.inHours}h ago';
  if (diff.inDays < 7) return '${diff.inDays}d ago';
  return formatDisplayDate(dt);
}

/// Returns the form of `singular` that agrees with `count`.
///
/// Replaces the `'(s)'` hedge, which rendered "1 version(s)".
String pluralize(int count, String singular, {String? plural}) =>
    count == 1 ? singular : (plural ?? '${singular}s');

/// Returns `count` prefixed to an agreeing noun: "1 version", "3 versions".
String countLabel(int count, String singular, {String? plural}) =>
    '$count ${pluralize(count, singular, plural: plural)}';
