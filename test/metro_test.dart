import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:raytrace/metro.dart';

void main() {
  final metro = Metro(File('assets/metro.json').readAsStringSync());

  test('plans both directions and excludes non-operational stops', () {
    final forward = metro.route('PCMC', 'Swargate').single;
    final reverse = metro.route('Swargate', 'PCMC').single;
    expect(forward.direction, 'Swargate');
    expect(reverse.direction, 'PCMC');
    expect(forward.stops, reverse.stops.reversed);
    expect(forward.stops, isNot(contains('Range Hill')));
    expect(metro.route('Vanaz', 'Vanaz'), isEmpty);
  });

  test('transfers from Aqua and Pink at District Court', () {
    final aqua = metro.route('Vanaz', 'Swargate');
    final pink = metro.route('Maan', 'Ramwadi');
    for (final route in [aqua, pink]) {
      expect(route, hasLength(2));
      expect(route.first.stops.last, 'District Court');
      expect(route.last.stops.first, 'District Court');
    }
    expect(pink.first.stops, isNot(contains('Baner Gaon')));
  });

  test('distinguishes an explicit emergency and informational question', () {
    expect(classify('Emergency!'), JourneyIntent.emergency);
    expect(classify('Where is the emergency exit?'), JourneyIntent.information);
    expect(classify('Next stop?'), JourneyIntent.information);
    expect(classify('I reached the next stop'), JourneyIntent.next);
    expect(classify('Call my trusted contact'), JourneyIntent.contact);
    expect(classify('हो'), JourneyIntent.confirm);
  });

  test('recognizes aliases without confusing the Maan stop variants', () {
    expect(metro.stationsIn('From Civil Court to Swargate'), [
      'District Court',
      'Swargate',
    ]);
    expect(metro.stationsIn('मला वनाज ते स्वारगेट जायचे आहे'), [
      'Vanaz',
      'Swargate',
    ]);
    expect(metro.stationsIn('From Maan Bus Depot to Maan'), [
      'Maan Bus Depot',
      'Maan',
    ]);
  });
}
