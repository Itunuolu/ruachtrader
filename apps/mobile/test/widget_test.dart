import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/main.dart';

void main() {
  testWidgets('renders the demo-only foundation', (WidgetTester tester) async {
    await tester.pumpWidget(const RuachTraderApp());

    expect(find.text('RuachTrader'), findsOneWidget);
    expect(find.text('Demo-only mobile foundation'), findsOneWidget);
  });
}
