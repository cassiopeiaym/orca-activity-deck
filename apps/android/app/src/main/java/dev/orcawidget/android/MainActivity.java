package dev.orcawidget.android;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final String BASE_PATH = "/widget/";
    private static final String INDEX_URL = ORIGIN + BASE_PATH + "index.html";
    private WebView web;
    private OrcaSocketBridge transport;
    private FrameLayout container;
    private SharedPreferences appSettings;
    private boolean immersive;
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        appSettings = getSharedPreferences("orca_app", MODE_PRIVATE);
        immersive = appSettings.getBoolean("immersive", false);
        container = new FrameLayout(this);
        container.setBackgroundResource(R.color.app_chrome);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        container.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                int types = WindowInsets.Type.displayCutout() | WindowInsets.Type.ime();
                if (!immersive) types |= WindowInsets.Type.systemBars();
                Insets safeArea = insets.getInsets(types);
                view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
            }
            return insets;
        });

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.app_chrome));
        web.setId(R.id.widget_webview);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                return !INDEX_URL.equals(url)
                        && !(INDEX_URL + "?mode=remote").equals(url)
                        && !(INDEX_URL + "?mode=usb").equals(url);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                transport.closeAll();
                boolean usb = (INDEX_URL + "?mode=usb").equals(url);
                if (appSettings.getBoolean("usb_mode", false) != usb) {
                    appSettings.edit().putBoolean("usb_mode", usb).apply();
                }
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri address = request.getUrl();
                String assetPath = address.getEncodedPath();
                String contentType = assetPath == null ? null : switch (assetPath) {
                    case BASE_PATH + "index.html" -> "text/html";
                    case BASE_PATH + "style.css" -> "text/css";
                    case BASE_PATH + "renderer.js" -> "text/javascript";
                    default -> null;
                };
                if ("https".equals(address.getScheme()) && HOST.equals(address.getEncodedAuthority())
                        && contentType != null) {
                    try {
                        return new WebResourceResponse(contentType, "UTF-8",
                                getAssets().open(assetPath.substring(1)));
                    } catch (IOException ignored) {
                        // Return a local error if a packaged asset is missing.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });

        container.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(container);
        AndroidPairingStore pairingStore = new AndroidPairingStore(this);
        transport = new OrcaSocketBridge(this, web, ORIGIN, pairingStore);
        String initialMode = appSettings.getBoolean("usb_mode", false) ? "?mode=usb"
                : pairingStore.hasCredential() ? "?mode=remote" : "";
        web.loadUrl(INDEX_URL + initialMode);
        applyImmersive();
    }

    boolean immersiveEnabled() {
        return immersive;
    }

    void setImmersiveEnabled(boolean enabled) {
        immersive = enabled;
        appSettings.edit().putBoolean("immersive", enabled).apply();
        applyImmersive();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && immersive) applyImmersive();
    }

    @SuppressWarnings("deprecation")
    private void applyImmersive() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(immersive
                        ? WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        : WindowInsetsController.BEHAVIOR_DEFAULT);
                if (immersive) controller.hide(WindowInsets.Type.systemBars());
                else controller.show(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(immersive
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY : 0);
        }
        container.requestApplyInsets();
    }

    @Override
    protected void onDestroy() {
        if (transport != null) transport.closeAll();
        if (web != null) {
            if (web.getParent() instanceof ViewGroup parent) {
                parent.removeView(web);
            }
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
