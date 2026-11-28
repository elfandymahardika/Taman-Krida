import 'package:flutter/material.dart';

/// Memunculkan [child] dengan memudar sambil naik sedikit, sekali saat
/// pertama tampil. [index] memberi jeda bertahap (stagger) antarelemen.
///
/// Jeda dibuat lewat `Interval` pada satu AnimationController (tanpa Timer),
/// sehingga aman untuk widget test dan tidak menahan frame. Bila sistem
/// meminta animasi dikurangi (aksesibilitas), [child] langsung tampil.
class Entrance extends StatefulWidget {
  const Entrance({
    super.key,
    required this.child,
    this.index = 0,
    this.step = const Duration(milliseconds: 60),
    this.maxSteps = 6,
    this.duration = const Duration(milliseconds: 420),
    this.offset = 16,
  });

  final Widget child;

  /// Urutan elemen; jeda = index × [step], paling lama [maxSteps] langkah.
  final int index;
  final Duration step;
  final int maxSteps;
  final Duration duration;

  /// Jarak naik (piksel logis) saat mulai muncul.
  final double offset;

  @override
  State<Entrance> createState() => _EntranceState();
}

class _EntranceState extends State<Entrance>
    with SingleTickerProviderStateMixin {
  late final Duration _delay =
      widget.step * widget.index.clamp(0, widget.maxSteps);
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: _delay + widget.duration,
  );
  late final Animation<double> _progress = CurvedAnimation(
    parent: _controller,
    curve: Interval(
      _delay.inMicroseconds / (_delay + widget.duration).inMicroseconds,
      1,
      curve: Curves.easeOutCubic,
    ),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller.isAnimating || _controller.isCompleted) return;
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      _controller.value = 1;
    } else {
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
    return AnimatedBuilder(
      animation: _progress,
      child: widget.child,
      builder: (context, child) {
        final t = _progress.value;
        if (t >= 1) return child!;
        return Opacity(
          opacity: t,
          child: Transform.translate(
            offset: Offset(0, (1 - t) * widget.offset),
            child: child,
          ),
        );
      },
    );
  }
}

/// Ikon status (✓ sukses, dsb.) yang "meletup" membesar lalu memantul sedikit.
class PopIn extends StatefulWidget {
  const PopIn({
    super.key,
    required this.child,
    this.duration = const Duration(milliseconds: 650),
  });

  final Widget child;
  final Duration duration;

  @override
  State<PopIn> createState() => _PopInState();
}

class _PopInState extends State<PopIn> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: widget.duration,
  );
  late final Animation<double> _scale = CurvedAnimation(
    parent: _controller,
    curve: Curves.easeOutBack,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller.isAnimating || _controller.isCompleted) return;
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      _controller.value = 1;
    } else {
      _controller.forward();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      ScaleTransition(scale: _scale, child: widget.child);
}

/// [Center] yang isinya muncul dengan efek [PopIn] (mis. lingkaran ✓ sukses).
class PopInCenter extends StatelessWidget {
  const PopInCenter({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Center(child: PopIn(child: child));
}
