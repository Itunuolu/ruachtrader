import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/providers/wizard_provider.dart';

WizardProvider _selected() => WizardProvider()
  ..setAccount('acct1')
  ..setArtifact('ea1');

void main() {
  group('Risk limit validation', () {
    test('accepts canonical decimal amounts', () {
      for (final input in [
        '1',
        '500',
        '500.00',
        '0.5',
        '0.000001',
        // The largest amount a Decimal(20,6) column holds.
        '99999999999999.999999',
        ' 750.25 ',
      ]) {
        expect(WizardProvider.riskLimitError(input), isNull, reason: input);
      }
    });

    test('asks for an amount when nothing was typed', () {
      expect(WizardProvider.riskLimitError(''), 'Enter an amount.');
      expect(WizardProvider.riskLimitError('   '), 'Enter an amount.');
    });

    test('refuses zero, because no loss could ever breach it', () {
      for (final input in ['0', '0.0', '0.000000']) {
        expect(
          WizardProvider.riskLimitError(input),
          'The amount must be greater than zero.',
          reason: input,
        );
      }
    });

    test('refuses anything the API would not store as an exact amount', () {
      for (final input in [
        '-500',
        '500,00',
        '1,000',
        'abc',
        '01.5',
        '.5',
        '500.',
        '1e3',
        '12.1234567',
        '1000000000000000',
        '500 000',
        'NaN',
      ]) {
        expect(WizardProvider.riskLimitError(input), isNotNull, reason: input);
      }
    });

    test('both limits are required before the wizard is complete', () {
      final wizard = _selected();
      expect(wizard.isComplete, false);

      wizard.setMaxDailyLossInput('500.00');
      expect(wizard.isComplete, false);

      wizard.setMaxAccountDrawdownInput('1000');
      expect(wizard.isComplete, true);
    });

    test('sends the typed amount verbatim, without parsing it', () {
      final wizard = _selected()
        ..setMaxDailyLossInput(' 500.10 ')
        ..setMaxAccountDrawdownInput('abc');

      expect(wizard.maxDailyLossValue, '500.10');
      expect(wizard.maxAccountDrawdownValue, isNull);
    });

    test('a later invalid edit withdraws a value that was valid', () {
      final wizard = _selected()..setMaxDailyLossInput('500.00');
      expect(wizard.maxDailyLossValue, '500.00');

      wizard.setMaxDailyLossInput('500.00.00');

      expect(wizard.maxDailyLossValue, isNull);
      expect(wizard.isComplete, false);
    });

    test('reset clears the limits with the selections', () {
      final wizard = _selected()
        ..setMaxDailyLossInput('500.00')
        ..setMaxAccountDrawdownInput('1000')
        ..reset();

      expect(wizard.maxDailyLossInput, isEmpty);
      expect(wizard.maxAccountDrawdownInput, isEmpty);
      expect(wizard.hasValidRiskLimits, false);
    });
  });

  group('Settings file choice', () {
    test('belongs to one EA and is cleared when another EA is chosen', () {
      final wizard = _selected();
      wizard.setSetFile('uploaded-settings.set');
      expect(wizard.selectedSetFile, 'uploaded-settings.set');

      wizard.setArtifact('ea2');

      expect(wizard.selectedSetFile, isNull);
    });

    test('survives a change of version for the same EA', () {
      final wizard = _selected();
      wizard.setSetFile('uploaded-settings.set');

      wizard.setVersion('v2');

      expect(wizard.selectedSetFile, 'uploaded-settings.set');
    });
  });
}
