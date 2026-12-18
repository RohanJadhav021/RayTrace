let camRequest = 0, audioRequest = 0, previousGrid = null, motionCount = 0, crowdCount = 0, gpsHits = 0;

const stationCoords = {
  'Vanaz': [18.50710, 73.80527],
  'Anand Nagar': [18.5094, 73.8165],
  'Ideal Colony': [18.5108, 73.8240],
  'Nal Stop': [18.5096, 73.8336],
  'Garware College': [18.5122, 73.8414],
  'Deccan Gymkhana': [18.5161, 73.8439],
  'Chhatrapati Sambhaji Udyan': [18.5205, 73.8464],
  'PMC': [18.5240, 73.8520],
  'District Court': [18.5256, 73.8529],
  'Mangalwar Peth': [18.5273, 73.8639],
  'Pune Railway Station': [18.5289, 73.8744],
  'Ruby Hall Clinic': [18.5326, 73.8794],
  'Bund Garden': [18.5378, 73.8842],
  'Yerawada': [18.5453, 73.8902],
  'Kalyani Nagar': [18.5504, 73.9022],
  'Ramwadi': [18.55714, 73.90968],
  'PCMC': [18.6285, 73.8037],
  'Sant Tukaram Nagar': [18.6177, 73.8130],
  'Bhosari': [18.6061, 73.8202],
  'Kasarwadi': [18.5979, 73.8245],
  'Phugewadi': [18.5877, 73.8279],
  'Dapodi': [18.5790, 73.8323],
  'Bopodi': [18.5678, 73.8371],
  'Khadki': [18.5608, 73.8427],
  'Shivaji Nagar': [18.5325, 73.8498],
  'Kasba Peth': [18.5202, 73.8568],
  'Mahatma Phule Mandai': [18.5130, 73.8566],
  'Swargate': [18.49959, 73.85781],
  'Maan': [18.5936, 73.7115],
  'Hinjawadi Phase I': [18.5913, 73.7389],
  'Wakad Chowk': [18.5987, 73.7604],
  'Balewadi High Street': [18.5764, 73.7785],
  'Aundh': [18.5580, 73.8075],
  'Savitribai Phule Pune University': [18.5459, 73.8286],
};

function distanceMeters(a, b) {
  const rad = Math.PI / 180;
  return 6371000 * Math.hypot((a[0] - b[0]) * rad, (a[1] - b[1]) * rad * Math.cos(a[0] * rad));
}

function nearestStation(lat, lon) {
  let bestName = null, bestDist = Infinity;
  for (const [name, coords] of Object.entries(stationCoords)) {
    const d = distanceMeters([lat, lon], coords);
    if (d < bestDist) { bestDist = d; bestName = name; }
  }
  return bestName ? { name: bestName, distance: Math.round(bestDist) } : null;
}

function setCrowdBadge(text, alert = false) {
  const badge = $('crowdBadge');
  if (!badge) return;
  badge.textContent = text;
  badge.classList.toggle('alert', alert);
}

function capture() {
  const src = $('video');
  if (!camStream || !src.videoWidth) return null;
  pixels.drawImage(src, 0, 0, frame.width, frame.height);
  return pixels.getImageData(0, 0, frame.width, frame.height);
}

function detectMotionAnomaly(image) {
  const grid = [];
  for (let y = 10; y < 180; y += 10) {
    for (let x = 10; x < 320; x += 10) {
      const i = (y * 320 + x) * 4;
      grid.push((image.data[i] + image.data[i + 1] + image.data[i + 2]) / 3);
    }
  }
  let detected = false;
  if (previousGrid) {
    let centre = 0, edges = 0, c = 0, e = 0;
    grid.forEach((v, i) => {
      const col = i % 31, delta = Math.abs(v - previousGrid[i]);
      if (col > 9 && col < 21) { centre += delta; c++; }
      else { edges += delta; e++; }
    });
    motionCount = centre / c > 24 && centre / c > (edges / e) * 1.45 ? motionCount + 1 : 0;
    if (motionCount >= 2) {
      detected = true;
      setCrowdBadge('Movement ahead', true);
      alertCue('Camera anomaly', 'Movement detected directly ahead. Slow down and check with your cane.', 25000);
    }
  }
  previousGrid = grid;
  return detected;
}

async function inspect() {
  const image = capture();
  if (!image) return;
  const moved = detectMotionAnomaly(image);
  if (typeof SceneAnalyzer !== 'undefined') {
    const analysis = await SceneAnalyzer.inspect(frame, image.data, 320, 180);
    if (analysis.crowd) {
      crowdCount++;
      if (crowdCount >= 2) {
        const label = analysis.denseCrowd ? 'Crowded area' : 'People nearby';
        setCrowdBadge(label + ' (' + analysis.peopleEstimate + ')', true);
        const msg = analysis.denseCrowd
          ? 'Crowded area ahead with multiple people detected. Move slowly.'
          : 'Multiple people detected nearby in your path.';
        alertCue('Crowd alert', msg, 28000);
      }
    } else {
      crowdCount = 0;
      if (!moved) setCrowdBadge('Clear view', false);
    }
  }
}

function stopCamera() {
  camRequest++;
  camStream?.getTracks().forEach(t => t.stop());
  camStream = null;
  clearInterval(frameTimer);
  $('video').srcObject = null;
  $('video').hidden = true;
  $('camera').textContent = 'Enable camera';
  setCrowdBadge('Paused', false);
  previousGrid = null;
  motionCount = 0;
  crowdCount = 0;
}

async function camera() {
  if (camStream) {
    stopCamera();
    $('cameraNote').textContent = 'Camera is paused.';
    return;
  }
  const ticket = ++camRequest;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } },
      audio: false,
    });
    if (!active || ticket !== camRequest) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    camStream = stream;
    $('video').srcObject = stream;
    $('video').hidden = false;
    await $('video').play();
    if (!active || ticket !== camRequest) return;
    $('camera').textContent = 'Pause camera';
    $('cameraNote').textContent = 'Monitoring surroundings for crowds and movement ahead.';
    setCrowdBadge('Monitoring', false);
    frameTimer = setInterval(() => { if (active && !document.hidden) inspect(); }, 850);
  } catch {
    if (ticket !== camRequest) return;
    stopCamera();
    $('cameraNote').textContent = 'Camera access not active. Tap Enable camera when ready.';
    setCrowdBadge('Off', false);
  }
}

function stopAudio() {
  audioRequest++;
  clearInterval(levelTimer);
  micStream?.getTracks().forEach(t => t.stop());
  micStream = null;
  if (ctx) ctx.close().catch(() => {});
  ctx = null;
}

async function audio() {
  const ticket = ++audioRequest;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, autoGainControl: false },
      video: false,
    });
    if (!active || ticket !== audioRequest) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    micStream = stream;
    ctx = new AudioContext();
    const a = ctx.createAnalyser();
    a.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(a);
    await ctx.resume();
    if (!active || ticket !== audioRequest) return;
    const buf = new Float32Array(a.fftSize);
    let average = 0.015, frames = 0, peak = 0;
    $('sound').textContent = 'Ambient microphone active · listening for sudden loud sounds.';
    levelTimer = setInterval(() => {
      if (!active || document.hidden || talking) return;
      a.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length);
      peak = rms > Math.max(0.12, average * 3) ? peak + 1 : 0;
      if (++frames > 8 && peak >= 2) {
        setCrowdBadge('Loud sound', true);
        alertCue('Sound alert', 'Sudden loud sound nearby. Stay alert.', 28000);
      }
      average = 0.96 * average + 0.04 * rms;
    }, 125);
  } catch {
    if (ticket !== audioRequest) return;
    stopAudio();
    $('sound').textContent = 'Ambient sound monitor is paused until microphone permission is granted.';
  }
}

function offGps() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  gpsHits = 0;
  window.currentLocationContext = '';
  window.nearestStationName = null;
  $('gps').querySelector('span').textContent = 'Location';
}

function enableGps() {
  if (watch !== null) {
    offGps();
    $('gpsNote').textContent = 'Location cues paused.';
    return;
  }
  if (!navigator.geolocation) {
    $('gpsNote').textContent = 'Location unavailable in this browser.';
    return;
  }
  $('gps').querySelector('span').textContent = 'Pause GPS';
  $('gpsNote').textContent = 'Locating you on the Pune Metro map...';
  let prior, prevDest, lastMapUpdate = 0;

  watch = navigator.geolocation.watchPosition(pos => {
    if (!active) return;
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    const near = nearestStation(lat, lon);
    window.nearestStationName = near?.name || null;

    if (Date.now() - lastMapUpdate > 15000) {
      lastMapUpdate = Date.now();
      $('liveMapBox').hidden = false;
      $('liveMap').src = 'https://maps.google.com/maps?q=' + lat.toFixed(6) + ',' + lon.toFixed(6) + '&z=16&output=embed';
    }
    $('gpsAccuracy').textContent = '±' + Math.round(accuracy) + ' m';

    if (accuracy > 100) {
      gpsHits = 0;
      $('gpsNote').textContent = 'GPS signal is weak indoors (±' + Math.round(accuracy) + ' m). Rely on station announcements.';
      alertCue('Location quality', 'GPS signal is weak here. Listen for platform announcements.', 90000);
      return;
    }

    const here = [lat, lon];
    if (prior && pos.timestamp > prior.time && distanceMeters(here, prior.here) > Math.max(350, (pos.timestamp - prior.time) * 0.055)) {
      alertCue('Location anomaly', 'Your location signal jumped unexpectedly. Confirm the station name around you.', 60000);
      gpsHits = 0;
      prior = null;
      return;
    }
    prior = { here, time: pos.timestamp };

    const nearNote = near
      ? 'You are about ' + near.distance + ' m from ' + near.name + ' Metro station.'
      : 'Live position active (±' + Math.round(accuracy) + ' m).';
    window.currentLocationContext = nearNote;
    $('gpsNote').textContent = nearNote;

    if (near && near.distance <= 320 && !trip) {
      alertCue('Station cue', 'You are near ' + near.name + ' Metro station. Tell me your destination whenever you are ready.', 90000);
    }

    const dest = trip?.stops.at(-1);
    if (dest !== prevDest) { gpsHits = 0; prevDest = dest; }
    const destCoord = stationCoords[dest];
    if (destCoord && trip?.phase === 'active') {
      gpsHits = distanceMeters(here, destCoord) + accuracy <= 280 ? gpsHits + 1 : 0;
      if (gpsHits >= 2) {
        alertCue('Station approach', 'Location shows you are approaching ' + dest + '. Prepare to exit and confirm with station announcements.', 150000);
      }
    }
  }, () => {
    offGps();
    $('gpsNote').textContent = 'Allow location access to show your live map and nearby station cues.';
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}

function closeSession() {
  active = false;
  session++;
  queryId++;
  speechId++;
  voice = false;
  talking = false;
  pendingDest = null;
  haltRecognition();
  window.speechSynthesis?.cancel();
  native?.stopSpeaking();
  stopCamera();
  stopAudio();
  offGps();
  $('liveMapBox').hidden = true;
  $('app').hidden = true;
  $('home').hidden = false;
  $('enter').focus();
  $('phoneScreen').scrollTo(0, 0);
}

async function launch() {
  if (active) return;
  active = true;
  session++;
  voice = true;
  trip = null;
  pendingDest = null;
  deadlines.clear();
  $('home').hidden = true;
  $('app').hidden = false;
  $('journeyTitle').textContent = 'Where to?';
  $('journeyBadge').textContent = 'Listening';
  $('itinerary').innerHTML = '<p class="muted-note">Tell me where you are starting from and where you want to go.</p>';
  $('travel').hidden = true;
  $('liveMapBox').hidden = true;
  $('cameraNote').textContent = 'Starting camera check...';
  $('sound').textContent = '';
  $('heard').textContent = '';
  $('voiceInfo').textContent = '';
  $('gpsNote').textContent = 'Requesting location cues for live map guidance.';
  $('events').replaceChildren();
  $('state').tabIndex = -1;
  $('state').focus();
  $('phoneScreen').scrollTo(0, 0);

  await ready;
  if (!active || !net) return;
  $('mic').textContent = 'Pause voice';
  state('Ready', false);
  say('Hi, I am RayTrace, your Pune transit companion. Where are you starting from and where would you like to go?', 'RayTrace');
  camera();
  audio();
  enableGps();
}

$('enter').onclick = () => launch();
$('exit').onclick = closeSession;
$('mic').onclick = () => toggleVoice(talking || !voice);
$('repeat').onclick = () => say($('reply').textContent);
$('plan').onclick = preview;
$('travel').onclick = progress;
$('cmd').onsubmit = e => {
  e.preventDefault();
  const text = $('words').value;
  $('words').value = '';
  command(text);
};
$('camera').onclick = camera;
$('describe').onclick = describeCurrentFrame;
for (const kind of ['ticket', 'bus', 'maps']) $(kind).onclick = () => handoff(kind);
$('gps').onclick = enableGps;
$('lang').onchange = () => {
  storage.set('lang', $('lang').value);
  if (voice) toggleVoice(true);
};
window.addEventListener('pagehide', () => { if (active) closeSession(); });
if (native) {
  $('native').hidden = false;
  $('native').onclick = () => native.openTool('legacy', '');
  launch();
}
