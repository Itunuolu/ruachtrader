import 'package:flutter/material.dart';
import '../theme/tokens.dart';

enum RuachStatus { success, warning, error, info, neutral }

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
    final colors = _statusColors();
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
            Text(
              label,
              style: RuachTypography.labelMedium(
                Theme.of(context).brightness == Brightness.dark,
              ).copyWith(color: colors.text),
            ),
          ],
        ),
      ),
    );
  }

  ({Color background, Color border, Color dot, Color text}) _statusColors() {
    switch (status) {
      case RuachStatus.success:
        return (
          background: const Color(0xFFF0FDF4),
          border: const Color(0xFF86EFAC),
          dot: RuachColors.success,
          text: const Color(0xFF166534),
        );
      case RuachStatus.warning:
        return (
          background: const Color(0xFFFFFBEB),
          border: const Color(0xFFFCD34D),
          dot: RuachColors.warning,
          text: const Color(0xFF92400E),
        );
      case RuachStatus.error:
        return (
          background: const Color(0xFFFEF2F2),
          border: const Color(0xFFFECACA),
          dot: RuachColors.error,
          text: const Color(0xFF991B1B),
        );
      case RuachStatus.info:
        return (
          background: const Color(0xFFEFF6FF),
          border: const Color(0xFF93C5FD),
          dot: RuachColors.info,
          text: const Color(0xFF1E40AF),
        );
      case RuachStatus.neutral:
        return (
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
    return Semantics(
      label: 'Demo account',
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: RuachSpacing.sm,
          vertical: RuachSpacing.xxs,
        ),
        decoration: BoxDecoration(
          color: const Color(0xFFF0FDF4),
          borderRadius: BorderRadius.circular(RuachRadii.sm),
          border: Border.all(color: const Color(0xFF86EFAC)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.science_outlined, size: 14, color: RuachColors.success),
            const SizedBox(width: RuachSpacing.xxs),
            Text(
              'DEMO',
              style: RuachTypography.labelMedium(
                false,
              ).copyWith(color: const Color(0xFF166534)),
            ),
          ],
        ),
      ),
    );
  }
}
