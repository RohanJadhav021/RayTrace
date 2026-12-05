import 'dart:convert';

class Metro {
  Metro(String source) {
    final data = jsonDecode(source) as Map<String, dynamic>;
    for (final line in data['lines'] as List) {
      final name = line['line_name'] as String;
      final stops = <String>[];
      for (final stop in line['stops'] as List) {
        if (stop['status'] != 'Operational') continue;
        final original = stop['station_name'] as String;
        final id =
            RegExp(
              r'^(civil|district) court',
              caseSensitive: false,
            ).hasMatch(original)
            ? 'District Court'
            : original;
        stops.add(id);
        aliases[original.toLowerCase()] = id;
        final alternative = stop['alternate_name'];
        if (alternative is String && alternative.isNotEmpty) {
          aliases[alternative.toLowerCase()] = id;
        }
      }
      lines[name] = stops;
    }
    aliases.addAll({
      'civil court': 'District Court',
      'rto': 'Mangalwar Peth',
      'nalstop': 'Nal Stop',
      'shivajinagar': 'Shivaji Nagar',
      'bhosari nashik phata': 'Bhosari',
      'hinjewadi phase 1': 'Hinjawadi Phase I',
      'hinjawadi phase 1': 'Hinjawadi Phase I',
      'maan depot': 'Maan',
      'district court': 'District Court',
      'डिस्ट्रिक्ट कोर्ट': 'District Court',
      'सिव्हिल कोर्ट': 'District Court',
      'स्वारगेट': 'Swargate',
      'वनाज': 'Vanaz',
      'रामवाडी': 'Ramwadi',
      'रामवाड़ी': 'Ramwadi',
      'पीसीएमसी': 'PCMC',
      'माण': 'Maan',
      'हिंजवडी फेज एक': 'Hinjawadi Phase I',
    });
  }

  final lines = <String, List<String>>{};
  final aliases = <String, String>{};

  List<String> get stations =>
      (lines.values.expand((stops) => stops).toSet().toList()..sort());

  List<String> stationsIn(String query) {
    final normalized = query.toLowerCase();
    final hits = <(int, int, String)>[];
    for (final entry in aliases.entries) {
      var index = normalized.indexOf(entry.key);
      while (index >= 0) {
        final end = index + entry.key.length;
        final left =
            index == 0 || !RegExp(r'[a-z0-9]').hasMatch(normalized[index - 1]);
        final right =
            end == normalized.length ||
            !RegExp(r'[a-z0-9]').hasMatch(normalized[end]);
        if (left && right && stations.contains(entry.value)) {
          hits.add((index, end, entry.value));
        }
        index = normalized.indexOf(entry.key, index + entry.key.length);
      }
    }
    hits.sort(
      (a, b) => a.$1 == b.$1 ? b.$2.compareTo(a.$2) : a.$1.compareTo(b.$1),
    );
    final result = <String>[];
    var end = -1;
    for (final hit in hits) {
      if (hit.$1 < end) continue;
      result.add(hit.$3);
      end = hit.$2;
    }
    return result;
  }

  List<String> orderedEndpoints(String query) {
    final text = query.toLowerCase();
    final english = RegExp(r'\bto\s+(.+?)\s+from\s+(.+)$').firstMatch(text);
    final marathi = RegExp(
      r'(\S+(?:ला|पर्यंत))\s+(\S+(?:वरून|हून|पासून))',
    ).firstMatch(text);
    final reversed = english ?? marathi;
    if (reversed != null) {
      final origin = stationsIn(reversed.group(2)!);
      final destination = stationsIn(reversed.group(1)!);
      if (origin.length == 1 && destination.length == 1) {
        return [origin.single, destination.single];
      }
    }
    return stationsIn(query);
  }

  List<Leg> route(String from, String to) {
    if (from == to) return [];
    Leg? leg(String name, String start, String finish) {
      final stops = lines[name]!;
      final first = stops.indexOf(start);
      final last = stops.indexOf(finish);
      if (first < 0 || last < 0 || first == last) return null;
      final forward = first < last;
      final slice = forward
          ? stops.sublist(first, last + 1)
          : stops.sublist(last, first + 1).reversed.toList();
      return Leg(name, forward ? stops.last : stops.first, slice);
    }

    for (final name in lines.keys) {
      final direct = leg(name, from, to);
      if (direct != null) return [direct];
    }
    for (final a in lines.keys) {
      final first = leg(a, from, 'District Court');
      if (first == null) continue;
      for (final b in lines.keys.where((name) => name != a)) {
        final second = leg(b, 'District Court', to);
        if (second != null) return [first, second];
      }
    }
    return [];
  }
}

class Leg {
  const Leg(this.line, this.direction, this.stops);
  final String line;
  final String direction;
  final List<String> stops;
}

enum JourneyIntent {
  emergency,
  contact,
  cancel,
  confirm,
  next,
  repeat,
  scan,
  maps,
  ticket,
  reminder,
  plan,
  information,
}

JourneyIntent classify(String input) {
  final text = input.trim().toLowerCase().replaceFirst(RegExp(r'[.!?।]+$'), '');
  if (RegExp(
    r'^(help me|sos|emergency|this is an emergency|आपातकाल|मदत करा)$',
  ).hasMatch(text)) {
    return JourneyIntent.emergency;
  }
  if (RegExp(
    r'^(call|contact|text) (my )?(trusted contact|contact)$',
  ).hasMatch(text)) {
    return JourneyIntent.contact;
  }
  if (['cancel', 'stop', 'no', 'रद्द', 'नको', 'नहीं'].contains(text)) {
    return JourneyIntent.cancel;
  }
  if ([
    'yes',
    'start',
    'confirm',
    'start journey',
    'हो',
    'हाँ',
    'शुरू करो',
    'सुरू करा',
  ].contains(text)) {
    return JourneyIntent.confirm;
  }
  if ([
    'next',
    'i reached the next stop',
    'i arrived',
    'पुढे',
    'अगला स्टेशन',
  ].contains(text)) {
    return JourneyIntent.next;
  }
  if (['repeat', 'दोहराओ', 'पुन्हा'].contains(text)) {
    return JourneyIntent.repeat;
  }
  if (RegExp(r'^(scan|read|describe|take photo|open camera)').hasMatch(text)) {
    return JourneyIntent.scan;
  }
  if (RegExp(r'^(open maps|show in maps|खोलो मैप|नकाशा उघडा)').hasMatch(text)) {
    return JourneyIntent.maps;
  }
  if (RegExp(r'^(buy|book|open ticket)').hasMatch(text)) {
    return JourneyIntent.ticket;
  }
  if (RegExp(r'^(remind|set reminder)').hasMatch(text)) {
    return JourneyIntent.reminder;
  }
  if (RegExp(
    r'^(plan|route|from |to |take me|i want to go|i need to get)|मला|जाना है|जायचे',
  ).hasMatch(text)) {
    return JourneyIntent.plan;
  }
  return JourneyIntent.information;
}
