import 'package:flutter/material.dart';

import '../../../core/utils/breakpoints.dart';
import '../animation/entrance.dart';
import '../animation/motion.dart';

/// Menyusun kartu dalam 1 kolom di ponsel dan 2–3 kolom di layar lebar.
/// Kartu bermunculan berurutan saat pertama tampil.
class ResponsiveGrid extends StatelessWidget {
  const ResponsiveGrid({
    super.key,
    required this.children,
    this.spacing = 12,
    this.minItemWidth = Breakpoints.minCardWidth,
    this.maxColumns = 3,
    this.switchKey,
  });

  final List<Widget> children;
  final double spacing;
  final double minItemWidth;
  final int maxColumns;

  /// Bila diisi (mis. kategori filter), perubahan nilainya mengganti grid
  /// dengan efek pudar dan kartu baru bermunculan ulang secara berurutan.
  final Object? switchKey;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        final columns = ((width + spacing) ~/ (minItemWidth + spacing)).clamp(
          1,
          maxColumns,
        );
        // Dikurangi sedikit agar pembulatan desimal tidak memindahkan kartu
        // terakhir ke baris berikutnya.
        final itemWidth = (width - spacing * (columns - 1)) / columns - 0.01;
        final grid = Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: [
            for (final (i, child) in children.indexed)
              SizedBox(
                width: itemWidth,
                child: Entrance(
                  index: i,
                  step: const Duration(milliseconds: 50),
                  maxSteps: 8,
                  child: child,
                ),
              ),
          ],
        );
        final key = switchKey;
        return key == null ? grid : FadeSwitcher(switchKey: key, child: grid);
      },
    );
  }
}
