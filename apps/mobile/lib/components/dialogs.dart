import 'package:flutter/material.dart';
import '../theme/tokens.dart';

class RuachConfirmationDialog extends StatelessWidget {
  const RuachConfirmationDialog({
    super.key,
    required this.title,
    required this.message,
    required this.confirmLabel,
    required this.onConfirm,
    this.cancelLabel = 'Cancel',
    this.onCancel,
    this.destructive = false,
    this.confirmLoading = false,
  });

  final String title;
  final String message;
  final String confirmLabel;
  final VoidCallback onConfirm;
  final String cancelLabel;
  final VoidCallback? onCancel;
  final bool destructive;
  final bool confirmLoading;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: 'Confirmation: $title',
      child: AlertDialog(
        backgroundColor: isDark ? RuachColors.cardDark : RuachColors.cardLight,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(RuachRadii.lg),
        ),
        title: Text(title, style: RuachTypography.titleLarge(isDark)),
        content: Text(message, style: RuachTypography.bodyMedium(isDark)),
        actions: [
          TextButton(
            onPressed: onCancel ?? () => Navigator.of(context).pop(false),
            child: Text(cancelLabel),
          ),
          const SizedBox(width: RuachSpacing.sm),
          ElevatedButton(
            onPressed: confirmLoading ? null : () => onConfirm(),
            style: destructive
                ? ElevatedButton.styleFrom(
                    backgroundColor: isDark
                        ? RuachColors.destructiveLight
                        : RuachColors.destructive,
                    foregroundColor: isDark
                        ? RuachColors.midnightBlue
                        : Colors.white,
                  )
                : null,
            child: confirmLoading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Text(confirmLabel),
          ),
        ],
      ),
    );
  }
}

Future<bool?> showRuachConfirmation({
  required BuildContext context,
  required String title,
  required String message,
  required String confirmLabel,
  VoidCallback? onConfirm,
  String cancelLabel = 'Cancel',
  bool destructive = false,
}) {
  return showDialog<bool>(
    context: context,
    builder: (ctx) => RuachConfirmationDialog(
      title: title,
      message: message,
      confirmLabel: confirmLabel,
      onConfirm: () {
        onConfirm?.call();
        Navigator.of(ctx).pop(true);
      },
      cancelLabel: cancelLabel,
      destructive: destructive,
    ),
  );
}
