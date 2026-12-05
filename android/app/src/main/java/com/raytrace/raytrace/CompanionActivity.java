package com.raytrace.raytrace;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.speech.*;
import android.speech.tts.*;
import android.webkit.*;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Hosts only the bundled companion under a secure local origin. */
public class CompanionActivity extends Activity {
    private static final String HOST="appassets.androidplatform.net";
    private static final String ROOT="https://"+HOST+"/";
    private WebView view;
    private SpeechRecognizer recognizer;
    private TextToSpeech speaker;
    private boolean speechReady, foreground, asking;
    private final Handler loop=new Handler(android.os.Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Queue<Runnable> waiting=new ArrayDeque<>();
    private final Queue<String[]> permissions=new ArrayDeque<>();
    private int listenGeneration=0;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        view=new WebView(this);
        setContentView(view);
        WebSettings settings=view.getSettings();
        settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req){
                Uri uri=req.getUrl(); String path=uri.getPath();
                if(HOST.equals(uri.getHost())&&"https".equals(uri.getScheme())&&path!=null&&path.matches("/[a-z]+\\.(html|js|css|json)")){
                    try {
                        String type=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":path.endsWith(".json")?"application/json":"text/html";
                        return new WebResourceResponse(type,"UTF-8",getAssets().open("companion"+path));
                    }catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
        });
        view.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest req){
                if(!ROOT.equals(req.getOrigin().toString()+ (req.getOrigin().toString().endsWith("/")?"":"/"))){req.deny();return;}
                List<String> needs=new ArrayList<>(), resources=new ArrayList<>();
                for(String r:req.getResources()){
                    if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)){needs.add(Manifest.permission.RECORD_AUDIO);resources.add(r);}
                    if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)){needs.add(Manifest.permission.CAMERA);resources.add(r);}
                }
                String[] wanted=needs.toArray(new String[0]);
                permit(wanted,()->{if(foreground&&!resources.isEmpty()&&allowed(wanted))req.grant(resources.toArray(new String[0]));else req.deny();});
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback cb){
                String[] wanted={Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION};
                permit(wanted,()->cb.invoke(origin,origin.startsWith(ROOT.substring(0,ROOT.length()-1))&&checkSelfPermission(wanted[0])==PackageManager.PERMISSION_GRANTED,false));
            }
        });
        speaker=new TextToSpeech(this,status->speechReady=status==TextToSpeech.SUCCESS);
        speaker.setOnUtteranceProgressListener(new UtteranceProgressListener(){
            public void onStart(String id){}
            public void onDone(String id){js("raySpeechDone",id);}
            public void onError(String id){js("raySpeechDone",id);}
        });
        view.addJavascriptInterface(new Bridge(),"RayDevice"); view.loadUrl(ROOT+"index.html");
    }
    private boolean allowed(String[] wants){for(String p:wants)if(checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED)return false;return true;}
    private void permit(String[] wants,Runnable next){permissions.add(wants);waiting.add(next);drain();}
    private void drain(){
        if(asking||permissions.isEmpty())return;
        String[] wants=permissions.peek();
        if(allowed(wants)){permissions.remove();waiting.remove().run();drain();return;}
        asking=true;requestPermissions(wants,42);
    }
    @Override public void onRequestPermissionsResult(int id,String[] perms,int[] results){
        super.onRequestPermissionsResult(id,perms,results);
        if(id==42&&asking){permissions.remove();asking=false;waiting.remove().run();drain();}
    }
    private void js(String fn,String...args){
        StringBuilder s=new StringBuilder("window."+fn+"?.(");
        for(String a:args){if(s.charAt(s.length()-1)!='(')s.append(",");s.append(JSONObject.quote(a));}
        String code=s.append(")").toString();runOnUiThread(()->{if(!isDestroyed())view.evaluateJavascript(code,null);});
    }
    private void stopRecognizer(){listenGeneration++;if(recognizer!=null){recognizer.cancel();recognizer.destroy();recognizer=null;}}
    private void listenNow(String locale,int generation){
        if(!foreground||generation!=listenGeneration||recognizer!=null)return;
        if(!allowed(new String[]{Manifest.permission.RECORD_AUDIO})||!SpeechRecognizer.isRecognitionAvailable(this)){
            js("rayVoiceError","Voice service or microphone permission unavailable.");return;
        }
        SpeechRecognizer r=SpeechRecognizer.createSpeechRecognizer(this); recognizer=r;
        r.setRecognitionListener(new RecognitionListener(){
            private void finish(String words,int error){
                if(recognizer!=r)return;recognizer=null;r.destroy();
                if(error!=0&&error!=SpeechRecognizer.ERROR_NO_MATCH&&error!=SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                    js("rayVoiceError","Speech recognition unavailable. Tap Retry voice or type.");
                else js("rayRecognized",words);
            }
            public void onReadyForSpeech(Bundle b){} public void onBeginningOfSpeech(){}
            public void onRmsChanged(float f){} public void onBufferReceived(byte[] b){}
            public void onEndOfSpeech(){} public void onError(int e){finish("",e);}
            public void onResults(Bundle b){ArrayList<String> a=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);finish(a==null||a.isEmpty()?"":a.get(0),0);}
            public void onPartialResults(Bundle b){} public void onEvent(int e,Bundle b){}
        });
        Intent i=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE,locale);r.startListening(i);
    }
    public class Bridge {
        @JavascriptInterface public void listen(String locale){runOnUiThread(()->{int generation=listenGeneration;permit(new String[]{Manifest.permission.RECORD_AUDIO},()->listenNow(locale,generation));});}
        @JavascriptInterface public void stopListening(){runOnUiThread(()->stopRecognizer());}
        @JavascriptInterface public void stopSpeaking(){runOnUiThread(()->speaker.stop());}
        @JavascriptInterface public void speak(String text,String locale,String id){runOnUiThread(()->{
            if(!speechReady){js("raySpeechDone",id);return;}
            speaker.setLanguage(Locale.forLanguageTag(locale));
            if(speaker.speak(text,TextToSpeech.QUEUE_FLUSH,null,id)==TextToSpeech.ERROR)js("raySpeechDone",id);
        });}
        @JavascriptInterface public void assist(String id,String body){
            if(body.length()>740000)return;
            worker.execute(()->{
                HttpURLConnection c=null;
                try{
                    c=(HttpURLConnection)new URL("http://127.0.0.1:8765/assist").openConnection();
                    c.setConnectTimeout(4000);c.setReadTimeout(21000);c.setRequestMethod("POST");c.setDoOutput(true);
                    c.setRequestProperty("Content-Type","application/json");
                    try(OutputStream out=c.getOutputStream()){out.write(body.getBytes("UTF-8"));}
                    try(BufferedReader reader=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                        StringBuilder data=new StringBuilder();String line;while((line=reader.readLine())!=null)data.append(line);
                        js("rayAnswer",id,new JSONObject(data.toString()).getString("text"),"");
                    }
                }catch(Exception e){js("rayAnswer",id,"","Gemini could not be reached on the paired computer.");}
                finally{if(c!=null)c.disconnect();}
            });
        }
        @JavascriptInterface public void openTool(String kind,String destination){runOnUiThread(()->{
            try{
                Intent i;
                if(kind.equals("legacy"))i=new Intent(CompanionActivity.this,MainActivity.class);
                else if(kind.equals("maps"))i=new Intent(Intent.ACTION_VIEW,Uri.parse("https://www.google.com/maps/dir/?api=1&travelmode=transit&destination="+Uri.encode(destination)));
                else{
                    String pkg=kind.equals("bus")?"in.chartr.pmpml":"org.mahametro.punemobileapp";
                    i=getPackageManager().getLaunchIntentForPackage(pkg);
                    if(i==null)i=new Intent(Intent.ACTION_VIEW,Uri.parse("https://play.google.com/store/apps/details?id="+pkg));
                }
                startActivity(i);
            }catch(Exception e){js("rayToolError","No application could open this action.");}
        });}
    }
    @Override protected void onResume(){super.onResume();foreground=true;view.onResume();}
    @Override protected void onPause(){foreground=false;stopRecognizer();speaker.stop();view.onPause();super.onPause();}
    @Override protected void onDestroy(){stopRecognizer();speaker.shutdown();worker.shutdownNow();view.destroy();super.onDestroy();}
}
