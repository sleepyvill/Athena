package app.athenavoice.companion;

import android.Manifest;
import android.content.Intent;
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
    private static final String SETUP = "https://setup.athena.invalid";
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private String pendingShare;

    private static String shareText(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return null;
        if (!"text/plain".equals(intent.getType())) return null;
        CharSequence value = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (value == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0)
            value = intent.getClipData().getItemAt(0).coerceToText(null);
        if (value == null) return null;
        String text = value.toString().trim();
        return text.isEmpty() ? null : text.substring(0, Math.min(text.length(), 20000));
    }
    private void deliverShare() {
        if (pendingShare == null || server == null || web.getUrl() == null ||
            !server.equals(origin(Uri.parse(web.getUrl())))) return;
        String text = pendingShare;
        pendingShare = null;
        try {
            String encoded = android.util.Base64.encodeToString(text.getBytes("UTF-8"), android.util.Base64.NO_WRAP);
            web.evaluateJavascript("(function(){try{var t=decodeURIComponent(escape(atob('" + encoded +
                "')));if(window.__athenaShare)window.__athenaShare(t);}catch(e){}})()", null);
        } catch (Exception ignored) {}
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String text = shareText(intent);
        if (text != null) {
            pendingShare = text;
            deliverShare();
        }
    }
    private void finishPicker(Uri uri) {
        ValueCallback<Uri[]> pendingFile=chooser;
        chooser=null;
        if(pendingFile!=null) pendingFile.onReceiveValue(uri==null?null:new Uri[]{uri});
    }
    @Override protected void onActivityResult(int code,int result,Intent intent) {
        super.onActivityResult(code,result,intent);
        if(code!=42)return;
        Uri uri=result==RESULT_OK && intent!=null ? intent.getData() : null;
        finishPicker(uri!=null && "content".equals(uri.getScheme()) ? uri : null);
    }
    private final Runnable timeout = () -> setup(true);
    private void startConnection(String next) {
        server = next;
        approved.clear();
        web.removeCallbacks(timeout);
        web.postDelayed(timeout, 12000);
    }
    private String landing, server, pin;

    private boolean matchesPin(android.net.http.SslError error) {
        if (pin == null || server == null || !server.equals(origin(Uri.parse(error.getUrl()))) ||
            error.getPrimaryError() != android.net.http.SslError.SSL_UNTRUSTED) return false;
        try {
            byte[] der;
            if (Build.VERSION.SDK_INT >= 29) {
                der = error.getCertificate().getX509Certificate().getEncoded();
            } else {
                der = android.net.http.SslCertificate.saveState(error.getCertificate()).getByteArray("x509-certificate");
            }
            if (der == null) return false;
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest(der);
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) hex.append(String.format(java.util.Locale.ROOT,"%02x", b & 255));
            return pin.equals(hex.toString());
        } catch (Exception invalid) { return false; }
    }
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
        web.removeCallbacks(timeout);
        cancelPermission();
        approved.clear();
        finishPicker(null);
        web.clearSslPreferences();
        pin = null;
        server = null;
        web.stopLoading();
        if (landing == null) {
            try (InputStream in = getAssets().open("connect.html");
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[16384];
                int n;
                while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
                landing = out.toString("UTF-8");
            } catch (IOException e) { throw new IllegalStateException(e); }
        }
        String saved = getPreferences(0).getString("server", "");
        String safe = origin(Uri.parse(saved));
        String html = landing.replace("__ADDRESS__", safe == null ? "" : safe)
                             .replace("__FAILED__", failed ? "yes" : "no");
        web.loadDataWithBaseURL(SETUP + "/", html, "text/html", "UTF-8", null);
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        pendingShare = shareText(getIntent());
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
        s.setUserAgentString(s.getUserAgentString() + " AthenaCompanion/1.4");
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri url = req.getUrl();
                if (!req.isForMainFrame()) return true;
                if ("athena-setup://change".equals(url.toString())) {
                    getPreferences(0).edit().remove("server").remove("pin").apply();
                    web.post(() -> setup(false));
                    return true;
                }
                String next = origin(url);
                if (next == null || SETUP.equals(next)) return true;
                String part = url.getEncodedFragment();
                if (part != null && !part.matches("pair=[0-9]{8}(&pin=[a-f0-9]{64})?")) return true;
                if (!(next + "/" + (part == null ? "" : "#" + part)).equals(url.toString())) return true;
                if (server == null) {
                    pin = part != null && part.contains("&pin=") ? part.substring(part.indexOf("&pin=")+5) : null;
                    if (pin != null && url.getPort()!=47832) { pin=null; return true; }
                    startConnection(next);
                }
                return !next.equals(server);
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (server != null && server.equals(origin(Uri.parse(url)))) {
                    web.removeCallbacks(timeout);
                    getPreferences(0).edit().putString("server", server).putString("pin",pin).apply();
                    deliverShare();
                }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && server != null) setup(true);
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse res) {
                if (r.isForMainFrame() && server != null) setup(true);
            }
            @Override public void onReceivedSslError(WebView v, SslErrorHandler h, android.net.http.SslError e) {
                if (matchesPin(e)) { h.proceed(); return; }
                h.cancel();
                if (server != null) setup(true);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> result,FileChooserParams params){
                if(server==null || v.getUrl()==null || !server.equals(origin(Uri.parse(v.getUrl()))))return false;
                finishPicker(null);
                chooser=result;
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","audio/*","video/*"});
                try { startActivityForResult(pick,42); }
                catch(android.content.ActivityNotFoundException e) { finishPicker(null); }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest r) {
                String active = server == null ? SETUP : server;
                if (pending != null || !active.equals(origin(r.getOrigin()))) {
                    r.deny(); return;
                }
                ArrayList<String> needed = new ArrayList<>();
                for (String resource : r.getResources()) {
                    if (server != null && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) needed.add(Manifest.permission.RECORD_AUDIO);
                    else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needed.add(Manifest.permission.CAMERA);
                    else { r.deny(); return; }
                }
                if (needed.isEmpty()) { r.deny(); return; }
                if (server == null && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    r.grant(r.getResources());
                    return;
                }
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
                if (server == null) {
                    requestPermissions(needed.toArray(new String[0]), 5);
                    return;
                }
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
        String saved = origin(Uri.parse(getPreferences(0).getString("server", "")));
        if (saved == null || SETUP.equals(saved)) setup(false);
        else {
            pin = getPreferences(0).getString("pin",null);
            startConnection(saved);
            web.loadUrl(saved + "/");
        }
    }
    @Override public void onRequestPermissionsResult(int id, String[] perms, int[] results) {
        super.onRequestPermissionsResult(id,perms,results);
        if (id != 5 || pending == null) return;
        PermissionRequest r = pending;
        pending = null;
        boolean allow = (server == null ? SETUP : server).equals(origin(r.getOrigin())) &&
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
        web.removeCallbacks(timeout);
        finishPicker(null);
        web.destroy();
        super.onDestroy();
    }
}
