import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/inputs.dart';

void main() {
  group('RuachTextField', () {
    testWidgets('renders label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachTextField(label: 'Email')),
        ),
      );
      expect(find.text('Email'), findsOneWidget);
    });

    testWidgets('accepts text input', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachTextField(label: 'Name')),
        ),
      );
      await tester.enterText(find.byType(TextField), 'John');
      expect(find.text('John'), findsOneWidget);
    });
  });

  group('RuachPasswordField', () {
    testWidgets('renders label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachPasswordField(label: 'Password')),
        ),
      );
      expect(find.text('Password'), findsOneWidget);
    });

    testWidgets('toggles visibility', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachPasswordField(label: 'Password')),
        ),
      );
      expect(find.byIcon(Icons.visibility_outlined), findsOneWidget);
      await tester.tap(find.byIcon(Icons.visibility_outlined));
      await tester.pump();
      expect(find.byIcon(Icons.visibility_off_outlined), findsOneWidget);
    });
  });

  group('RuachSearchField', () {
    testWidgets('renders label as hint', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachSearchField(label: 'Search assets')),
        ),
      );
      expect(find.text('Search assets'), findsOneWidget);
    });

    testWidgets('accepts input', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachSearchField(label: 'Search')),
        ),
      );
      await tester.enterText(find.byType(TextField), 'EUR');
      expect(find.text('EUR'), findsOneWidget);
    });
  });
}
