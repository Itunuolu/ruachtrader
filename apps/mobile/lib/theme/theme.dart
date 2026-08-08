import 'package:flutter/material.dart';
import 'tokens.dart';

class RuachTheme {
  RuachTheme._();

  static ThemeData get light => _buildLight();
  static ThemeData get dark => _buildDark();

  static ThemeData _buildLight() {
    final isDark = false;
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      scaffoldBackgroundColor: RuachColors.surfaceLight,
      colorScheme: ColorScheme.light(
        primary: RuachColors.midnightBlue,
        onPrimary: Colors.white,
        primaryContainer: RuachColors.midnightBlueLight,
        secondary: RuachColors.warmGold,
        onSecondary: RuachColors.midnightBlue,
        tertiary: RuachColors.tealDark,
        error: RuachColors.destructive,
        onError: Colors.white,
        surface: RuachColors.cardLight,
        onSurface: RuachColors.textPrimaryLight,
        outline: RuachColors.borderLight,
      ),
      textTheme: TextTheme(
        displayLarge: RuachTypography.displayLarge(isDark),
        displayMedium: RuachTypography.displayMedium(isDark),
        headlineLarge: RuachTypography.headlineLarge(isDark),
        headlineMedium: RuachTypography.headlineMedium(isDark),
        titleLarge: RuachTypography.titleLarge(isDark),
        titleMedium: RuachTypography.titleMedium(isDark),
        bodyLarge: RuachTypography.bodyLarge(isDark),
        bodyMedium: RuachTypography.bodyMedium(isDark),
        bodySmall: RuachTypography.bodySmall(isDark),
        labelLarge: RuachTypography.labelLarge(isDark),
        labelMedium: RuachTypography.labelMedium(isDark),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: RuachColors.midnightBlue,
          foregroundColor: Colors.white,
          padding: const EdgeInsets.symmetric(
            horizontal: RuachSpacing.buttonHorizontal,
            vertical: RuachSpacing.buttonVertical,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(RuachRadii.md),
          ),
          textStyle: RuachTypography.labelLarge(
            isDark,
          ).copyWith(color: Colors.white),
          minimumSize: const Size(double.infinity, 48),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: RuachColors.midnightBlue,
          side: const BorderSide(color: RuachColors.borderLight),
          padding: const EdgeInsets.symmetric(
            horizontal: RuachSpacing.buttonHorizontal,
            vertical: RuachSpacing.buttonVertical,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(RuachRadii.md),
          ),
          textStyle: RuachTypography.labelLarge(isDark),
          minimumSize: const Size(double.infinity, 48),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: RuachColors.cardLight,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: RuachSpacing.inputHorizontal,
          vertical: RuachSpacing.inputVertical,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.borderLight),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.borderLight),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(
            color: RuachColors.midnightBlue,
            width: 2,
          ),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.destructive),
        ),
        labelStyle: RuachTypography.bodyMedium(isDark),
        hintStyle: RuachTypography.bodySmall(isDark),
      ),
      cardTheme: CardThemeData(
        color: RuachColors.cardLight,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(RuachRadii.lg),
          side: const BorderSide(color: RuachColors.borderLight),
        ),
        margin: const EdgeInsets.only(bottom: RuachSpacing.md),
      ),
      dividerTheme: const DividerThemeData(
        color: RuachColors.borderLight,
        thickness: 1,
        space: 0,
      ),
    );
  }

  static ThemeData _buildDark() {
    final isDark = true;
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: RuachColors.midnightBlue,
      colorScheme: ColorScheme.dark(
        primary: RuachColors.warmGold,
        onPrimary: RuachColors.midnightBlue,
        primaryContainer: RuachColors.warmGoldDark,
        secondary: RuachColors.teal,
        onSecondary: RuachColors.midnightBlue,
        tertiary: RuachColors.tealDark,
        error: RuachColors.destructiveLight,
        onError: RuachColors.midnightBlue,
        surface: RuachColors.cardDark,
        onSurface: RuachColors.textPrimaryDark,
        outline: RuachColors.borderDark,
      ),
      textTheme: TextTheme(
        displayLarge: RuachTypography.displayLarge(isDark),
        displayMedium: RuachTypography.displayMedium(isDark),
        headlineLarge: RuachTypography.headlineLarge(isDark),
        headlineMedium: RuachTypography.headlineMedium(isDark),
        titleLarge: RuachTypography.titleLarge(isDark),
        titleMedium: RuachTypography.titleMedium(isDark),
        bodyLarge: RuachTypography.bodyLarge(isDark),
        bodyMedium: RuachTypography.bodyMedium(isDark),
        bodySmall: RuachTypography.bodySmall(isDark),
        labelLarge: RuachTypography.labelLarge(isDark),
        labelMedium: RuachTypography.labelMedium(isDark),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: RuachColors.warmGold,
          foregroundColor: RuachColors.midnightBlue,
          disabledBackgroundColor: RuachColors.textDisabledDark,
          padding: const EdgeInsets.symmetric(
            horizontal: RuachSpacing.buttonHorizontal,
            vertical: RuachSpacing.buttonVertical,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(RuachRadii.md),
          ),
          textStyle: RuachTypography.labelLarge(
            isDark,
          ).copyWith(color: RuachColors.midnightBlue),
          minimumSize: const Size(double.infinity, 48),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: RuachColors.warmGold,
          side: const BorderSide(color: RuachColors.borderDark),
          padding: const EdgeInsets.symmetric(
            horizontal: RuachSpacing.buttonHorizontal,
            vertical: RuachSpacing.buttonVertical,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(RuachRadii.md),
          ),
          textStyle: RuachTypography.labelLarge(isDark),
          minimumSize: const Size(double.infinity, 48),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: RuachColors.cardDark,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: RuachSpacing.inputHorizontal,
          vertical: RuachSpacing.inputVertical,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.borderDark),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.borderDark),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.warmGold, width: 2),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(RuachRadii.md),
          borderSide: const BorderSide(color: RuachColors.destructiveLight),
        ),
        labelStyle: RuachTypography.bodyMedium(isDark),
        hintStyle: RuachTypography.bodySmall(isDark),
      ),
      cardTheme: CardThemeData(
        color: RuachColors.cardDark,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(RuachRadii.lg),
          side: const BorderSide(color: RuachColors.borderDark),
        ),
        margin: const EdgeInsets.only(bottom: RuachSpacing.md),
      ),
      dividerTheme: const DividerThemeData(
        color: RuachColors.borderDark,
        thickness: 1,
        space: 0,
      ),
    );
  }
}
