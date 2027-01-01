package tokyomap;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 휴대폰을 껐다 켜거나 앱을 업데이트하면 위치 기능이 멈춘다. 다시 켜 달라고 알린다. */
public class Restart extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (StayTracker.needed(context)) StayTracker.askToOpen(context);
    }
}
