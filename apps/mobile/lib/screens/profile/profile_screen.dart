import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/auth_provider.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _nameCtrl = TextEditingController();
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    final user = context.read<AuthProvider>().user;
    if (user != null) _nameCtrl.text = user.displayName;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _loading = true);
    await context.read<AuthProvider>().updateProfile(
      displayName: _nameCtrl.text,
    );
    setState(() => _loading = false);
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AuthProvider>().user;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(title: const Text('Profile')),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // This column had no scroll view, and it holds a text field: as
              // soon as the keyboard opened it took roughly half the viewport
              // and the content below had nowhere to go. Scrolling the form and
              // pinning Save keeps the action reachable above the keyboard.
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SizedBox(height: RuachSpacing.xl),
                      Center(
                        child: CircleAvatar(
                          radius: 40,
                          backgroundColor: isDark
                              ? RuachColors.warmGold
                              : RuachColors.midnightBlue,
                          child: Text(
                            user?.displayName.isNotEmpty == true
                                ? user!.displayName[0].toUpperCase()
                                : 'T',
                            style: const TextStyle(
                              fontSize: 32,
                              fontWeight: FontWeight.w700,
                              color: Colors.white,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: RuachSpacing.xxl),
                      RuachTextField(
                        label: 'Display Name',
                        controller: _nameCtrl,
                      ),
                      const SizedBox(height: RuachSpacing.lg),
                      RuachCard(
                        child: Column(
                          children: [
                            RuachDetailRow(
                              label: 'Email',
                              value: user?.email ?? '',
                            ),
                            RuachDetailRow(
                              label: 'Email Verified',
                              value: user?.emailVerified == true ? 'Yes' : 'No',
                            ),
                            RuachDetailRow(
                              label: 'Device Registered',
                              value: user?.deviceRegistered == true
                                  ? 'Yes'
                                  : 'No',
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: RuachSpacing.xxl),
                    ],
                  ),
                ),
              ),
              RuachPrimaryButton(
                label: 'Save',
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
