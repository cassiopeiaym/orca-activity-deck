package dev.orcawidget.android;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.net.Proxy;
import java.net.URI;
import java.security.GeneralSecurityException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

final class OrcaSocketBridge implements WebViewCompat.WebMessageListener {
    private static final int MAX_TEXT = 8_388_608;
    private static final int MAX_USB_REQUEST_BODY = 32_768;
    private static final MediaType JSON_MEDIA = MediaType.get("application/json; charset=utf-8");
    private final MainActivity activity;
    private final String origin;
    private final AndroidPairingStore pairingStore;
    private final AndroidPairingStore usbSettings;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, WebSocket> sockets = new HashMap<>();
    private final Map<String, Call> calls = new HashMap<>();
    private OkHttpClient client;
    private OkHttpClient usbClient;

    private OkHttpClient httpClient() {
        if (client == null) {
            client = new OkHttpClient.Builder()
                    .connectTimeout(8, TimeUnit.SECONDS)
                    .readTimeout(10, TimeUnit.SECONDS)
                    .writeTimeout(10, TimeUnit.SECONDS)
                    .followRedirects(false)
                    .followSslRedirects(false)
                    .retryOnConnectionFailure(false)
                    .proxy(Proxy.NO_PROXY)
                    .build();
        }
        return client;
    }

    OrcaSocketBridge(MainActivity activity, WebView view, String origin, AndroidPairingStore pairingStore) {
        this.activity = activity;
        this.origin = origin;
        this.pairingStore = pairingStore;
        usbSettings = new AndroidPairingStore(view.getContext(), "orca_usb", "orca-usb-bridge-settings");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "OrcaAndroidTransport",
                    Collections.singleton(origin), this);
        }
    }

    @Override
    public void onPostMessage(WebView view, WebMessageCompat message, Uri source, boolean isMainFrame,
                              JavaScriptReplyProxy reply) {
        if (!isMainFrame || !origin.equals(source.toString()) ||
                message.getType() != WebMessageCompat.TYPE_STRING) return;
        String raw = message.getData();
        if (raw == null || raw.length() > MAX_TEXT + 256) return;
        String id = "";
        try {
            JSONObject input = new JSONObject(raw);
            id = input.getString("id");
            if (!id.matches("[a-f0-9-]{36}")) return;
            switch (input.getString("kind")) {
                case "open" -> open(id, input.getString("endpoint"), reply);
                case "send" -> {
                    WebSocket socket = sockets.get(id);
                    String frame = input.getString("value");
                    if (socket == null || frame.length() > MAX_TEXT || !socket.send(frame)) {
                        close(id);
                        post(reply, id, "failed", null);
                    }
                }
                case "close" -> close(id);
                case "loadPairing" -> post(reply, id, "pairing", pairingStore.load());
                case "savePairing" -> post(reply, id, "pairing",
                        pairingStore.save(input.getString("value")) ? "saved" : null);
                case "clearPairing" -> post(reply, id, "pairing",
                        pairingStore.clear() ? "cleared" : null);
                case "loadUsbSettings" -> post(reply, id, "usbSettings", usbSettings.load());
                case "saveUsbSettings" -> {
                    String value = input.getString("value");
                    post(reply, id, "usbSettings", value.length() <= 2048 && usbSettings.save(value) ? "saved" : null);
                }
                case "getFullscreen" -> post(reply, id, "fullscreen", Boolean.toString(activity.immersiveEnabled()));
                case "setFullscreen" -> {
                    String value = input.getString("value");
                    if (!"true".equals(value) && !"false".equals(value)) {
                        post(reply, id, "failed", null);
                        return;
                    }
                    activity.setImmersiveEnabled(Boolean.parseBoolean(value));
                    post(reply, id, "fullscreen", value);
                }
                case "usbFetch" -> usbFetch(id, input, reply);
                default -> post(reply, id, "failed", null);
            }
        } catch (JSONException | IllegalArgumentException | GeneralSecurityException | IOException error) {
            if (!id.isEmpty()) post(reply, id, "failed", null);
        }
    }

    private void open(String id, String endpoint, JavaScriptReplyProxy reply) {
        if (sockets.containsKey(id) || !isPrivateEndpoint(endpoint)) {
            post(reply, id, "failed", null);
            return;
        }
        Request request = new Request.Builder().url(endpoint).build();
        sockets.put(id, httpClient().newWebSocket(request, new WebSocketListener() {
            private void publish(WebSocket socket, String kind, String value) {
                ui.post(() -> {
                    if (sockets.get(id) != socket) return;
                    if ("failed".equals(kind)) close(id);
                    post(reply, id, kind, value);
                });
            }

            @Override public void onOpen(WebSocket socket, Response response) {
                publish(socket, "opened", null);
            }
            @Override public void onMessage(WebSocket socket, String text) {
                if (text.length() <= MAX_TEXT) publish(socket, "text", text);
                else publish(socket, "failed", null);
            }
            @Override public void onMessage(WebSocket socket, ByteString bytes) {
                publish(socket, "failed", null);
            }
            @Override public void onClosing(WebSocket socket, int code, String reason) {
                publish(socket, "failed", null);
            }
            @Override public void onFailure(WebSocket socket, Throwable failure, Response response) {
                publish(socket, "failed", null);
            }
        }));
    }

    private void usbFetch(String id, JSONObject input, JavaScriptReplyProxy reply) throws JSONException {
        String url = input.getString("url");
        String method = input.optString("method", "GET");
        String body = input.has("body") && !input.isNull("body") ? input.getString("body") : null;
        String token = input.has("token") && !input.isNull("token") ? input.getString("token") : null;
        if (!isLoopbackUsbUrl(url) || (!"GET".equals(method) && !"POST".equals(method)) ||
                (body != null && body.length() > MAX_USB_REQUEST_BODY)) {
            post(reply, id, "failed", null);
            return;
        }
        Request.Builder builder = new Request.Builder().url(url).header("Connection", "close");
        if (token != null && !token.isEmpty() && token.length() <= 256) {
            builder.header("X-Orca-Bridge-Token", token);
        }
        if ("POST".equals(method)) {
            builder.post(RequestBody.create(body == null ? "{}" : body, JSON_MEDIA));
        } else {
            builder.get();
        }
        if (usbClient == null) {
            usbClient = httpClient().newBuilder()
                    .connectTimeout(3, TimeUnit.SECONDS)
                    .readTimeout(15, TimeUnit.SECONDS)
                    .callTimeout(16, TimeUnit.SECONDS)
                    .build();
        }
        Request request = builder.build();
        Call call = usbClient.newCall(request);
        if (request.url().encodedPath().equals("/api/health")) call.timeout().timeout(3, TimeUnit.SECONDS);
        calls.put(id, call);
        call.enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                ui.post(() -> {
                    calls.remove(id, c);
                    post(reply, id, "failed", null);
                });
            }

            @Override
            public void onResponse(Call c, Response response) {
                try (Response res = response) {
                    ResponseBody responseBody = res.body();
                    String text = responseBody == null ? "" : responseBody.string();
                    if (text.length() > MAX_TEXT) {
                        ui.post(() -> {
                            calls.remove(id, c);
                            post(reply, id, "failed", null);
                        });
                        return;
                    }
                    String payload = new JSONObject()
                            .put("status", res.code())
                            .put("body", text)
                            .toString();
                    ui.post(() -> {
                        calls.remove(id, c);
                        post(reply, id, "usbResult", payload);
                    });
                } catch (IOException | JSONException ignored) {
                    ui.post(() -> {
                        calls.remove(id, c);
                        post(reply, id, "failed", null);
                    });
                }
            }
        });
    }

    static boolean isLoopbackUsbUrl(String value) {
        try {
            URI uri = URI.create(value);
            if (!"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getHost())) return false;
            int port = uri.getPort();
            if (port < 1024 || port > 65535) return false;
            if (uri.getUserInfo() != null || uri.getRawFragment() != null) return false;
            String path = uri.getRawPath();
            return path != null && path.startsWith("/api/");
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    static boolean isPrivateEndpoint(String value) {
        try {
            URI uri = URI.create(value);
            if (!("ws".equals(uri.getScheme()) || "wss".equals(uri.getScheme())) ||
                    uri.getHost() == null || uri.getUserInfo() != null || uri.getRawQuery() != null ||
                    uri.getRawFragment() != null) return false;
            String path = uri.getRawPath();
            if (path != null && !path.isEmpty() && !"/".equals(path)) return false;
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            if (host.startsWith("[") && host.endsWith("]")) {
                String ipv6 = host.substring(1, host.length() - 1);
                return ipv6.startsWith("fd7a:115c:a1e0:") && ipv6.matches("[0-9a-f:]{16,39}");
            }
            if (host.endsWith(".ts.net") && host.length() <= 253) {
                String[] labels = host.split("\\.", -1);
                if (labels.length < 3) return false;
                for (String label : labels) {
                    if (!label.matches("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")) return false;
                }
                return true;
            }
            String[] parts = host.split("\\.", -1);
            if (parts.length != 4) return false;
            int[] octets = new int[4];
            for (int index = 0; index < 4; index++) {
                if (!parts[index].matches("[0-9]{1,3}")) return false;
                octets[index] = Integer.parseInt(parts[index]);
                if (octets[index] > 255) return false;
            }
            int first = octets[0];
            int second = octets[1];
            return first == 10 || (first == 100 && second >= 64 && second <= 127) ||
                    (first == 172 && second >= 16 && second <= 31) || (first == 192 && second == 168);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private static void post(JavaScriptReplyProxy reply, String id, String kind, String value) {
        try {
            reply.postMessage(new JSONObject().put("id", id).put("kind", kind).put("value", value).toString());
        } catch (JSONException | IllegalStateException ignored) {
            // The originating document may have been replaced.
        }
    }

    private void close(String id) {
        WebSocket socket = sockets.remove(id);
        if (socket != null) socket.cancel();
    }

    void closeAll() {
        for (WebSocket socket : sockets.values()) socket.cancel();
        sockets.clear();
        for (Call call : calls.values()) call.cancel();
        calls.clear();
    }
}
