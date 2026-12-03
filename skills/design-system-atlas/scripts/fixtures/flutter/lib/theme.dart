import 'package:flutter/material.dart';

class AppColors {
  static const Color brand = Color(0xFF2563EB);
  static const Color ink = Color(0xFF111827);
}

class AppSpacing {
  static const double md = 16;
}

final ThemeData lightTheme = ThemeData(
  brightness: Brightness.light,
  scaffoldBackgroundColor: const Color(0xFFFFFFFF),
  colorScheme: const ColorScheme.light(
    primary: Color(0xFF2563EB),
    surface: Color(0xFFF9FAFB),
    error: Color(0xFFDC2626),
  ),
  textTheme: const TextTheme(
    bodyMedium: TextStyle(fontSize: 14, fontWeight: FontWeight.w400, height: 1.5),
    titleLarge: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
  ),
);

final ThemeData darkTheme = ThemeData(
  brightness: Brightness.dark,
  colorScheme: const ColorScheme.dark(
    primary: Color(0xFF60A5FA),
    surface: Color(0xFF0B1120),
  ),
);

class PriceTag extends StatelessWidget {
  const PriceTag({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.only(left: 12, right: 8),
      decoration: BoxDecoration(
        color: Colors.grey[100],
        borderRadius: BorderRadius.circular(8),
        boxShadow: const [BoxShadow(color: Color(0x1A000000), blurRadius: 6, offset: Offset(0, 2))],
      ),
      child: Chip(
        label: const Text('Sale'),
        backgroundColor: AppColors.brand,
        color: WidgetStatePropertyAll(Colors.white),
      ),
    );
  }
}

class PrimaryButton extends StatelessWidget {
  const PrimaryButton({super.key});

  @override
  Widget build(BuildContext context) {
    return ElevatedButton(
      style: ElevatedButton.styleFrom(
        backgroundColor: AppColors.brand,
        foregroundColor: Colors.white,
        padding: EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 10),
      ),
      onPressed: () {},
      child: Text('Buy', style: TextStyle(fontSize: 15, color: Theme.of(context).colorScheme.primary)),
    );
  }
}

// Planted mistakes for the suspicious-value rule: six-digit Color(0x...)
// literals have alpha 0 in Dart, so both buttons below draw invisible colors.
class GhostButtons extends StatelessWidget {
  const GhostButtons({super.key});

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      ElevatedButton(
        style: ElevatedButton.styleFrom(backgroundColor: Color(0x2563EB), foregroundColor: Colors.white),
        onPressed: () {},
        child: const Text('Ghost'),
      ),
      TextButton(
        style: TextButton.styleFrom(backgroundColor: Colors.white, foregroundColor: Color(0x111827)),
        onPressed: () {},
        child: const Text('Faint'),
      ),
    ]);
  }
}
