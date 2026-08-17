import 'package:flutter/material.dart';
import '../theme/tokens.dart';

/// The scale past which a label and its value stop fitting on one line.
///
/// A detail row lives inside a card, which on a 360dp phone leaves about 280dp
/// of usable width. 'Device Registered' and 'Account Number' need roughly half
/// of that at the default font, so once type grows past a third again there is
/// nothing left for the value and the row overflows. Above this the two stack.
const _stackAboveTextScale = 1.3;

/// A label on the left, its value right-aligned opposite.
///
/// Seven screens each grew a private copy of this row, all of them separating
/// the two with a `Spacer()`. A `Spacer` gives the value no width constraint,
/// so a long one — a filename, a broker server, an email, an account label —
/// ran off the edge of the card instead of wrapping. The copies had also drifted
/// to three different vertical paddings.
///
/// The value wraps to at most [maxLines] and then ellipsizes, so an
/// unexpectedly long string degrades instead of overflowing.
class RuachDetailRow extends StatelessWidget {
  const RuachDetailRow({
    super.key,
    required this.label,
    required this.value,
    this.valueColor,
    this.maxLines = 3,
  });

  final String label;
  final String value;
  final Color? valueColor;
  final int maxLines;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final labelStyle = RuachTypography.bodySmall(isDark);
    final valueStyle = RuachTypography.bodyMedium(
      isDark,
    ).copyWith(color: valueColor);
    final valueText = Text(
      value,
      style: valueStyle,
      maxLines: maxLines,
      overflow: TextOverflow.ellipsis,
    );

    // A Row cannot both let the label take its natural width and stop it eating
    // the whole line — any flex factor on the label changes the layout at
    // normal size too. So at accessibility font sizes the row becomes a block:
    // label above value, both left-aligned. Nothing overflows and the value is
    // read on a full-width line rather than a three-word column.
    final scale = MediaQuery.textScalerOf(context).scale(1);
    if (scale > _stackAboveTextScale) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: RuachSpacing.xs),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: labelStyle),
            const SizedBox(height: RuachSpacing.xxs),
            valueText,
          ],
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: RuachSpacing.xs),
      child: Row(
        // Top-aligned so a wrapped value stays lined up with its label.
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: labelStyle),
          const SizedBox(width: RuachSpacing.md),
          Expanded(
            child: Text(
              value,
              style: valueStyle,
              textAlign: TextAlign.end,
              maxLines: maxLines,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}
