package com.xmyin.huaye.tablet;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String PAGE = "https://appassets.androidplatform.net/index.html";
    private static final int PICK = 1, EXPORT = 2;
    private final ExecutorService jobs = Executors.newFixedThreadPool(3);
    private WebView browser;
    private FrameLayout host;
    private Service service;
    private ValueCallback<Uri[]> chooser;
    private String exportData;
    private int exportId;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        service = new Service(this);
        browser = new WebView(this);
        host = new FrameLayout(this);
        host.addView(browser);
        setContentView(host);
        if (Build.VERSION.SDK_INT >= 35) {
            host.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        appearance(false);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);
        browser.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        browser.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (r.isForMainFrame() && PAGE.equals(r.getUrl().toString())) {
                    try {
                        return new WebResourceResponse("text/html", "UTF-8", getAssets().open("index.html"));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }
        });
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooser != null) return false;
                chooser = cb;
                boolean image = String.join(",", p.getAcceptTypes()).contains("image/");
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(image ? "image/*" : "*/*");
                try { startActivityForResult(intent, PICK); }
                catch (RuntimeException ex) { chooser = null; cb.onReceiveValue(null); }
                return true;
            }
        });
        browser.addJavascriptInterface(new Bridge(), "Huaye");
        browser.loadUrl(PAGE);
    }

    private void appearance(boolean light) {
        int color = light ? 0xfff5f5f6 : 0xff18181b;
        host.setBackgroundColor(color);
        browser.setBackgroundColor(color);
        getWindow().getDecorView().setSystemUiVisibility(light
            ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
    }

    private final class Bridge {
        @JavascriptInterface public void request(int id, String method, String payload) {
            if ("appearance".equals(method)) {
                runOnUiThread(() -> appearance("true".equals(payload)));
                return;
            }
            if ("cancel".equals(method)) {
                service.cancel(id);
                return;
            }
            jobs.execute(() -> {
                try {
                    JSONObject data = new JSONObject(payload);
                    if ("export".equals(method)) {
                        runOnUiThread(() -> beginExport(id, data));
                        return;
                    }
                    reply(id, "", service.call(id, method, data));
                } catch (Service.Failure error) {
                    reply(id, error.getMessage(), "");
                } catch (javax.net.ssl.SSLException error) {
                    reply(id, "无法验证 HTTPS 连接，请检查证书和地址", "");
                } catch (java.net.SocketTimeoutException error) {
                    reply(id, "服务响应超时", "");
                } catch (IOException error) {
                    reply(id, "网络连接失败，请检查地址和网络", "");
                } catch (Exception error) {
                    reply(id, "无法完成请求，请检查配置或服务返回值", "");
                }
            });
        }
    }

    private void reply(int id, String error, String body) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            browser.evaluateJavascript("window.huayeReply(" + id + "," + JSONObject.quote(error)
                + "," + JSONObject.quote(body) + ")", null);
        });
    }

    private void beginExport(int id, JSONObject data) {
        if (exportData != null) { reply(id, "正在导出", ""); return; }
        exportData = data.optString("data");
        exportId = id;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json").putExtra(Intent.EXTRA_TITLE, data.optString("name"));
        try { startActivityForResult(intent, EXPORT); }
        catch (RuntimeException ex) { exportData = null; reply(id, "无法启动文件选择器", ""); }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        boolean valid = uri != null && "content".equals(uri.getScheme());
        if (request == PICK && chooser != null) {
            chooser.onReceiveValue(valid ? new Uri[]{uri} : null);
            chooser = null;
        }
        if (request == EXPORT && exportData != null) {
            int id = exportId;
            String content = exportData;
            exportData = null;
            if (!valid) { reply(id, "已取消导出", ""); return; }
            jobs.execute(() -> {
                try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                    if (stream == null) throw new IOException();
                    stream.write(content.getBytes(StandardCharsets.UTF_8));
                } catch (Exception ex) { reply(id, "导出失败，请重新选择保存位置", ""); return; }
                reply(id, "", "true");
            });
        }
    }

    @Override public void onBackPressed() {
        browser.evaluateJavascript("!!(window.huayeBack && window.huayeBack())", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        browser.removeJavascriptInterface("Huaye");
        browser.destroy();
        jobs.shutdownNow();
        service.shutdown();
        super.onDestroy();
    }
}
