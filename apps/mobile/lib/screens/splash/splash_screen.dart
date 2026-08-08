import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/auth_provider.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _init());
  }

  Future<void> _init() async {
    final auth = context.read<AuthProvider>();
    final ready = await auth.bootstrapDeviceWorkspace();
    if (!mounted) return;
    if (ready) {
      Navigator.pushReplacementNamed(context, '/home');
      return;
    }
    setState(() => _error = auth.error);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.shield_outlined,
              color: isDark ? RuachColors.warmGold : RuachColors.midnightBlue,
              size: 64,
            ),
            const SizedBox(height: RuachSpacing.lg),
            Text('RuachTrader', style: RuachTypography.displayMedium(isDark)),
            const SizedBox(height: RuachSpacing.xxl),
            if (_error == null)
              const SizedBox(
                width: 24,
                height: 24,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            else ...[
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: RuachSpacing.xl,
                ),
                child: Text(
                  _error!,
                  textAlign: TextAlign.center,
                  style: RuachTypography.bodyMedium(
                    isDark,
                  ).copyWith(color: RuachColors.error),
                ),
              ),
              const SizedBox(height: RuachSpacing.lg),
              RuachPrimaryButton(
                label: 'Retry',
                onPressed: () {
                  setState(() => _error = null);
                  _init();
                },
              ),
            ],
          ],
        ),
      ),
    );
  }
}
