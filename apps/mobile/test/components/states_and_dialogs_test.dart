import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/states.dart';
import 'package:ruachtrader_mobile/components/dialogs.dart';

void main() {
  group('RuachLoadingState', () {
    testWidgets('renders message', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachLoadingState(message: 'Loading account...'),
          ),
        ),
      );
      expect(find.text('Loading account...'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    });

    testWidgets('renders default message', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(home: Scaffold(body: RuachLoadingState())),
      );
      expect(find.text('Loading...'), findsOneWidget);
    });
  });

  group('RuachErrorState', () {
    testWidgets('renders message', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachErrorState(message: 'Connection failed')),
        ),
      );
      expect(find.text('Connection failed'), findsOneWidget);
    });

    testWidgets('shows retry button when onRetry provided', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachErrorState(message: 'Failed', onRetry: () {}),
          ),
        ),
      );
      expect(find.text('Try Again'), findsOneWidget);
    });

    testWidgets('calls onRetry', (WidgetTester tester) async {
      var retried = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachErrorState(
              message: 'Failed',
              onRetry: () => retried = true,
            ),
          ),
        ),
      );
      await tester.tap(find.text('Try Again'));
      expect(retried, isTrue);
    });

    testWidgets('shows details', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachErrorState(message: 'Failed', details: 'Error code 500'),
          ),
        ),
      );
      expect(find.text('Error code 500'), findsOneWidget);
    });
  });

  group('RuachEmptyState', () {
    testWidgets('renders message', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachEmptyState(message: 'No accounts yet')),
        ),
      );
      expect(find.text('No accounts yet'), findsOneWidget);
    });

    testWidgets('shows action button when provided', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachEmptyState(
              message: 'Empty',
              actionLabel: 'Add',
              onAction: () {},
            ),
          ),
        ),
      );
      expect(find.text('Add'), findsOneWidget);
    });
  });

  group('RuachConfirmationDialog', () {
    testWidgets('renders title and message', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () => showRuachConfirmation(
                  context: context,
                  title: 'Confirm',
                  message: 'Are you sure?',
                  confirmLabel: 'Delete',
                  destructive: true,
                ),
                child: const Text('Show'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Show'));
      await tester.pumpAndSettle();
      expect(find.text('Confirm'), findsOneWidget);
      expect(find.text('Are you sure?'), findsOneWidget);
      expect(find.text('Delete'), findsOneWidget);
      expect(find.text('Cancel'), findsOneWidget);
    });
  });
}
