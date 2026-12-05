let camRequest=0,audioRequest=0,previousGrid=null,motionCount=0,sampleMode=0,gpsHits=0;
function capture(){
  const src=!$('sampleImage').hidden?$('sampleImage'):$('video');
  if(src===$('video')&&(!camStream||!src.videoWidth))return null;
  pixels.drawImage(src,0,0,frame.width,frame.height);
  return pixels.getImageData(0,0,frame.width,frame.height);
}
function motion(image){
  const grid=[];
  for(let y=10;y<180;y+=10)for(let x=10;x<320;x+=10){
    const i=(y*320+x)*4;grid.push((image.data[i]+image.data[i+1]+image.data[i+2])/3)}
  if(previousGrid){
    let centre=0,edges=0,c=0,e=0;grid.forEach((v,i)=>{const col=i%31,delta=Math.abs(v-previousGrid[i]);if(col>9&&col<21){centre+=delta;c++}else{edges+=delta;e++}});
    motionCount=centre/c>26&&centre/c>edges/e*1.6?motionCount+1:0;
    if(motionCount>=2)alertCue('Camera change','Movement in the centre of the camera view. Source uncertain.',30000);
  }
  previousGrid=grid;
}
function inspect(manual=false){
  const image=capture();if(!image||!model){if(manual)say('Enable the camera or select a test display first.');return}
  const test=!$('sampleImage').hidden;
  if(!test&&!manual)motion(image);
  const found=DisplayReader.read(image.data,320,180,model),target=$('target').value;
  const match=found.find(x=>x.number===target),number=(match||found[0])?.number;
  matches=number&&number===lastNumber?matches+1:1;lastNumber=number;
  if(manual){const msg=number?'Possible display number '+number+'. '+(target?(match?'It matches the number you requested.':'Your requested number is '+target+'.'):'Confirm the vehicle with staff.'):'I could not read a clear number. Centre the display and try again.';say(msg,test?'Test image · local model':'Camera · local model')}
  else if(match&&matches>=2)alertCue('Display match','Possible match for bus '+target+'. Confirm the vehicle with staff.',25000);
}
function testImage(){
  stopCamera();const c=$('sampleImage'),g=c.getContext('2d');c.hidden=false;
  const examples=['11','42',''];const number=examples[sampleMode++%examples.length];g.fillStyle='#13231c';g.fillRect(0,0,320,180);g.fillStyle='#f1edb1';g.textAlign='center';g.font='bold 100px Arial';g.fillText(number,160,126);
  $('cameraNote').textContent='Generated test display · '+(number||'blank')+'. Select again for another example.';inspect(true);
}
function stopCamera(){camRequest++;camStream?.getTracks().forEach(t=>t.stop());camStream=null;clearInterval(frameTimer);$('video').srcObject=null;$('video').hidden=true;$('camera').textContent='Enable camera';previousGrid=null;motionCount=0;lastNumber='';matches=0}
async function camera(){
  if(camStream){stopCamera();$('cameraNote').textContent='Camera is off.';return}
  const ticket=++camRequest;try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:640}},audio:false});
    if(!active||ticket!==camRequest){stream.getTracks().forEach(t=>t.stop());return}
    camStream=stream;$('video').srcObject=stream;$('video').hidden=false;$('sampleImage').hidden=true;await $('video').play();
    if(!active||ticket!==camRequest)return;
    $('camera').textContent='Pause camera';$('cameraNote').textContent='Camera on · monitoring display digits and changes in the centre of the frame.';
    frameTimer=setInterval(()=>{if(active&&!document.hidden)inspect()},650);
  }catch{if(ticket!==camRequest)return;stopCamera();$('cameraNote').textContent='Camera unavailable. Allow camera access or use a test display.';log('Camera',$('cameraNote').textContent)}
}
function stopAudio(){audioRequest++;clearInterval(levelTimer);micStream?.getTracks().forEach(t=>t.stop());micStream=null;if(ctx)ctx.close().catch(()=>{});ctx=null}
async function audio(){
  const ticket=++audioRequest;
  try{const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,autoGainControl:false},video:false});
    if(!active||ticket!==audioRequest){stream.getTracks().forEach(t=>t.stop());return}
    micStream=stream;ctx=new AudioContext();const a=ctx.createAnalyser();a.fftSize=1024;ctx.createMediaStreamSource(stream).connect(a);await ctx.resume();
    if(!active||ticket!==audioRequest)return;const buf=new Float32Array(a.fftSize);let average=.015,frames=0,peak=0;
    $('sound').textContent='Microphone on · listening for sudden increases in sound.';
    levelTimer=setInterval(()=>{if(!active||document.hidden||talking)return;a.getFloatTimeDomainData(buf);const rms=Math.sqrt(buf.reduce((s,x)=>s+x*x,0)/buf.length);
      peak=rms>Math.max(.12,average*3)?peak+1:0;if(++frames>8&&peak>=2)alertCue('Sound change','A sudden loud sound nearby. Source uncertain.',30000);
      average=.96*average+.04*rms;
    },125);
  }catch{if(ticket!==audioRequest)return;stopAudio();$('sound').textContent='Ambient microphone unavailable.'}
}
function offGps(){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;gpsHits=0;$('gps').textContent='Enable location cues'}
function enableGps(){
  if(watch!==null){offGps();$('gpsNote').textContent='Location cues paused.';return}
  if(!navigator.geolocation)return say('Location unavailable here.');
  $('gps').textContent='Pause location cues';$('gpsNote').textContent='Waiting for a location fix.';let prior,prevDest;
  watch=navigator.geolocation.watchPosition(pos=>{
    if(!active)return;const {latitude:lat,longitude:lon,accuracy}=pos.coords;
    const dest=trip?.stops.at(-1),point=gpsStations[dest];
    if(dest!==prevDest){gpsHits=0;prevDest=dest}
    function distance(a,b){const rad=Math.PI/180;return 6371000*Math.hypot((a[0]-b[0])*rad,(a[1]-b[1])*rad*Math.cos(lat*rad))}
    if(accuracy>90){gpsHits=0;$('gpsNote').textContent='GPS weak · station proximity is uncertain.';alertCue('Location quality','GPS is imprecise here. Station proximity is uncertain.',90000);return}
    const here=[lat,lon];if(prior&&pos.timestamp>prior.time&&distance(here,prior.here)>Math.max(350,(pos.timestamp-prior.time)*.055)){alertCue('Location anomaly','The location signal jumped. Check the station announcement.',60000);gpsHits=0;prior=null;return}
    prior={here,time:pos.timestamp};$('gpsNote').textContent='GPS accuracy ±'+Math.round(accuracy)+' m. '+(point?'Destination proximity available for '+dest+'.':'Destination proximity supports Vanaz, Ramwadi and Swargate.');
    if(point&&trip.phase==='active'){gpsHits=distance(here,point)+accuracy<=250?gpsHits+1:0;if(gpsHits>=2)alertCue('Station approach','Location suggests you are near '+dest+'. Confirm the station announcement.',180000)}
  },()=>{offGps();$('gpsNote').textContent='Location unavailable. Check permissions or use simulated progress.';say($('gpsNote').textContent,'Location')},{enableHighAccuracy:true,maximumAge:0,timeout:20000});
}
function closeSession(){
  active=false;session++;queryId++;speechId++;voice=false;talking=false;haltRecognition();window.speechSynthesis?.cancel();native?.stopSpeaking();stopCamera();stopAudio();offGps();$('sampleImage').hidden=true;$('app').hidden=true;$('home').hidden=false;$('enter').focus();window.scrollTo(0,0)
}
async function launch(isDemo){
  if(active)return;active=true;session++;demo=isDemo;voice=!isDemo;deadlines.clear();$('home').hidden=true;$('app').hidden=false;$('cameraNote').textContent='Camera is off.';$('sound').textContent='';$('heard').textContent='';$('voiceInfo').textContent='';$('gpsNote').textContent='Location cues are off.';$('events').replaceChildren();$('state').tabIndex=-1;$('state').focus();window.scrollTo(0,0);
  await ready;if(!active||!net)return;
  $('mic').textContent=voice?'Pause voice':'Enable voice';state('Ready');
  if(isDemo){$('reply').textContent='Explore a metro route, advance a simulated stop, or test the digit reader. Your camera and mic are off.'}
  else{say('RayTrace is ready. Allow the microphone and camera for live cues. Where would you like to go?');camera();audio()}
}
$('enter').onclick=()=>launch(false);$('tour').onclick=()=>launch(true);$('exit').onclick=closeSession;
$('mic').onclick=()=>toggleVoice(talking||!voice);$('repeat').onclick=()=>say($('reply').textContent);$('plan').onclick=preview;$('travel').onclick=progress;
$('cmd').onsubmit=e=>{e.preventDefault();const text=$('words').value;$('words').value='';command(text)};
$('camera').onclick=camera;$('sample').onclick=testImage;$('read').onclick=()=>inspect(true);$('target').oninput=()=>setTarget($('target').value);
$('describe').onclick=()=>{if(!capture())return say('Enable the camera or choose a test display first.');ai({image:frame.toDataURL('image/jpeg',.78).split(',')[1]})};
for(const kind of ['ticket','bus','maps'])$(kind).onclick=()=>handoff(kind);
$('gps').onclick=enableGps;$('lang').onchange=()=>{storage.set('lang',$('lang').value);if(voice)toggleVoice(true)};
window.addEventListener('pagehide',()=>{if(active)closeSession()});
if(native){$('native').hidden=false;$('native').onclick=()=>native.openTool('legacy','');launch(false)}

