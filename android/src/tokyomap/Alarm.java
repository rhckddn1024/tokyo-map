package tokyomap;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

/** 가족이 보낸 알람. 벨소리가 아니라 알람 소리로 내서 무음과 진동에서도 들린다. */
final class Alarm {
    private static final int NOTE = 4, RATE = 22_050;
    private static AudioTrack sound;
    private static int before = -1, chosen;
    private static final double[] NOTES = {659.25, 830.61, 987.77, 1318.51};
    private static BroadcastReceiver keys;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Runnable end;

    private Alarm() {}

    /** name이 null이면 내 휴대폰에서 소리만 들어 보는 것 */
    static void start(Context from, String name, boolean shakeOnly) {
        Context context = from.getApplicationContext();
        MAIN.post(() -> {
            hush(context);
            if (!shakeOnly) loud(context);
            shake(context);
            if (name != null) { notify(context, name); watchKeys(context); }
            end = () -> hush(context);
            MAIN.postDelayed(end, name == null ? 5_000 : 2 * Stay.MINUTE);
        });
    }

    /** 확인했을 때. 소리를 끄고 알림도 지운다. */
    static void stop(Context from) {
        Context context = from.getApplicationContext();
        MAIN.post(() -> {
            hush(context);
            context.getSystemService(NotificationManager.class).cancel(NOTE);
        });
    }

    private static AudioAttributes alarm() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    }

    private static void loud(Context context) {
        AudioManager audio = context.getSystemService(AudioManager.class);
        // 무음이어도 들리게 알람 음량을 60%까지만 올리고, 끝나면 되돌린다.
        try {
            before = audio.getStreamVolume(AudioManager.STREAM_ALARM);
            chosen = Math.max(before, (int) Math.ceil(audio.getStreamMaxVolume(AudioManager.STREAM_ALARM) * 0.6));
            audio.setStreamVolume(AudioManager.STREAM_ALARM, chosen, 0);
        } catch (SecurityException locked) { before = -1; }
        // 네 음짜리 벨소리 2.4초를 만들어 반복한다. app/live.js의 chime()과 같은 소리다.
        short[] wave = new short[RATE * 24 / 10];
        for (int i = 0; i < wave.length; i++) {
            double mix = 0;
            for (int k = 0; k < NOTES.length; k++) {
                double t = i / (double) RATE - k * 0.2;
                if (t > 0) mix += Math.min(1, t / 0.008) * Math.exp(-4 * t) * (Math.sin(2 * Math.PI * NOTES[k] * t) + 0.3 * Math.sin(4 * Math.PI * NOTES[k] * t));
            }
            wave[i] = (short) (Math.max(-1, Math.min(1, mix * 0.5)) * 30_000);
        }
        try {
            sound = new AudioTrack.Builder().setAudioAttributes(alarm()).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(wave.length * 2)
                .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).build();
            sound.write(wave, 0, wave.length);
            sound.setLoopPoints(0, wave.length, -1);
            rise(sound, 0.35f);
            sound.play();
        } catch (RuntimeException broken) { sound = null; }
    }

    /** 작게 시작해서 15초 동안 점점 키운다. */
    private static void rise(AudioTrack track, float level) {
        if (track != sound) return;
        track.setVolume(level);
        if (level < 1) MAIN.postDelayed(() -> rise(track, Math.min(1, level + 0.05f)), 1_150);
    }

    private static void shake(Context context) {
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null) vibrator.vibrate(VibrationEffect.createWaveform(new long[] {0, 400, 600}, 0), alarm());
    }

    /** 울리는 동안 음량 버튼을 누르면 끈다. */
    private static void watchKeys(Context context) {
        keys = new BroadcastReceiver() {
            @Override public void onReceive(Context from, Intent intent) {
                int type = intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1), now = intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_VALUE", -1);
                int was = intent.getIntExtra("android.media.EXTRA_PREV_VOLUME_STREAM_VALUE", now);
                if (now == was || type == AudioManager.STREAM_ALARM && now == chosen) return;
                StayTracker.hush(context);
            }
        };
        IntentFilter volume = new IntentFilter("android.media.VOLUME_CHANGED_ACTION");
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(keys, volume, Context.RECEIVER_EXPORTED);
        else context.registerReceiver(keys, volume);
    }

    private static void hush(Context context) {
        if (keys != null) context.unregisterReceiver(keys);
        keys = null;
        if (end != null) MAIN.removeCallbacks(end);
        end = null;
        if (sound != null) { try { sound.stop(); } catch (IllegalStateException already) { /* 이미 멈춤 */ } sound.release(); sound = null; }
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null) vibrator.cancel();
        if (before >= 0) { try { context.getSystemService(AudioManager.class).setStreamVolume(AudioManager.STREAM_ALARM, before, 0); } catch (SecurityException locked) { /* 그대로 둔다 */ } }
        before = -1;
    }

    private static void notify(Context context, String name) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel("ring", "가족 알람", NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(null, null);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
        PendingIntent open = PendingIntent.getActivity(context, 4, new Intent(context, MainActivity.class).putExtra("hash", "#group/live").putExtra("heard", true), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        // 잠긴 화면에서 앱이 저절로 열려도 소리는 꺼지지 않게 한다. 눌러서 열었을 때만 끈다.
        PendingIntent show = PendingIntent.getActivity(context, 6, new Intent(context, MainActivity.class).putExtra("hash", "#group/live"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent heard = PendingIntent.getService(context, 5, new Intent(context, StayTracker.class).setAction("heard"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        int small = context.getResources().getIdentifier("small", "drawable", context.getPackageName());
        manager.notify(NOTE, new Notification.Builder(context, "ring").setSmallIcon(small).setContentTitle(name + "님이 찾고 있어요").setContentText("소리 끄기나 음량 버튼을 누르면 멈춰요.")
            .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC).setDeleteIntent(heard).setContentIntent(open).setFullScreenIntent(show, true)
            .addAction(new Notification.Action.Builder(null, "소리 끄기", heard).build()).build());
    }
}
