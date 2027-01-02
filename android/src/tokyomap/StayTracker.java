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
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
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
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 화면이 꺼져 있어도 위치를 받는다. 켜져 있는 동안 알림이 보인다.
 * on은 갔던 곳과 지나온 길 기록, live는 가족에게 지금 위치를 보여 주고 알람을 받는 기능이다. 둘은 따로 켜고 끈다.
 */
public class StayTracker extends Service implements LocationListener {
    static final String HOST = "https://tokyo-map.rhckddn1024.workers.dev";
    /** 여행 첫날(일본 시각). 그 전에는 위치를 받지 않는다. app/track.js의 ready()와 같다. */
    private static final long FIRST_DAY = Instant.parse("2027-01-06T15:00:00Z").toEpochMilli();
    private static final long CHECK = 30_000;
    private static final String CHANNEL = "stay";
    private HandlerThread thread;
    private LocationManager locations;
    private Handler work;
    private PowerManager.WakeLock awakeForLive;
    private long listeningEvery;

    static SharedPreferences store(Context context) { return context.getSharedPreferences("stay", MODE_PRIVATE); }
    static boolean isOn(Context context) { return store(context).getBoolean("on", false); }
    static boolean isLive(Context context) { return store(context).getBoolean("live", false); }
    static boolean needed(Context context) { return isOn(context) || isLive(context); }
    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static void turnOn(Context context) {
        store(context).edit().putBoolean("on", true).apply();
        context.startForegroundService(new Intent(context, StayTracker.class));
    }

    static void turnOff(Context context) {
        store(context).edit().remove("on").remove("now").remove("queue").remove("line").apply();
        rest(context);
    }

    static void setLive(Context context, boolean on) {
        if (isLive(context) == on) return;
        store(context).edit().putBoolean("live", on).apply();
        if (on) context.startForegroundService(new Intent(context, StayTracker.class));
        else rest(context);
    }

    /** 하나를 껐을 때. 다른 하나가 켜져 있으면 계속 돌린다. */
    private static void rest(Context context) {
        if (needed(context)) { context.startForegroundService(new Intent(context, StayTracker.class)); return; }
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
        context.getSystemService(NotificationManager.class).notify(2, note(context, "위치 기능이 멈췄어요", "눌러서 앱을 열면 다시 켜져요.", false));
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        try {
            Notification note = isLive(this) ? note(this, "가족에게 내 위치를 보여 주고 있어요", "앱의 그룹, 가족 위치에서 끌 수 있어요.", true)
                : note(this, "갔던 곳을 기록하고 있어요", "앱의 내 설정에서 끌 수 있어요.", true);
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(1, note);
        } catch (RuntimeException blocked) {
            if (needed(this)) askToOpen(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!needed(this) || !allowed(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        getSystemService(NotificationManager.class).cancel(2);
        if (thread == null) {
            thread = new HandlerThread("stay");
            thread.start();
            work = new Handler(thread.getLooper());
            work.post(this::flush);
        }
        work.removeCallbacks(beat);
        work.post(beat);
        if (intent != null && "heard".equals(intent.getAction())) heard();
        return START_STICKY;
    }

    /** 알람을 끈다. 알림, 앱 화면, 음량 버튼이 모두 여기로 온다. */
    static void hush(Context context) {
        Alarm.stop(context);
        try { if (needed(context)) context.startForegroundService(new Intent(context, StayTracker.class).setAction("heard")); }
        catch (RuntimeException blocked) { /* 소리는 이미 껐다. */ }
    }

    /** 확인했다고 서버에 알린다. */
    private void heard() {
        Alarm.stop(this);
        MainActivity.tell("dispatchEvent(new Event('ring-stop'))");
        work.post(() -> { String cookie = cookie(); if (cookie != null) call("POST", "/api/ring/heard", null, cookie); });
    }

    private final Runnable beat = this::tick;

    /** 30초마다 가족 알람이 왔는지 본다. 화면이 꺼져도 확인할 수 있게 켜 둔 동안만 깨어 있는다. */
    private void tick() {
        long every = isLive(this) ? CHECK : Stay.MINUTE;
        if (System.currentTimeMillis() >= FIRST_DAY && listeningEvery != every) listen(every);
        if (isLive(this)) {
            if (awakeForLive == null) awakeForLive = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tokyomap:live");
            awakeForLive.setReferenceCounted(false);
            awakeForLive.acquire(4 * Stay.MINUTE);
            String cookie = cookie();
            if (cookie != null) ring(call("GET", "/api/ring", null, cookie).body);
        } else if (awakeForLive != null && awakeForLive.isHeld()) awakeForLive.release();
        if (needed(this)) work.postDelayed(beat, isLive(this) ? CHECK : 30 * Stay.MINUTE);
    }

    private void ring(String answer) {
        try {
            JSONObject ring = answer == null ? null : new JSONObject(answer).optJSONObject("ring");
            if (ring == null || !isLive(this) || ring.getLong("at") == store(this).getLong("rung", 0)) return;
            store(this).edit().putLong("rung", ring.getLong("at")).apply();
            Alarm.start(this, ring.getString("name"), "shake".equals(ring.optString("mode")));
            MainActivity.tell("dispatchEvent(new CustomEvent('ring',{detail:" + ring + "}))");
        } catch (JSONException broken) { /* 다음에 다시 확인한다. */ }
    }

    private void listen(long every) {
        if (locations != null) locations.removeUpdates(this);
        listeningEvery = every;
        locations = getSystemService(LocationManager.class);
        List<String> names = locations.getAllProviders();
        String[] wanted = Build.VERSION.SDK_INT >= 31 && names.contains(LocationManager.FUSED_PROVIDER)
            ? new String[] {LocationManager.FUSED_PROVIDER} : new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER};
        for (String name : wanted) {
            if (!names.contains(name)) continue;
            try { locations.requestLocationUpdates(name, every, 0, this, thread.getLooper()); } catch (SecurityException revoked) { stopSelf(); }
        }
    }

    @Override public void onDestroy() {
        if (locations != null) locations.removeUpdates(this);
        if (work != null) work.removeCallbacks(beat);
        if (awakeForLive != null && awakeForLive.isHeld()) awakeForLive.release();
        if (thread != null) thread.quitSafely();
        thread = null;
        listeningEvery = 0;
    }

    @Override public void onLocationChanged(Location at) {
        PowerManager.WakeLock awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tokyomap:stay");
        awake.acquire(Stay.MINUTE);
        try {
            if (isOn(this)) addPoint(at);
            sendHere(at);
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

    private JSONArray line() {
        try {
            JSONObject saved = new JSONObject(store(this).getString("line", "{}"));
            return who(cookie()).equals(saved.optString("who")) ? saved.getJSONArray("line") : new JSONArray();
        } catch (JSONException broken) { return new JSONArray(); }
    }

    private void keep(JSONArray line) {
        try { if (isOn(this)) store(this).edit().putString("line", new JSONObject().put("who", who(cookie())).put("line", line).toString()).apply(); }
        catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    /** 지나온 길. 25m 넘게 움직였을 때만 점을 남긴다. 기준은 app/track.js의 LINE과 같다. */
    private void addPoint(Location at) {
        if (!at.hasAccuracy() || at.getAccuracy() > 60) return;
        JSONArray line = line();
        JSONArray last = line.optJSONArray(line.length() - 1);
        if (last != null && Stay.meters(last.optDouble(1), last.optDouble(2), at.getLatitude(), at.getLongitude()) < 25) return;
        if (line.length() >= 4000) line.remove(0);
        try { line.put(new JSONArray().put(at.getTime() / 1000).put(Math.round(at.getLatitude() * 1e5) / 1e5).put(Math.round(at.getLongitude() * 1e5) / 1e5)); }
        catch (JSONException impossible) { return; }
        keep(line);
    }

    private void sendHere(Location at) {
        String cookie = cookie();
        JSONArray line = line(), part = new JSONArray();
        if (cookie == null || !isLive(this) && line.length() < 2) return;
        for (int i = 0; i < Math.min(800, line.length()); i++) part.put(line.opt(i));
        try {
            JSONObject body = new JSONObject().put("line", part);
            if (isLive(this)) {
                int battery = getSystemService(BatteryManager.class).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
                body.put("lat", at.getLatitude()).put("lng", at.getLongitude()).put("acc", at.hasAccuracy() ? at.getAccuracy() : 999);
                if (battery >= 0 && battery <= 100) body.put("battery", battery);
            }
            Answer answer = call("PUT", "/api/here", body, cookie);
            if (answer.status != 200) return;
            // 마지막 점은 다음 점까지의 거리를 재려고 남겨 둔다.
            JSONArray rest = new JSONArray();
            for (int i = Math.max(0, part.length() - 1); i < line.length(); i++) rest.put(line.opt(i));
            keep(rest);
            ring(answer.body);
        } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
    }

    /** 지도에 있는 가게에서 나왔으면 별점을 남기겠냐고 묻는다. 숙소에서 나올 때는 묻지 않는다. */
    void askReview(Stay left) {
        String best = null;
        double far = 60;
        try {
            JSONObject places = new JSONObject(store(this).getString("places", "{}"));
            JSONArray home = places.optJSONArray("home"), list = places.optJSONArray("list");
            if (list == null || home != null && Stay.meters(left.lat, left.lng, home.getDouble(0), home.getDouble(1)) < Stay.NEAR) return;
            for (int i = 0; i < list.length(); i++) {
                JSONArray place = list.getJSONArray(i);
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

    int send(String id, JSONObject body, String cookie) { return call("PUT", "/api/visits/" + id, body, cookie).status; }

    static final class Answer {
        final int status;
        final String body;
        Answer(int status, String body) { this.status = status; this.body = body; }
    }

    Answer call(String method, String path, JSONObject body, String cookie) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(HOST + path).openConnection();
            c.setRequestMethod(method);
            c.setConnectTimeout(15_000);
            c.setReadTimeout(15_000);
            c.setRequestProperty("cookie", cookie);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("content-type", "application/json");
                try (OutputStream out = c.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            }
            int status = c.getResponseCode();
            if (status != 200) return new Answer(status, null);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream text = new ByteArrayOutputStream();
                byte[] part = new byte[4096];
                for (int n; (n = in.read(part)) > 0;) text.write(part, 0, n);
                return new Answer(status, text.toString("UTF-8"));
            }
        } catch (java.io.IOException offline) {
            return new Answer(0, null);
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
