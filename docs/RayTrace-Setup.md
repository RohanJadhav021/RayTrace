# Run the December 5 RayTrace companion

Open **RayTrace-Web/index.html** and select **Explore the demo**. The single HTML file includes the station graph, interface and digit recognition weights. It works without installing dependencies. For the live voice and sensor session, run **Start-RayTrace.cmd** from the project root and open **http://127.0.0.1:8765** in Chrome or Edge. Select **Open companion** and grant the device permissions. Browser speech recognition availability depends on the browser and its speech service.

## Demo sequence

1. Type or say “From Vanaz to Swargate.” Preview the 11-stop route with its interchange at District Court.
2. Start the journey and ask “How many stops left?” Use **Simulate next stop** to advance the stored journey. Each press is a manual demonstration event.
3. Enter **11** under **Watch for bus number**. Select **Test a display** three times to read 11, 42 and a blank image. A live camera uses the same weights. Automatic matching requires two consecutive readings.
4. With location permission, the foreground session checks for weak or jumping GPS fixes. Destination alerts require two sufficiently accurate fixes near Vanaz, Ramwadi or Swargate. The app does not infer arrival from simulated progress on its own.

## Gemini and Android

The server reads GEMINI_API_KEY and optional GEMINI_MODEL from its environment. The Windows launcher also supports the supplied local key document. Keep that document private. Questions and explicitly requested image checks use the Node service. Offline number recognition, route planning and journey memory run on the device. Sound spikes and changes near the centre of the image are simple signal measurements. They cannot identify a hazard or certify boarding.

Build Android from RayTrace-Source with a configured Flutter and Android SDK:

    flutter pub get
    flutter build apk --release
    adb install -r build/app/outputs/flutter-apk/app-release.apk
    adb reverse tcp:8765 tcp:8765

The last command connects the Android Gemini bridge to the running desktop server over USB. The Android launcher opens the bundled companion and exposes native speech and external app handoffs. The older Flutter journey screen is accessible via Android station reminders. The updated APK and real-device sensors still require a device build and test. No raw audio or camera frames are saved by the companion.

To regenerate the standalone HTML after editing the shared companion assets, run **node tools/build-web.mjs** from RayTrace-Source. The material below describes the earlier Flutter prototype.

---

# RayTrace

RayTrace helps a rider plan and follow a Pune Metro trip through voice or typed commands. A route uses the bundled static baseline and manual stop confirmation. The app provides station and line context for independent verification with signs and staff.

## Try the demo

1. Enter **From Vanaz to Swargate**. The route previews an Aqua-to-Purple transfer at District Court. Try **From Maan to Ramwadi** for a Pink-to-Aqua transfer.
2. Start the journey. Check the direction and next planned stop, then choose **I reached the next stop**. Reload or reopen the app to resume.
3. On Android, choose **Speak**. Tap it again to cancel listening, or use **Interrupt and speak** while audio plays. **Next stop?** reads the plan. **Next** advances it.
4. With the local Gemini service running, ask a travel question or choose **Describe a sign**. The app asks permission before opening the camera. Capture sign text close up for the best chance of a legible preview.
5. In Android **Options**, save a trusted phone number. Say **call my trusted contact**, review the prompt, and confirm. The app opens the dialer, where you decide whether to place the call.

## Data flow

Typed text or Android speech recognition → local intent routing → offline metro planner or a supported Android action. Open-ended questions go to the optional local service. The service sends the question, speech language and available static route context to Gemini. Sign capture sends one JPEG after an explicit prompt. Its description comes back as text. Gemini cannot advance a trip, place a call, open an app or trigger an emergency action.

Android uses native speech recognition and text-to-speech. TalkBack can access the controls and state announcements. Android stores the route, speech language and trusted number in private app preferences. The browser saves route and language in local storage when available. No contact number or GPS coordinate is sent to Gemini. The speech provider and Android geocoder may use their respective network services.

The offline dataset is the supplied December 2026 baseline. The planner reads station order and stops marked exactly Operational for Purple, Aqua and Pink. The initial official Pink Line service list provides the conservative 17-station coverage. Later openings marked with qualification in the supplied file require additional verification. The route engine uses District Court as the interchange. It does not calculate walking paths, service frequency, or live disruptions.

- [Maha Metro route map](https://www.punemetrorail.org/route-map)
- [Maha Metro operations profile](https://www.punemetrorail.org/project-profile?lang=en-US)
- [PMRDA November 2026 launch bulletin and Pink Line map](https://www.pmrda.gov.in/wp-content/uploads/2026/11/Voice-of-PMRDA-E-Newsletter-November-2026-Issue-Eight.pdf#page=3)
- [Reclaim City GTFS documentation](https://api.reclaim.city/docs/)

## Run and build

Use a recent stable Flutter SDK, the Android SDK and a Java runtime supported by the Android Gradle plugin. Android's first build may download Flutter engine binaries, the Gradle distribution and Maven dependencies. Node.js 20 or later runs the optional service. A connected Android device with USB debugging is needed if using the local service from a phone.

PowerShell, from the extracted source directory:

```powershell
flutter pub get
flutter analyze
flutter test
node --test server/index.test.mjs
flutter build web --no-web-resources-cdn
python -m http.server 8080 --bind 127.0.0.1 --directory build/web
```

Open http://127.0.0.1:8080 locally. To try the supplied web artifact, extract it and run the same Python command with the extracted folder as the directory. The web app supports typed commands, offline routes and journey progress. Android provides voice, camera, reminders, notifications and device handoffs.

For optional Gemini, set a server-side **GEMINI_API_KEY** using your local environment or secret manager, then run the following in one terminal. The service binds only to loopback. Use **GEMINI_MODEL** to override the default **gemini-flash-latest** if your account requires a different model. Keep secrets outside source and build flags.

```powershell
node server/index.mjs
```

In a second terminal:

```powershell
adb reverse tcp:8765 tcp:8765
flutter build apk --debug --dart-define=RAYTRACE_API=http://127.0.0.1:8765
adb install -r build/app/outputs/flutter-apk/app-debug.apk
```

Expected Android output after a successful build is **build/app/outputs/flutter-apk/app-debug.apk**. Android can also be built without the server URL for offline routing. The included build configuration uses development signing. No publishing or deployment is part of this prototype.

## Prototype limits

- Voice recognition and installed voices vary by Android device and its speech provider. English UI includes Marathi and Hindi speech selection with localized core journey guidance and selected commands and aliases.
- Location reminders are optional, approximate and foreground-only. They depend on Android geocoding, precise location permission and GPS. Underground fixes can fail. A reminder never advances the route.
- Notifications and haptics depend on Android settings and permissions. Camera capture uses the system camera with a preview-sized image. Station names and numbers may be unreadable.
- Map handoff opens a location search. Ticket handoff opens the Pune Metro website. Both depend on installed handlers, and payment stays with the provider.
- Trusted-contact flow requires confirmation. Ambient audio, continuous camera monitoring, automatic SOS and safety-critical guidance are outside the prototype.
- The optional community PMPML status and updates endpoints could not be verified from the session. The demo supplies no bus arrivals or real-time train data.

## Verification on December 5, 2026

- **Flutter 3.47.2** and **Dart 3.13.2**. Flutter analysis reported zero issues. All five Flutter tests passed, including route direction, transfers, closed stops, intent classification, aliases, and restoring the journey screen.
- **Browser smoke test**. Entered Vanaz to Swargate, saw the District Court transfer, started the trip, confirmed Anand Nagar and reloaded. The app restored stop 2 and Ideal Colony as the next planned stop.
- **Local service test**. Passed an HTTP integration test with a simulated Gemini response. The configured key listed models without disclosure. A generation endpoint returned HTTP 404 and the listed Flash alias timed out on retry. Live text and camera responses remain unverified.
- **Android build**. Flutter could not fetch the missing Android engine archives from Google's storage, so packaging stopped before Gradle. No APK was produced, and ADB found no connected Android device. The Android Kotlin code compiled against Android SDK 36 with a test double for the Flutter bridge. Full packaging and device behavior remain unverified.
- **Files**. RayTrace-Source.zip contains Flutter, native Android and local service source, tests, and the bundled dataset. RayTrace-Web.zip contains the compiled static demo built without the web resources CDN. This session's write access excluded the requested Music folder, so the source was staged locally and the original project files were preserved.

