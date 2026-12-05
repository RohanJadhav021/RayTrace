import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:raytrace/main.dart';
import 'package:raytrace/metro.dart';

void main() {
  testWidgets(
    'typed trip transfers, advances, and resumes from saved progress',
    (tester) async {
      const channel = MethodChannel('raytrace/device');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(channel, (_) async => null);
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      final metro = Metro(File('assets/metro.json').readAsStringSync());
      final store = <String, String>{};
      Widget app(String key) =>
          MaterialApp(key: ValueKey(key), home: JourneyView(metro, store));

      await tester.pumpWidget(app('first'));
      await tester.enterText(find.byType(TextField), 'From Vanaz to Swargate');
      await tester.tap(find.byTooltip('Send command'));
      await tester.pumpAndSettle();
      expect(find.text('Your route'), findsOneWidget);
      expect(find.textContaining('Change to the Purple Line'), findsOneWidget);
      await tester.ensureVisible(find.text('Start journey'));
      await tester.tap(find.text('Start journey'));
      await tester.pumpAndSettle();
      expect(find.text('Journey in progress'), findsOneWidget);
      expect(
        find.textContaining('Next planned stop is Anand Nagar'),
        findsOneWidget,
      );

      await tester.ensureVisible(find.text('I reached the next stop'));
      await tester.tap(find.text('I reached the next stop'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Next planned stop is Ideal Colony'),
        findsOneWidget,
      );

      await tester.pumpWidget(app('reloaded'));
      await tester.pumpAndSettle();
      expect(find.text('Journey in progress'), findsOneWidget);
      expect(
        find.textContaining('Next planned stop is Ideal Colony'),
        findsOneWidget,
      );
    },
    variant: const TargetPlatformVariant({TargetPlatform.windows}),
  );
}
