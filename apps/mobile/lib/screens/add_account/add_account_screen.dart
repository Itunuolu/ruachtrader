import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/accounts_provider.dart';

class AddAccountScreen extends StatefulWidget {
  const AddAccountScreen({super.key});

  @override
  State<AddAccountScreen> createState() => _AddAccountScreenState();
}

class _AddAccountScreenState extends State<AddAccountScreen> {
  final _labelCtrl = TextEditingController();
  final _numberCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  bool _loading = false;
  bool _catalogLoading = true;
  String? _numberError;
  String? _passwordError;
  String? _catalogError;

  Map<String, dynamic>? _selectedBroker;
  Map<String, dynamic>? _selectedServer;

  @override
  void initState() {
    super.initState();
    _labelCtrl.text = 'Deriv Demo';
    _loadDerivCatalog();
  }

  Future<void> _loadDerivCatalog() async {
    final provider = context.read<AccountsProvider>();
    await provider.loadBrokers();
    if (!mounted) return;

    final derivBrokers = provider.brokers.where(
      (broker) => (broker['name'] as String?)?.toLowerCase() == 'deriv',
    );
    if (derivBrokers.isEmpty) {
      setState(() {
        _catalogLoading = false;
        _catalogError =
            provider.error ??
            'Deriv demo is not available in the broker catalog.';
      });
      return;
    }

    final deriv = derivBrokers.first;
    setState(() => _selectedBroker = deriv);
    await provider.loadBrokerServers(deriv['id'] as String);
    if (!mounted) return;

    final demoServers = provider.servers.where(
      (server) =>
          server['isDemo'] == true &&
          (server['name'] as String?)?.toLowerCase() == 'deriv-demo',
    );
    setState(() {
      _catalogLoading = false;
      if (demoServers.isEmpty) {
        _catalogError =
            provider.error ?? 'The Deriv-Demo MT5 server is not configured.';
      } else {
        _selectedServer = demoServers.first;
        _catalogError = null;
      }
    });
  }

  @override
  void dispose() {
    _labelCtrl.dispose();
    _numberCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final accountNumber = _numberCtrl.text.trim();
    final password = _passwordCtrl.text;
    final numberIsValid = RegExp(r'^[1-9][0-9]{4,19}$').hasMatch(accountNumber);
    setState(() {
      _numberError = numberIsValid
          ? null
          : 'Enter the 5–20 digit MT5 login shown in Deriv Trader’s Hub.';
      _passwordError = password.isEmpty
          ? 'Enter your Deriv MT5 password.'
          : null;
    });
    if (!numberIsValid ||
        password.isEmpty ||
        _selectedBroker == null ||
        _selectedServer == null) {
      return;
    }

    setState(() => _loading = true);
    final ok = await context.read<AccountsProvider>().addAccount(
      label: _labelCtrl.text.trim().isEmpty
          ? 'Deriv Demo'
          : _labelCtrl.text.trim(),
      mt5AccountNumber: accountNumber,
      broker: _selectedBroker!['name'] as String,
      server: _selectedServer!['id'] as String,
      password: password,
    );
    _passwordCtrl.clear();
    if (!mounted) return;
    setState(() => _loading = false);
    if (ok) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Deriv demo account saved. It will be verified on the assigned MT5 terminal before the EA can start.',
          ),
        ),
      );
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final provider = context.watch<AccountsProvider>();

    return Scaffold(
      appBar: AppBar(title: const Text('Connect Deriv Demo')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(RuachSpacing.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              RuachDemoAccountBadge(),
              const SizedBox(height: RuachSpacing.lg),
              Text(
                'Use the MT5 login and MT5 password from Deriv Trader’s Hub. Do not enter your main Deriv account password.',
                style: RuachTypography.bodySmall(isDark),
              ),
              const SizedBox(height: RuachSpacing.lg),
              const RuachWarningBanner(
                severity: RuachBannerSeverity.info,
                message:
                    'Demo only: the terminal must independently confirm Deriv-Demo and MT5 demo mode before an EA can run.',
              ),
              const SizedBox(height: RuachSpacing.xl),
              RuachTextField(
                label: 'Account Label',
                controller: _labelCtrl,
                hintText: 'Deriv Demo',
              ),
              const SizedBox(height: RuachSpacing.lg),
              RuachTextField(
                label: 'Deriv MT5 Login',
                controller: _numberCtrl,
                keyboardType: TextInputType.number,
                inputFormatters: [
                  FilteringTextInputFormatter.digitsOnly,
                  LengthLimitingTextInputFormatter(20),
                ],
                errorText: _numberError,
              ),
              const SizedBox(height: RuachSpacing.lg),
              DropdownButtonFormField<Map<String, dynamic>>(
                key: ValueKey(
                  'deriv-broker-${_selectedBroker?['id'] ?? 'loading'}',
                ),
                initialValue: _selectedBroker,
                decoration: const InputDecoration(labelText: 'Broker'),
                items: _selectedBroker == null
                    ? const []
                    : [
                        DropdownMenuItem(
                          value: _selectedBroker,
                          child: Text(_selectedBroker!['name'] as String),
                        ),
                      ],
                onChanged: null,
              ),
              const SizedBox(height: RuachSpacing.lg),
              DropdownButtonFormField<Map<String, dynamic>>(
                key: ValueKey(
                  'deriv-server-${_selectedServer?['id'] ?? 'loading'}',
                ),
                initialValue: _selectedServer,
                decoration: const InputDecoration(labelText: 'MT5 Server'),
                items: _selectedServer == null
                    ? const []
                    : [
                        DropdownMenuItem(
                          value: _selectedServer,
                          child: Text(_selectedServer!['name'] as String),
                        ),
                      ],
                onChanged: null,
              ),
              if (_catalogLoading) ...[
                const SizedBox(height: RuachSpacing.md),
                const LinearProgressIndicator(),
              ],
              if (_catalogError != null) ...[
                const SizedBox(height: RuachSpacing.md),
                RuachWarningBanner(
                  severity: RuachBannerSeverity.error,
                  message: _catalogError!,
                  actionLabel: 'Retry',
                  onAction: () {
                    setState(() {
                      _catalogLoading = true;
                      _catalogError = null;
                      _selectedBroker = null;
                      _selectedServer = null;
                    });
                    _loadDerivCatalog();
                  },
                ),
              ],
              const SizedBox(height: RuachSpacing.lg),
              RuachPasswordField(
                label: 'Deriv MT5 Password',
                controller: _passwordCtrl,
                errorText: _passwordError,
              ),
              const SizedBox(height: RuachSpacing.sm),
              Text(
                'Your password will not be stored on this device after submission.',
                style: RuachTypography.bodySmall(isDark).copyWith(
                  color: isDark
                      ? RuachColors.textSecondaryDark
                      : RuachColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: RuachSpacing.xxl),
              RuachPrimaryButton(
                label: 'Connect Deriv Demo',
                loading: _loading,
                disabled: _catalogLoading || _catalogError != null,
                onPressed: _add,
              ),
              if (provider.error != null && !_loading) ...[
                const SizedBox(height: RuachSpacing.md),
                RuachWarningBanner(
                  severity: RuachBannerSeverity.error,
                  message: provider.error!.replaceFirst('Exception: ', ''),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
