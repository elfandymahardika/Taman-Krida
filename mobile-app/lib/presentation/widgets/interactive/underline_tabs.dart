import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_text_styles.dart';
import '../animation/motion.dart';

/// Tab bergaris bawah selebar layar (mis. Sejarah | Filosofi | Foto/Video).
/// Garis penanda meluncur ke tab yang dipilih, warna teks ikut beralih halus.
class UnderlineTabs extends StatelessWidget {
  const UnderlineTabs({
    super.key,
    required this.labels,
    required this.selected,
    required this.onChanged,
  });

  final List<String> labels;
  final int selected;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final duration = reduceMotion(context)
        ? Duration.zero
        : const Duration(milliseconds: 260);
    final count = labels.length;
    return ColoredBox(
      color: AppColors.white,
      child: Stack(
        children: [
          Row(
            children: [
              for (var i = 0; i < count; i++)
                Expanded(
                  child: Semantics(
                    button: true,
                    selected: i == selected,
                    child: InkWell(
                      onTap: () => onChanged(i),
                      child: Container(
                        height: 41,
                        alignment: Alignment.center,
                        decoration: const BoxDecoration(
                          border: Border(
                            bottom: BorderSide(
                              color: AppColors.divider,
                              width: 3,
                            ),
                          ),
                        ),
                        child: AnimatedDefaultTextStyle(
                          duration: duration,
                          style: AppText.poppins(
                            13,
                            weight: i == selected
                                ? FontWeight.w600
                                : FontWeight.w500,
                            color: i == selected
                                ? AppColors.maroon
                                : AppColors.muted,
                          ),
                          child: Text(labels[i]),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
          // Garis penanda tab aktif, meluncur saat tab berganti.
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: 3,
            child: IgnorePointer(
              child: AnimatedAlign(
                duration: duration,
                curve: Curves.easeOutCubic,
                alignment: Alignment(
                  count == 1 ? 0 : -1 + 2 * selected / (count - 1),
                  0,
                ),
                child: FractionallySizedBox(
                  widthFactor: 1 / count,
                  child: const DecoratedBox(
                    decoration: BoxDecoration(
                      color: AppColors.maroon,
                      borderRadius: BorderRadius.vertical(
                        top: Radius.circular(2),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
