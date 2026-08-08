import 'package:flutter_test/flutter_test.dart';
import 'package:ruachtrader_mobile/models/user.dart';
import 'package:ruachtrader_mobile/providers/auth_provider.dart';
import 'package:ruachtrader_mobile/services/api_service.dart';

class InvalidCredentialsApiService extends MockApiService {
  @override
  Future<User> login({required String email, required String password}) async {
    throw Exception('Invalid credentials');
  }
}

void main() {
  test(
    'login explains invalid credentials without exposing exception details',
    () async {
      final auth = AuthProvider(InvalidCredentialsApiService());

      final result = await auth.login(
        email: 'unknown@example.com',
        password: 'incorrect',
      );

      expect(result, isFalse);
      expect(
        auth.error,
        'Email or password is incorrect. New testers must create an account first.',
      );
      expect(auth.error, isNot(contains('Exception:')));
    },
  );
}
