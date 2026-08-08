import 'package:flutter/material.dart';
import '../theme/tokens.dart';

enum RuachBannerSeverity { warning, error, info, success }

class RuachWarningBanner extends StatelessWidget {
  const RuachWarningBanner({
    super.key,
    required this.message,
    this.severity = RuachBannerSeverity.warning,
    this.actionLabel,
    this.onAction,
    this.onDismiss,
  });

  final String message;
  final RuachBannerSeverity severity;
  final String? actionLabel;
  final VoidCallback? onAction;
  final VoidCallback? onDismiss;

  @override
  Widget build(BuildContext context) {
    final colors = _severityColors();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: '${severity.name}: $message',
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(
          horizontal: RuachSpacing.lg,
          vertical: RuachSpacing.md,
        ),
        decoration: BoxDecoration(
          color: colors.background,
          border: Border(left: BorderSide(color: colors.accent, width: 4)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(colors.icon, size: 20, color: colors.accent),
            const SizedBox(width: RuachSpacing.md),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    message,
                    style: RuachTypography.bodyMedium(
                      isDark,
                    ).copyWith(color: colors.text),
                  ),
                  if (actionLabel != null && onAction != null) ...[
                    const SizedBox(height: RuachSpacing.sm),
                    TextButton(
                      onPressed: onAction,
                      style: TextButton.styleFrom(
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(0, 32),
                        foregroundColor: colors.accent,
                      ),
                      child: Text(actionLabel!),
                    ),
                  ],
                ],
              ),
            ),
            if (onDismiss != null)
              Semantics(
                label: 'Dismiss',
                child: IconButton(
                  icon: Icon(Icons.close, size: 18, color: colors.text),
                  onPressed: onDismiss,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 32,
                    minHeight: 32,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  ({Color accent, Color background, Color text, IconData icon})
  _severityColors() {
    switch (severity) {
      case RuachBannerSeverity.warning:
        return (
          accent: RuachColors.warning,
          background: const Color(0xFFFFFBEB),
          text: const Color(0xFF92400E),
          icon: Icons.warning_amber_rounded,
        );
      case RuachBannerSeverity.error:
        return (
          accent: RuachColors.error,
          background: const Color(0xFFFEF2F2),
          text: const Color(0xFF991B1B),
          icon: Icons.error_outline,
        );
      case RuachBannerSeverity.info:
        return (
          accent: RuachColors.info,
          background: const Color(0xFFEFF6FF),
          text: const Color(0xFF1E40AF),
          icon: Icons.info_outline,
        );
      case RuachBannerSeverity.success:
        return (
          accent: RuachColors.success,
          background: const Color(0xFFF0FDF4),
          text: const Color(0xFF166534),
          icon: Icons.check_circle_outline,
        );
    }
  }
}
