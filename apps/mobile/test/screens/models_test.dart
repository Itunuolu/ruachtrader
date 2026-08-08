import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/models/user.dart';
import 'package:ruachtrader_mobile/models/trading_account.dart';
import 'package:ruachtrader_mobile/models/ea_artifact.dart';
import 'package:ruachtrader_mobile/models/deployment.dart';
import 'package:ruachtrader_mobile/models/risk_policy.dart';
import 'package:ruachtrader_mobile/models/notification_item.dart';
import 'package:ruachtrader_mobile/models/dashboard_data.dart';
import 'package:ruachtrader_mobile/models/deployment_log.dart';
import 'package:ruachtrader_mobile/models/chart_analysis.dart';

void main() {
  group('User model', () {
    test('fromJson creates user', () {
      final user = User.fromJson({
        'id': 'u1',
        'email': 'test@example.com',
        'displayName': 'Test',
        'emailVerified': true,
        'deviceRegistered': false,
      });
      expect(user.id, equals('u1'));
      expect(user.email, equals('test@example.com'));
      expect(user.emailVerified, true);
    });

    test('toJson round-trips', () {
      final user = const User(id: 'u1', email: 'e@e.com', displayName: 'T');
      final json = user.toJson();
      final restored = User.fromJson(json);
      expect(restored.id, equals(user.id));
      expect(restored.email, equals(user.email));
    });

    test('copyWith updates fields', () {
      final user = const User(id: 'u1', email: 'a@a.com', displayName: 'A');
      final updated = user.copyWith(displayName: 'B');
      expect(updated.displayName, equals('B'));
      expect(updated.id, equals('u1'));
    });
  });

  group('TradingAccount model', () {
    test('fromJson creates account', () {
      final acct = TradingAccount.fromJson({
        'id': 'a1',
        'label': 'Demo EUR',
        'mt5AccountNumber': 12345678,
        'broker': 'MetaQuotes Demo',
        'server': 'MetaQuotes-Demo',
        'accountStatus': 'connected',
        'balance': '10000.00',
        'isDemo': true,
        'createdAt': DateTime.now().toIso8601String(),
      });
      expect(acct.mt5AccountNumber, equals('12345678'));
      expect(acct.isDemo, true);
      expect(acct.balance, equals('10000.00'));
    });

    test('copyWith', () {
      final acct = TradingAccount(
        id: 'a1',
        label: 'L',
        mt5AccountNumber: '1',
        broker: 'B',
        server: 'S',
        createdAt: DateTime.now(),
      );
      final updated = acct.copyWith(balance: '5000.00');
      expect(updated.balance, equals('5000.00'));
      expect(updated.mt5AccountNumber, equals('1'));
    });
  });

  group('EaArtifact model', () {
    test('fromJson creates artifact', () {
      final art = EaArtifact.fromJson({
        'id': 'ea1',
        'name': 'TestEA',
        'fileName': 'TestEA.ex5',
        'fileSize': 1000,
        'scanStatus': 'clean',
        'createdAt': DateTime.now().toIso8601String(),
        'updatedAt': DateTime.now().toIso8601String(),
      });
      expect(art.name, equals('TestEA'));
      expect(art.scanStatus, equals('clean'));
    });

    test('copyWith updates scan status', () {
      final art = EaArtifact(
        id: 'ea1',
        name: 'T',
        fileName: 'T.ex5',
        fileSize: 100,
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      );
      final updated = art.copyWith(scanStatus: 'infected');
      expect(updated.scanStatus, equals('infected'));
    });
  });

  group('Deployment model', () {
    test('fromJson creates deployment', () {
      final dep = Deployment.fromJson({
        'id': 'd1',
        'status': 'running',
        'accountId': 'a1',
        'artifactId': 'ea1',
        'symbol': 'EURUSD',
        'timeframe': 'H1',
        'createdAt': DateTime.now().toIso8601String(),
        'updatedAt': DateTime.now().toIso8601String(),
      });
      expect(dep.isActive, true);
      expect(dep.symbol, equals('EURUSD'));
    });

    test('status helper methods', () {
      final active = Deployment(
        id: 'd1',
        status: 'running',
        accountId: 'a1',
        accountLabel: '',
        artifactId: 'ea1',
        artifactName: '',
        symbol: '',
        timeframe: '',
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      );
      expect(active.isActive, true);
      expect(active.isStopped, false);

      final stopped = active.copyWith(status: 'stopped');
      expect(stopped.isStopped, true);
      expect(stopped.isActive, false);
    });
  });

  group('RiskPolicy model', () {
    test('fromJson creates policy', () {
      final policy = RiskPolicy.fromJson({
        'id': 'rp1',
        'name': 'Conservative',
        'status': 'active',
        'maxDrawdown': '15.00',
        'createdAt': DateTime.now().toIso8601String(),
        'updatedAt': DateTime.now().toIso8601String(),
      });
      expect(policy.name, equals('Conservative'));
      expect(policy.maxDrawdown, equals('15.00'));
    });
  });

  group('NotificationItem model', () {
    test('fromJson creates notification', () {
      final notif = NotificationItem.fromJson({
        'id': 'n1',
        'type': 'risk_warning',
        'title': 'Warning',
        'body': 'Body text',
        'read': false,
        'createdAt': DateTime.now().toIso8601String(),
      });
      expect(notif.title, equals('Warning'));
      expect(notif.read, false);
    });

    test('copyWith marks read', () {
      final n = NotificationItem(
        id: 'n1',
        type: 't',
        title: 'T',
        body: 'B',
        createdAt: DateTime.now(),
      );
      expect(n.copyWith(read: true).read, true);
    });
  });

  group('DashboardData model', () {
    test('initial provides zeros', () {
      final d = DashboardData.initial();
      expect(d.activeDeployments, equals(0));
      expect(d.timestamp, isNotNull);
    });
  });

  group('DeploymentLog model', () {
    test('fromJson creates log entry', () {
      final log = DeploymentLog.fromJson({
        'id': 'l1',
        'level': 'info',
        'message': 'Test log',
        'timestamp': DateTime.now().toIso8601String(),
      });
      expect(log.level, equals('info'));
      expect(log.message, equals('Test log'));
    });
  });

  group('ChartAnalysis model', () {
    test(
      'parses the versioned structured chart result without numeric rounding',
      () {
        final analysis = ChartAnalysis.fromJson({
          'id': 'chart-1',
          'originalFilename': 'eurusd.png',
          'fileSizeBytes': 1024,
          'mimeType': 'image/png',
          'status': 'COMPLETED',
          'schemaVersion': 'RT-CHART-ANALYSIS-1',
          'isForexChart': true,
          'instrument': 'EUR/USD',
          'timeframe': 'H1',
          'signal': 'BUY',
          'confidence': 68,
          'summary': 'Visible momentum is bullish.',
          'result': {
            'patterns': [
              {
                'name': 'Ascending support',
                'direction': 'BULLISH',
                'evidence': 'Visible lows are higher.',
              },
            ],
            'supportLevels': ['1.08001'],
            'resistanceLevels': ['1.08609'],
            'invalidation': 'Structure fails below 1.08001.',
            'riskNotes': ['Screenshot-only observation.'],
            'limitations': ['No live quotes.'],
          },
          'analyzedAt': '2026-07-30T20:00:01.000Z',
          'createdAt': '2026-07-30T20:00:00.000Z',
          'updatedAt': '2026-07-30T20:00:01.000Z',
          'version': 2,
        });

        expect(analysis.isCompleted, isTrue);
        expect(analysis.signal, 'BUY');
        expect(analysis.patterns.single.direction, 'BULLISH');
        expect(analysis.supportLevels.single, '1.08001');
      },
    );
  });

  group('Position model', () {
    test('fromJson creates position', () {
      final pos = Position.fromJson({
        'id': 'p1',
        'ticket': '1001',
        'symbol': 'EURUSD',
        'type': 'buy',
        'volume': 0.1,
        'openPrice': '1.0850',
        'currentPrice': '1.0875',
        'profit': '+25.00',
        'swap': '-0.50',
        'openTime': DateTime.now().toIso8601String(),
      });
      expect(pos.type, equals('buy'));
      expect(pos.volume, equals(0.1));
    });
  });

  group('Order model', () {
    test('fromJson creates order', () {
      final order = Order.fromJson({
        'id': 'o1',
        'ticket': '2001',
        'symbol': 'EURUSD',
        'type': 'buy_limit',
        'status': 'pending',
        'volume': 0.1,
        'price': '1.0800',
        'createdAt': DateTime.now().toIso8601String(),
      });
      expect(order.type, equals('buy_limit'));
      expect(order.status, equals('pending'));
    });
  });

  group('TradeHistoryItem model', () {
    test('fromJson creates trade history', () {
      final trade = TradeHistoryItem.fromJson({
        'id': 'th1',
        'ticket': '3001',
        'symbol': 'EURUSD',
        'type': 'buy',
        'volume': 0.1,
        'openPrice': '1.0800',
        'closePrice': '1.0850',
        'profit': '+50.00',
        'openTime': DateTime.now().toIso8601String(),
        'closeTime': DateTime.now().toIso8601String(),
      });
      expect(trade.profit, equals('+50.00'));
      expect(trade.volume, equals(0.1));
    });
  });
}
