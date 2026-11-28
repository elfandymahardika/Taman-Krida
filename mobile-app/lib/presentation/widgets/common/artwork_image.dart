import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_text_styles.dart';

/// Foto dari aset lokal atau URL. Jika file belum tersedia (mis. foto Figma yang
/// belum diekspor), tampil sampul gradien maroon dengan simbol emas.
class ArtworkImage extends StatelessWidget {
  const ArtworkImage(
    this.asset, {
    super.key,
    this.width,
    this.height,
    this.radius = 0,
    this.cacheWidth = 600,
    this.alignment = Alignment.center,
    this.heroTag,
  });

  final String asset;
  final double? width;
  final double? height;
  final double radius;
  final int cacheWidth;
  final Alignment alignment;

  /// Tag [Hero]: foto yang sama di kartu daftar dan halaman detail "terbang"
  /// mulus saat pindah layar. Pakai tag yang sama di kedua tempat.
  final Object? heroTag;

  @override
  Widget build(BuildContext context) {
    final tag = heroTag;
    final image = ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: _image(),
    );
    if (tag == null) return image;
    return Hero(tag: tag, child: image);
  }

  Widget _image() {
    Widget fallback(BuildContext context, Object error, StackTrace? trace) =>
        _Placeholder(width: width, height: height);
    // Data tanpa foto (mis. materi edukasi yang belum diberi foto admin).
    if (asset.isEmpty) return _Placeholder(width: width, height: height);

    // Foto yang belum selesai dimuat (mis. unggahan admin dari server)
    // memudar masuk, bukan muncul tiba-tiba.
    Widget fadeIn(
      BuildContext context,
      Widget child,
      int? frame,
      bool wasSynchronouslyLoaded,
    ) {
      if (wasSynchronouslyLoaded) return child;
      return AnimatedOpacity(
        opacity: frame == null ? 0 : 1,
        duration: const Duration(milliseconds: 350),
        curve: Curves.easeOut,
        child: child,
      );
    }

    // Foto yang diunggah admin di dashboard berupa URL.
    return asset.startsWith('http')
        ? Image.network(
            asset,
            width: width,
            height: height,
            fit: BoxFit.cover,
            alignment: alignment,
            cacheWidth: cacheWidth,
            errorBuilder: fallback,
            frameBuilder: fadeIn,
          )
        : Image.asset(
            asset,
            width: width,
            height: height,
            fit: BoxFit.cover,
            alignment: alignment,
            cacheWidth: cacheWidth,
            errorBuilder: fallback,
            frameBuilder: fadeIn,
          );
  }
}

class _Placeholder extends StatelessWidget {
  const _Placeholder({this.width, this.height});

  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: height,
      alignment: Alignment.center,
      decoration: const BoxDecoration(gradient: AppGradients.tentangBanner),
      child: Text(
        '❖',
        style: AppText.poppins(
          24,
          color: AppColors.gold.withValues(alpha: 0.7),
        ),
      ),
    );
  }
}

/// Tag [Hero] foto sampul: sama di kartu daftar dan halaman detail.
abstract final class HeroTags {
  static String event(String id) => 'event-image-$id';
  static String topic(String id) => 'topic-image-$id';
  static String gallery(String id) => 'gallery-image-$id';
  static String community(String id) => 'community-image-$id';
}
