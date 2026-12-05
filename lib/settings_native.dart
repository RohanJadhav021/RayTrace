import 'package:flutter/services.dart';

const _device = MethodChannel('raytrace/device');

Future<Map<String, String>> loadSettings() async {
  try {
    return await _device.invokeMapMethod<String, String>('loadSettings') ?? {};
  } on MissingPluginException {
    return {};
  }
}

Future<void> writeSetting(String key, String? value) =>
    _device.invokeMethod<void>('writeSetting', {'key': key, 'value': value});
