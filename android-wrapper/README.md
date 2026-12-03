# 轻记账 · Android APK 本地打包说明

本目录已准备好 Capacitor 包装配置，`www/` 中是完整的 H5 应用副本。本机缺少 JDK / Android SDK，因此未直接构建 APK；请在装有 Android 开发环境的电脑上按以下步骤生成。

## 一、环境要求

- Node.js 18+
- JDK 17（Android Studio 自带或单独安装）
- Android Studio（含 Android SDK Platform 34+ 与 Gradle）
- Android 手机开启「允许安装未知来源应用」

## 二、生成 APK

在本目录打开终端：

```bash
cd android-wrapper
npm install
npx cap add android
npx cap sync android
npx cap open android
```

`npx cap open android` 会在 Android Studio 打开工程。然后：

1. 等待 Gradle 同步完成
2. 菜单 `Build` → `Build Bundle(s) / APK(s)` → `Build APK(s)`
3. 生成位置：
   ```
   android/app/build/outputs/apk/debug/app-debug.apk
   ```
4. 把该 APK 传到手机安装即可

若需要正式签名包：`Build` → `Generate Signed Bundle / APK` → APK → 创建或选择 keystore，输出在 `android/app/release/`。

## 三、更新 H5 内容后重新打包

修改 `finance-h5/` 下的前端文件后，先同步到包装目录：

```bash
# 在 android-wrapper 目录下
cp -r ../index.html ../css ../js ../icons ../manifest.webmanifest ../sw.js ./www/
npx cap sync android
```

然后在 Android Studio 重新 Build APK。

## 四、注意事项

- 本应用使用 `localStorage` 存账本数据，Android WebView 完全支持。
- `capacitor.config.json` 中 `androidScheme: https` 已配置，WebView 使用安全源，Service Worker 可正常工作。
- APK 内数据仍只存在手机本机，不与电脑或其他设备同步。
- 应用 ID：`com.workbuddy.qingjizhang`；如需上架应用市场请改为你自己的包名并重新生成。
- 图标目前使用 `www/icons/` 下 PNG；正式上架前建议替换为 512×512 自适应图标与应用市场截图。

## 五、目录内容

```
android-wrapper/
├── package.json              Capacitor 依赖与脚本
├── capacitor.config.json     应用 ID、名称、webDir、Android scheme
├── www/                      H5 应用完整副本（入口 index.html）
└── README.md                 本说明
```
