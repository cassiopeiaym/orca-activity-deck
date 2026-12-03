package dev.orcawidget.android;

import android.content.Context;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.util.Log;
import android.view.WindowInsets;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleCallback;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;
import static org.junit.Assume.assumeTrue;

@RunWith(AndroidJUnit4.class)
public final class WidgetSmokeTest {
    private static final long UI_TIMEOUT_MS = 30_000;

    @Before
    public void clearWindowAndUsbSettings() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        context.getSharedPreferences("orca_app", Context.MODE_PRIVATE).edit()
                .remove("usb_mode").remove("immersive").commit();
        context.getSharedPreferences("orca_usb", Context.MODE_PRIVATE).edit().remove("credential").commit();
    }

    @Test
    public void fullscreenHidesSystemBarsAndSurvivesActivityRecreation() throws InterruptedException {
        try (WidgetActivity app = new WidgetActivity()) {
            waitFor(app, "document.querySelectorAll('.item-row').length === 6 && !document.getElementById('fullscreen-toggle').hidden");
            waitForSystemBars(app, true);
            assertTopChrome(16);
            toggleFullscreen(app);
            waitFor(app, "document.getElementById('fullscreen-toggle').getAttribute('aria-pressed') === 'true'");
            waitForSystemBars(app, false);
            assertTopChrome(2);
            evaluate(app, "document.getElementById('view-flow-btn').click();");
            waitFor(app, "!document.getElementById('flow-stage').hidden");
            evaluate(app, "document.getElementById('view-deck-btn').click();");
            app.recreate();
            waitFor(app, "document.getElementById('fullscreen-toggle').getAttribute('aria-pressed') === 'true'");
            waitForSystemBars(app, false);
            toggleFullscreen(app);
            waitFor(app, "document.getElementById('fullscreen-toggle').getAttribute('aria-pressed') === 'false'");
            waitForSystemBars(app, true);
            assertTopChrome(16);
        }
    }

    private static void assertTopChrome(int y) throws InterruptedException {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        Context context = instrumentation.getTargetContext();
        int expected = context.getColor(R.color.app_chrome);
        int[] samples = new int[3];
        long deadline = SystemClock.elapsedRealtime() + 4000;
        do {
            Bitmap screenshot = instrumentation.getUiAutomation().takeScreenshot();
            assertTrue("Android screenshot is available", screenshot != null);
            try {
                int match = 0;
                for (int index = 0; index < samples.length; index++) {
                    samples[index] = screenshot.getPixel(screenshot.getWidth() * (40 + index * 10) / 100, y);
                    if (samples[index] == expected) match++;
                }
                if (match >= 2) return;
            } finally {
                screenshot.recycle();
            }
            Thread.sleep(200);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail(String.format("Top chrome at y=%d expected %08x, got %08x %08x %08x",
                y, expected, samples[0], samples[1], samples[2]));
    }

    private static void toggleFullscreen(WidgetActivity app) throws InterruptedException {
        evaluate(app, """
                document.getElementById('command-menu-toggle').click();
                document.getElementById('fullscreen-toggle').click();
                """);
    }

    private static void waitForSystemBars(WidgetActivity app, boolean visible) throws InterruptedException {
        long deadline = SystemClock.elapsedRealtime() + 10000;
        do {
            AtomicReference<Boolean> matched = new AtomicReference<>(false);
            app.onActivity(activity -> {
                WindowInsets insets = activity.getWindow().getDecorView().getRootWindowInsets();
                matched.set(insets != null && insets.isVisible(WindowInsets.Type.statusBars()) == visible
                        && insets.isVisible(WindowInsets.Type.navigationBars()) == visible);
            });
            if (matched.get()) return;
            Thread.sleep(200);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail("Status and navigation bar visibility did not become " + visible);
    }

    @Test
    public void filtersAndAnswersDemoItem() throws InterruptedException {
        try (WidgetActivity app = new WidgetActivity()) {
            waitFor(app, "document.querySelectorAll('.item-row').length === 6");
            evaluate(app, "document.getElementById('command-menu-toggle').click(); document.getElementById('settings-open').click();");
            waitFor(app, "!document.getElementById('settings-panel').hidden");
            evaluate(app, """
                    document.getElementById('tab-btn-display').click();
                    document.getElementById('lang-en-btn').click();
                    document.getElementById('tab-btn-connection').click();
                    """);
            evaluate(app, "document.querySelector('#connection-guide summary').click();");
            waitFor(app, """
                    document.getElementById('connection-guide').open &&
                    document.getElementById('connection-guide').textContent.includes('orca-ide pair') &&
                    document.getElementById('desktop-guide-note').hidden &&
                    !document.getElementById('android-guide-note').hidden
                    """);
            evaluate(app, "document.getElementById('settings-close').click();");
            waitFor(app, "document.getElementById('settings-panel').hidden");
            evaluate(app, """
                    const filter = document.getElementById('bot-filter');
                    filter.value = 'bot-b';
                    filter.dispatchEvent(new Event('change'));
                    """);
            waitFor(app, "document.querySelectorAll('.item-row').length === 3");

            evaluate(app, "document.querySelector('[data-quick-status=needs_you]').click();");
            waitFor(app, """
                    document.querySelectorAll('.item-row').length === 1 &&
                    document.getElementById('count').textContent === 'Showing 1 items' &&
                    document.getElementById('kpi-total').textContent === '3' &&
                    document.getElementById('kpi-progress').textContent === '2'
                    """);
            evaluate(app, "document.querySelector('.item-row').click();");
            waitFor(app, "!!document.querySelector('input[name=choice]')");
            evaluate(app, """
                    document.querySelector('input[name=choice]').click();
                    document.querySelector('#detail form button[type=submit]').click();
                    """);
            waitFor(app, """
                    document.getElementById('notice').textContent.includes('Demo change confirmed') &&
                    document.getElementById('detail').textContent.includes('In progress') &&
                    document.querySelectorAll('.item-row').length === 0 &&
                    document.getElementById('count').textContent === 'Showing 0 items' &&
                    document.getElementById('kpi-total').textContent === '3' &&
                    document.getElementById('kpi-progress').textContent === '3'
                    """);
        }
    }

    @Test
    public void switchesDeckAndFlowFromTheCommandBar() throws InterruptedException {
        try (WidgetActivity app = new WidgetActivity()) {
            waitFor(app, "document.querySelectorAll('.item-row').length === 6");
            assertEquals("true", evaluate(app, """
                    const bar = document.querySelector('.command-bar');
                    const deck = document.querySelector('.bot-pads');
                    const pad = deck.querySelector('.pad');
                    const grid = getComputedStyle(deck);
                    const gap = parseFloat(grid.columnGap);
                    const padSize = Math.min(136, deck.clientWidth);
                    return bar.contains(document.getElementById('view-deck-btn')) &&
                        bar.contains(document.getElementById('view-flow-btn')) &&
                        document.getElementById('view-deck-btn').getAttribute('aria-selected') === 'true' &&
                        pad.offsetWidth === padSize && pad.offsetHeight === padSize &&
                        grid.gridTemplateColumns.split(' ').length === Math.floor((deck.clientWidth + gap) / (padSize + gap));
                    """));

            evaluate(app, "document.getElementById('view-flow-btn').click();");
            waitFor(app, """
                    document.getElementById('deck-view').hidden &&
                    !document.getElementById('flow-view').hidden &&
                    document.getElementById('view-flow-btn').getAttribute('aria-selected') === 'true' &&
                    JSON.parse(document.getElementById('flow-item').value)[1] === 'b-4' &&
                    document.querySelectorAll('.flow-arrow').length === 5
                    """);
            assertEquals("true", evaluate(app, """
                    const steps = document.getElementById('flow-steps');
                    const [item, start, delegates] = [...steps.children];
                    const nodes = [...delegates.querySelectorAll('.flow-node')];
                    return item.querySelector('.flow-node-title').textContent.includes('모니터링') &&
                        start.querySelector('.flow-node').getAttribute('aria-pressed') === 'true' &&
                        nodes.length === 4 &&
                        nodes[0].getBoundingClientRect().bottom <
                            delegates.querySelector('.flow-nested .flow-node').getBoundingClientRect().top &&
                        getComputedStyle(steps).getPropertyValue('--flow-narrow').trim() === '1';
                    """));
            evaluate(app, "document.querySelector('.flow-nested .flow-node').click();");
            waitFor(app, "document.querySelector('.flow-summary').textContent.includes('expected window')");
            evaluate(app, """
                    const picker = document.getElementById('flow-item');
                    picker.value = JSON.stringify(['bot-a', 'a-42']);
                    picker.dispatchEvent(new Event('change'));
                    document.querySelector('.flow-open-item').click();
                    """);
            waitFor(app, "document.querySelector('#detail-panel[open] #detail h3') !== null");
            evaluate(app, "document.getElementById('detail-close').click();");
            waitFor(app, "document.activeElement.matches('.flow-open-item')");
            evaluate(app, "document.getElementById('view-deck-btn').click();");
            waitFor(app, "!document.getElementById('deck-view').hidden && document.getElementById('flow-view').hidden");
        }
    }

    @Test
    public void remoteModeRejectsInvalidLinkAndPublicEndpoint() throws InterruptedException {
        try (WidgetActivity app = new WidgetActivity()) {
            waitFor(app, "!!window.OrcaAndroidTransport && !document.getElementById('mode-switch').hidden");
            evaluate(app, "document.getElementById('command-menu-toggle').click(); document.getElementById('mode-switch').click();");
            waitFor(app, "location.search === '?mode=remote' && !document.getElementById('remote-connect').hidden");
            evaluate(app, """
                    document.getElementById('pair-code').value = 'invalid';
                    document.getElementById('pair-submit').click();
                    """);
            waitFor(app, "document.getElementById('pair-feedback').textContent.includes('런타임 페어링 링크')");
            evaluate(app, """
                    const bridge = window.OrcaAndroidTransport;
                    bridge.onmessage = ({data}) => { window.bridgeVerdict = JSON.parse(data).kind; };
                    bridge.postMessage(JSON.stringify({
                      kind: 'open', id: '00000000-0000-4000-8000-000000000000',
                      endpoint: 'ws://203.0.113.1:6768/'
                    }));
                    """);
            waitFor(app, "window.bridgeVerdict === 'failed'");
        }
    }

    @Test
    public void keepsSelectedLanguageAcrossTabsModesAndActivityRestart() throws InterruptedException {
        try (WidgetActivity app = new WidgetActivity()) {
            waitFor(app, "document.querySelectorAll('.item-row').length === 6");
            evaluate(app, """
                    document.getElementById('command-menu-toggle').click(); document.getElementById('settings-open').click();
                    document.getElementById('tab-btn-display').click();
                    document.getElementById('lang-ko-btn').click();
                    document.getElementById('tab-btn-connection').click();
                    """);
            waitFor(app, """
                    document.documentElement.lang === 'ko' &&
                    document.getElementById('settings-title').textContent === '연결 및 환경 설정'
                    """);
            evaluate(app, "document.getElementById('command-menu-toggle').click(); document.getElementById('mode-switch').click();");
            waitFor(app, "location.search === '?mode=remote' && document.documentElement.lang === 'ko'");
            openUsbMode(app);
            waitFor(app, "document.documentElement.lang === 'ko'");
            app.recreate();
            waitFor(app, "location.search === '?mode=usb' && document.documentElement.lang === 'ko'");
            evaluate(app, "document.getElementById('command-menu-toggle').click(); document.getElementById('mode-switch').click();");
            waitFor(app, "document.querySelectorAll('.item-row').length === 6 && document.documentElement.lang === 'ko'");
            evaluate(app, """
                    document.getElementById('command-menu-toggle').click(); document.getElementById('settings-open').click();
                    document.getElementById('tab-btn-display').click();
                    document.getElementById('lang-en-btn').click();
                    document.getElementById('settings-close').click();
                    document.getElementById('view-flow-btn').click();
                    """);
            waitFor(app, """
                    document.documentElement.lang === 'en' &&
                    !document.getElementById('flow-view').hidden &&
                    document.getElementById('refresh').textContent === 'Refresh'
                    """);
            evaluate(app, "document.getElementById('view-deck-btn').click();");
        }
        try (WidgetActivity app = new WidgetActivity()) {
            waitFor(app, "document.querySelectorAll('.item-row').length === 6 && document.documentElement.lang === 'en'");
        }
    }

    @Test
    public void storesPairingEncryptedAndReopensRemoteMode() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        var settings = context.getSharedPreferences("orca_pairing", Context.MODE_PRIVATE);
        String fixture = "synthetic-android-pairing-sample";
        try {
            AndroidPairingStore store = new AndroidPairingStore(context);
            assertTrue(store.save(fixture));
            assertFalse(settings.getString("credential", "").contains(fixture));
            assertEquals(fixture, new AndroidPairingStore(context).load());
            try (WidgetActivity app = new WidgetActivity()) {
                waitFor(app, "location.search === '?mode=remote' && !document.getElementById('remote-connect').hidden");
            }
            assertTrue(store.clear());
            assertFalse(store.hasCredential());
        } finally {
            settings.edit().remove("credential").commit();
        }
    }

    @Test
    public void usbModeSwitchesCleanlyAndRejectsNonLoopbackFetch() throws InterruptedException {
        try (WidgetActivity app = new WidgetActivity()) {
            openUsbMode(app);
            evaluate(app, """
                    const bridge = window.OrcaAndroidTransport;
                    bridge.onmessage = ({data}) => { window.usbVerdict = JSON.parse(data).kind; };
                    bridge.postMessage(JSON.stringify({
                      kind: 'usbFetch',
                      id: '00000000-0000-4000-8000-000000000001',
                      method: 'GET',
                      url: 'http://203.0.113.1:18765/api/health'
                    }));
                    """);
            waitFor(app, "window.usbVerdict === 'failed'");
        }
    }

    @Test
    public void manuallyConnectsAndReconnectsToUsbBridge() throws InterruptedException {
        String token = InstrumentationRegistry.getArguments().getString("usbTestToken");
        assertTrue("Start the token-protected demo USB bridge before running this test", token != null && !token.isEmpty());
        try (WidgetActivity app = new WidgetActivity()) {
            openUsbMode(app);
            connectUsbBridge(app, token);
            app.recreate();
            waitFor(app, """
                    location.search === '?mode=usb' &&
                    document.getElementById('demo-badge').dataset.state === 'connected' &&
                    document.querySelectorAll('.item-row').length === 6
                    """);
            evaluate(app, "document.getElementById('view-flow-btn').click();");
            waitFor(app, """
                    JSON.parse(document.getElementById('flow-item').value)[1] === 'b-4' &&
                    document.querySelector('.flow-nested .flow-node-title').textContent === 'Verify alert thresholds'
                    """);
            evaluate(app, "document.getElementById('view-deck-btn').click();");
            if ("true".equals(InstrumentationRegistry.getArguments().getString("usbLinkCycle"))) {
                evaluate(app, "document.querySelector('.item-row').click();");
                waitFor(app, "!!document.querySelector('#detail input[name=choice]')");
                Log.i("OrcaUsbTest", "remove-reverse");
                waitFor(app, """
                        document.getElementById('demo-badge').dataset.state === 'waiting' &&
                        !document.getElementById('workspace-shell').hidden &&
                        document.querySelectorAll('.item-row').length === 6 &&
                        document.querySelector('#detail input[name=choice]').disabled
                        """);
                Log.i("OrcaUsbTest", "restore-reverse");
                waitFor(app, """
                        document.getElementById('demo-badge').dataset.state === 'connected' &&
                        document.querySelectorAll('.item-row').length === 6 &&
                        !!document.querySelector('#detail input[name=choice]:not([disabled])')
                        """);
                evaluate(app, "document.getElementById('detail-close').click();");
            }
            evaluate(app, "document.getElementById('disconnect-button').click();");
            waitFor(app, """
                    !document.getElementById('usb-connect').hidden &&
                    document.getElementById('remote-connect').hidden &&
                    document.getElementById('workspace-shell').hidden &&
                    document.querySelectorAll('.item-row').length === 0
                    """);
            app.recreate();
            waitFor(app, """
                    location.search === '?mode=usb' &&
                    !document.getElementById('usb-connect').hidden &&
                    !document.getElementById('usb-submit').disabled
                    """);
            evaluate(app, "window.orcaConnection.status().then(status => { window.usbPaused = status.address === null; });");
            waitFor(app, "window.usbPaused === true");
            connectUsbBridge(app, token);
            evaluate(app, "document.querySelector('.item-row[data-status=needs_you]').click();");
            waitFor(app, "!!document.querySelector('.reply-submit:disabled')");
            evaluate(app, "document.querySelector('.reply-options input[name=choice]').click();");
            waitFor(app, "!!document.querySelector('.reply-submit:not([disabled])')");
            evaluate(app, "document.querySelector('.reply-submit').click();");
            waitFor(app, """
                    document.getElementById('notice').textContent.includes('Demo change confirmed') &&
                    document.querySelector('#detail .status').dataset.status === 'in_progress'
                    """);
        }
    }

    @Test
    public void submitsAReplyToAnOrcaRuntimeThroughUsb() throws InterruptedException {
        var args = InstrumentationRegistry.getArguments();
        String token = args.getString("orcaUsbToken");
        String itemTitle = args.getString("orcaUsbItemTitle");
        assumeTrue("Requires an isolated Orca runtime with a pending synthetic Item", token != null && itemTitle != null);
        try (WidgetActivity app = new WidgetActivity()) {
            openUsbMode(app);
            evaluate(app, "document.getElementById('usb-token').value = " + JSONObject.quote(token) + ";"
                    + "document.getElementById('usb-submit').click();");
            String item = "[...document.querySelectorAll('.item-row[data-status=needs_you]')]"
                    + ".find(row => row.textContent.includes(" + JSONObject.quote(itemTitle) + "))";
            waitFor(app, "!!(" + item + ")");
            evaluate(app, item + ".click();");
            waitFor(app, "!!document.querySelector('.reply-submit:disabled')");
            assertEquals("true", evaluate(app, "return !document.getElementById('item-status-form');"));
            evaluate(app, "document.querySelector('.reply-options input[name=choice]').click();");
            waitFor(app, "!!document.querySelector('.reply-submit:not([disabled])')");
            evaluate(app, "document.querySelector('.reply-submit').click();");
            waitFor(app, "document.querySelector('#detail .status').dataset.status === 'in_progress'");
        }
    }

    private static void openUsbMode(WidgetActivity app) throws InterruptedException {
        waitFor(app, "!!window.OrcaAndroidTransport && !document.getElementById('usb-mode-switch').hidden");
        evaluate(app, "document.getElementById('command-menu-toggle').click(); document.getElementById('usb-mode-switch').click();");
        waitFor(app, """
                location.search === '?mode=usb' &&
                !document.getElementById('usb-connect').hidden &&
                !document.getElementById('usb-submit').disabled
                """);
    }

    private static void connectUsbBridge(WidgetActivity app, String token) throws InterruptedException {
        evaluate(app, "document.getElementById('usb-token').value = " + JSONObject.quote(token) + ";"
                + "document.getElementById('usb-submit').click();");
        waitFor(app, """
                !document.getElementById('workspace-shell').hidden &&
                document.getElementById('demo-badge').textContent.includes('USB') &&
                document.querySelectorAll('.item-row').length === 6
                """);
    }

    private static void waitFor(WidgetActivity app, String condition) throws InterruptedException {
        long deadline = SystemClock.elapsedRealtime() + UI_TIMEOUT_MS;
        do {
            if ("true".equals(evaluate(app, "return (" + condition + ");", deadline))) return;
            long remainingMs = deadline - SystemClock.elapsedRealtime();
            if (remainingMs > 0) Thread.sleep(Math.min(250, remainingMs));
        } while (SystemClock.elapsedRealtime() < deadline);
        fail("Android Widget demo did not reach the expected state: " + condition);
    }

    private static String evaluate(WidgetActivity app, String script) throws InterruptedException {
        return evaluate(app, script, SystemClock.elapsedRealtime() + UI_TIMEOUT_MS);
    }

    private static String evaluate(WidgetActivity app, String script, long deadline) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        app.onActivity(activity -> {
            WebView view = activity.findViewById(R.id.widget_webview);
            view.evaluateJavascript("(() => {" + script + "})()", value -> {
                result.set(value);
                done.countDown();
            });
        });
        long remainingMs = Math.max(0, deadline - SystemClock.elapsedRealtime());
        assertTrue("Widget WebView did not respond before the test deadline", done.await(remainingMs, TimeUnit.MILLISECONDS));
        return result.get();
    }

    private static final class WidgetActivity implements AutoCloseable {
        private final ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class);

        void onActivity(ActivityScenario.ActivityAction<MainActivity> action) {
            // A WebView animation can keep the main queue from becoming idle.
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> scenario.onActivity(action));
        }

        void recreate() {
            scenario.recreate();
        }

        @Override
        public void close() throws InterruptedException {
            CountDownLatch destroyed = new CountDownLatch(1);
            AtomicReference<MainActivity> closing = new AtomicReference<>();
            var lifecycle = ActivityLifecycleMonitorRegistry.getInstance();
            ActivityLifecycleCallback callback = (activity, stage) -> {
                if (activity == closing.get() && stage == Stage.DESTROYED) destroyed.countDown();
            };
            lifecycle.addLifecycleCallback(callback);
            try {
                // Wait for framework teardown so AndroidX Test does not launch EmptyActivity to stop the app.
                onActivity(activity -> {
                    closing.set(activity);
                    activity.finish();
                });
                assertTrue("Widget Activity did not finish", destroyed.await(UI_TIMEOUT_MS, TimeUnit.MILLISECONDS));
            } finally {
                lifecycle.removeLifecycleCallback(callback);
            }
            scenario.close();
        }
    }
}
