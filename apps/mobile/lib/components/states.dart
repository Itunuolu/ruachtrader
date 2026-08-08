import 'package:flutter/material.dart';
import '../theme/tokens.dart';

class RuachLoadingState extends StatelessWidget {
  const RuachLoadingState({super.key, this.message = 'Loading...'});

  final String message;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: message,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xxl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(
                color: isDark ? RuachColors.warmGold : RuachColors.midnightBlue,
              ),
              const SizedBox(height: RuachSpacing.lg),
              Text(
                message,
                style: RuachTypography.bodyMedium(isDark).copyWith(
                  color: isDark
                      ? RuachColors.textSecondaryDark
                      : RuachColors.textSecondaryLight,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class RuachErrorState extends StatelessWidget {
  const RuachErrorState({
    super.key,
    required this.message,
    this.onRetry,
    this.details,
  });

  final String message;
  final VoidCallback? onRetry;
  final String? details;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: 'Error: $message',
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xxl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.error_outline,
                size: 48,
                color: isDark
                    ? RuachColors.destructiveLight
                    : RuachColors.destructive,
              ),
              const SizedBox(height: RuachSpacing.lg),
              Text(
                message,
                textAlign: TextAlign.center,
                style: RuachTypography.titleMedium(isDark),
              ),
              if (details != null) ...[
                const SizedBox(height: RuachSpacing.sm),
                Text(
                  details!,
                  textAlign: TextAlign.center,
                  style: RuachTypography.bodySmall(isDark),
                ),
              ],
              if (onRetry != null) ...[
                const SizedBox(height: RuachSpacing.xl),
                ElevatedButton.icon(
                  onPressed: onRetry,
                  icon: const Icon(Icons.refresh, size: 18),
                  label: const Text('Try Again'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class RuachEmptyState extends StatelessWidget {
  const RuachEmptyState({
    super.key,
    required this.message,
    this.icon,
    this.actionLabel,
    this.onAction,
  });

  final String message;
  final IconData? icon;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: 'No content: $message',
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(RuachSpacing.xxl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                icon ?? Icons.inbox_outlined,
                size: 48,
                color: isDark
                    ? RuachColors.textDisabledDark
                    : RuachColors.textDisabledLight,
              ),
              const SizedBox(height: RuachSpacing.lg),
              Text(
                message,
                textAlign: TextAlign.center,
                style: RuachTypography.bodyMedium(isDark).copyWith(
                  color: isDark
                      ? RuachColors.textSecondaryDark
                      : RuachColors.textSecondaryLight,
                ),
              ),
              if (actionLabel != null && onAction != null) ...[
                const SizedBox(height: RuachSpacing.xl),
                ElevatedButton(onPressed: onAction, child: Text(actionLabel!)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
