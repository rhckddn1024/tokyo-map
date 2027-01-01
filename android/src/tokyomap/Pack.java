package tokyomap;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.IOException;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 앱에 넣어 둔 무거운 파일(지도 칸, 가게 목록, 사진, 소리)을 인터넷 대신 내준다.
 * app/sw.js의 TILES와 PHOTOS 버전을 앱을 만들 때 적어 두고(assets/versions.txt), 웹의 버전이 더 새로우면 쓰지 않는다.
 */
final class Pack {
    private static final Pattern HEAVY = Pattern.compile("/((?:way|bld|walk)/\\d+-\\d+\\.json|shops\\.json|img/[\\w/.-]+|voice/[wm]\\d+\\.mp3)");
    static String[] own;

    private Pack() {}

    /** [지도 버전, 사진 버전] */
    private static synchronized String[] versions(Context context) {
        if (own == null) {
            try (java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(context.getAssets().open("versions.txt")))) { own = in.readLine().trim().split(" "); }
            catch (IOException none) { own = new String[] {"", ""}; }
        }
        return own;
    }

    /** 웹이 쓰는 버전을 알려 준다. 다르면 그 종류는 인터넷에서 받는다. */
    static void tell(Context context, String tiles, String photos) {
        StayTracker.store(context).edit().putString("tiles", tiles).putString("photos", photos).apply();
    }

    static String find(Context context, String path) {
        Matcher match = HEAVY.matcher(path);
        if (!match.matches() || path.contains("..")) return null;
        boolean photo = match.group(1).startsWith("img/");
        String mine = versions(context)[photo ? 1 : 0], web = StayTracker.store(context).getString(photo ? "photos" : "tiles", mine);
        return !mine.isEmpty() && mine.equals(web) ? match.group(1) : null;
    }

    static boolean has(Context context, String path) {
        String name = find(context, path);
        if (name == null) return false;
        try (java.io.InputStream in = context.getAssets().open(name)) { return true; } catch (IOException none) { return false; }
    }

    static WebResourceResponse answer(Context context, WebResourceRequest request) {
        Uri url = request.getUrl();
        // 소리는 구간을 나눠 요청하기도 해서 그때는 인터넷에 맡긴다.
        if (!MainActivity.ours(url) || !"GET".equals(request.getMethod()) || request.getRequestHeaders().containsKey("Range")) return null;
        String name = url.getPath() == null ? null : find(context, url.getPath());
        if (name == null) return null;
        try {
            String type = name.endsWith(".json") ? "application/json" : name.endsWith(".mp3") ? "audio/mpeg" : name.endsWith(".webp") ? "image/webp" : name.endsWith(".png") ? "image/png" : "image/jpeg";
            return new WebResourceResponse(type, name.endsWith(".json") ? "utf-8" : null, 200, "OK", Map.of("x-from-app", "1", "cache-control", "no-store"), context.getAssets().open(name));
        } catch (IOException none) { return null; }
    }
}
