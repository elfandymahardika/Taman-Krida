import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tkbj_mobile/app.dart';
import 'package:tkbj_mobile/presentation/pages/education/education_detail_screen.dart';
import 'package:tkbj_mobile/presentation/pages/events/event_detail_screen.dart';
import 'package:tkbj_mobile/presentation/pages/home/widgets/event_carousel.dart';
import 'package:tkbj_mobile/presentation/routes/app_routes.dart';
import 'package:tkbj_mobile/presentation/widgets/animation/entrance.dart';
import 'package:tkbj_mobile/presentation/widgets/animation/motion.dart';
import 'package:tkbj_mobile/presentation/widgets/common/load_status.dart';

import 'helpers/screen_harness.dart';

/// Nilai opacity efektif teks [label] (1 bila tidak dibungkus Opacity).
double _opacityOf(WidgetTester tester, String label) {
  final opacity = find.ancestor(
    of: find.text(label),
    matching: find.byType(Opacity),
  );
  return opacity.evaluate().isEmpty
      ? 1
      : tester.widget<Opacity>(opacity.first).opacity;
}

Widget _host(Widget child, {bool reduceMotion = false}) => MaterialApp(
  home: MediaQuery(
    data: MediaQueryData(disableAnimations: reduceMotion),
    child: Scaffold(body: child),
  ),
);

Widget _entrances({bool reduceMotion = false}) => _host(
  const Column(
    children: [
      Entrance(child: Text('pertama')),
      Entrance(index: 3, child: Text('keempat')),
      PopInCenter(child: Text('✓')),
    ],
  ),
  reduceMotion: reduceMotion,
);

/// Stepper sederhana untuk menguji [RollingNumber].
class _Counter extends StatefulWidget {
  const _Counter();

  @override
  State<_Counter> createState() => _CounterState();
}

class _CounterState extends State<_Counter> {
  int value = 1;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      RollingNumber(value),
      TextButton(
        onPressed: () => setState(() => value++),
        child: const Text('tambah'),
      ),
    ],
  );
}

Future<void> _openApp(WidgetTester tester) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(TkbjApp(container: demoState()));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('Entrance muncul bertahap lalu tampil penuh', (tester) async {
    await tester.pumpWidget(_entrances());
    expect(_opacityOf(tester, 'pertama'), 0);

    await tester.pump(const Duration(milliseconds: 150));
    // Elemen pertama sudah mulai tampil, elemen keempat masih menunggu giliran.
    expect(_opacityOf(tester, 'pertama'), greaterThan(0));
    expect(_opacityOf(tester, 'keempat'), 0);

    await tester.pumpAndSettle();
    expect(_opacityOf(tester, 'pertama'), 1);
    expect(_opacityOf(tester, 'keempat'), 1);
  });

  testWidgets('setelan "kurangi gerakan" menampilkan isi seketika', (
    tester,
  ) async {
    await tester.pumpWidget(_entrances(reduceMotion: true));
    await tester.pump();
    expect(_opacityOf(tester, 'pertama'), 1);
    expect(_opacityOf(tester, 'keempat'), 1);
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets('angka stepper bergulir ke nilai baru', (tester) async {
    await tester.pumpWidget(_host(const _Counter()));
    await tester.tap(find.text('tambah'));
    await tester.pump(const Duration(milliseconds: 100));
    // Selama bergulir angka lama & baru sama-sama ada.
    expect(find.text('1'), findsOneWidget);
    expect(find.text('2'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('1'), findsNothing);
    expect(find.text('2'), findsOneWidget);
  });

  testWidgets('konfeti berjalan sekali lalu berhenti sendiri', (tester) async {
    await tester.pumpWidget(
      _host(const ConfettiBurst(child: SizedBox(height: 200))),
    );
    expect(tester.hasRunningAnimations, isTrue);
    await tester.pumpAndSettle();
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets('status memuat tampil sebagai kerangka berkilau', (tester) async {
    await tester.pumpWidget(_host(const LoadStatus(loading: true)));
    expect(find.byType(SkeletonCards), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
  });

  testWidgets(
    'foto acara "terbang" ke detail walau tab Acara juga hidup (HeroMode)',
    (tester) async {
      await _openApp(tester);
      // Kunjungi tab Acara dulu → kartu acara yang sama ikut hidup di
      // IndexedStack, tetapi Hero-nya dimatikan karena tab tidak aktif.
      await tester.tap(find.text('Acara').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Beranda').last);
      await tester.pumpAndSettle();

      final card = find
          .descendant(
            of: find.byType(EventCarousel),
            matching: find.byType(InkWell),
          )
          .first;
      await tester.ensureVisible(card);
      await tester.pumpAndSettle();
      await tester.tap(card);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 150));
      // Di tengah transisi, foto sedang terbang (lapisan Hero di overlay).
      expect(tester.takeException(), isNull);
      await tester.pumpAndSettle();
      expect(find.byType(EventDetailScreen), findsOneWidget);
    },
  );

  testWidgets('materi edukasi: ganti tab memudar & foto sampul terbang', (
    tester,
  ) async {
    await _openApp(tester);
    final navigator = tester.state<NavigatorState>(
      find.byType(Navigator).first,
    );
    navigator.pushNamed(AppRoutes.education);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Wayang Kulit').first);
    await tester.pumpAndSettle();
    expect(find.byType(EducationDetailScreen), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.tap(find.text('Filosofi'));
    await tester.pump(const Duration(milliseconds: 100));
    // Isi tab lama & baru ada bersamaan selama transisi.
    expect(find.byType(FadeSwitcher), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('Makna di Balik Wayang Kulit'), findsOneWidget);
  });
}
