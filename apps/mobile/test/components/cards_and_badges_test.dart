import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/components/cards.dart';
import 'package:ruachtrader_mobile/components/badges.dart';
import 'package:ruachtrader_mobile/components/displays.dart';

void main() {
  group('RuachCard', () {
    testWidgets('renders child', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: RuachCard(child: Text('Hello'))),
        ),
      );
      expect(find.text('Hello'), findsOneWidget);
    });

    testWidgets('triggers onTap', (WidgetTester tester) async {
      var tapped = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachCard(child: Text('Tap'), onTap: () => tapped = true),
          ),
        ),
      );
      await tester.tap(find.text('Tap'));
      expect(tapped, isTrue);
    });
  });

  group('RuachMetricCard', () {
    testWidgets('renders label and value', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachMetricCard(label: 'Balance', value: '10,000.00'),
          ),
        ),
      );
      expect(find.text('Balance'), findsOneWidget);
      expect(find.text('10,000.00'), findsOneWidget);
    });

    testWidgets('renders prefix', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachMetricCard(
              label: 'Balance',
              value: '500.00',
              prefix: '\$',
            ),
          ),
        ),
      );
      expect(find.text('\$'), findsOneWidget);
    });

    testWidgets('renders subtitle', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachMetricCard(
              label: 'Balance',
              value: '500.00',
              subtitle: 'Updated 2m ago',
            ),
          ),
        ),
      );
      expect(find.text('Updated 2m ago'), findsOneWidget);
    });
  });

  group('RuachStatusBadge', () {
    testWidgets('renders label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachStatusBadge(
              label: 'Active',
              status: RuachStatus.success,
            ),
          ),
        ),
      );
      expect(find.text('Active'), findsOneWidget);
    });
  });

  group('RuachDemoAccountBadge', () {
    testWidgets('renders DEMO label', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(home: Scaffold(body: RuachDemoAccountBadge())),
      );
      expect(find.text('DEMO'), findsOneWidget);
    });
  });

  group('RuachMetricDisplay', () {
    testWidgets('renders label and value', (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RuachMetricDisplay(label: 'Equity', value: '10,000.00'),
          ),
        ),
      );
      expect(find.text('EQUITY'), findsOneWidget);
      expect(find.text('10,000.00'), findsOneWidget);
    });
  });
}
