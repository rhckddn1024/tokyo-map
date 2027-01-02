package tokyomap;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

/** 웹 주소를 그대로 띄운다. 화면은 모두 app/에 있고, 여기에는 웹에서 할 수 없는 일만 둔다. */
public class MainActivity extends Activity {
    private static final int ASK = 1, PICK = 2, SAVE = 3, SHOOT = 4;
    private WebView web;
    private Consumer<Boolean> asked;
    private ValueCallback<Uri[]> picked;
    private String saving;
    private Uri shot;
    private TextToSpeech voice;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        paint();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "StayNative");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());
        try {
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) { return Pack.answer(getApplicationContext(), request); }
            });
        } catch (RuntimeException old) { /* 웹뷰를 준비하지 못하면 앱에 든 파일 대신 인터넷에서 받는다. */ }
        if (state == null || web.restoreState(state) == null) web.loadUrl(address(getIntent()));
        // 휴대폰을 껐다 켰거나 시스템이 멈춘 뒤에는 앱을 열 때 이어서 기록한다.
        if (StayTracker.needed(this) && StayTracker.allowed(this)) startForegroundService(new Intent(this, StayTracker.class));
        answered(getIntent());
        open = new java.lang.ref.WeakReference<>(this);
    }

    private static java.lang.ref.WeakReference<MainActivity> open;

    /** 앱이 열려 있으면 화면에도 알람을 띄우거나 내린다. */
    static void tell(String script) {
        MainActivity page = open == null ? null : open.get();
        if (page != null && !page.isDestroyed()) page.runOnUiThread(() -> page.web.evaluateJavascript(script, null));
    }

    /** 가족 알람을 눌러서 열었으면 소리를 끄고 확인했다고 알린다. */
    private void answered(Intent intent) {
        if (intent.getBooleanExtra("heard", false) && StayTracker.needed(this)) startForegroundService(new Intent(this, StayTracker.class).setAction("heard"));
    }

    private static String address(Intent intent) {
        String hash = intent.getStringExtra("hash");
        // 구글 지도, 유튜브, 인스타그램에서 공유로 보낸 글과 주소
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String title = intent.getStringExtra(Intent.EXTRA_SUBJECT), text = intent.getStringExtra(Intent.EXTRA_TEXT);
            String all = ((title == null ? "" : title + "\n") + (text == null ? "" : text)).trim();
            if (!all.isEmpty()) hash = "#add=" + Uri.encode(all.substring(0, Math.min(1500, all.length())));
        }
        return StayTracker.HOST + "/" + (hash == null ? "" : hash);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.hasExtra("hash") || Intent.ACTION_SEND.equals(intent.getAction())) web.loadUrl(address(intent));
        answered(intent);
    }

    private void paint() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int color = dark ? 0xFF17191B : Color.WHITE;
        web.setBackgroundColor(color);
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    @Override public void onConfigurationChanged(Configuration config) { super.onConfigurationChanged(config); paint(); }
    @Override protected void onSaveInstanceState(Bundle state) { super.onSaveInstanceState(state); web.saveState(state); }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onDestroy() { web.destroy(); if (voice != null) voice.shutdown(); super.onDestroy(); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }

    static boolean ours(Uri uri) { return uri != null && uri.toString().startsWith(StayTracker.HOST + "/"); }

    private void outside(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (ActivityNotFoundException none) { /* 열 수 있는 앱이 없으면 그대로 둔다. */ }
    }

    /* 권한 */
    private void askLocation(Consumer<Boolean> then) {
        if (StayTracker.allowed(this)) { then.accept(true); return; }
        if (asked != null) asked.accept(false);
        asked = then;
        List<String> list = new ArrayList<>(List.of(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION));
        if (Build.VERSION.SDK_INT >= 33) list.add(Manifest.permission.POST_NOTIFICATIONS);
        requestPermissions(list.toArray(new String[0]), ASK);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code != ASK || asked == null) return;
        Consumer<Boolean> then = asked;
        asked = null;
        then.accept(StayTracker.allowed(this));
    }

    private void keepAwake() {
        if (getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
        try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); } catch (ActivityNotFoundException none) { /* 이 설정이 없는 기기 */ }
    }

    /** app/track.js, group.js, index.html이 부른다. */
    private final class Bridge {
        @JavascriptInterface public boolean isOn() { return StayTracker.isOn(MainActivity.this); }
        @JavascriptInterface public void start(String origin) {
            runOnUiThread(() -> askLocation(ok -> {
                if (ok) { StayTracker.turnOn(MainActivity.this); keepAwake(); }
                web.evaluateJavascript("window.stayAnswer && stayAnswer(" + ok + ")", null);
            }));
        }
        /** 이 앱의 버전. app/live.js가 새 버전이 나왔는지 볼 때 쓴다. */
        @JavascriptInterface public int version() { return 5; }
        /** 앱에 들어 있는 파일인지. 있으면 미리 받을 필요가 없다. */
        @JavascriptInterface public boolean has(String path) { return Pack.has(MainActivity.this, "/" + path); }
        @JavascriptInterface public void pack(String tiles, String photos) { Pack.tell(MainActivity.this, tiles, photos); }
        @JavascriptInterface public void askLive() {
            runOnUiThread(() -> askLocation(ok -> {
                if (ok) keepAwake();
                web.evaluateJavascript("window.stayAnswer && stayAnswer(" + ok + ")", null);
            }));
        }
        @JavascriptInterface public void live(boolean on) { runOnUiThread(() -> { if (!on || StayTracker.allowed(MainActivity.this)) StayTracker.setLive(MainActivity.this, on); }); }
        /** 앱 화면에서 알람을 껐을 때 */
        @JavascriptInterface public void hushRing() { runOnUiThread(() -> StayTracker.hush(MainActivity.this)); }
        @JavascriptInterface public void testRing() { Alarm.start(MainActivity.this, null, false); }
        @JavascriptInterface public void speak(String text) { runOnUiThread(() -> say(text)); }
        @JavascriptInterface public void stop() { runOnUiThread(() -> StayTracker.turnOff(MainActivity.this)); }
        @JavascriptInterface public void places(String json) { StayTracker.store(MainActivity.this).edit().putString("places", json).apply(); }
        @JavascriptInterface public void share(String text) {
            runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null)));
        }
        @JavascriptInterface public void save(String name, String text) {
            runOnUiThread(() -> {
                saving = text;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE);
            });
        }
    }

    private void say(String text) {
        if (voice != null) { voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ja"); return; }
        voice = new TextToSpeech(this, ready -> {
            if (ready != TextToSpeech.SUCCESS || voice.setLanguage(Locale.JAPAN) < 0) {
                android.widget.Toast.makeText(this, "휴대폰 설정에서 일본어 음성을 받아야 소리가 나요", android.widget.Toast.LENGTH_LONG).show();
                return;
            }
            voice.setSpeechRate(0.9f);
            voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ja");
        });
    }

    /** 사진을 찍어 앨범에 넣고 그 사진을 화면에 넘긴다. */
    private boolean shoot() {
        if (Build.VERSION.SDK_INT < 29) return false;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, "tokyo-" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            shot = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (shot == null) return false;
            startActivityForResult(new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, shot).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION), SHOOT);
            return true;
        } catch (RuntimeException none) {
            if (shot != null) getContentResolver().delete(shot, null, null);
            shot = null;
            return false;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == SHOOT) {
            if (result != RESULT_OK && shot != null) { getContentResolver().delete(shot, null, null); shot = null; }
            if (picked != null) picked.onReceiveValue(shot == null ? null : new Uri[] {shot});
            picked = null;
            shot = null;
        } else if (code == PICK && picked != null) {
            picked.onReceiveValue(result == RESULT_OK ? files(data) : null);
            picked = null;
        } else if (code == SAVE && result == RESULT_OK && data != null && saving != null) {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) { out.write(saving.getBytes(StandardCharsets.UTF_8)); } catch (java.io.IOException failed) { android.widget.Toast.makeText(this, "파일을 저장하지 못했어요", android.widget.Toast.LENGTH_LONG).show(); }
            saving = null;
        }
    }

    static Uri[] files(Intent data) {
        if (data == null) return null;
        if (data.getClipData() != null) {
            Uri[] list = new Uri[data.getClipData().getItemCount()];
            for (int i = 0; i < list.length; i++) list[i] = data.getClipData().getItemAt(i).getUri();
            return list;
        }
        return data.getData() == null ? null : new Uri[] {data.getData()};
    }

    private final class Pages extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return Pack.answer(getApplicationContext(), request); }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (ours(request.getUrl())) return false;
            if (request.isForMainFrame()) outside(request.getUrl());
            return true;
        }
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            view.loadDataWithBaseURL(StayTracker.HOST + "/", "<meta charset=utf-8><meta name=viewport content='width=device-width'><style>:root{color-scheme:light dark}body{font:16px/1.6 sans-serif;margin:30vh 24px 0;text-align:center}a{display:inline-block;margin-top:16px;padding:12px 24px;border-radius:12px;background:#ffd512;color:#16181a;font-weight:700;text-decoration:none}</style><p>인터넷 연결이 끊겼어요.<br>연결을 확인하고 다시 시도해 주세요.</p><a href='/'>다시 시도</a>", "text/html", "utf-8", null);
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!ours(Uri.parse(origin + (origin.endsWith("/") ? "" : "/")))) { callback.invoke(origin, false, false); return; }
            askLocation(ok -> callback.invoke(origin, ok, false));
        }
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picked != null) picked.onReceiveValue(null);
            picked = callback;
            boolean images = params.getAcceptTypes().length > 0 && params.getAcceptTypes()[0].startsWith("image/");
            if (images && params.isCaptureEnabled() && shoot()) return true;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(images ? "image/*" : "*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try { startActivityForResult(pick, PICK); } catch (ActivityNotFoundException none) { picked = null; return false; }
            return true;
        }
    }
}
