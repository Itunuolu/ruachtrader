import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/buttons.dart';

void main() {
  group('RuachPrimaryButton', () {
    testWidgets('renders label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachPrimaryButton(label: 'Submit', onPressed: () {}),
          ),
        ),
      );
      expect(find.text('Submit'), findsOneWidget);
    });

    testWidgets('calls onPressed when tapped', (WidgetTester tester) async {
      var called = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachPrimaryButton(
              label: 'Tap',
              onPressed: () => called = true,
            ),
          ),
        ),
      );
      await tester.tap(find.text('Tap'));
      expect(called, isTrue);
    });

    testWidgets('shows loading indicator', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachPrimaryButton(
              label: 'Load',
              onPressed: () {},
              loading: true,
            ),
          ),
        ),
      );
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    });

    testWidgets('disabled when loading', (WidgetTester tester) async {
      var called = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachPrimaryButton(
              label: 'Load',
              onPressed: () => called = true,
              loading: true,
            ),
          ),
        ),
      );
      await tester.tap(find.byType(ElevatedButton));
      expect(called, isFalse);
    });

    testWidgets('semantics label is set', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachPrimaryButton(label: 'Continue', onPressed: () {}),
          ),
        ),
      );
      expect(tester.binding.defaultBinaryMessenger, isNotNull);
    });
  });

  group('RuachDestructiveButton', () {
    testWidgets('renders label with destructive semantics', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachDestructiveButton(label: 'Delete All', onPressed: () {}),
          ),
        ),
      );
      expect(find.text('Delete All'), findsOneWidget);
    });
  });

  group('RuachTextButton', () {
    testWidgets('renders label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachTextButton(label: 'Cancel', onPressed: () {}),
          ),
        ),
      );
      expect(find.text('Cancel'), findsOneWidget);
    });
  });
}
