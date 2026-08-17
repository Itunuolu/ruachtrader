import 'package:flutter/material.dart';
import '../theme/tokens.dart';

class RuachNavigationShell extends StatelessWidget {
  const RuachNavigationShell({
    super.key,
    required this.currentIndex,
    required this.onDestinationSelected,
    required this.body,
    this.title,
    this.actions = const [],
  });

  final int currentIndex;
  final void Function(int) onDestinationSelected;
  final Widget body;
  final String? title;
  final List<Widget> actions;

  static const _destinations = [
    (
      icon: Icons.dashboard_outlined,
      selectedIcon: Icons.dashboard,
      label: 'Dashboard',
    ),
    (
      icon: Icons.account_balance_outlined,
      selectedIcon: Icons.account_balance,
      label: 'Accounts',
    ),
    (
      icon: Icons.auto_fix_high_outlined,
      selectedIcon: Icons.auto_fix_high,
      label: 'EAs',
    ),
    // Labelled for what this tab actually opens — the chart scanner. It read
    // "Performance", which promised an account performance view it does not
    // show, and was also the one label too wide to fit five destinations
    // across a 360dp screen.
    (
      icon: Icons.bar_chart_outlined,
      selectedIcon: Icons.bar_chart,
      label: 'Scanner',
    ),
    (
      icon: Icons.settings_outlined,
      selectedIcon: Icons.settings,
      label: 'Settings',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: title != null
          ? AppBar(title: Text(title!), centerTitle: false, actions: actions)
          : null,
      body: body,
      bottomNavigationBar: Semantics(
        label: 'Main navigation',
        child: NavigationBar(
          selectedIndex: currentIndex,
          onDestinationSelected: onDestinationSelected,
          backgroundColor: isDark
              ? RuachColors.cardDark
              : RuachColors.cardLight,
          indicatorColor: isDark
              ? RuachColors.warmGold.withValues(alpha: 0.15)
              : RuachColors.midnightBlue.withValues(alpha: 0.1),
          destinations: _destinations.map((d) {
            return NavigationDestination(
              icon: Icon(d.icon),
              selectedIcon: Icon(d.selectedIcon),
              label: d.label,
            );
          }).toList(),
        ),
      ),
    );
  }
}
