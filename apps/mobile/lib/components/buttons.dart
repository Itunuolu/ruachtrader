import 'package:flutter/material.dart';
import '../theme/tokens.dart';

class RuachPrimaryButton extends StatelessWidget {
  const RuachPrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
    this.disabled = false,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final bool disabled;
  final Widget? icon;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      button: true,
      label: label,
      enabled: !disabled && !loading,
      child: ElevatedButton(
        onPressed: (disabled || loading) ? null : onPressed,
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 200),
          child: loading
              ? SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: isDark ? RuachColors.midnightBlue : Colors.white,
                  ),
                )
              : Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (icon != null) ...[
                      icon!,
                      const SizedBox(width: RuachSpacing.sm),
                    ],
                    // `MainAxisSize.min` sizes the Row to its children, so an
                    // unflexed label made the button demand more width than the
                    // screen had: 'Disable Automated Trading' overflowed by 12px
                    // at the default font and 255px at double. Flexible caps the
                    // label at the space actually available.
                    Flexible(
                      child: Text(
                        label,
                        textAlign: TextAlign.center,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

class RuachSecondaryButton extends StatelessWidget {
  const RuachSecondaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
    this.disabled = false,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final bool disabled;
  final Widget? icon;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      enabled: !disabled && !loading,
      child: OutlinedButton(
        onPressed: (disabled || loading) ? null : onPressed,
        child: loading
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (icon != null) ...[
                    icon!,
                    const SizedBox(width: RuachSpacing.sm),
                  ],
                  // See RuachPrimaryButton: an unflexed label under
                  // MainAxisSize.min overflows rather than wrapping.
                  Flexible(
                    child: Text(
                      label,
                      textAlign: TextAlign.center,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

class RuachDestructiveButton extends StatelessWidget {
  const RuachDestructiveButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
    this.disabled = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final bool disabled;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      button: true,
      label: '$label (destructive)',
      enabled: !disabled && !loading,
      child: ElevatedButton(
        onPressed: (disabled || loading) ? null : onPressed,
        style: ElevatedButton.styleFrom(
          backgroundColor: isDark
              ? RuachColors.destructiveLight
              : RuachColors.destructive,
          foregroundColor: isDark ? RuachColors.midnightBlue : Colors.white,
        ),
        child: loading
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : Text(label),
      ),
    );
  }
}

class RuachTextButton extends StatelessWidget {
  const RuachTextButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.destructive = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      button: true,
      label: label,
      child: TextButton(
        onPressed: onPressed,
        style: TextButton.styleFrom(
          foregroundColor: destructive
              ? (isDark
                    ? RuachColors.destructiveLight
                    : RuachColors.destructive)
              : null,
          minimumSize: const Size(0, 44),
          padding: const EdgeInsets.symmetric(horizontal: RuachSpacing.md),
        ),
        child: Text(label),
      ),
    );
  }
}
