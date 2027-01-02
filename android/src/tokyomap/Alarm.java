package tokyomap;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

/** 가족이 보낸 알람. 벨소리가 아니라 알람 소리로 내서 무음과 진동에서도 들린다. */
final class Alarm {
    private static final int NOTE = 4, RATE = 22_050;
    private static AudioTrack sound;
    private static int before = -1;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Runnable end;

    private Alarm() {}

    /** name이 null이면 내 휴대폰에서 소리만 들어 보는 것 */
    static void start(Context from, String name) {
        Context context = from.getApplicationContext();
        MAIN.post(() -> {
            hush(context);
            loud(context);
            if (name != null) notify(context, name);
            end = () -> hush(context);
            MAIN.postDelayed(end, name == null ? 4_000 : 2 * Stay.MINUTE);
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
        try {
            before = audio.getStreamVolume(AudioManager.STREAM_ALARM);
            audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
        } catch (SecurityException locked) { before = -1; }
        // 높낮이가 오르내리는 사이렌 1.2초를 만들어 반복한다.
        short[] wave = new short[RATE * 12 / 10];
        double turn = 0;
        for (int i = 0; i < wave.length; i++) {
            turn += (1900 + 900 * Math.sin(i / (double) wave.length * Math.PI * 4)) / RATE;
            wave[i] = (short) (turn % 1 < 0.5 ? 30_000 : -30_000);
        }
        try {
            sound = new AudioTrack.Builder().setAudioAttributes(alarm()).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(wave.length * 2)
                .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).build();
            sound.write(wave, 0, wave.length);
            sound.setLoopPoints(0, wave.length, -1);
            sound.play();
        } catch (RuntimeException broken) { sound = null; }
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null) vibrator.vibrate(VibrationEffect.createWaveform(new long[] {0, 600, 200}, 0), alarm());
    }

    private static void hush(Context context) {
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
        PendingIntent heard = PendingIntent.getService(context, 5, new Intent(context, StayTracker.class).setAction("heard"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        int small = context.getResources().getIdentifier("small", "drawable", context.getPackageName());
        manager.notify(NOTE, new Notification.Builder(context, "ring").setSmallIcon(small).setContentTitle(name + "님이 찾고 있어요").setContentText("확인을 누르면 소리가 꺼져요.")
            .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(true).setContentIntent(open).setFullScreenIntent(open, true)
            .addAction(new Notification.Action.Builder(null, "확인했어요", heard).build()).build());
    }
}
