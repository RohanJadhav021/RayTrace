'use strict';
const $=id=>document.getElementById(id);
const native=window.RayDevice, recType=window.SpeechRecognition||window.webkitSpeechRecognition;
let net, model, trip=null, active=false, voice=false, rec=null, talking=false, session=0, speechId=0, queryId=0;
let micStream,camStream,ctx,levelTimer,frameTimer,watch=null, demo=false, lastNumber='',matches=0;
const deadlines=new Map(), frame=document.createElement('canvas'); frame.width=320;frame.height=180;
const pixels=frame.getContext('2d',{willReadFrequently:true});
const gpsStations={Vanaz:[18.50710,73.80527],Ramwadi:[18.557144,73.909680],Swargate:[18.49959,73.85781]};
const storage={get(k){try{return localStorage.getItem('rt.'+k)}catch{return null}},set(k,v){try{localStorage.setItem('rt.'+k,v)}catch{}}};
const loadJson=name=>fetch(name).then(r=>{if(!r.ok)throw Error(name);return r.json()});
const ready=Promise.all([loadJson('metro.json'),loadJson('digits.json')]).then(([data,weights])=>{
  net=Transit.network(data);model=weights;
  for(const id of ['from','to'])net.names.forEach(name=>$(id).add(new Option(name,name)));
  $('from').value='Vanaz';$('to').value='Swargate';
  try{const s=JSON.parse(storage.get('trip'));if(s){const r=net.route(s.a,s.b);if(r&&['preview','active','arrived'].includes(s.phase)&&Number.isInteger(s.i)&&s.i>=0&&s.i<r.stops.length){trip={...r,index:s.i,phase:s.phase};$('from').value=s.a;$('to').value=s.b;render()}}}catch{}
  $('lang').value=storage.get('lang')||'en-IN';$('target').value=storage.get('target')||'';
}).catch(()=>{$('reply').textContent='Station data or digit model could not load. Reopen from localhost or HTTPS.'});
function log(source,text){const item=document.createElement('li');item.textContent=new Date().toLocaleTimeString()+' · '+source+' · '+text;$('events').prepend(item);while($('events').children.length>15)$('events').lastChild.remove()}
function state(text){$('state').textContent=text}
function listen(){
  if(!active||!voice||talking||rec)return;
  if(native){state('Listening');native.listen($('lang').value);return}
  if(!recType){voice=false;$('voiceInfo').textContent='Speech recognition is unavailable in this browser. Type below.';return}
  const r=new recType();rec=r;r.lang=$('lang').value;r.continuous=false;r.interimResults=false;
  r.onstart=()=>{if(rec===r)state('Listening')};
  r.onresult=e=>{if(rec===r)command(e.results[0][0].transcript)};
  r.onerror=e=>{if(rec!==r)return;if(!['aborted','no-speech'].includes(e.error)){voice=false;$('mic').textContent='Retry voice';$('voiceInfo').textContent='Voice input unavailable ('+e.error+'). Type a command or retry.';state('Ready')}};
  r.onend=()=>{if(rec===r){rec=null;setTimeout(listen,350)}};
  try{r.start()}catch{rec=null;voice=false;state('Ready');$('voiceInfo').textContent='Tap Enable voice or type a command.'}
}
function haltRecognition(){if(rec){const r=rec;rec=null;r.abort()}if(native)native.stopListening()}
window.rayRecognized=text=>{if(active&&voice&&!talking){if(text)command(text);else setTimeout(listen,600)}};
window.rayVoiceError=text=>{voice=false;state('Ready');$('mic').textContent='Retry voice';$('voiceInfo').textContent=text};
window.raySpeechDone=id=>{if(+id!==speechId)return;talking=false;state('Ready');listen()};
function say(text,source='Companion'){
  $('reply').textContent=text;log(source,text);const id=++speechId;haltRecognition();window.speechSynthesis?.cancel();
  if(!active)return;
  if(demo||(!native&&!window.speechSynthesis)){talking=false;state('Ready');listen();return}
  talking=true;state('Speaking');
  const lang=/[\u0900-\u097f]/.test(text)?$('lang').value:'en-IN';
  if(native){native.speak(text,lang,String(id));return}
  const u=new SpeechSynthesisUtterance(text);u.lang=lang;u.onend=u.onerror=()=>raySpeechDone(id);speechSynthesis.speak(u);
}
function alertCue(key,text,delay=16000){if(!active||Date.now()<(deadlines.get(key)||0))return;deadlines.set(key,Date.now()+delay);navigator.vibrate?.([100,80,160]);say(text,key)}
function render(){
  if(!trip)return;
  const {stops,edges,index:i,phase}=trip,transfer=edges.find((e,n)=>n&&edges[n-1].line!==e.line);
  $('itinerary').replaceChildren();
  for(const text of [stops[0]+' → '+stops.at(-1),edges.length+' stops · '+(transfer?'Change at '+transfer.from:edges[0].line),phase==='active'?'Current: '+stops[i]+' · Next: '+stops[i+1]:phase==='arrived'?'Journey complete':'Toward '+edges[0].toward]){
    const p=document.createElement('div');p.textContent=text;$('itinerary').append(p)}
  $('travel').hidden=phase==='arrived';$('travel').textContent=phase==='preview'?'Start journey':'Simulate next stop';
  storage.set('trip',JSON.stringify({a:stops[0],b:stops.at(-1),i,phase}));
}
function local(en,mr,hi){return ({'mr-IN':mr,'hi-IN':hi})[$('lang').value]||en}
function preview(){if(!net)return;if($('from').value===$('to').value)return say('Choose two different stations.');trip=net.route($('from').value,$('to').value);if(!trip)return say('No connected route found.');deadlines.delete('Station approach');render();const transfer=trip.edges.find((e,n)=>n&&trip.edges[n-1].line!==e.line);
  say(local(trip.stops[0]+' to '+trip.stops.at(-1)+', '+trip.edges.length+' stops. '+trip.edges[0].line+' toward '+trip.edges[0].toward+'. '+(transfer?'Change at '+transfer.from+'. ':'')+'Say start to begin.',
    trip.stops[0]+' ते '+trip.stops.at(-1)+'. '+trip.edges.length+' थांबे. '+(transfer?transfer.from+' येथे मार्ग बदला. ':'')+'प्रवासासाठी सुरू करा म्हणा.',
    trip.stops[0]+' से '+trip.stops.at(-1)+'. '+trip.edges.length+' स्टेशन। '+(transfer?transfer.from+' पर लाइन बदलें। ':'')+'यात्रा के लिए शुरू करो कहें।'),'Route planner')}
function progress(){if(!trip||trip.phase==='arrived')return say('Preview a route first.');
  const starting=trip.phase==='preview';if(starting)trip.phase='active';else trip.index++;
  const i=trip.index;if(i===trip.edges.length)trip.phase='arrived';render();navigator.vibrate?.(140);
  say(trip.phase==='arrived'?'Simulated arrival at '+trip.stops[i]+'. Journey complete.':(starting?'Journey started. ':'Simulated stop: '+trip.stops[i]+'. ')+(i&&trip.edges[i].line!==trip.edges[i-1].line?'Change to '+trip.edges[i].line+'. ':'')+'Next stop is '+trip.stops[i+1]+'.',starting?'Journey':'Demo progress')}
function handoff(kind){
  const dest=(trip?.stops.at(-1)||$('to').value)+' Pune Metro station', pkg=kind==='bus'?'in.chartr.pmpml':'org.mahametro.punemobileapp';
  const url=kind==='maps'?'https://www.google.com/maps/dir/?api=1&travelmode=transit&destination='+encodeURIComponent(dest):'https://play.google.com/store/apps/details?id='+pkg;
  if(native)native.openTool(kind,dest);else{const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.click()}
  say('Opening '+({maps:'Maps',bus:'Apli PMPML',ticket:'Pune Metro'}[kind])+'.','Handoff')
}
async function ai(payload){
  const seq=++queryId,scope=session;state('Thinking');
  const body=JSON.stringify({...payload,locale:$('lang').value,route:trip?trip.stops.join(' → ')+'. Current stop '+trip.stops[trip.index]:''});
  try{if(native){native.assist(String(seq),body);return}
    if(location.protocol==='file:')throw Error('Gemini needs the local server. Open RayTrace using Start-RayTrace.cmd.');
    const r=await fetch('/assist',{method:'POST',headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(22000)});
    if(!r.ok)throw Error(r.status===503?'Gemini is unconfigured.':'Gemini could not respond.');const data=await r.json();if(!data.text)throw Error();if(active&&session===scope&&seq===queryId)say(data.text,'Gemini');
  }catch(e){if(active&&scope===session&&seq===queryId)say(e.message.startsWith('Gemini')?e.message:'Gemini could not be reached.','Gemini')}
}
window.rayAnswer=(id,text,error)=>{if(active&&Number(id)===queryId)say(error||text,'Gemini')};
window.rayToolError=text=>say(text,'Handoff');
function command(raw){
  const t=raw.toLowerCase().trim();if(!t)return;queryId++;$('heard').textContent='You: '+raw;log('Input',raw);
  if(/safe to|can i (board|cross)|path clear/.test(t))return say('I can read a visible display. Ask staff to confirm boarding or crossing.');
  if(/show pipeline|event history/.test(t)){$('pipeline').open=true;$('pipeline').scrollIntoView();return say('Event history opened.')}
  if(/^(stop|quiet|pause voice)$/.test(t))return toggleVoice(false);
  if(/repeat|पुन्हा|दोहराओ/.test(t))return say($('reply').textContent);
  if(/ticket|तिकीट|टिकट|pmpml/.test(t))return handoff(/bus|pmpml|बस/.test(t)?'bus':'ticket');
  if(/open maps|directions|नकाशा/.test(t))return handoff('maps');
  if(/(?:watch|find|look).*?(?:bus|route)\s*(\d{1,4})/.test(t)){setTarget(t.match(/(?:bus|route)\s*(\d{1,4})/)[1]);return say('Watching for bus '+$('target').value+'.')}
  if(/camera|what bus|read display|बस नंबर/.test(t))return inspect(true);
  if(/remind|location cues/.test(t))return enableGps();
  if(/^(yes|start|start journey|हो|सुरू करा|शुरू करो)$/.test(t)&&trip?.phase==='preview')return progress();
  if(t==='simulate next stop')return progress();
  if(/remaining|stops left|किती|कितने/.test(t))return say(trip?local((trip.edges.length-trip.index)+' stops remain to '+trip.stops.at(-1)+'.',trip.stops.at(-1)+' पर्यंत '+(trip.edges.length-trip.index)+' थांबे बाकी आहेत.',trip.stops.at(-1)+' तक '+(trip.edges.length-trip.index)+' स्टेशन बाकी हैं।'):'Plan a route first.','Journey memory');
  if(/next stop|पुढच|अगला|change|interchange/.test(t)&&trip){const tr=trip.edges.find((e,n)=>n>trip.index&&trip.edges[n-1].line!==e.line);return say(/change|interchange/.test(t)?(tr?'Change at '+tr.from+'.':'No further line change.'):(trip.stops[trip.index+1]?'Next planned stop is '+trip.stops[trip.index+1]+'.':'Journey complete.'),'Journey memory')}
  const names=net?.endpoints(t)||[];if(names.length===2){$('from').value=names[0];$('to').value=names[1];return preview()}
  if(names.length||/^(from |take me|plan )/.test(t))return say('Please give the starting station and destination.');
  ai({question:raw});
}
function toggleVoice(on){voice=on;demo=false;haltRecognition();speechId++;window.speechSynthesis?.cancel();native?.stopSpeaking();talking=false;state('Ready');$('mic').textContent=on?'Pause voice':'Enable voice';if(on)listen()}
function setTarget(n){$('target').value=n.replace(/\D/g,'').slice(0,4);storage.set('target',$('target').value);lastNumber='';matches=0;deadlines.delete('Display match')}
function drawMap(){
  const c=$('map').getContext('2d');c.fillStyle='#e6ebdc';c.fillRect(0,0,780,720);c.save();c.translate(390,360);c.rotate(-.30);
  for(let y=-600;y<600;y+=34)for(let x=-650;x<650;x+=48){const n=Math.abs(Math.sin(x*43+y)*999)%1;c.fillStyle=n>.79?'#c9d6bb':n>.49?'#dde3d1':'#d4ddc9';c.fillRect(x+3,y+3,39,25)}
  c.restore();function path(points,color,width){c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.lineJoin='round';c.lineCap='round';c.strokeStyle=color;c.lineWidth=width;c.stroke()}
  path([[-50,260],[130,320],[260,275],[380,295],[460,375],[610,350],[840,220]],'#aacacf',26);
  const a=[[-30,580],[152,525],[285,400],[420,350],[534,252],[704,212],[820,115]],b=[[235,-30],[272,150],[350,243],[420,350],[466,468],[403,620],[422,750]];
  [a,b].forEach((p,i)=>{path(p,'#f6f5e9',17);path(p,i?'#926080':'#377e77',9);p.slice(1,-1).forEach(([x,y])=>{c.beginPath();c.arc(x,y,7,0,7);c.fillStyle='#fffcec';c.fill();c.lineWidth=4;c.strokeStyle='#29483c';c.stroke()})});
  c.beginPath();c.arc(420,350,39,0,7);c.fillStyle='#dceba66b';c.fill();c.beginPath();c.arc(420,350,13,0,7);c.fillStyle='#e7f696';c.fill();c.strokeStyle='#203f30';c.stroke();
  for(const [label,x,y] of [['District Court',440,340],['Vanaz',104,564],['Ramwadi',631,188],['Swargate',424,650]]){c.font='bold 21px Segoe UI';c.lineWidth=6;c.strokeStyle='#e7ecdc';c.strokeText(label,x,y);c.fillStyle='#294836';c.fillText(label,x,y)}
}
drawMap();



