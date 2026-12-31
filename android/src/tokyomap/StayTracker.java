package tokyomap;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.webkit.CookieManager;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/** 화면이 꺼져 있어도 위치를 받아 머문 곳을 서버에 저장한다. 켜져 있는 동안 알림이 보인다. */
public class StayTracker extends Service implements LocationListener {
    static final String HOST = "https://tokyo-map.rhckddn1024.workers.dev";
    private static final long EVERY = 2 * Stay.MINUTE;
    private static final String CHANNEL = "stay";
    private HandlerThread thread;
    private LocationManager locations;

    static SharedPreferences store(Context context) { return context.getSharedPreferences("stay", MODE_PRIVATE); }
    static boolean isOn(Context context) { return store(context).getBoolean("on", false); }
    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static void turnOn(Context context) {
        store(context).edit().putBoolean("on", true).apply();
        context.startForegroundService(new Intent(context, StayTracker.class));
    }

    static void turnOff(Context context) {
        store(context).edit().clear().apply();
        context.stopService(new Intent(context, StayTracker.class));
        context.getSystemService(NotificationManager.class).cancel(2);
    }

    static Notification note(Context context, String title, String text, boolean stays) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "갔던 곳 기록", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(context, CHANNEL).setSmallIcon(find(context)).setContentTitle(title).setContentText(text)
            .setContentIntent(open).setOngoing(stays).setAutoCancel(!stays).setShowWhen(false).build();
    }

    private static int find(Context context) { return context.getResources().getIdentifier("small", "drawable", context.getPackageName()); }

    /** 안드로이드가 앱을 열지 않은 상태에서 위치 기록을 시작하지 못하게 막을 때 알림으로 알려 준다. */
    static void askToOpen(Context context) {
        context.getSystemService(NotificationManager.class).notify(2, note(context, "갔던 곳 기록이 멈췄어요", "눌러서 앱을 열면 이어서 기록해요.", false));
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        try {
            Notification note = note(this, "갔던 곳을 기록하고 있어요", "앱의 내 설정에서 끌 수 있어요.", true);
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(1, note);
        } catch (RuntimeException blocked) {
            if (isOn(this)) askToOpen(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!isOn(this) || !allowed(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        getSystemService(NotificationManager.class).cancel(2);
        if (thread == null) listen();
        return START_STICKY;
    }

    private void listen() {
        thread = new HandlerThread("stay");
        thread.start();
        locations = getSystemService(LocationManager.class);
        List<String> names = locations.getAllProviders();
        String[] wanted = Build.VERSION.SDK_INT >= 31 && names.contains(LocationManager.FUSED_PROVIDER)
            ? new String[] {LocationManager.FUSED_PROVIDER} : new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER};
        for (String name : wanted) {
            if (!names.contains(name)) continue;
            try { locations.requestLocationUpdates(name, EVERY, 0, this, thread.getLooper()); } catch (SecurityException revoked) { stopSelf(); }
        }
        new Handler(thread.getLooper()).post(this::flush);
    }

    @Override public void onDestroy() {
        if (locations != null) locations.removeUpdates(this);
        if (thread != null) thread.quitSafely();
        thread = null;
    }

    @Override public void onLocationChanged(Location at) {
        PowerManager.WakeLock awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tokyomap:stay");
        awake.acquire(Stay.MINUTE);
        try {
            if (!isOn(this)) return;
            Stay before = load();
            Stay.Result result = Stay.step(load(), at.getTime(), at.getLatitude(), at.getLongitude(), at.hasAccuracy() ? at.getAccuracy() : 999, UUID.randomUUID().toString());
            save(result.state);
            if (result.visit != null) enqueue(result.visit);
            flush();
            boolean left = before != null && result.state != null && !before.id.equals(result.state.id) && before.last - before.start >= Stay.MINUTES;
            if (left) askReview(before);
        } finally {
            awake.release();
        }
    }

    /** 지도에 있는 가게에서 나왔으면 별점을 남기겠냐고 묻는다. 숙소에서 나올 때는 묻지 않는다. */
    void askReview(Stay left) {
        String best = null;
        double far = 60;
        try {
            JSONObject places = new JSONObject(store(this).getString("places", "{}"));
            org.json.JSONArray home = places.optJSONArray("home"), list = places.optJSONArray("list");
            if (list == null || home != null && Stay.meters(left.lat, left.lng, home.getDouble(0), home.getDouble(1)) < Stay.NEAR) return;
            for (int i = 0; i < list.length(); i++) {
                org.json.JSONArray place = list.getJSONArray(i);
                double away = Stay.meters(left.lat, left.lng, place.getDouble(1), place.getDouble(2));
                if (away < far) { far = away; best = place.getString(0); }
            }
        } catch (JSONException broken) { return; }
        if (best == null) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("review", "다녀온 곳 별점", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(this, MainActivity.class).putExtra("hash", "#group/review/" + left.id);
        manager.notify(3, new Notification.Builder(this, "review").setSmallIcon(find(this)).setContentTitle(best + " 어땠어요?")
            .setContentText("눌러서 별점을 남겨 보세요. 다른 가게였으면 바꿀 수 있어요.").setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
    }

    @Override public void onProviderEnabled(String name) {}
    @Override public void onProviderDisabled(String name) {}
    @Override public void onStatusChanged(String name, int status, Bundle extras) {}
    @Override public IBinder onBind(Intent intent) { return null; }

    private Stay load() {
        try {
            String text = store(this).getString("now", null);
            if (text == null) return null;
            JSONObject o = new JSONObject(text);
            Stay s = new Stay();
            s.id = o.getString("id"); s.lat = o.getDouble("lat"); s.lng = o.getDouble("lng"); s.n = o.getInt("n");
            s.start = o.getLong("start"); s.last = o.getLong("last"); s.sent = o.getLong("sent"); s.away = o.getBoolean("away");
            return s;
        } catch (JSONException broken) { return null; }
    }

    private void save(Stay s) {
        if (s == null) return;
        try {
            store(this).edit().putString("now", new JSONObject().put("id", s.id).put("lat", s.lat).put("lng", s.lng).put("n", s.n)
                .put("start", s.start).put("last", s.last).put("sent", s.sent).put("away", s.away).toString()).apply();
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    private JSONObject queue() {
        try { return new JSONObject(store(this).getString("queue", "{}")); } catch (JSONException broken) { return new JSONObject(); }
    }

    private void enqueue(Stay.Visit v) {
        try {
            JSONObject queue = queue().put(v.id, new JSONObject().put("who", who(cookie())).put("body", new JSONObject()
                .put("start", Instant.ofEpochMilli(v.start).toString()).put("end", Instant.ofEpochMilli(v.end).toString()).put("lat", v.lat).put("lng", v.lng)));
            store(this).edit().putString("queue", queue.toString()).apply();
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    /** 인터넷이 끊겨 못 보낸 기록은 남겨 두었다가 다음 위치를 받을 때 다시 보낸다. 다른 사람으로 로그인했으면 보내지 않고 지운다. */
    private void flush() {
        JSONObject queue = queue();
        String cookie = cookie();
        if (queue.length() == 0 || cookie == null) return;
        List<String> ids = new ArrayList<>();
        for (Iterator<String> it = queue.keys(); it.hasNext();) ids.add(it.next());
        for (String id : ids) {
            JSONObject item = queue.optJSONObject(id);
            if (item != null && who(cookie).equals(item.optString("who"))) {
                int status = send(id, item.optJSONObject("body"), cookie);
                if (status != 204 && status != 400 && status != 404) break;
            }
            queue.remove(id);
        }
        if (isOn(this)) store(this).edit().putString("queue", queue.toString()).apply();
    }

    String cookie() { return CookieManager.getInstance().getCookie(HOST); }

    int send(String id, JSONObject body, String cookie) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(HOST + "/api/visits/" + id).openConnection();
            c.setRequestMethod("PUT");
            c.setConnectTimeout(15_000);
            c.setReadTimeout(15_000);
            c.setDoOutput(true);
            c.setRequestProperty("content-type", "application/json");
            c.setRequestProperty("cookie", cookie);
            try (OutputStream out = c.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            return c.getResponseCode();
        } catch (java.io.IOException offline) {
            return 0;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** 로그인 정보 자체를 저장하지 않으려고 바꾼 값만 남긴다. */
    static String who(String cookie) {
        try {
            StringBuilder text = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(String.valueOf(cookie).getBytes(StandardCharsets.UTF_8))) text.append(String.format("%02x", b));
            return text.toString();
        } catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
}
