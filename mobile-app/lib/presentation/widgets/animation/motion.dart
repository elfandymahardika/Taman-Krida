import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';

/// Pengguna meminta animasi dikurangi (setelan aksesibilitas sistem)?
bool reduceMotion(BuildContext context) =>
    MediaQuery.maybeDisableAnimationsOf(context) ?? false;

/// Angka yang berjalan naik dari 0 saat pertama tampil, lalu beralih halus
/// setiap kali nilainya berubah (mis. statistik akun).
class CountUp extends StatelessWidget {
  const CountUp(
    this.value, {
    super.key,
    this.style,
    this.duration = const Duration(milliseconds: 800),
  });

  final int value;
  final TextStyle? style;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value.toDouble()),
      duration: reduceMotion(context) ? Duration.zero : duration,
      curve: Curves.easeOutCubic,
      builder: (context, v, _) => Text('${v.round()}', style: style),
    );
  }
}

/// Angka yang "bergulir" ke atas saat bertambah dan ke bawah saat berkurang
/// (mis. jumlah tiket di stepper).
class RollingNumber extends StatefulWidget {
  const RollingNumber(this.value, {super.key, this.style, this.textAlign});

  final int value;
  final TextStyle? style;
  final TextAlign? textAlign;

  @override
  State<RollingNumber> createState() => _RollingNumberState();
}

class _RollingNumberState extends State<RollingNumber> {
  late int _previous = widget.value;
  bool _up = true;

  @override
  void didUpdateWidget(RollingNumber old) {
    super.didUpdateWidget(old);
    if (old.value != widget.value) {
      _up = widget.value > old.value;
      _previous = old.value;
    }
  }

  @override
  Widget build(BuildContext context) {
    return ClipRect(
      child: AnimatedSwitcher(
        duration: reduceMotion(context)
            ? Duration.zero
            : const Duration(milliseconds: 220),
        transitionBuilder: (child, animation) {
          final incoming = child.key == ValueKey(widget.value);
          // Angka baru masuk dari bawah (naik) / atas (turun); angka lama
          // keluar ke arah sebaliknya.
          final from = Offset(0, (incoming == _up) ? 0.7 : -0.7);
          return SlideTransition(
            position: Tween(begin: from, end: Offset.zero).animate(animation),
            child: FadeTransition(opacity: animation, child: child),
          );
        },
        child: Text(
          '${widget.value}',
          key: ValueKey(widget.value),
          textAlign: widget.textAlign,
          style: widget.style,
          semanticsLabel: '${widget.value} (sebelumnya $_previous)',
        ),
      ),
    );
  }
}

/// Mengganti isi dengan memudar + bergeser sedikit setiap kali [switchKey]
/// berubah (mis. ganti filter kategori atau tab). Isi baru dibangun ulang,
/// jadi animasi masuk bertahap di dalamnya ikut diputar lagi.
class FadeSwitcher extends StatelessWidget {
  const FadeSwitcher({super.key, required this.switchKey, required this.child});

  final Object switchKey;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: reduceMotion(context)
          ? Duration.zero
          : const Duration(milliseconds: 260),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      // Isi lama & baru ditumpuk dari atas (bukan di tengah) selama transisi.
      layoutBuilder: (current, previous) => Stack(
        alignment: Alignment.topCenter,
        children: [...previous, ?current],
      ),
      transitionBuilder: (child, animation) => FadeTransition(
        opacity: animation,
        child: SlideTransition(
          position: Tween(
            begin: const Offset(0, 0.02),
            end: Offset.zero,
          ).animate(animation),
          child: child,
        ),
      ),
      child: KeyedSubtree(key: ValueKey(switchKey), child: child),
    );
  }
}

/// Kilau yang menyapu dari kiri ke kanan di atas [child] (placeholder memuat).
class Shimmer extends StatefulWidget {
  const Shimmer({super.key, required this.child});

  final Widget child;

  @override
  State<Shimmer> createState() => _ShimmerState();
}

class _ShimmerState extends State<Shimmer> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1300),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (reduceMotion(context)) {
      _controller.stop();
    } else if (!_controller.isAnimating) {
      _controller.repeat();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      child: widget.child,
      builder: (context, child) {
        final x = _controller.value * 3 - 1; // -1 → 2: kilau melintas penuh
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (rect) => LinearGradient(
            colors: const [
              AppColors.divider,
              AppColors.white,
              AppColors.divider,
            ],
            stops: const [0.35, 0.5, 0.65],
            begin: Alignment(x - 1, -0.3),
            end: Alignment(x + 1, 0.3),
          ).createShader(rect),
          child: child,
        );
      },
    );
  }
}

/// Kerangka kartu berkilau selama data dimuat (pengganti spinner).
class SkeletonCards extends StatelessWidget {
  const SkeletonCards({super.key, this.count = 3, this.semanticLabel});

  final int count;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    Widget bar(double widthFactor, double height) => FractionallySizedBox(
      widthFactor: widthFactor,
      alignment: Alignment.centerLeft,
      child: Container(
        height: height,
        decoration: BoxDecoration(
          color: AppColors.divider,
          borderRadius: BorderRadius.circular(6),
        ),
      ),
    );

    return Semantics(
      label: semanticLabel ?? 'Memuat data',
      child: Shimmer(
        child: Column(
          children: [
            for (var i = 0; i < count; i++)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.divider),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: AppColors.divider,
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          bar(0.4, 10),
                          const SizedBox(height: 8),
                          bar(0.85, 14),
                          const SizedBox(height: 8),
                          bar(0.6, 10),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Hujan konfeti sekali jalan (±1,8 dtk) di atas [child], untuk momen
/// berhasil (pembayaran lunas, reservasi terkonfirmasi). Tidak menghalangi
/// sentuhan dan tidak tampil bila animasi dikurangi.
class ConfettiBurst extends StatefulWidget {
  const ConfettiBurst({super.key, required this.child, this.active = true});

  final Widget child;

  /// false = tanpa konfeti (mis. status masih menunggu pembayaran).
  final bool active;

  @override
  State<ConfettiBurst> createState() => _ConfettiBurstState();
}

class _ConfettiBurstState extends State<ConfettiBurst>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1800),
  );
  final _pieces = List.generate(36, _ConfettiPiece.random);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.active && !reduceMotion(context) && _controller.value == 0) {
      _controller.forward();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      clipBehavior: Clip.none,
      children: [
        widget.child,
        Positioned.fill(
          child: IgnorePointer(
            child: AnimatedBuilder(
              animation: _controller,
              builder: (context, _) => _controller.isAnimating
                  ? CustomPaint(
                      painter: _ConfettiPainter(_pieces, _controller.value),
                    )
                  : const SizedBox.shrink(),
            ),
          ),
        ),
      ],
    );
  }
}

class _ConfettiPiece {
  _ConfettiPiece(
    this.x,
    this.drift,
    this.speed,
    this.spin,
    this.size,
    this.color,
  );

  factory _ConfettiPiece.random(int i) {
    final r = math.Random(i * 7919 + 17); // deterministik: sama tiap kali
    const colors = [AppColors.maroon, AppColors.gold, AppColors.success];
    return _ConfettiPiece(
      r.nextDouble(),
      (r.nextDouble() - 0.5) * 0.3,
      0.7 + r.nextDouble() * 0.6,
      (r.nextDouble() - 0.5) * 12,
      4 + r.nextDouble() * 5,
      colors[i % colors.length],
    );
  }

  final double x;
  final double drift;
  final double speed;
  final double spin;
  final double size;
  final Color color;
}

class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter(this.pieces, this.t);

  final List<_ConfettiPiece> pieces;
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint();
    for (final p in pieces) {
      final progress = (t * p.speed).clamp(0.0, 1.0);
      final dx = (p.x + p.drift * progress) * size.width;
      // Jatuh dengan percepatan, mulai sedikit di atas area.
      final dy = -20 + progress * progress * (size.height + 40);
      paint.color = p.color.withValues(alpha: 1 - t * 0.6);
      canvas
        ..save()
        ..translate(dx, dy)
        ..rotate(p.spin * progress)
        ..drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(
              center: Offset.zero,
              width: p.size,
              height: p.size * 0.6,
            ),
            const Radius.circular(1.5),
          ),
          paint,
        )
        ..restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => old.t != t;
}
