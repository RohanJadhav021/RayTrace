import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;

import 'metro.dart';
import 'settings_native.dart' if (dart.library.js_interop) 'settings_web.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final metro = Metro(await rootBundle.loadString('assets/metro.json'));
  final store = await loadSettings();
  runApp(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'RayTrace',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xff376a55),
          brightness: Brightness.dark,
        ),
        scaffoldBackgroundColor: const Color(0xff101a17),
        useMaterial3: true,
      ),
      home: JourneyView(metro, store),
    ),
  );
}

enum Journey { idle, preview, active, arrived }

enum Voice { ready, listening, speaking }

class JourneyView extends StatefulWidget {
  const JourneyView(this.metro, this.store, {super.key});
  final Metro metro;
  final Map<String, String> store;

  @override
  State<JourneyView> createState() => _JourneyViewState();
}

class _JourneyViewState extends State<JourneyView> {
  static const native = MethodChannel('raytrace/device');
  static const endpoint = String.fromEnvironment('RAYTRACE_API');
  final input = TextEditingController();
  var journey = Journey.idle;
  var voice = Voice.ready;
  var locale = 'en-IN';
  var status = 'Choose two Pune Metro stations or say where you want to go.';
  var contactPending = false;
  var reminderOn = false;
  var generation = 0;
  String? transcript;
  String? from;
  String? to;
  List<Leg> legs = [];
  int step = 0;

  bool get mobile => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  List<String> get stops => [
    for (var i = 0; i < legs.length; i++) ...legs[i].stops.skip(i == 0 ? 0 : 1),
  ];

  @override
  void initState() {
    super.initState();
    Map<String, dynamic> savedJourney = {};
    try {
      final raw = widget.store['savedJourney'];
      if (raw != null) savedJourney = jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      // A missing or damaged record is treated as a new session.
    }
    if (savedJourney['from'] case final String value) from = value;
    if (savedJourney['to'] case final String value) to = value;
    locale = widget.store['locale'] ?? locale;
    if (from != null && to != null) {
      legs = widget.metro.route(from!, to!);
      if (legs.isNotEmpty) {
        final saved = savedJourney['phase'];
        journey = Journey.values.firstWhere(
          (value) => value.name == saved,
          orElse: () => Journey.preview,
        );
        step = (savedJourney['step'] is int ? savedJourney['step'] as int : 0)
            .clamp(0, stops.length - 1);
        if (journey == Journey.active && step == stops.length - 1) {
          journey = Journey.arrived;
        }
        status = guidance();
      }
    }
    if (mobile) {
      native.setMethodCallHandler((call) async {
        if (!mounted) return;
        if (call.method == 'reminderStopped' && reminderOn) {
          setState(() {
            reminderOn = false;
            status = 'The foreground location reminder ended.';
          });
        }
        if (call.method == 'nearStation' &&
            reminderOn &&
            journey == Journey.active) {
          setState(() => reminderOn = false);
          await respond(
            'Location reminder near ${call.arguments}. Check station signs before moving.',
          );
        }
      });
    }
  }

  @override
  void dispose() {
    if (mobile) native.setMethodCallHandler(null);
    input.dispose();
    super.dispose();
  }

  Future<T?> device<T>(String method, [Object? data]) async {
    if (!mobile) return null;
    try {
      return await native.invokeMethod<T>(method, data);
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }

  Future<void> saveSetting(String key, String? value) async {
    if (value == null) {
      widget.store.remove(key);
    } else {
      widget.store[key] = value;
    }
    try {
      await writeSetting(key, value);
    } on PlatformException {
      // The current session can continue if device storage fails.
    } on MissingPluginException {
      // Unsupported clients use memory for the current session.
    }
  }

  Future<void> persist() async {
    if (from == null || to == null) return;
    await saveSetting(
      'savedJourney',
      jsonEncode({'from': from, 'to': to, 'phase': journey.name, 'step': step}),
    );
  }

  String journeyText({
    required String en,
    required String mr,
    required String hi,
  }) => switch (locale) {
    'mr-IN' => mr,
    'hi-IN' => hi,
    _ => en,
  };

  String guidance() {
    if (journey == Journey.arrived) {
      return journeyText(
        en: 'Journey marked complete at $to.',
        mr: '$to येथे प्रवास पूर्ण झाला.',
        hi: '$to पर यात्रा पूरी हुई।',
      );
    }
    if (journey == Journey.preview) {
      final instructions = legs
          .map(
            (leg) => journeyText(
              en: '${leg.line} toward ${leg.direction}, to ${leg.stops.last}',
              mr: '${leg.line}, ${leg.direction} दिशेने ${leg.stops.last} पर्यंत',
              hi: '${leg.line}, ${leg.direction} की ओर ${leg.stops.last} तक',
            ),
          )
          .join(
            journeyText(
              en: '. Change to the ',
              mr: '. नंतर मार्ग बदला. ',
              hi: '। फिर लाइन बदलें। ',
            ),
          );
      return journeyText(
        en: '$from to $to. $instructions. Say start or select Start journey.',
        mr: '$from ते $to. $instructions. प्रवास सुरू करण्यासाठी सुरू करा असे म्हणा.',
        hi: '$from से $to। $instructions। यात्रा के लिए शुरू करो कहें।',
      );
    }
    if (journey != Journey.active || legs.isEmpty) {
      return 'Choose two Pune Metro stations.';
    }
    final current = stops[step];
    final next = stops[step + 1];
    final leg = legs.firstWhere(
      (leg) => leg.stops.contains(current) && leg.stops.contains(next),
    );
    final transfer = legs.length > 1 && current == legs[1].stops.first;
    return journeyText(
      en: '$current. ${transfer ? 'Change lines. ' : ''}${leg.line} toward ${leg.direction}. Next planned stop is $next.',
      mr: '$current. ${transfer ? 'मार्ग बदला. ' : ''}${leg.line}, ${leg.direction} दिशेने. पुढचे स्थानक $next.',
      hi: '$current। ${transfer ? 'लाइन बदलें। ' : ''}${leg.line}, ${leg.direction} की ओर। अगला स्टेशन $next है।',
    );
  }

  Future<void> respond(String message) async {
    if (!mounted) return;
    final id = ++generation;
    setState(() {
      status = message;
      voice = mobile ? Voice.speaking : Voice.ready;
    });
    if (mobile) {
      final script = RegExp(r'[ऀ-ॿ]');
      final spokenLocale = script.hasMatch(message)
          ? (locale == 'en-IN' ? 'hi-IN' : locale)
          : 'en-IN';
      await device<void>('speak', {'text': message, 'locale': spokenLocale});
    }
    if (mounted && id == generation) setState(() => voice = Voice.ready);
  }

  Future<void> microphone() async {
    final previous = voice;
    final id = ++generation;
    if (previous == Voice.listening) {
      setState(() => voice = Voice.ready);
      await device<void>('stop');
      return;
    }
    setState(() => voice = Voice.listening);
    final words = await device<String>('listen', locale);
    if (!mounted || id != generation) return;
    setState(() => voice = Voice.ready);
    if (words == null || words.trim().isEmpty) {
      await respond(
        'Speech was unavailable or unclear. Try again or enter a command.',
      );
      return;
    }
    await command(words);
  }

  Future<void> plan() async {
    if (from == null || to == null) {
      await respond('Choose a starting station and a destination.');
      return;
    }
    final route = widget.metro.route(from!, to!);
    if (route.isEmpty) {
      await respond('Choose two different stations on the included corridors.');
      return;
    }
    await stopReminder();
    if (!mounted) return;
    setState(() {
      legs = route;
      journey = Journey.preview;
      step = 0;
    });
    await persist();
    await respond(guidance());
  }

  Future<void> stopReminder() async {
    if (!reminderOn) return;
    if (mounted) setState(() => reminderOn = false);
    await device<void>('stopReminder');
  }

  Future<void> reminder() async {
    if (journey != Journey.active) {
      await respond('Start a journey before setting a reminder.');
      return;
    }
    if (reminderOn) {
      await stopReminder();
      await respond('Location reminder canceled.');
      return;
    }
    if (!mobile) {
      await respond('Location reminders are available in the Android app.');
      return;
    }
    final target = stops[step + 1];
    final result = await device<bool>('reminder', target);
    if (result == true && mounted) setState(() => reminderOn = true);
    await respond(
      result == true
          ? 'Reminder set for the vicinity of $target while the app is open.'
          : 'Location reminder unavailable for $target. Check location permission and enter the station manually.',
    );
  }

  Future<bool> askConsent(String title, String text, String action) async {
    if (!mounted) return false;
    return await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
            title: Text(title),
            content: Text(text),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: Text(action),
              ),
            ],
          ),
        ) ??
        false;
  }

  Future<void> assistant({String? question, Uint8List? image}) async {
    if (endpoint.isEmpty || kIsWeb) {
      await respond(
        'Gemini is unavailable here. Offline route planning is ready.',
      );
      return;
    }
    final id = ++generation;
    await device<void>('stop');
    if (!mounted || id != generation) return;
    setState(() {
      voice = Voice.ready;
      status = 'Waiting for Gemini…';
    });
    try {
      final response = await http
          .post(
            Uri.parse(endpoint).resolve('/assist'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'locale': locale,
              'question': ?question,
              if (image != null) 'image': base64Encode(image),
              if (question != null &&
                  (journey == Journey.active || journey == Journey.preview))
                'route': guidance(),
            }),
          )
          .timeout(const Duration(seconds: 22));
      if (id != generation || !mounted) return;
      if (response.statusCode != 200) throw StateError('Service unavailable');
      final text =
          (jsonDecode(response.body) as Map<String, dynamic>)['text'] as String;
      if (text.trim().isEmpty) throw StateError('Empty response');
      await respond(
        image == null
            ? 'Gemini says: $text'
            : 'Gemini sign description: $text. Verify with station staff.',
      );
    } catch (_) {
      if (id == generation) {
        await respond(
          'Gemini is unavailable right now. Offline route planning still works.',
        );
      }
    }
  }

  Future<void> scan() async {
    if (!mobile || endpoint.isEmpty) {
      await respond(
        'Camera descriptions require the Android app and a Gemini service.',
      );
      return;
    }
    if (!await askConsent(
      'Describe a sign',
      'Take a photo and send it to Gemini for a description. Avoid photographing people.',
      'Open camera',
    )) {
      return;
    }
    final photo = await device<Uint8List>('photo');
    if (photo == null) {
      await respond('No photo was captured.');
      return;
    }
    await assistant(image: photo);
  }

  Future<void> dialContact() async {
    final phone = widget.store['trustedPhone'];
    if (phone == null) {
      await respond('Add a trusted contact in Options first.');
      return;
    }
    final opened = await device<bool>('dial', phone);
    await respond(
      opened == true
          ? 'Dialer opened. Review the number and place the call yourself.'
          : 'Could not open a dialer.',
    );
  }

  Future<void> command(String words) async {
    final commandId = ++generation;
    setState(() {
      transcript = words;
      voice = Voice.ready;
    });
    await device<void>('stop');
    if (!mounted || commandId != generation) return;
    final intent = classify(words);
    if (intent == JourneyIntent.cancel && contactPending) {
      setState(() => contactPending = false);
      await respond('Contact assistance canceled.');
      return;
    }
    if (intent == JourneyIntent.confirm && contactPending) {
      setState(() => contactPending = false);
      await dialContact();
      return;
    }
    if (contactPending) setState(() => contactPending = false);
    switch (intent) {
      case JourneyIntent.emergency:
      case JourneyIntent.contact:
        final hasPhone = mobile && widget.store.containsKey('trustedPhone');
        setState(() => contactPending = hasPhone);
        await respond(
          intent == JourneyIntent.emergency
              ? 'If you are in immediate danger, ask station staff or call local emergency services. ${hasPhone ? 'Say confirm to open the dialer for your trusted contact.' : 'Trusted contact assistance is unavailable.'}'
              : hasPhone
              ? 'Say confirm to open the dialer for your trusted contact, or cancel.'
              : 'Trusted contact assistance is unavailable. Add a number in Android Options.',
        );
      case JourneyIntent.cancel:
        await stopReminder();
        setState(() {
          journey = Journey.idle;
          legs = [];
          step = 0;
        });
        await persist();
        await respond('Journey cleared. Choose stations to plan again.');
      case JourneyIntent.confirm:
        if (journey == Journey.preview) {
          setState(() => journey = Journey.active);
          await persist();
          await device<void>('notify', guidance());
          await respond(guidance());
        } else {
          await respond('There is no journey waiting to start.');
        }
      case JourneyIntent.next:
        if (journey != Journey.active) {
          await respond('Start a journey first.');
          return;
        }
        await stopReminder();
        setState(() {
          step++;
          if (step == stops.length - 1) journey = Journey.arrived;
        });
        await persist();
        await device<void>('notify', guidance());
        await respond(guidance());
      case JourneyIntent.repeat:
        await respond(journey == Journey.idle ? status : guidance());
      case JourneyIntent.scan:
        await scan();
      case JourneyIntent.maps:
        if (to == null) {
          await respond('Choose a destination first.');
          return;
        }
        final opened = await device<bool>('maps', '$to Pune Metro Station');
        await respond(
          opened == true
              ? 'Opened a map search for $to.'
              : 'Map handoff is unavailable here.',
        );
      case JourneyIntent.ticket:
        final opened = await device<bool>('tickets');
        await respond(
          opened == true
              ? 'Opened the Pune Metro website. Complete any ticket purchase with the provider.'
              : 'Ticket handoff is unavailable here.',
        );
      case JourneyIntent.reminder:
        await reminder();
      case JourneyIntent.plan:
      case JourneyIntent.information:
        final found = widget.metro.orderedEndpoints(words);
        if (intent == JourneyIntent.plan ||
            (found.length == 2 &&
                found.join(' to ').toLowerCase() == words.toLowerCase())) {
          if (found.length >= 2) {
            setState(() {
              from = found.first;
              to = found.last;
            });
            await plan();
          } else {
            if (found.length == 1 && journey != Journey.active) {
              setState(() {
                to = found.single;
                journey = Journey.idle;
              });
            }
            await respond(
              'Say or choose both stations, for example, from Vanaz to Swargate.',
            );
          }
        } else if (RegExp(
              r'journey|current route|where am i|next stop',
            ).hasMatch(words.toLowerCase()) &&
            journey != Journey.idle) {
          await respond(guidance());
        } else {
          await assistant(question: words);
        }
    }
  }

  Future<void> options() async {
    final number = TextEditingController(
      text: widget.store['trustedPhone'] ?? '',
    );
    var language = locale;
    final key = GlobalKey<FormState>();
    final saved = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, redraw) => AlertDialog(
          title: const Text('Options'),
          content: Form(
            key: key,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: language,
                    decoration: const InputDecoration(
                      labelText: 'Speech language',
                    ),
                    items: const [
                      DropdownMenuItem(value: 'en-IN', child: Text('English')),
                      DropdownMenuItem(value: 'mr-IN', child: Text('मराठी')),
                      DropdownMenuItem(value: 'hi-IN', child: Text('हिन्दी')),
                    ],
                    onChanged: (value) => redraw(() => language = value!),
                  ),
                  if (mobile)
                    TextFormField(
                      controller: number,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'Trusted contact number',
                      ),
                      validator: (value) =>
                          value!.trim().isEmpty ||
                              RegExp(r'^\+?[0-9]{7,15}$').hasMatch(value.trim())
                          ? null
                          : 'Enter 7–15 digits, with an optional +.',
                    ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (key.currentState!.validate()) Navigator.pop(context, true);
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
    final phone = number.text.trim();
    number.dispose();
    if (saved != true || !mounted) return;
    setState(() => locale = language);
    await saveSetting('locale', locale);
    if (mobile) {
      if (phone.isEmpty) {
        await saveSetting('trustedPhone', null);
      } else {
        await saveSetting('trustedPhone', phone);
      }
    }
  }

  Widget station(String label, String? value, ValueChanged<String?> change) =>
      DropdownButtonFormField<String>(
        key: ValueKey('$label:$value'),
        isExpanded: true,
        initialValue: widget.metro.stations.contains(value) ? value : null,
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
        ),
        items: widget.metro.stations
            .map(
              (s) => DropdownMenuItem(
                value: s,
                child: Text(s, overflow: TextOverflow.ellipsis),
              ),
            )
            .toList(),
        onChanged: change,
      );

  @override
  Widget build(BuildContext context) {
    final active = journey == Journey.active;
    final stateTitle = contactPending
        ? 'Confirm contact'
        : switch (journey) {
            Journey.idle => 'Plan a metro journey',
            Journey.preview => 'Your route',
            Journey.active => 'Journey in progress',
            Journey.arrived => 'Journey complete',
          };
    final speechLabel = switch (voice) {
      Voice.ready => 'Speak',
      Voice.listening => 'Cancel listening',
      Voice.speaking => 'Interrupt and speak',
    };
    return Scaffold(
      appBar: AppBar(
        title: const Text('RayTrace'),
        actions: [
          IconButton(
            tooltip: 'Options',
            onPressed: options,
            icon: const Icon(Icons.tune),
          ),
        ],
      ),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 640),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(24, 24, 24, 32),
              children: [
                Semantics(
                  header: true,
                  child: Text(
                    stateTitle,
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                ),
                const SizedBox(height: 12),
                Semantics(
                  liveRegion: true,
                  child: Text(
                    status,
                    style: Theme.of(context).textTheme.bodyLarge,
                  ),
                ),
                if (transcript != null) ...[
                  const SizedBox(height: 8),
                  Text('Command: $transcript'),
                ],
                if (active && !contactPending) ...[
                  const SizedBox(height: 16),
                  Text(
                    'Stop ${step + 1} of ${stops.length}',
                    style: Theme.of(context).textTheme.labelLarge,
                  ),
                  const SizedBox(height: 8),
                  LinearProgressIndicator(
                    value: (step + 1) / stops.length,
                    semanticsLabel: 'Journey progress',
                  ),
                ],
                const SizedBox(height: 24),
                if (mobile) ...[
                  FilledButton.icon(
                    onPressed: microphone,
                    icon: Icon(
                      voice == Voice.listening ? Icons.stop : Icons.mic,
                    ),
                    label: Text(speechLabel),
                  ),
                  const SizedBox(height: 12),
                ] else ...[
                  const Text(
                    'Web demo • typed commands and offline planning. Android handles voice, camera and device actions.',
                  ),
                  const SizedBox(height: 12),
                ],
                TextField(
                  controller: input,
                  textInputAction: TextInputAction.send,
                  decoration: InputDecoration(
                    labelText: 'Type a command',
                    hintText: 'From Vanaz to Swargate',
                    suffixIcon: IconButton(
                      tooltip: 'Send command',
                      icon: const Icon(Icons.arrow_upward),
                      onPressed: () {
                        final words = input.text.trim();
                        if (words.isNotEmpty) {
                          input.clear();
                          unawaited(command(words));
                        }
                      },
                    ),
                  ),
                  onSubmitted: (words) {
                    if (words.trim().isNotEmpty) {
                      input.clear();
                      unawaited(command(words.trim()));
                    }
                  },
                ),
                const SizedBox(height: 24),
                if (contactPending)
                  Wrap(
                    spacing: 8,
                    children: [
                      FilledButton(
                        onPressed: () => command('confirm'),
                        child: const Text('Open dialer'),
                      ),
                      TextButton(
                        onPressed: () => command('cancel'),
                        child: const Text('Cancel'),
                      ),
                    ],
                  )
                else if (active) ...[
                  FilledButton(
                    onPressed: () => command('I reached the next stop'),
                    child: const Text('I reached the next stop'),
                  ),
                  Wrap(
                    spacing: 8,
                    children: [
                      if (mobile)
                        TextButton(
                          onPressed: reminder,
                          child: Text(
                            reminderOn
                                ? 'Cancel reminder'
                                : 'Remind near next stop',
                          ),
                        ),
                      if (mobile)
                        TextButton(
                          onPressed: scan,
                          child: const Text('Describe a sign'),
                        ),
                      if (mobile)
                        TextButton(
                          onPressed: () => command('open maps'),
                          child: const Text('Open map'),
                        ),
                      TextButton(
                        onPressed: () => command('cancel'),
                        child: const Text('End journey'),
                      ),
                    ],
                  ),
                ] else ...[
                  station(
                    'From',
                    from,
                    (value) => setState(() {
                      from = value;
                      journey = Journey.idle;
                    }),
                  ),
                  const SizedBox(height: 12),
                  station(
                    'To',
                    to,
                    (value) => setState(() {
                      to = value;
                      journey = Journey.idle;
                    }),
                  ),
                  const SizedBox(height: 12),
                  if (journey == Journey.preview)
                    FilledButton(
                      onPressed: () => command('start'),
                      child: const Text('Start journey'),
                    )
                  else
                    FilledButton.tonal(
                      onPressed: plan,
                      child: const Text('Plan route'),
                    ),
                ],
                const SizedBox(height: 24),
                const Text(
                  'Static Pune Metro routes. Follow station signs and staff directions.',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
