# VMirror 0.1.0

iPhone の標準の画面ミラーリングを Android で受ける日本語アプリ。2026-12-26 作成。
使用手順は HOWTO-JA.txt、配布条件は LICENSE と NOTICE.md に記載しています。

## 再ビルド

- Linux の Bash、JDK 17 または 21、Android SDK Platform 35、Build Tools 35.0.0、zip が必要です。
- ANDROID_HOME を SDK の絶対パスに設定し、プロジェクト直下で ./build.sh を実行します。
- テスト APK は build/ に生成されます。今回のビルドは Java 21 と Eclipse ECJ 3.40.0 を使用しました。
  ECJ を使うには環境変数 ECJ に ecj-3.40.0.jar の絶対パスを設定します。未設定の場合は javac を使用します。
- 別途、Android Studio からこのフォルダーを開けるよう Gradle 設定とラッパーも用意しています。
  Gradle 経由でのビルドは未検証です。コマンドは ./gradlew :app:assembleDebug です。
- 署名鍵はソースに含みません。build.sh は初回にローカルテスト用の鍵を生成します。
  配布用には専用の鍵を使ってください。VMIRROR_KEY と VMIRROR_PASS で指定できます。
  別の鍵でビルドした場合は配布 APK に上書きできません。テスト端末での削除時に設定も消えます。
- 対応 ABI は arm64-v8a、armeabi-v7a、x86_64。対象 API 35、最低 API 24 です。

## 構成

- MainActivity.java が設定、待受表示、接続コード、画面比率、アプリの表示状態を管理します。
- Receiver.java は単一の制御スレッドでサーバーを起動・終了します。Android NSD に _airplay._tcp と _raop._tcp を登録します。
- Video.java は受信した映像を Android MediaCodec でデコードし、TextureView に表示します。
- NativeBridge.java の JNI 名、Receiver のコールバック名はネイティブ側と一致する必要があります。縮小・難読化は無効です。
- HLS プレーヤーは含みません。画面ミラーリング用の映像は互換性を重視して H.264 を通知します。
- 公開配布前には Android 実機で mDNS 検出、PIN、画面回転、静止画、動画、音声同期、再接続、異なる OS 世代の動作を検証してください。

## 検証

ビルド後に SDK の build-tools/35.0.0 を PATH に追加して実行します。Python 3 と readelf も使用します。

```sh
python3 tests/verify.py
mkdir -p build/tests
javac -d build/tests app/src/main/java/jp/vermilion/vmirror/StreamMath.java tests/TestStream.java
java -ea -cp build/tests jp.vermilion.vmirror.TestStream
```

## 受信エンジンのソース

通常の APK ビルドでは app/src/main/jniLibs の .so を使用します。
ネイティブ部分の対応する上流ソース、パッチ、CMake 設定、依存ソースは upstream に同梱しています。
./unpack-upstream.sh で build/native-src 以下に展開できます。
上流の README と .github/workflows/apk.yml に従い、JDK 21、SDK 37、NDK 27.0.12077973、
CMake、ネットワーク接続のある環境で、展開先の ./gradlew :app:assembleDebug を使用します。
上流 Gradle は Oboe prefab などを取得し、CMake が OpenSSL と FFmpeg などをビルドします。
生成された APK の lib/ 以下から NOTICE.md 記載の4ファイルを各 ABI 別に jniLibs へ配置し、
このプロジェクトを再ビルドします。上流のソースからの再コンパイルは今回未実施です。
