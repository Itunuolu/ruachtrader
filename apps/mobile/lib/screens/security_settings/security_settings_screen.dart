import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/auth_provider.dart';

class SecuritySettingsScreen extends StatefulWidget {
  const SecuritySettingsScreen({super.key});

  @override
  State<SecuritySettingsScreen> createState() => _SecuritySettingsScreenState();
}

class _SecuritySettingsScreenState extends State<SecuritySettingsScreen> {
  bool _biometricEnabled = false;
  bool _loading = false;

  Future<void> _save() async {
    setState(() => _loading = true);
    final auth = context.read<AuthProvider>();
    await auth.updateSecuritySettings(biometricEnabled: _biometricEnabled);
    setState(() => _loading = false);
    if (mounted) Navigator.pushReplacementNamed(context, '/home');
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: AppBar(title: const Text('Security Settings')),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // The settings scroll, Continue stays put. With no scroll view the
              // `Spacer` that used to sit here went negative at a large system
              // font and pushed the button off the bottom of the screen.
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SizedBox(height: RuachSpacing.xxl),
                      Icon(
                        Icons.fingerprint,
                        size: 48,
                        color: isDark
                            ? RuachColors.warmGold
                            : RuachColors.midnightBlue,
                      ),
                      const SizedBox(height: RuachSpacing.lg),
                      Text(
                        'Security Settings',
                        style: RuachTypography.headlineLarge(isDark),
                      ),
                      const SizedBox(height: RuachSpacing.sm),
                      Text(
                        'Configure additional security for your account.',
                        style: RuachTypography.bodyMedium(isDark),
                      ),
                      const SizedBox(height: RuachSpacing.xxl),
                      RuachCard(
                        child: Row(
                          children: [
                            Icon(
                              Icons.fingerprint,
                              color: isDark
                                  ? RuachColors.warmGold
                                  : RuachColors.midnightBlue,
                            ),
                            const SizedBox(width: RuachSpacing.md),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Biometric Authentication',
                                    style: RuachTypography.titleMedium(isDark),
                                  ),
                                  const SizedBox(height: RuachSpacing.xxs),
                                  Text(
                                    'Use fingerprint or face unlock for app access',
                                    style: RuachTypography.bodySmall(isDark),
                                  ),
                                ],
                              ),
                            ),
                            Switch(
                              value: _biometricEnabled,
                              onChanged: (v) =>
                                  setState(() => _biometricEnabled = v),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: RuachSpacing.xl),
                      RuachWarningBanner(
                        severity: RuachBannerSeverity.info,
                        message:
                            'Your broker password will never be stored or displayed on this device after submission.',
                      ),
                      const SizedBox(height: RuachSpacing.xl),
                    ],
                  ),
                ),
              ),
              RuachPrimaryButton(
                label: 'Continue',
                loading: _loading,
                onPressed: _save,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
