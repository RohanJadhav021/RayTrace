'use strict';
const $ = id => document.getElementById(id);
const native = window.RayDevice;
const recType = window.SpeechRecognition || window.webkitSpeechRecognition;

let net, trip = null, active = false, voice = false, rec = null, talking = false;
let session = 0, speechId = 0, queryId = 0, pendingDest = null;
let micStream, camStream, ctx, toneCtx, levelTimer, frameTimer, watch = null;

const deadlines = new Map();
const frame = document.createElement('canvas');
frame.width = 320;
frame.height = 180;
const pixels = frame.getContext('2d', { willReadFrequently: true });

const storage = {
  get(k) { try { return localStorage.getItem('rt.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('rt.' + k, v); } catch {} },
};

const loadJson = name => fetch(name).then(r => { if (!r.ok) throw Error(name); return r.json(); });
const ready = Promise.all([loadJson('metro.json')]).then(([data]) => {
  net = Transit.network(data);
  for (const id of ['from', 'to']) {
    net.names.forEach(name => $(id).add(new Option(name, name)));
  }
  $('from').value = 'Vanaz';
  $('to').value = 'Swargate';
  $('lang').value = storage.get('lang') || 'en-IN';
}).catch(() => {
  $('reply').textContent = 'Loading Pune Metro stations...';
});

function updateClock() {
  const el = $('sbTime');
  if (el) el.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
updateClock();
setInterval(updateClock, 30000);

function playListenTone() {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    toneCtx = toneCtx || new AudioCtor();
    if (toneCtx.state === 'suspended') toneCtx.resume().catch(() => {});
    const now = toneCtx.currentTime;
    [520, 700].forEach((freq, idx) => {
      const osc = toneCtx.createOscillator();
      const gain = toneCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.075);
      osc.connect(gain);
      gain.connect(toneCtx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.08);
    });
  } catch { /* Audio cue optional */ }
}

function log(source, text) {
  const item = document.createElement('li');
  item.textContent = new Date().toLocaleTimeString() + ' · ' + source + ' · ' + text;
  $('events').prepend(item);
  while ($('events').children.length > 15) $('events').lastChild.remove();
}

function state(text, listeningNow = false) {
  $('state').textContent = text;
  $('listenDot')?.classList.toggle('listening', listeningNow);
}

function listen() {
  if (!active || !voice || talking || rec) return;
  if (native) {
    state('Listening — speak now', true);
    playListenTone();
    native.listen($('lang').value);
    return;
  }
  if (!recType) {
    voice = false;
    state('Ready', false);
    $('mic').textContent = 'Enable voice';
    $('voiceInfo').textContent = 'Type your destination below or use Chrome/Android for live voice.';
    return;
  }
  const r = new recType();
  rec = r;
  r.lang = $('lang').value;
  r.continuous = false;
  r.interimResults = false;
  r.onstart = () => {
    if (rec === r) {
      state('Listening — speak now', true);
      playListenTone();
    }
  };
  r.onresult = e => {
    if (rec === r) command(e.results[0][0].transcript);
  };
  r.onerror = e => {
    if (rec !== r) return;
    if (!['aborted', 'no-speech'].includes(e.error)) {
      voice = false;
      $('mic').textContent = 'Retry voice';
      $('voiceInfo').textContent = 'Microphone speech paused. Tap Retry voice or type below.';
      state('Ready', false);
    }
  };
  r.onend = () => {
    if (rec === r) {
      rec = null;
      setTimeout(listen, 350);
    }
  };
  try {
    r.start();
  } catch {
    rec = null;
    voice = false;
    state('Ready', false);
    $('mic').textContent = 'Enable voice';
    $('voiceInfo').textContent = 'Tap Enable voice to speak, or type below.';
  }
}

function haltRecognition() {
  if (rec) {
    const r = rec;
    rec = null;
    r.abort();
  }
  if (native) native.stopListening();
}

window.rayRecognized = text => {
  if (active && voice && !talking) {
    if (text) command(text);
    else setTimeout(listen, 600);
  }
};
window.rayVoiceError = text => {
  voice = false;
  state('Ready', false);
  $('mic').textContent = 'Retry voice';
  $('voiceInfo').textContent = text;
};
window.raySpeechDone = id => {
  if (+id !== speechId) return;
  talking = false;
  state('Ready', false);
  listen();
};

function say(text, source = 'Companion') {
  $('reply').textContent = text;
  log(source, text);
  const id = ++speechId;
  haltRecognition();
  window.speechSynthesis?.cancel();
  if (!active) return;
  if (!native && !window.speechSynthesis) {
    talking = false;
    state('Ready', false);
    listen();
    return;
  }
  talking = true;
  state('Speaking', false);
  const lang = /[\u0900-\u097f]/.test(text) ? $('lang').value : 'en-IN';
  if (native) {
    native.speak(text, lang, String(id));
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.onend = u.onerror = () => raySpeechDone(id);
  speechSynthesis.speak(u);
}

function alertCue(key, text, delay = 18000) {
  if (!active || Date.now() < (deadlines.get(key) || 0)) return;
  deadlines.set(key, Date.now() + delay);
  navigator.vibrate?.([100, 80, 140]);
  say(text, key);
}

function local(en, mr, hi) {
  return ({ 'mr-IN': mr, 'hi-IN': hi })[$('lang').value] || en;
}

function buildStepGuidance(t) {
  const { stops, edges, index: i, phase } = t;
  const transfer = edges.find((e, n) => n && edges[n - 1].line !== e.line);
  if (phase === 'preview') {
    return {
      title: stops[0] + ' → ' + stops.at(-1),
      badge: edges.length + ' stops',
      heading: 'Route ready · ' + edges[0].line,
      detail: 'Board toward ' + edges[0].toward + '. ' + (transfer ? 'Transfer at ' + transfer.from + ' to ' + transfer.line + '.' : 'Direct ride with no line change.') + ' Say "start journey" to begin.',
    };
  }
  if (phase === 'arrived') {
    return {
      title: 'Arrived · ' + stops.at(-1),
      badge: 'Completed',
      heading: 'Destination reached',
      detail: 'You are at ' + stops.at(-1) + '. Follow tactile guidance toward the station exit or ask RayTrace for Maps directions.',
    };
  }
  const currentEdge = edges[i];
  const prevEdge = i > 0 ? edges[i - 1] : null;
  const switching = prevEdge && currentEdge && prevEdge.line !== currentEdge.line;
  const nextStop = stops[i + 1];
  const stopsLeft = edges.length - i;
  return {
    title: stops[i] + ' → ' + stops.at(-1),
    badge: 'Stop ' + (i + 1) + ' of ' + stops.length,
    heading: switching ? 'Interchange at ' + stops[i] : 'On ' + (currentEdge?.line || 'Metro'),
    detail: (switching ? 'Switch to ' + currentEdge.line + ' toward ' + currentEdge.toward + '. ' : '') +
      'Next stop: ' + nextStop + ' (' + stopsLeft + (stopsLeft === 1 ? ' stop left).' : ' stops left).'),
  };
}

function render() {
  if (!trip) return;
  const info = buildStepGuidance(trip);
  $('journeyTitle').textContent = info.title;
  $('journeyBadge').textContent = info.badge;
  $('itinerary').replaceChildren();
  const card = document.createElement('div');
  card.className = 'step-card';
  const strong = document.createElement('strong');
  strong.textContent = info.heading;
  const p = document.createElement('span');
  p.textContent = info.detail;
  card.append(strong, p);
  $('itinerary').append(card);

  $('travel').hidden = trip.phase === 'arrived';
  $('travel').textContent = trip.phase === 'preview' ? 'Start guided journey' : 'Confirm reached next stop';
  storage.set('trip', JSON.stringify({ a: trip.stops[0], b: trip.stops.at(-1), i: trip.index, phase: trip.phase }));
}

function preview() {
  if (!net) return;
  if ($('from').value === $('to').value) return say('Please choose two different stations.');
  trip = net.route($('from').value, $('to').value);
  if (!trip) return say('No connected route was found between those stations.');
  pendingDest = null;
  deadlines.delete('Station approach');
  render();
  const transfer = trip.edges.find((e, n) => n && trip.edges[n - 1].line !== e.line);
  say(local(
    'Route mapped from ' + trip.stops[0] + ' to ' + trip.stops.at(-1) + ', ' + trip.edges.length + ' stops on ' + trip.edges[0].line + ' toward ' + trip.edges[0].toward + '. ' + (transfer ? 'Change at ' + transfer.from + '. ' : '') + 'Say start journey when ready.',
    trip.stops[0] + ' ते ' + trip.stops.at(-1) + '. ' + trip.edges.length + ' थांबे. ' + (transfer ? transfer.from + ' येथे मार्ग बदला. ' : '') + 'प्रवासासाठी सुरू करा म्हणा.',
    trip.stops[0] + ' से ' + trip.stops.at(-1) + '. ' + trip.edges.length + ' स्टेशन। ' + (transfer ? transfer.from + ' पर लाइन बदलें। ' : '') + 'यात्रा के लिए शुरू करो कहें।'
  ), 'Route planner');
}

function progress() {
  if (!trip || trip.phase === 'arrived') return say('Tell me your origin and destination first.');
  const starting = trip.phase === 'preview';
  if (starting) trip.phase = 'active';
  else trip.index++;
  const i = trip.index;
  if (i >= trip.edges.length) trip.phase = 'arrived';
  render();
  navigator.vibrate?.(140);
  if (trip.phase === 'arrived') {
    say('You have arrived at ' + trip.stops[i] + '. Follow tactile paving to the station exit or ask for Maps.', 'Journey');
    return;
  }
  const transferNow = i > 0 && trip.edges[i].line !== trip.edges[i - 1].line;
  const msg = (starting ? 'Journey started from ' + trip.stops[0] + '. Head to ' + trip.edges[0].line + ' toward ' + trip.edges[0].toward + '. ' : 'At ' + trip.stops[i] + '. ') +
    (transferNow ? 'Interchange now to ' + trip.edges[i].line + ' toward ' + trip.edges[i].toward + '. ' : '') +
    'Next stop is ' + trip.stops[i + 1] + '.';
  say(msg, 'Journey');
}

function handoff(kind) {
  const dest = (trip?.stops.at(-1) || $('to').value || 'District Court') + ' Pune Metro station';
  const pkg = kind === 'bus' ? 'in.chartr.pmpml' : 'org.mahametro.punemobileapp';
  const url = kind === 'maps'
    ? 'https://www.google.com/maps/dir/?api=1&travelmode=transit&destination=' + encodeURIComponent(dest)
    : 'https://play.google.com/store/apps/details?id=' + pkg;
  if (native) native.openTool(kind, dest);
  else {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.click();
  }
  say('Opening ' + ({ maps: 'Maps', bus: 'Apli PMPML', ticket: 'Pune Metro' }[kind]) + '.', 'Handoff');
}

function focusCard(id) {
  $(id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function executeAction(action) {
  if (!action || !action.type || action.type === 'none') return;
  switch (action.type) {
    case 'plan_route': {
      const pair = net?.endpoints([action.from, action.to].filter(Boolean).join(' to ')) || [];
      if (pair.length === 2) {
        $('from').value = pair[0];
        $('to').value = pair[1];
        trip = net.route(pair[0], pair[1]);
        if (trip) { render(); focusCard('journeyCard'); }
      }
      break;
    }
    case 'start_journey':
      if (trip?.phase === 'preview') { progress(); focusCard('journeyCard'); }
      break;
    case 'next_stop':
      if (trip) { progress(); focusCard('journeyCard'); }
      break;
    case 'open_surroundings':
      focusCard('surroundingsCard');
      if (!camStream) camera();
      break;
    case 'toggle_camera':
      if (action.camera === false && camStream) camera();
      else if (action.camera !== false && !camStream) camera();
      focusCard('surroundingsCard');
      break;
    case 'enable_location':
      if (watch === null) enableGps();
      focusCard('journeyCard');
      break;
    case 'open_maps':
      handoff('maps');
      break;
    case 'open_tickets':
      handoff('ticket');
      break;
    case 'open_bus':
      handoff('bus');
      break;
    case 'end_session':
      closeSession();
      break;
  }
}

async function ai(payload) {
  const seq = ++queryId, scope = session;
  state('Thinking', false);
  const body = JSON.stringify({
    ...payload,
    locale: $('lang').value,
    route: trip ? trip.stops.join(' → ') + '. Current stop ' + trip.stops[trip.index] : '',
    location: window.currentLocationContext || '',
  });
  try {
    if (native) { native.assist(String(seq), body); return; }
    const r = await fetch('/assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(18000),
    });
    const data = r.ok ? await r.json() : null;
    if (!active || session !== scope || seq !== queryId) return;
    if (data?.action) executeAction(data.action);
    const spoken = data?.text || 'Processing is happening and I will let you know soon. Moving to your journey view.';
    say(spoken, 'RayTrace AI');
  } catch {
    if (active && session === scope && seq === queryId) {
      focusCard('journeyCard');
      say('Processing is happening and I will let you know soon. Moving to your journey view.', 'RayTrace AI');
    }
  }
}

window.rayAnswer = (id, text, error) => {
  if (active && Number(id) === queryId) {
    say(error ? 'Processing is happening and I will let you know soon.' : text, 'RayTrace AI');
  }
};
window.rayToolError = text => say(text, 'Handoff');

function command(raw) {
  const t = raw.toLowerCase().trim();
  if (!t) return;
  queryId++;
  $('heard').textContent = 'You: ' + raw;
  log('Input', raw);

  if (/safe to|can i (board|cross)|path clear/.test(t)) {
    return say('Use your cane and listen for staff or announcements before boarding or crossing.');
  }
  if (/^(stop|quiet|pause voice)$/.test(t)) return toggleVoice(false);
  if (/repeat|पुन्हा|दोहराओ/.test(t)) return say($('reply').textContent);
  if (/ticket|तिकीट|टिकट|pmpml/.test(t)) return handoff(/bus|pmpml|बस/.test(t) ? 'bus' : 'ticket');
  if (/open maps|directions|नकाशा/.test(t)) return handoff('maps');
  if (/where am i|location|gps|nearby station/.test(t)) {
    if (watch === null) enableGps();
    focusCard('journeyCard');
    return say(window.currentLocationContext ? window.currentLocationContext : 'Checking your current location and nearest Metro station now.');
  }
  if (/camera|surroundings|around me|crowd|what do you see/.test(t)) {
    focusCard('surroundingsCard');
    if (!camStream) { camera(); return say('Turning on the camera to monitor surroundings.'); }
    return describeCurrentFrame();
  }
  if (/pause camera|stop camera/.test(t)) {
    if (camStream) camera();
    return say('Camera paused.');
  }
  if (/^(yes|start|start journey|begin|हो|सुरू करा|शुरू करो)$/.test(t) && trip?.phase === 'preview') return progress();
  if (/^(next|next stop|reached|i reached|arrived)$/.test(t) && trip?.phase === 'active') return progress();
  if (/remaining|stops left|किती|कितने/.test(t)) {
    return say(trip
      ? local(
          (trip.edges.length - trip.index) + ' stops remain to ' + trip.stops.at(-1) + '.',
          trip.stops.at(-1) + ' पर्यंत ' + (trip.edges.length - trip.index) + ' थांबे बाकी आहेत.',
          trip.stops.at(-1) + ' तक ' + (trip.edges.length - trip.index) + ' स्टेशन बाकी हैं।'
        )
      : 'Tell me where you want to go first.', 'Journey memory');
  }
  if (/next stop|पुढच|अगला|change|interchange/.test(t) && trip) {
    const tr = trip.edges.find((e, n) => n > trip.index && trip.edges[n - 1].line !== e.line);
    return say(/change|interchange/.test(t)
      ? (tr ? 'Change at ' + tr.from + ' to ' + tr.line + '.' : 'No further line change.')
      : (trip.stops[trip.index + 1] ? 'Next planned stop is ' + trip.stops[trip.index + 1] + '.' : 'Journey complete.'), 'Journey memory');
  }

  const names = net?.endpoints(t) || [];
  if (names.length === 2) {
    $('from').value = names[0];
    $('to').value = names[1];
    focusCard('journeyCard');
    return preview();
  }
  if (names.length === 1) {
    if (pendingDest && pendingDest !== names[0]) {
      $('from').value = names[0];
      $('to').value = pendingDest;
      focusCard('journeyCard');
      return preview();
    }
    const near = window.nearestStationName;
    if (near && near !== names[0]) {
      $('from').value = near;
      $('to').value = names[0];
      focusCard('journeyCard');
      return preview();
    }
    pendingDest = names[0];
    return say('Destination set to ' + names[0] + '. Which station are you starting from?');
  }
  ai({ question: raw });
}

function toggleVoice(on) {
  voice = on;
  haltRecognition();
  speechId++;
  window.speechSynthesis?.cancel();
  native?.stopSpeaking();
  talking = false;
  state('Ready', false);
  $('mic').textContent = on ? 'Pause voice' : 'Enable voice';
  if (on) listen();
}

function describeCurrentFrame() {
  if (!capture()) {
    focusCard('surroundingsCard');
    if (!camStream) camera();
    return say('Starting camera now. Hold steady and ask again in a moment.');
  }
  ai({ image: frame.toDataURL('image/jpeg', 0.78).split(',')[1] });
}
