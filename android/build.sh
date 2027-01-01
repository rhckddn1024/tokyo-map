#!/usr/bin/env bash
# 안드로이드 설치 앱을 만든다. 안드로이드 스튜디오 없이 JDK 17 이상만 있으면 된다.
#   KEYSTORE=열쇠파일 KEYPASS=비밀번호 bash android/build.sh   결과: android/out/tokyo-map.apk
# 같은 열쇠로 서명해야 기존 앱 위에 덮어 깔 수 있다. 열쇠와 비밀번호는 저장소에 올리지 않는다.
set -euo pipefail
cd "$(dirname "$0")"
kit=${ANDROID_KIT:-$HOME/.cache/tokyo-map-android}; out=out; mkdir -p "$kit"; rm -rf $out; mkdir -p $out/classes $out/dex
google=https://dl.google.com/dl/android/maven2/com/android/tools; central=https://repo1.maven.org/maven2/org/robolectric
get() { [ -s "$kit/$1" ] || { curl -sfL "$2" -o "$kit/$1.part" && mv "$kit/$1.part" "$kit/$1"; }; }
get aapt2.jar $google/build/aapt2/9.5.3-16666295/aapt2-9.5.3-16666295-linux.jar
get r8.jar $google/r8/9.6.3/r8-9.6.3.jar
get apksig.jar $google/build/apksig/9.5.3/apksig-9.5.3.jar
get android.jar $central/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
jdk=$(java -XshowSettings:properties -version 2>&1 | awk '/java.home/{print $3}')
[ -x "$kit/aapt2" ] || { unzip -oq "$kit/aapt2.jar" aapt2 -d "$kit"; chmod +x "$kit/aapt2"; }

"$kit/aapt2" compile --dir res -o $out/res.zip
# 무거운 파일을 앱에 넣는다. 사진과 소리는 이미 압축돼 있어서 그대로 담는다.
app=../app; mkdir -p $out/assets; cp -r $app/way $app/bld $app/walk $app/img $app/voice $app/shops.json $out/assets/
sed -nE "s/^const (TILES|PHOTOS)='([^']+)'.*/\2/p" $app/sw.js | paste -sd' ' > $out/assets/versions.txt
"$kit/aapt2" link -I "$kit/android.jar" --manifest AndroidManifest.xml -A $out/assets -0 mp3 -0 jpg -0 webp -0 png -o $out/base.apk $out/res.zip
javac -nowarn -Xlint:-options --release 11 -encoding UTF-8 -cp "$kit/android.jar" -d $out/classes src/tokyomap/*.java
java -cp "$kit/r8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$kit/android.jar" --lib "$jdk" --output $out/dex $out/classes/tokyomap/*.class
(cd $out && zip -qj base.apk dex/classes.dex)
javac -cp "$kit/apksig.jar" -d $out/sign Sign.java
java -cp "$kit/apksig.jar:$out/sign" Sign $out/base.apk $out/tokyo-map.apk
ls -l $out/tokyo-map.apk
