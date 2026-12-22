import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../components/formatters.dart';
import '../../design_system.dart';
import '../../providers/wizard_provider.dart';
import '../../providers/accounts_provider.dart';
import '../../providers/artifacts_provider.dart';
import '../../providers/deployments_provider.dart';
import '../../services/api_service.dart';

String _symbolLabel(String symbol) => symbol == 'XAUUSD' ? 'XAU/USD' : symbol;

class DeploymentWizardScreen extends StatefulWidget {
  final String? artifactId;
  const DeploymentWizardScreen({super.key, this.artifactId});

  @override
  State<DeploymentWizardScreen> createState() => _DeploymentWizardScreenState();
}

class _DeploymentWizardScreenState extends State<DeploymentWizardScreen> {
  final _pageCtrl = PageController();
  bool _creating = false;
  String? _submitError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AccountsProvider>().loadAccounts();
      context.read<ArtifactsProvider>().loadArtifacts();
      if (widget.artifactId != null) {
        context.read<WizardProvider>().setArtifact(widget.artifactId!);
      }
    });
  }

  @override
  void dispose() {
    _pageCtrl.dispose();
    super.dispose();
  }

  static const _steps = [
    'Account',
    'EA',
    '.set File',
    'Symbol',
    'Timeframe',
    'Risk Policy',
    'Review',
  ];

  @override
  Widget build(BuildContext context) {
    final wizard = context.watch<WizardProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: const Text('New Deployment'),
        leading: IconButton(
          icon: const Icon(Icons.close),
          onPressed: () {
            wizard.reset();
            Navigator.pop(context);
          },
        ),
      ),
      body: Column(
        children: [
          _stepIndicator(wizard.currentStep, isDark),
          Expanded(
            child: PageView(
              controller: _pageCtrl,
              physics: const NeverScrollableScrollPhysics(),
              onPageChanged: (i) => wizard.goToStep(i),
              children: [
                _SelectAccountStep(wizard: wizard),
                _SelectEaStep(wizard: wizard),
                _SelectSetFileStep(wizard: wizard),
                _SelectSymbolStep(wizard: wizard),
                _SelectTimeframeStep(wizard: wizard),
                _RiskPolicyStep(wizard: wizard),
                _ReviewStep(wizard: wizard),
              ],
            ),
          ),
          _bottomNav(wizard, isDark),
        ],
      ),
    );
  }

  /// The wizard's progress header: a numbered dot per step, plus one legible
  /// label for the step you are on.
  ///
  /// Each step used to carry its own 9px caption. Seven of them shared the
  /// 328dp of usable width on a 360dp screen — 47dp apiece — so "Timeframe"
  /// and "Risk Policy" ran into their neighbours, and at a large system font
  /// the whole row became unreadable. The dots still show progress at a
  /// glance; the name of the current step is now large enough to read.
  Widget _stepIndicator(int current, bool isDark) {
    final step = current.clamp(0, _steps.length - 1);
    final accent = isDark ? RuachColors.warmGold : RuachColors.midnightBlue;
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: RuachSpacing.lg,
        vertical: RuachSpacing.md,
      ),
      child: Column(
        children: [
          Semantics(
            label: 'Step ${step + 1} of ${_steps.length}: ${_steps[step]}',
            child: ExcludeSemantics(
              child: Row(
                children: List.generate(_steps.length, (i) {
                  final isActive = i == step;
                  final isDone = i < step;
                  final ringColor = isDone
                      ? RuachColors.success
                      : (isActive
                            ? accent
                            : (isDark
                                  ? RuachColors.borderDark
                                  : RuachColors.borderLight));
                  return Expanded(
                    child: Center(
                      child: Container(
                        width: 24,
                        height: 24,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: isDone
                              ? RuachColors.success
                              : (isActive ? accent : Colors.transparent),
                          border: Border.all(color: ringColor),
                        ),
                        child: isDone
                            ? const Icon(
                                Icons.check,
                                size: 14,
                                color: Colors.white,
                              )
                            // Scaled down rather than allowed to overflow the
                            // circle at a large system font.
                            : FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Text(
                                  '${i + 1}',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                    color: isActive
                                        ? Colors.white
                                        : (isDark
                                              ? RuachColors.textSecondaryDark
                                              : RuachColors.textSecondaryLight),
                                  ),
                                ),
                              ),
                      ),
                    ),
                  );
                }),
              ),
            ),
          ),
          const SizedBox(height: RuachSpacing.sm),
          Text(
            'Step ${step + 1} of ${_steps.length} · ${_steps[step]}',
            style: RuachTypography.bodySmall(isDark).copyWith(color: accent),
            textAlign: TextAlign.center,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }

  Widget _bottomNav(WizardProvider wizard, bool isDark) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (_submitError != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(
              RuachSpacing.lg,
              0,
              RuachSpacing.lg,
              RuachSpacing.sm,
            ),
            child: RuachWarningBanner(
              severity: RuachBannerSeverity.error,
              message: _submitError!,
              onDismiss: () => setState(() => _submitError = null),
            ),
          ),
        Container(
          padding: const EdgeInsets.all(RuachSpacing.lg),
          child: Row(
            children: [
              if (wizard.currentStep > 0)
                Expanded(
                  child: RuachSecondaryButton(
                    label: 'Back',
                    onPressed: _creating
                        ? null
                        : () {
                            wizard.previousStep();
                            _pageCtrl.previousPage(
                              duration: const Duration(milliseconds: 300),
                              curve: Curves.easeInOut,
                            );
                          },
                  ),
                )
              else
                const Spacer(),
              const SizedBox(width: RuachSpacing.md),
              if (wizard.currentStep < 6)
                Expanded(
                  child: RuachPrimaryButton(
                    label: 'Next',
                    onPressed: _creating
                        ? null
                        : () {
                            wizard.nextStep();
                            _pageCtrl.nextPage(
                              duration: const Duration(milliseconds: 300),
                              curve: Curves.easeInOut,
                            );
                          },
                  ),
                )
              else
                Expanded(
                  child: RuachPrimaryButton(
                    label: 'Create Deployment',
                    loading: _creating,
                    onPressed: () => _createDeployment(wizard),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _createDeployment(WizardProvider wizard) async {
    if (_creating) return;
    if (!wizard.hasRequiredSelections) {
      setState(
        () => _submitError = 'Select a demo account and EA before creating.',
      );
      return;
    }
    if (!wizard.hasValidRiskLimits) {
      setState(
        () => _submitError =
            'Enter a positive amount for both risk limits, with at most 6 '
            'decimal places, before creating. A deployment without a risk '
            'policy is not monitored.',
      );
      return;
    }

    setState(() {
      _creating = true;
      _submitError = null;
    });
    final deps = context.read<DeploymentsProvider>();
    final api = context.read<ApiService>();
    try {
      final dep = await deps.createDeployment(
        accountId: wizard.selectedAccountId!,
        artifactId: wizard.selectedArtifactId!,
        versionId: wizard.selectedVersionId,
        setFileName: wizard.selectedSetFile,
        symbol: wizard.selectedSymbol,
        timeframe: wizard.selectedTimeframe,
      );
      if (!mounted) return;
      if (dep == null) {
        setState(() => _submitError = _deploymentErrorMessage(deps.error));
        return;
      }
      // The deployment exists now; its risk policy must exist too, or nothing
      // monitors it. Create it before any success navigation so a failure
      // leaves the user here with an honest error instead of a false success.
      try {
        await api.createRiskPolicy(
          dep.id,
          maxDailyLoss: wizard.maxDailyLossValue!,
          maxAccountDrawdown: wizard.maxAccountDrawdownValue!,
        );
      } catch (e) {
        if (!mounted) return;
        setState(() => _submitError = _unmonitoredDeploymentMessage(e));
        return;
      }
      if (!mounted) return;
      wizard.reset();
      Navigator.pushReplacementNamed(context, '/deployment-progress/${dep.id}');
    } finally {
      if (mounted) {
        setState(() => _creating = false);
      }
    }
  }

  String _deploymentErrorMessage(String? error) {
    final message = error?.replaceFirst(RegExp(r'^Exception: '), '').trim();
    return message == null || message.isEmpty
        ? 'Could not create deployment. Check the account and EA, then try again.'
        : message;
  }

  String _unmonitoredDeploymentMessage(Object error) {
    const base =
        'The deployment was created but its risk policy was not saved, so it '
        'is not monitored. Terminate it from its deployment screen before '
        'trying again.';
    final reason = error
        .toString()
        .replaceFirst(RegExp(r'^Exception: '), '')
        .trim();
    return reason.isEmpty ? base : '$base Reason: $reason';
  }
}

class _SelectAccountStep extends StatelessWidget {
  final WizardProvider wizard;
  const _SelectAccountStep({required this.wizard});

  @override
  Widget build(BuildContext context) {
    final accts = context.watch<AccountsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (accts.loading) return const RuachLoadingState();
    return RadioGroup<String>(
      groupValue: wizard.selectedAccountId,
      onChanged: (value) {
        if (value != null) {
          wizard.setAccount(value);
        }
      },
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.lg),
        children: [
          Text('Select Account', style: RuachTypography.headlineMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          Text(
            'Choose the MT5 demo account for this deployment.',
            style: RuachTypography.bodyMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.lg),
          ...accts.accounts.map(
            (a) => RuachCard(
              onTap: () => wizard.setAccount(a.id),
              child: Row(
                children: [
                  Radio<String>(value: a.id),
                  const SizedBox(width: RuachSpacing.sm),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          a.label,
                          style: RuachTypography.titleMedium(isDark),
                        ),
                        Text(
                          '#${a.mt5AccountNumber} · ${a.broker}',
                          style: RuachTypography.bodySmall(isDark),
                        ),
                      ],
                    ),
                  ),
                  RuachDemoAccountBadge(),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SelectEaStep extends StatelessWidget {
  final WizardProvider wizard;
  const _SelectEaStep({required this.wizard});

  @override
  Widget build(BuildContext context) {
    final arts = context.watch<ArtifactsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (arts.loading) return const RuachLoadingState();
    return RadioGroup<String>(
      groupValue: wizard.selectedArtifactId,
      onChanged: (value) {
        if (value != null) {
          wizard.setArtifact(value);
        }
      },
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.lg),
        children: [
          Text('Select EA', style: RuachTypography.headlineMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          Text(
            'Choose the Expert Advisor to deploy.',
            style: RuachTypography.bodyMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.lg),
          ...arts.artifacts
              .where((a) => a.scanStatus == 'clean')
              .map(
                (a) => RuachCard(
                  onTap: () => wizard.setArtifact(a.id),
                  child: Row(
                    children: [
                      Radio<String>(value: a.id),
                      const SizedBox(width: RuachSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              a.name,
                              style: RuachTypography.titleMedium(isDark),
                            ),
                            Text(
                              countLabel(a.versions.length, 'version'),
                              style: RuachTypography.bodySmall(isDark),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: RuachSpacing.sm),
                      RuachStatusBadge(
                        label: 'Clean',
                        status: RuachStatus.success,
                      ),
                    ],
                  ),
                ),
              ),
          if (arts.artifacts.where((a) => a.scanStatus == 'clean').isEmpty)
            RuachEmptyState(
              message: 'No clean EAs available.\nUpload and scan one first.',
              actionLabel: 'Upload EA',
              onAction: () => Navigator.pushNamed(context, '/ea-upload'),
            ),
        ],
      ),
    );
  }
}

/// The value sent as `setFileName` when the user opts into the EA's uploaded
/// settings file. The server treats this purely as a flag that its stored,
/// verified settings artifact must be attached — the string itself is never
/// used for a lookup (`deployments.service.ts` refuses any `setFileName` when
/// the EA has no verified settings file) — so it states what it really is.
const _uploadedSettingsFlag = 'uploaded-settings.set';

class _SelectSetFileStep extends StatefulWidget {
  final WizardProvider wizard;
  const _SelectSetFileStep({required this.wizard});

  @override
  State<_SelectSetFileStep> createState() => _SelectSetFileStepState();
}

class _SelectSetFileStepState extends State<_SelectSetFileStep> {
  /// Detail loads were already requested for these artifact IDs, so a rebuild
  /// loop cannot re-fetch the same artifact while one request is in flight.
  String? _detailRequestedFor;

  @override
  Widget build(BuildContext context) {
    final wizard = widget.wizard;
    final arts = context.watch<ArtifactsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final artifactId = wizard.selectedArtifactId;
    // Only detail responses say whether the EA has a verified settings file,
    // so fetch the detail once before offering the option.
    if (artifactId != null &&
        !arts.isDetailLoaded(artifactId) &&
        _detailRequestedFor != artifactId) {
      _detailRequestedFor = artifactId;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          context.read<ArtifactsProvider>().selectArtifact(artifactId);
        }
      });
    }
    final artifact = arts.artifacts
        .where((a) => a.id == artifactId)
        .firstOrNull;
    final hasSettings = artifact?.hasSettingsFile ?? false;

    return RadioGroup<String?>(
      groupValue: wizard.selectedSetFile,
      onChanged: wizard.setSetFile,
      child: Padding(
        padding: const EdgeInsets.all(RuachSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Optional: .set File',
              style: RuachTypography.headlineMedium(isDark),
            ),
            const SizedBox(height: RuachSpacing.sm),
            Text(
              'Choose whether this deployment starts from a settings file.',
              style: RuachTypography.bodyMedium(isDark),
            ),
            const SizedBox(height: RuachSpacing.lg),
            if (artifact == null)
              Text(
                'Select an EA first; its settings file, if it has one, is '
                'offered here.',
                style: RuachTypography.bodySmall(isDark),
              )
            else if (!hasSettings)
              Text(
                'This EA has no verified settings file, so the deployment '
                "will use the EA's built-in default parameters.",
                style: RuachTypography.bodySmall(isDark),
              ),
            const SizedBox(height: RuachSpacing.md),
            if (artifact != null && hasSettings)
              RuachCard(
                onTap: () => wizard.setSetFile(_uploadedSettingsFlag),
                child: Row(
                  children: [
                    Radio<String?>(value: _uploadedSettingsFlag),
                    const SizedBox(width: RuachSpacing.sm),
                    Icon(
                      Icons.settings_outlined,
                      color: isDark
                          ? RuachColors.textSecondaryDark
                          : RuachColors.textSecondaryLight,
                    ),
                    const SizedBox(width: RuachSpacing.sm),
                    Expanded(
                      child: Text(
                        'Use the settings file uploaded with this EA',
                        style: RuachTypography.bodyLarge(isDark),
                      ),
                    ),
                  ],
                ),
              ),
            RuachCard(
              onTap: () => wizard.setSetFile(null),
              child: Row(
                children: [
                  Radio<String?>(value: null),
                  const SizedBox(width: RuachSpacing.sm),
                  Expanded(
                    child: Text(
                      'Use default EA parameters',
                      style: RuachTypography.bodyLarge(isDark),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SelectSymbolStep extends StatelessWidget {
  final WizardProvider wizard;
  const _SelectSymbolStep({required this.wizard});

  static const _symbols = [
    'EURUSD',
    'GBPUSD',
    'USDJPY',
    'AUDUSD',
    'USDCAD',
    'NZDUSD',
    'EURGBP',
    'EURJPY',
    'GBPJPY',
    'XAUUSD',
  ];

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return RadioGroup<String>(
      groupValue: wizard.selectedSymbol,
      onChanged: (value) {
        if (value != null) {
          wizard.setSymbol(value);
        }
      },
      child: ListView(
        padding: const EdgeInsets.all(RuachSpacing.lg),
        children: [
          Text('Select Symbol', style: RuachTypography.headlineMedium(isDark)),
          const SizedBox(height: RuachSpacing.sm),
          Text(
            'Choose the trading symbol for this EA.',
            style: RuachTypography.bodyMedium(isDark),
          ),
          const SizedBox(height: RuachSpacing.lg),
          ..._symbols.map(
            (s) => RuachCard(
              onTap: () => wizard.setSymbol(s),
              child: Row(
                children: [
                  Radio<String>(value: s),
                  const SizedBox(width: RuachSpacing.sm),
                  Text(
                    _symbolLabel(s),
                    style: RuachTypography.bodyLarge(isDark),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SelectTimeframeStep extends StatelessWidget {
  final WizardProvider wizard;
  const _SelectTimeframeStep({required this.wizard});

  static const _tfs = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'];

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return ListView(
      padding: const EdgeInsets.all(RuachSpacing.lg),
      children: [
        Text('Select Timeframe', style: RuachTypography.headlineMedium(isDark)),
        const SizedBox(height: RuachSpacing.sm),
        Text(
          'Choose the chart timeframe.',
          style: RuachTypography.bodyMedium(isDark),
        ),
        const SizedBox(height: RuachSpacing.lg),
        Wrap(
          spacing: RuachSpacing.sm,
          runSpacing: RuachSpacing.sm,
          children: _tfs.map((tf) {
            final selected = wizard.selectedTimeframe == tf;
            return Semantics(
              button: true,
              child: GestureDetector(
                onTap: () => wizard.setTimeframe(tf),
                child: Container(
                  width: 80,
                  padding: const EdgeInsets.symmetric(
                    vertical: RuachSpacing.md,
                  ),
                  decoration: BoxDecoration(
                    color: selected
                        ? (isDark
                              ? RuachColors.warmGold
                              : RuachColors.midnightBlue)
                        : (isDark
                              ? RuachColors.cardDark
                              : RuachColors.cardLight),
                    borderRadius: BorderRadius.circular(RuachRadii.md),
                    border: Border.all(
                      color: selected
                          ? (isDark
                                ? RuachColors.warmGold
                                : RuachColors.midnightBlue)
                          : (isDark
                                ? RuachColors.borderDark
                                : RuachColors.borderLight),
                    ),
                  ),
                  child: Text(
                    tf,
                    textAlign: TextAlign.center,
                    style: RuachTypography.labelLarge(
                      isDark,
                    ).copyWith(color: selected ? Colors.white : null),
                  ),
                ),
              ),
            );
          }).toList(),
        ),
      ],
    );
  }
}

class _RiskPolicyStep extends StatefulWidget {
  final WizardProvider wizard;
  const _RiskPolicyStep({required this.wizard});

  @override
  State<_RiskPolicyStep> createState() => _RiskPolicyStepState();
}

class _RiskPolicyStepState extends State<_RiskPolicyStep> {
  late final TextEditingController _dailyCtrl = TextEditingController(
    text: widget.wizard.maxDailyLossInput,
  );
  late final TextEditingController _drawdownCtrl = TextEditingController(
    text: widget.wizard.maxAccountDrawdownInput,
  );

  @override
  void dispose() {
    _dailyCtrl.dispose();
    _drawdownCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final wizard = widget.wizard;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    // Inline feedback only once something was typed; an untouched field is
    // reported by the create-time check instead.
    final dailyError = _dailyCtrl.text.isEmpty
        ? null
        : WizardProvider.riskLimitError(_dailyCtrl.text);
    final drawdownError = _drawdownCtrl.text.isEmpty
        ? null
        : WizardProvider.riskLimitError(_drawdownCtrl.text);

    return ListView(
      padding: const EdgeInsets.all(RuachSpacing.lg),
      children: [
        Text('Risk Policy', style: RuachTypography.headlineMedium(isDark)),
        const SizedBox(height: RuachSpacing.sm),
        Text(
          'Set the loss limits risk monitoring will enforce on this '
          'deployment. Breaching a limit can stop or quarantine it '
          'automatically.',
          style: RuachTypography.bodyMedium(isDark),
        ),
        const SizedBox(height: RuachSpacing.lg),
        RuachWarningBanner(
          severity: RuachBannerSeverity.info,
          message:
              'Risk monitoring runs continuously. Threshold breaches may stop '
              'or quarantine the deployment automatically.',
        ),
        const SizedBox(height: RuachSpacing.md),
        Text(
          'Both limits are amounts in the demo account\'s currency — for '
          'example 500.00 — not percentages.',
          style: RuachTypography.bodySmall(isDark),
        ),
        const SizedBox(height: RuachSpacing.md),
        RuachTextField(
          label: 'Max daily loss (account currency)',
          controller: _dailyCtrl,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          onChanged: wizard.setMaxDailyLossInput,
          errorText: dailyError,
        ),
        const SizedBox(height: RuachSpacing.md),
        RuachTextField(
          label: 'Max account drawdown (account currency)',
          controller: _drawdownCtrl,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          onChanged: wizard.setMaxAccountDrawdownInput,
          errorText: drawdownError,
        ),
      ],
    );
  }
}

class _ReviewStep extends StatelessWidget {
  final WizardProvider wizard;
  const _ReviewStep({required this.wizard});

  @override
  Widget build(BuildContext context) {
    final accts = context.watch<AccountsProvider>();
    final arts = context.watch<ArtifactsProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final account = accts.accounts
        .where((a) => a.id == wizard.selectedAccountId)
        .firstOrNull;
    final artifact = arts.artifacts
        .where((a) => a.id == wizard.selectedArtifactId)
        .firstOrNull;

    return ListView(
      padding: const EdgeInsets.all(RuachSpacing.lg),
      children: [
        Text(
          'Review Deployment',
          style: RuachTypography.headlineMedium(isDark),
        ),
        const SizedBox(height: RuachSpacing.sm),
        Text(
          'Please review the deployment configuration before creating.',
          style: RuachTypography.bodyMedium(isDark),
        ),
        const SizedBox(height: RuachSpacing.lg),
        RuachCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Account', style: RuachTypography.labelMedium(isDark)),
              Text(
                account?.label ?? '',
                style: RuachTypography.bodyLarge(isDark),
              ),
              const Divider(height: RuachSpacing.xl),
              Text(
                'Expert Advisor',
                style: RuachTypography.labelMedium(isDark),
              ),
              Text(
                artifact?.name ?? '',
                style: RuachTypography.bodyLarge(isDark),
              ),
              const Divider(height: RuachSpacing.xl),
              RuachDetailRow(
                label: 'Symbol',
                value: _symbolLabel(wizard.selectedSymbol),
              ),
              RuachDetailRow(
                label: 'Timeframe',
                value: wizard.selectedTimeframe,
              ),
              RuachDetailRow(
                label: 'Settings file',
                value: wizard.selectedSetFile == null
                    ? 'EA default parameters'
                    : 'Settings file uploaded with the EA',
              ),
              // Limits are money amounts, so they are shown as typed rather
              // than parsed and re-printed through a floating point value.
              RuachDetailRow(
                label: 'Max daily loss',
                value: wizard.maxDailyLossValue ?? '—',
              ),
              RuachDetailRow(
                label: 'Max account drawdown',
                value: wizard.maxAccountDrawdownValue ?? '—',
              ),
            ],
          ),
        ),
      ],
    );
  }
}
