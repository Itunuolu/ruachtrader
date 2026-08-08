import 'package:flutter/material.dart';
import '../theme/tokens.dart';

class RuachCard extends StatelessWidget {
  const RuachCard({super.key, required this.child, this.padding, this.onTap});

  final Widget child;
  final EdgeInsets? padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final card = Container(
      decoration: BoxDecoration(
        color: isDark ? RuachColors.cardDark : RuachColors.cardLight,
        borderRadius: BorderRadius.circular(RuachRadii.lg),
        border: Border.all(
          color: isDark ? RuachColors.borderDark : RuachColors.borderLight,
        ),
        boxShadow: RuachShadows.forCard(isDark),
      ),
      padding: padding ?? const EdgeInsets.all(RuachSpacing.cardPadding),
      child: child,
    );

    if (onTap != null) {
      return Semantics(
        button: true,
        child: GestureDetector(onTap: onTap, child: card),
      );
    }
    return card;
  }
}

class RuachMetricCard extends StatelessWidget {
  const RuachMetricCard({
    super.key,
    required this.label,
    required this.value,
    this.valueColor,
    this.prefix,
    this.suffix,
    this.subtitle,
  });

  final String label;
  final String value;
  final Color? valueColor;
  final String? prefix;
  final String? suffix;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return RuachCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label, style: RuachTypography.bodySmall(isDark)),
          const SizedBox(height: RuachSpacing.xs),
          Semantics(
            label: '$label $value',
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  if (prefix != null)
                    Padding(
                      padding: const EdgeInsets.only(right: RuachSpacing.xxs),
                      child: Text(
                        prefix!,
                        style: RuachTypography.financialFigureSmall(isDark)
                            .copyWith(
                              color:
                                  valueColor ??
                                  (isDark
                                      ? RuachColors.textPrimaryDark
                                      : RuachColors.textPrimaryLight),
                            ),
                      ),
                    ),
                  Text(
                    value,
                    style: RuachTypography.financialFigure(isDark).copyWith(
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
            ),
          ),
          if (subtitle != null) ...[
            const SizedBox(height: RuachSpacing.xxs),
            Text(subtitle!, style: RuachTypography.bodySmall(isDark)),
          ],
        ],
      ),
    );
  }
}
