import 'package:flutter/material.dart';
import '../theme/tokens.dart';

enum RuachStatus { success, warning, error, info, neutral }

/// The four colours a status pill needs.
typedef _Palette = ({Color background, Color border, Color dot, Color text});

/// Builds a dark-mode pill by tinting its accent over the card colour.
///
/// The light-mode pastels were previously used in both themes, so every badge
/// in the app rendered as a near-white pill on a dark card the moment the OS
/// switched to dark. Deriving the dark palette from the same accent keeps the
/// two themes from drifting as statuses are added.
_Palette _darkPalette(Color accent) => (
  background: Color.alphaBlend(
    accent.withValues(alpha: 0.16),
    RuachColors.cardDark,
  ),
  border: accent.withValues(alpha: 0.45),
  dot: accent,
  text: accent,
);

class RuachStatusBadge extends StatelessWidget {
  const RuachStatusBadge({
    super.key,
    required this.label,
    this.status = RuachStatus.neutral,
  });

  final String label;
  final RuachStatus status;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final colors = _statusColors(isDark);
    return Semantics(
      label: '$label status: ${status.name}',
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: RuachSpacing.sm,
          vertical: RuachSpacing.xxs,
        ),
        decoration: BoxDecoration(
          color: colors.background,
          borderRadius: BorderRadius.circular(RuachRadii.sm),
          border: Border.all(color: colors.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(
                color: colors.dot,
                shape: BoxShape.circle,
              ),
            ),
            const SizedBox(width: RuachSpacing.sm),
            // Pills sit inside Rows and Wraps whose width is not ours to
            // assume, so the label has to be able to give ground.
            Flexible(
              child: Text(
                label,
                style: RuachTypography.labelMedium(
                  isDark,
                ).copyWith(color: colors.text),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }

  _Palette _statusColors(bool isDark) {
    switch (status) {
      case RuachStatus.success:
        return isDark
            ? _darkPalette(RuachColors.success)
            : (
                background: const Color(0xFFF0FDF4),
                border: const Color(0xFF86EFAC),
                dot: RuachColors.success,
                text: const Color(0xFF166534),
              );
      case RuachStatus.warning:
        return isDark
            ? _darkPalette(RuachColors.warning)
            : (
                background: const Color(0xFFFFFBEB),
                border: const Color(0xFFFCD34D),
                dot: RuachColors.warning,
                text: const Color(0xFF92400E),
              );
      case RuachStatus.error:
        return isDark
            ? _darkPalette(RuachColors.error)
            : (
                background: const Color(0xFFFEF2F2),
                border: const Color(0xFFFECACA),
                dot: RuachColors.error,
                text: const Color(0xFF991B1B),
              );
      case RuachStatus.info:
        return isDark
            ? _darkPalette(RuachColors.info)
            : (
                background: const Color(0xFFEFF6FF),
                border: const Color(0xFF93C5FD),
                dot: RuachColors.info,
                text: const Color(0xFF1E40AF),
              );
      case RuachStatus.neutral:
        return isDark
            ? _darkPalette(RuachColors.textSecondaryDark)
            : (
                background: const Color(0xFFF1F5F9),
                border: const Color(0xFFCBD5E1),
                dot: RuachColors.textDisabledLight,
                text: const Color(0xFF475569),
              );
    }
  }
}

class RuachDemoAccountBadge extends StatelessWidget {
  const RuachDemoAccountBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final colors = isDark
        ? _darkPalette(RuachColors.success)
        : (
            background: const Color(0xFFF0FDF4),
            border: const Color(0xFF86EFAC),
            dot: RuachColors.success,
            text: const Color(0xFF166534),
          );
    return Semantics(
      label: 'Demo account',
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: RuachSpacing.sm,
          vertical: RuachSpacing.xxs,
        ),
        decoration: BoxDecoration(
          color: colors.background,
          borderRadius: BorderRadius.circular(RuachRadii.sm),
          border: Border.all(color: colors.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.science_outlined, size: 14, color: colors.dot),
            const SizedBox(width: RuachSpacing.xxs),
            Text(
              'DEMO',
              style: RuachTypography.labelMedium(
                isDark,
              ).copyWith(color: colors.text),
            ),
          ],
        ),
      ),
    );
  }
}
