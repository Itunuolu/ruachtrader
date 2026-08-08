import 'package:flutter/material.dart';

class RuachColors {
  RuachColors._();

  // Brand
  static const midnightBlue = Color(0xFF0A1628);
  static const midnightBlueDark = Color(0xFF060E1A);
  static const midnightBlueLight = Color(0xFF122240);

  static const warmGold = Color(0xFFD4A84B);
  static const warmGoldLight = Color(0xFFE8C97A);
  static const warmGoldDark = Color(0xFFB8923A);

  static const teal = Color(0xFF2DD4BF);
  static const tealDark = Color(0xFF14A88E);

  static const destructive = Color(0xFFE53E3E);
  static const destructiveLight = Color(0xFFFC8181);

  // Neutrals
  static const surfaceDark = Color(0xFF0D1B2A);
  static const surfaceLight = Color(0xFFF8FAFC);
  static const cardDark = Color(0xFF1B2838);
  static const cardLight = Color(0xFFFFFFFF);
  static const borderDark = Color(0xFF2D3A4A);
  static const borderLight = Color(0xFFE2E8F0);

  static const textPrimaryDark = Color(0xFFF1F5F9);
  static const textPrimaryLight = Color(0xFF0F172A);
  static const textSecondaryDark = Color(0xFF94A3B8);
  static const textSecondaryLight = Color(0xFF64748B);
  static const textDisabledDark = Color(0xFF475569);
  static const textDisabledLight = Color(0xFFCBD5E1);

  static const success = Color(0xFF22C55E);
  static const warning = Color(0xFFF59E0B);
  static const error = Color(0xFFEF4444);
  static const info = Color(0xFF3B82F6);
}

class RuachTypography {
  RuachTypography._();

  static const _fontFamily = '';

  static TextStyle displayLarge(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 36,
    fontWeight: FontWeight.w700,
    letterSpacing: -1.0,
    height: 1.2,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle displayMedium(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 28,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.5,
    height: 1.25,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle headlineLarge(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 24,
    fontWeight: FontWeight.w600,
    letterSpacing: -0.25,
    height: 1.3,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle headlineMedium(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 20,
    fontWeight: FontWeight.w600,
    height: 1.35,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle titleLarge(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 18,
    fontWeight: FontWeight.w600,
    height: 1.4,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle titleSmall(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 14,
    fontWeight: FontWeight.w600,
    height: 1.4,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle titleMedium(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 16,
    fontWeight: FontWeight.w600,
    height: 1.4,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle bodyLarge(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 16,
    fontWeight: FontWeight.w400,
    height: 1.5,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle bodyMedium(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 14,
    fontWeight: FontWeight.w400,
    height: 1.5,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle bodySmall(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 12,
    fontWeight: FontWeight.w400,
    height: 1.5,
    color: isDark
        ? RuachColors.textSecondaryDark
        : RuachColors.textSecondaryLight,
  );

  static TextStyle labelLarge(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 14,
    fontWeight: FontWeight.w500,
    height: 1.4,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle labelMedium(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 12,
    fontWeight: FontWeight.w500,
    height: 1.4,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle financialFigure(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 28,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.5,
    height: 1.2,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );

  static TextStyle financialFigureSmall(bool isDark) => TextStyle(
    fontFamily: _fontFamily,
    fontSize: 20,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.25,
    height: 1.3,
    color: isDark ? RuachColors.textPrimaryDark : RuachColors.textPrimaryLight,
  );
}

class RuachSpacing {
  RuachSpacing._();

  static const double xxs = 2;
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;
  static const double xxxl = 48;

  static const double inputHorizontal = 16;
  static const double inputVertical = 14;
  static const double buttonHorizontal = 24;
  static const double buttonVertical = 14;
  static const double cardPadding = 16;
  static const double screenHorizontal = 16;
  static const double screenVertical = 24;
}

class RuachRadii {
  RuachRadii._();

  static const double sm = 6;
  static const double md = 10;
  static const double lg = 14;
  static const double xl = 20;
}

class RuachShadows {
  RuachShadows._();

  static List<BoxShadow> forCard(bool isDark) => [
    BoxShadow(
      color: isDark
          ? Colors.black.withValues(alpha: 0.3)
          : Colors.black.withValues(alpha: 0.06),
      blurRadius: 8,
      offset: const Offset(0, 2),
    ),
  ];

  static List<BoxShadow> forElevated(bool isDark) => [
    BoxShadow(
      color: isDark
          ? Colors.black.withValues(alpha: 0.4)
          : Colors.black.withValues(alpha: 0.1),
      blurRadius: 12,
      offset: const Offset(0, 4),
    ),
  ];
}
