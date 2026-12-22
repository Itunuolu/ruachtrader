import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/badges.dart';
import 'package:ruachtrader_mobile/components/scan_status_badge.dart';

Widget _host(String scanStatus) => MaterialApp(
  home: Scaffold(body: RuachScanStatusBadge(scanStatus: scanStatus)),
);

/// The status colour actually painted, read back off the rendered pill.
RuachStatus _statusOf(WidgetTester tester) =>
    tester.widget<RuachStatusBadge>(find.byType(RuachStatusBadge)).status;

void main() {
  testWidgets('labels every status the API can actually produce', (
    tester,
  ) async {
    // These six are the client vocabulary produced by
    // RealApiService._mapArtifactStatus. None may render as a raw enum.
    const expected = {
      'pending': 'Pending',
      'scanning': 'Scanning',
      'clean': 'Clean',
      'malicious': 'Threat',
      'rejected': 'Rejected',
      'deleted': 'Deleted',
    };
    for (final entry in expected.entries) {
      await tester.pumpWidget(_host(entry.key));
      expect(
        find.text(entry.value),
        findsOneWidget,
        reason: 'status "${entry.key}" should render as "${entry.value}"',
      );
    }
  });

  testWidgets('distinguishes a security rejection from an inert state', (
    tester,
  ) async {
    // Two screens styled `rejected` the same neutral grey as `pending`, so a
    // refused upload was indistinguishable from one that had not started.
    await tester.pumpWidget(_host('rejected'));
    expect(_statusOf(tester), RuachStatus.error);

    await tester.pumpWidget(_host('pending'));
    expect(_statusOf(tester), RuachStatus.neutral);
  });

  testWidgets('flags a quarantined artifact as a threat', (tester) async {
    await tester.pumpWidget(_host('malicious'));
    expect(_statusOf(tester), RuachStatus.error);
    expect(find.text('malicious'), findsNothing);
  });

  testWidgets('never leaks an unrecognised status to the user', (tester) async {
    await tester.pumpWidget(_host('some_future_state'));
    expect(find.text('some_future_state'), findsNothing);
    expect(find.text('Status unknown'), findsOneWidget);
  });
}
