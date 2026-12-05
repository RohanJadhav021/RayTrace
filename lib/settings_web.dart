import 'package:web/web.dart' as web;

const _prefix = 'raytrace:';
const _keys = ['savedJourney', 'locale'];

Future<Map<String, String>> loadSettings() async {
  try {
    final storage = web.window.localStorage;
    return {
      for (final key in _keys)
        if (storage.getItem(_prefix + key) case final String value) key: value,
    };
  } catch (_) {
    return {};
  }
}

Future<void> writeSetting(String key, String? value) async {
  try {
    final storage = web.window.localStorage;
    if (value == null) {
      storage.removeItem(_prefix + key);
    } else {
      storage.setItem(_prefix + key, value);
    }
  } catch (_) {
    // Private browsing or storage quotas can disable persistence.
  }
}
