import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/banners.dart';

void main() {
  group('RuachWarningBanner', () {
    testWidgets('renders message', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachWarningBanner(message: 'Risk limit approaching'),
          ),
        ),
      );
      expect(find.text('Risk limit approaching'), findsOneWidget);
    });

    testWidgets('renders action label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachWarningBanner(
              message: 'Warning',
              actionLabel: 'Review',
              onAction: () {},
            ),
          ),
        ),
      );
      expect(find.text('Review'), findsOneWidget);
    });

    testWidgets('calls onAction', (WidgetTester tester) async {
      var acted = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachWarningBanner(
              message: 'Warning',
              actionLabel: 'Review',
              onAction: () => acted = true,
            ),
          ),
        ),
      );
      await tester.tap(find.text('Review'));
      expect(acted, isTrue);
    });

    testWidgets('calls onDismiss', (WidgetTester tester) async {
      var dismissed = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachWarningBanner(
              message: 'Warning',
              onDismiss: () => dismissed = true,
            ),
          ),
        ),
      );
      await tester.tap(find.byIcon(Icons.close));
      expect(dismissed, isTrue);
    });

    testWidgets('renders all severity types without error', (
      WidgetTester tester,
    ) async {
      for (final severity in RuachBannerSeverity.values) {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: RuachWarningBanner(
                message: severity.name,
                severity: severity,
              ),
            ),
          ),
        );
        expect(find.text(severity.name), findsOneWidget);
      }
    });
  });
}
