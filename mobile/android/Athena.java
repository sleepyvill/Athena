package app.athenavoice.companion;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.webkit.*;
import java.io.*;
import java.util.ArrayList;

public final class Athena extends Activity {
    private WebView web;
    private String landing, server;
    private PermissionRequest pending;
    private final java.util.Set<String> approved = new java.util.HashSet<>();

    private static String origin(Uri u) {
        if (u == null || !"https".equals(u.getScheme()) || u.getHost() == null ||
            !u.getHost().matches("[A-Za-z0-9.-]+") || u.getUserInfo() != null ||
            u.getPort() == 47831 || u.getPort() == 0 || u.getPort() > 65535) return null;
        return "https://" + u.getHost() + (u.getPort() < 0 || u.getPort() == 443 ? "" : ":" + u.getPort());
    }
    private void cancelPermission() {
        if (pending != null) pending.deny();
        pending = null;
    }
    private void setup(boolean failed) {
        cancelPermission();
        approved.clear();
        server = null;
        web.stopLoading();
        String saved = getPreferences(0).getString("server", "");
        String safe = origin(Uri.parse(saved));
        String html = landing.replace("__ADDRESS__", safe == null ? "" : safe)
                             .replace("__FAILED__", failed ? "yes" : "no");
        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try (InputStream in = getAssets().open("connect.html");
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
            landing = out.toString("UTF-8");
        } catch (IOException e) { throw new IllegalStateException(e); }
        web = new WebView(this);
        web.setBackgroundColor(0xff0a0919);
        setContentView(web);
        if (Build.VERSION.SDK_INT >= 35) web.setOnApplyWindowInsetsListener((view, insets) -> {
            android.graphics.Insets bounds = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
            view.setPadding(bounds.left,bounds.top,bounds.right,bounds.bottom);
            return insets;
        });
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri url = req.getUrl();
                String next = origin(url);
                if (!req.isForMainFrame() || next == null) return true;
                if (server == null && (next + "/").equals(url.toString())) {
                    server = next;
                    getPreferences(0).edit().putString("server", server).apply();
                }
                return !next.equals(server);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && server != null) setup(true);
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse res) {
                if (r.isForMainFrame() && server != null) setup(true);
            }
            @Override public void onReceivedSslError(WebView v, SslErrorHandler h, android.net.http.SslError e) {
                h.cancel();
                if (server != null) setup(true);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) {
                if (pending != null || server == null || !server.equals(origin(r.getOrigin()))) {
                    r.deny(); return;
                }
                ArrayList<String> needed = new ArrayList<>();
                for (String resource : r.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) needed.add(Manifest.permission.RECORD_AUDIO);
                    else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needed.add(Manifest.permission.CAMERA);
                    else { r.deny(); return; }
                }
                if (needed.isEmpty()) { r.deny(); return; }
                if (approved.containsAll(java.util.Arrays.asList(r.getResources()))) {
                    for (String permission : needed) {
                        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                            r.deny(); return;
                        }
                    }
                    r.grant(r.getResources()); return;
                }
                pending = r;
                String what = needed.size() == 2 ? "camera and microphone" :
                    needed.contains(Manifest.permission.CAMERA) ? "camera" : "microphone";
                new AlertDialog.Builder(Athena.this).setTitle("Allow " + what + "?")
                    .setMessage(server + " wants to use your " + what + ".")
                    .setNegativeButton("Deny", (d,i) -> { if (pending == r) cancelPermission(); })
                    .setOnCancelListener(d -> { if (pending == r) cancelPermission(); })
                    .setPositiveButton("Allow", (d,i) -> {
                        if (pending == r) requestPermissions(needed.toArray(new String[0]), 5);
                    }).show();
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest r) {
                if (pending == r) pending = null;
            }
        });
        setup(false);
    }
    @Override public void onRequestPermissionsResult(int id, String[] perms, int[] results) {
        super.onRequestPermissionsResult(id,perms,results);
        if (id != 5 || pending == null) return;
        PermissionRequest r = pending;
        pending = null;
        boolean allow = server != null && server.equals(origin(r.getOrigin())) &&
            results.length == r.getResources().length;
        for (int result : results) allow &= result == PackageManager.PERMISSION_GRANTED;
        if (allow) {
            java.util.Collections.addAll(approved, r.getResources());
            r.grant(r.getResources());
        } else r.deny();
    }
    @Override public void onBackPressed() {
        if (server == null) super.onBackPressed(); else setup(false);
    }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() {
        cancelPermission();
        web.destroy();
        super.onDestroy();
    }
}
