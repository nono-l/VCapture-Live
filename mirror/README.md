# V Capture Live 0.8.15 受信エンジン

通常のAPK作成には再ビルド不要です。app/src/main/jniLibs配下の3 ABIのlibairplay_native.soは、この版の音声対応バイナリです。0.8.14以前の受信バイナリでは音声を取得できません。

## 再ビルド

Linux x86_64、Android NDK r27c、CMake 3.31、Ninja、Git、Python 3、Perl、make、Bashを用意します。リポジトリ直下で ANDROID_NDK_HOME をNDKの絶対パスに設定し、以下を順に実行します。SDKの設定は直上のREADMEを参照してください。

```sh
bash mirror/build-receiver.sh
bash build.sh --unsigned
python3 tests/MirrorApk.py
python3 tests/PhoneLink.py
```

初回はmirror/buildのない状態から実行します。integrate.pyや上流ソースを変更したときは、既存のmirror/buildを退避してクリーンビルドしてください。展開時に、元のAndroidプロジェクトが指定する同梱パッチを適用します。OpenSSLはABI別にヘッダーを生成し、同梱済みのlibcrypto.soをリンクします。FFmpegは同梱ソースからAAC、ALACデコーダーを静的ビルドします。従来のスピーカー出力モジュールは使用しません。NDKのC++ランタイムは元の配布物に含まれるものを利用します。

## テスト

上記の受信エンジン作成後に tests/PhoneCodec.sh を実行します。ホスト用のg++、FFmpeg、NumPy、libfdk-aacの開発用パッケージが必要です。インクルードディレクトリはFDK_INCLUDE、静的ライブラリのパスはFDK_LIBRARYでも指定可能です。FDKは試験音声の生成だけに使い、APKにリンクしません。tests/SwitchTest.sh は生成されたbuild/phone/eld.pcmがあればそれを使い、なければ合成したステレオ試験信号を使います。

VMirror-0.1.0-original.md は取り込み元の参考資料です。更新版のビルドは上記の手順に従ってください。
