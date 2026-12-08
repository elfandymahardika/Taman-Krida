import '../../core/constants/app_assets.dart';
import '../../domain/entities/facility.dart';

/// Tata letak denah untuk satu fasilitas (tidak disimpan di server).
class FacilityLayout {
  const FacilityLayout({
    required this.number,
    required this.shortName,
    required this.description,
    required this.imageAsset,
    required this.mapPosition,
  });

  final int number;
  final String shortName;
  final String description;
  final String imageAsset;
  final MapPoint mapPosition;
}

/// Aset visual aplikasi untuk data dari server. Server hanya mengirim kunci
/// foto bawaan (`wayang`, `topeng`, `pendopo`, …) atau URL foto unggahan admin.
abstract final class Visuals {
  /// Kunci `id` fasilitas di dashboard → posisi pin & foto denah.
  static const facilityLayouts = {
    'pendopo': FacilityLayout(
      number: 1,
      shortName: 'Pendopo',
      description:
          'Bangunan utama berarsitektur joglo limasan terbuka untuk '
          'pertunjukan tari kolosal & wayang.',
      imageAsset: AppImages.fasilitasPendopo,
      mapPosition: MapPoint(-7.94266, 112.62251),
    ),
    'panggung': FacilityLayout(
      number: 2,
      shortName: 'Teater Terbuka',
      description:
          'Amfiteater ruang terbuka bernuansa alam untuk pertunjukan '
          'sendratari kolosal & festival.',
      imageAsset: AppImages.fasilitasPanggung,
      mapPosition: MapPoint(-7.94303, 112.62276),
    ),
    'galeri': FacilityLayout(
      number: 3,
      shortName: 'Ruang Pameran',
      description:
          'Ruang pameran seni rupa indoor modern, lokakarya kriya, dan '
          'pameran tertutup.',
      imageAsset: AppImages.fasilitasGedung,
      mapPosition: MapPoint(-7.94256, 112.62214),
    ),
    'loket': FacilityLayout(
      number: 4,
      shortName: 'Area Parkir',
      description:
          'Fasilitas parkir luas terkendali, area loket terintegrasi, '
          'toilet, serta mushola.',
      imageAsset: AppImages.fasilitasParkir,
      mapPosition: MapPoint(-7.94225, 112.62220),
    ),
  };

  /// Kunci foto / URL dari server → path aset atau URL untuk ArtworkImage.
  static String? photo(String? key) {
    if (key == null || key.isEmpty) return null;
    if (key.startsWith('http')) return key;
    return switch (key) {
      'wayang' => AppImages.acaraWayang,
      'topeng' => AppImages.acaraTopeng,
      'ketoprak' => AppImages.acaraKetoprak,
      // Kunci foto materi Edukasi (sama dengan BUILTIN_PHOTOS di backend).
      'pendopo' => AppImages.fasilitasPendopo,
      'panggung' => AppImages.fasilitasPanggung,
      'gedung' => AppImages.fasilitasGedung,
      'parkir' => AppImages.fasilitasParkir,
      'gamelan' => AppImages.gamelan,
      'sanggar' => AppImages.latihanSanggar,
      'jaranan' => AppImages.jaranan,
      _ => null,
    };
  }

  /// Foto bawaan sebuah venue (dipakai bila acara tidak punya foto).
  static String venueImage(String venue) {
    final name = venue.toLowerCase();
    if (name.contains('pendopo')) return AppImages.fasilitasPendopo;
    if (name.contains('teater') || name.contains('panggung')) {
      return AppImages.fasilitasPanggung;
    }
    if (RegExp('pameran|galeri|gedung').hasMatch(name)) {
      return AppImages.fasilitasGedung;
    }
    return AppImages.fasilitasParkir;
  }

  /// "Pendopo Taman Krida Budaya" → "Pendopo"; nama lama (Panggung Terbuka,
  /// Gedung Kesenian & Galeri) ikut dipetakan ke nama baru.
  static String venueShort(String venue) {
    final name = venue.toLowerCase();
    if (name.contains('pendopo')) return 'Pendopo';
    if (name.contains('teater') || name.contains('panggung')) {
      return 'Teater Terbuka';
    }
    if (RegExp('pameran|galeri|gedung').hasMatch(name)) {
      return 'Ruang Pameran';
    }
    return venue;
  }

  /// Kategori chip galeri ditebak dari judul & koleksi media.
  static String galleryCategory(String text) {
    final t = text.toLowerCase();
    if (t.contains('wayang')) return 'Wayang';
    if (RegExp('tari|topeng|reog|remo|jaranan').hasMatch(t)) return 'Tari';
    if (RegExp('ketoprak|ludruk|teater').hasMatch(t)) return 'Ketoprak';
    if (RegExp('panggung|pendopo|gedung|fasilitas|kostum').hasMatch(t)) {
      return 'Fasilitas';
    }
    return 'Lainnya';
  }
}
