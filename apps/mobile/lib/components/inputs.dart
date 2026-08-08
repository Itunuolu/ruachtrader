import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../theme/tokens.dart';

class RuachTextField extends StatelessWidget {
  const RuachTextField({
    super.key,
    required this.label,
    this.controller,
    this.keyboardType,
    this.obscureText = false,
    this.validator,
    this.errorText,
    this.hintText,
    this.autofocus = false,
    this.onChanged,
    this.prefixIcon,
    this.inputFormatters,
  });

  final String label;
  final TextEditingController? controller;
  final TextInputType? keyboardType;
  final bool obscureText;
  final String? Function(String?)? validator;
  final String? errorText;
  final String? hintText;
  final bool autofocus;
  final void Function(String)? onChanged;
  final Widget? prefixIcon;
  final List<TextInputFormatter>? inputFormatters;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: label,
      child: TextField(
        controller: controller,
        keyboardType: keyboardType,
        obscureText: obscureText,
        autofocus: autofocus,
        onChanged: onChanged,
        inputFormatters: inputFormatters,
        decoration: InputDecoration(
          labelText: label,
          hintText: hintText,
          errorText: errorText,
          prefixIcon: prefixIcon,
        ),
        style: RuachTypography.bodyMedium(
          Theme.of(context).brightness == Brightness.dark,
        ),
      ),
    );
  }
}

class RuachPasswordField extends StatefulWidget {
  const RuachPasswordField({
    super.key,
    required this.label,
    this.controller,
    this.validator,
    this.errorText,
  });

  final String label;
  final TextEditingController? controller;
  final String? Function(String?)? validator;
  final String? errorText;

  @override
  State<RuachPasswordField> createState() => _RuachPasswordFieldState();
}

class _RuachPasswordFieldState extends State<RuachPasswordField> {
  var _obscured = true;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: widget.label,
      child: TextField(
        controller: widget.controller,
        obscureText: _obscured,
        decoration: InputDecoration(
          labelText: widget.label,
          errorText: widget.errorText,
          suffixIcon: Semantics(
            label: _obscured ? 'Show password' : 'Hide password',
            child: IconButton(
              icon: Icon(
                _obscured
                    ? Icons.visibility_outlined
                    : Icons.visibility_off_outlined,
              ),
              onPressed: () => setState(() => _obscured = !_obscured),
            ),
          ),
        ),
        style: RuachTypography.bodyMedium(
          Theme.of(context).brightness == Brightness.dark,
        ),
      ),
    );
  }
}

class RuachSearchField extends StatelessWidget {
  const RuachSearchField({
    super.key,
    required this.label,
    this.controller,
    this.onChanged,
  });

  final String label;
  final TextEditingController? controller;
  final void Function(String)? onChanged;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: label,
      child: TextField(
        controller: controller,
        onChanged: onChanged,
        decoration: InputDecoration(
          hintText: label,
          prefixIcon: const Icon(Icons.search, size: 20),
        ),
        style: RuachTypography.bodyMedium(
          Theme.of(context).brightness == Brightness.dark,
        ),
      ),
    );
  }
}
