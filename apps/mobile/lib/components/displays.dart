import 'package:flutter/material.dart';
import '../theme/tokens.dart';

class RuachMetricDisplay extends StatelessWidget {
  const RuachMetricDisplay({
    super.key,
    required this.label,
    required this.value,
    this.prefix,
    this.suffix,
    this.change,
    this.valueColor,
    this.large = false,
  });

  final String label;
  final String value;
  final String? prefix;
  final String? suffix;
  final String? change;
  final Color? valueColor;
  final bool large;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: '$label: $value',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label.toUpperCase(),
            style: RuachTypography.labelMedium(isDark).copyWith(
              color: isDark
                  ? RuachColors.textSecondaryDark
                  : RuachColors.textSecondaryLight,
            ),
          ),
          const SizedBox(height: RuachSpacing.xs),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              if (prefix != null)
                Padding(
                  padding: const EdgeInsets.only(right: RuachSpacing.xxs),
                  child: Text(
                    prefix!,
                    style: large
                        ? RuachTypography.displayMedium(
                            isDark,
                          ).copyWith(color: valueColor)
                        : RuachTypography.financialFigureSmall(
                            isDark,
                          ).copyWith(color: valueColor),
                  ),
                ),
              Text(
                value,
                style:
                    (large
                            ? RuachTypography.displayMedium(isDark)
                            : RuachTypography.financialFigure(isDark))
                        .copyWith(
                          color:
                              valueColor ??
                              (isDark
                                  ? RuachColors.textPrimaryDark
                                  : RuachColors.textPrimaryLight),
                        ),
              ),
              if (suffix != null)
                Padding(
                  padding: const EdgeInsets.only(left: RuachSpacing.xxs),
                  child: Text(
                    suffix!,
                    style: RuachTypography.bodySmall(isDark),
                  ),
                ),
            ],
          ),
          if (change != null) ...[
            const SizedBox(height: RuachSpacing.xxs),
            _ChangeIndicator(change: change!, isDark: isDark),
          ],
        ],
      ),
    );
  }
}

class _ChangeIndicator extends StatelessWidget {
  const _ChangeIndicator({required this.change, required this.isDark});

  final String change;
  final bool isDark;

  @override
  Widget build(BuildContext context) {
    final isPositive = change.startsWith('+');
    final isNegative = change.startsWith('-');
    final color = isPositive
        ? RuachColors.success
        : isNegative
        ? RuachColors.error
        : (isDark
              ? RuachColors.textSecondaryDark
              : RuachColors.textSecondaryLight);
    return Semantics(
      label: 'Change: $change',
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (isPositive)
            const Icon(Icons.trending_up, size: 14, color: RuachColors.success)
          else if (isNegative)
            const Icon(Icons.trending_down, size: 14, color: RuachColors.error),
          const SizedBox(width: RuachSpacing.xxs),
          Text(
            change,
            style: RuachTypography.bodySmall(
              isDark,
            ).copyWith(color: color, fontWeight: FontWeight.w500),
          ),
        ],
      ),
    );
  }
}
