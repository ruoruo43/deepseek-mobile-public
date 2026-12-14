package com.ruoruo43.deepseekmobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebSettings;
import android.webkit.WebView;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int PICK_FILE = 10;
    private static final int RECORD_AUDIO = 11;
    private static final int SAVE_HISTORY = 12;
    private static final int CAPTURE_PHOTO = 13;
    // Request 14 belongs to the GitHub update installer.
    private static final int PICK_OCR_IMAGE = 15;
    private static final int CAMERA_URI_FLAGS =
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final int MAX_PICK_IMAGES = 50;
    private static final int MAX_SHARE_LENGTH = 90_000;
    private static final int MAX_EXPORT_CHUNK = 44_000;

    private WebView web;
    private ApiKeyVault vault;
    private GitHubUpdates githubUpdates;
    private WebMessagePort hostPort;
    private ValueCallback<Uri[]> fileCallback;
    private File capturedPhoto;
    private PermissionRequest audioRequest;
    private int exportRequestId;
    private WebMessagePort exportPort;
    // KeyStore calls and document-provider writes can block on other processes.
    private final ExecutorService keyWorker = Executors.newSingleThreadExecutor();
    private final ExecutorService exportWorker = Executors.newSingleThreadExecutor();
    // Accessed only on exportWorker.
    private OutputStream exportOutput;
    private final ExecutorService imageTextWorker = Executors.newSingleThreadExecutor();
    private Consumer<JSONObject> imageTextResult;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        vault = new ApiKeyVault(this);
        githubUpdates = new GitHubUpdates(this);
        web = new WebView(this);
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debug);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        int night = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        applyAppearance(night == Configuration.UI_MODE_NIGHT_YES);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new LocalWebClient(this));
        web.setWebChromeClient(new BrowserControls());
        setContentView(web);
        web.loadUrl(LocalWebClient.START_URL);
    }

    private void applyAppearance(boolean dark) {
        int surface = dark ? 0xFF10161E : 0xFFFFFFFF;
        web.setBackgroundColor(surface);
        getWindow().setStatusBarColor(surface);
        getWindow().setNavigationBarColor(surface);
        View decor = getWindow().getDecorView();
        int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        int current = decor.getSystemUiVisibility();
        decor.setSystemUiVisibility(dark ? current & ~flags : current | flags);
    }

    void disconnectPage() {
        if (hostPort != null) hostPort.close();
        hostPort = null;
        if (exportPort != null) {
            exportPort = null;
            exportWorker.execute(this::discardExport);
        }
    }

    void connectPage() {
        if (web == null || hostPort != null || isFinishing() || isDestroyed()) return;
        WebMessagePort[] ports = web.createWebMessageChannel();
        hostPort = ports[0];
        hostPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override
            public void onMessage(WebMessagePort port, WebMessage message) {
                if (port == hostPort && LocalWebClient.START_URL.equals(web.getUrl())) {
                    handlePageMessage(message.getData());
                }
            }
        });
        web.postWebMessage(new WebMessage("ds-android-port", new WebMessagePort[]{ports[1]}),
                Uri.parse(LocalWebClient.APP_ORIGIN));
    }

    private void handlePageMessage(String body) {
        int id = 0;
        try {
            if (body == null || body.length() > 600_000) return;
            JSONObject request = new JSONObject(body);
            id = request.getInt("id");
            if (id <= 0) return;
            int requestId = id;
            WebMessagePort sourcePort = hostPort;
            String value = request.isNull("value") ? null : request.getString("value");
            switch (request.getString("method")) {
                case "key.read":
                    dispatchIo(keyWorker, sourcePort, requestId, vault::read);
                    break;
                case "key.write":
                    dispatchIo(keyWorker, sourcePort, requestId, () -> {
                        vault.write(value);
                        return null;
                    });
                    break;
                case "github.release.check":
                    githubUpdates.check(result -> reply(sourcePort, requestId, true, result));
                    break;
                case "github.release.download":
                    githubUpdates.download(value, result -> reply(sourcePort, requestId, true, result));
                    break;
                case "github.release.install":
                    reply(id, true, githubUpdates.install(value));
                    break;
                case "ocr.pick":
                    pickImageForText(result -> reply(sourcePort, requestId, true, result));
                    break;
                case "appearance.theme":
                    applyAppearance("dark".equals(value));
                    reply(id, true, null);
                    break;
                case "appearance.restoreZoom":
                case "appearance.textZoom":
                    setTextZoom(sourcePort, requestId, Integer.parseInt(value),
                            "appearance.restoreZoom".equals(request.getString("method")));
                    break;
                case "share.text":
                    if (value == null || value.trim().isEmpty() || value.length() > MAX_SHARE_LENGTH) {
                        throw new IllegalArgumentException("Invalid share text");
                    }
                    Intent share = new Intent(Intent.ACTION_SEND);
                    share.setType("text/plain");
                    share.putExtra(Intent.EXTRA_TEXT, value);
                    startActivity(Intent.createChooser(share, null));
                    reply(id, true, null);
                    break;
                case "export.pick":
                    pickDocumentDestination(id, value);
                    break;
                case "export.chunk":
                    if (sourcePort != exportPort || value == null || value.length() > MAX_EXPORT_CHUNK) {
                        throw new IOException("Invalid export chunk");
                    }
                    dispatchIo(exportWorker, sourcePort, requestId, () -> {
                        if (exportOutput == null) throw new IOException("Document is closed");
                        exportOutput.write(Base64.decode(value, Base64.NO_WRAP));
                        return null;
                    });
                    break;
                case "export.close":
                    if (sourcePort != exportPort) throw new IOException("Document is closed");
                    exportPort = null;
                    dispatchIo(exportWorker, sourcePort, requestId, () -> {
                        closeExport();
                        return null;
                    });
                    break;
                default:
                    reply(id, false, null);
            }
        } catch (Exception e) {
            if (id > 0) reply(id, false, null);
        }
    }

    // WebView localStorage may not flush if Android kills the process immediately after a change.
    private void setTextZoom(WebMessagePort source, int id, int requested, boolean restoring) {
        if (requested != 90 && requested != 100 && requested != 115 && requested != 130) {
            throw new IllegalArgumentException("Invalid text zoom");
        }
        keyWorker.execute(() -> {
            SharedPreferences appearance = getSharedPreferences("appearance", MODE_PRIVATE);
            int percent = restoring ? appearance.getInt("textZoom", requested) : requested;
            boolean saved = restoring || appearance.edit().putInt("textZoom", percent).commit();
            runOnUiThread(() -> {
                if (source != hostPort || web == null) return;
                if (saved) {
                    float scale = getResources().getConfiguration().fontScale;
                    web.getSettings().setTextZoom(Math.round(percent * scale));
                }
                reply(source, id, saved, percent);
            });
        });
    }

    private void dispatchIo(ExecutorService worker, WebMessagePort port, int id, Callable<Object> task) {
        worker.execute(() -> {
            try {
                Object result = task.call();
                runOnUiThread(() -> reply(port, id, true, result));
            } catch (Exception e) {
                runOnUiThread(() -> reply(port, id, false, null));
            }
        });
    }

    private void reply(int id, boolean ok, Object value) {
        reply(hostPort, id, ok, value);
    }

    private void reply(WebMessagePort port, int id, boolean ok, Object value) {
        if (port == null || port != hostPort) return;
        try {
            JSONObject reply = new JSONObject();
            reply.put("id", id);
            reply.put("ok", ok);
            reply.put("value", value == null ? JSONObject.NULL : value);
            port.postMessage(new WebMessage(reply.toString()));
        } catch (JSONException | IllegalStateException e) {
            // The page may already have closed. Never log message contents.
        }
    }

    void openExternalLink(Uri destination) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, destination);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            // The APK does not load external pages into its WebView as a fallback.
        }
    }

    private void pickDocumentDestination(int id, String value) throws JSONException {
        if (exportRequestId != 0 || exportPort != null || value == null || value.length() > 800) {
            throw new IllegalArgumentException("Invalid document export");
        }
        JSONObject document = new JSONObject(value);
        String filename = document.getString("filename");
        String type = document.getString("type");
        if (filename.trim().isEmpty() || filename.length() > 160
                || filename.contains("/") || filename.contains("\\") || !type.matches("[\\w.+-]+/[\\w.+-]+")) {
            throw new IllegalArgumentException("Invalid document name or type");
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type)
                .putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(picker, SAVE_HISTORY);
        exportRequestId = id;
        exportPort = hostPort;
    }

    private void discardExport() {
        try {
            closeExport();
        } catch (IOException ignored) {
            // The original page is already gone.
        }
    }

    private void closeExport() throws IOException {
        OutputStream output = exportOutput;
        exportOutput = null;
        if (output != null) output.close();
    }

    private void openPhotoPicker(int requestCode, boolean multiple) {
        if (Build.VERSION.SDK_INT >= 33) {
            Intent photoPicker = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            if (multiple) {
                photoPicker.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX,
                        Math.min(MAX_PICK_IMAGES, MediaStore.getPickImagesMaxLimit()));
            }
            try {
                startActivityForResult(photoPicker, requestCode);
                return;
            } catch (ActivityNotFoundException e) {
                // Some devices use the system document picker for photos.
            }
        }
        Intent documents = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        startActivityForResult(documents, requestCode);
    }

    private void pickImageForText(Consumer<JSONObject> finish) {
        if (imageTextResult != null || fileCallback != null) {
            finish.accept(ImageTextRecognition.status("busy"));
            return;
        }
        imageTextResult = finish;
        try {
            openPhotoPicker(PICK_OCR_IMAGE, false);
        } catch (ActivityNotFoundException | SecurityException e) {
            finishImageText(ImageTextRecognition.status("failed"));
        }
    }

    private void finishImageText(JSONObject result) {
        Consumer<JSONObject> finish = imageTextResult;
        imageTextResult = null;
        if (finish != null) finish.accept(result);
    }

    private void openCamera() throws IOException {
        capturedPhoto = CapturedPhotoProvider.createPhoto(this);
        Uri photo = CapturedPhotoProvider.uriFor(this, capturedPhoto);
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, photo)
                .addFlags(CAMERA_URI_FLAGS);
        camera.setClipData(ClipData.newRawUri("Captured photo", photo));
        startActivityForResult(camera, CAPTURE_PHOTO);
    }

    private File takeCapturedPhoto() {
        File photo = capturedPhoto;
        capturedPhoto = null;
        if (photo != null) revokeUriPermission(CapturedPhotoProvider.uriFor(this, photo), CAMERA_URI_FLAGS);
        return photo;
    }

    private void notifyCameraFailure() {
        if (web == null) return;
        web.evaluateJavascript(
                "window.dispatchEvent(new Event('ds-android-camera-failed'))", null);
    }

    private void finishFileChoice(Uri[] uris) {
        ValueCallback<Uri[]> callback = fileCallback;
        fileCallback = null;
        if (callback != null) callback.onReceiveValue(uris);
    }

    private void addPickedUri(ArrayList<Uri> files, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme())
                && !CapturedPhotoProvider.authority(this).equals(uri.getAuthority())) {
            files.add(uri);
        }
    }

    private Uri[] pickedContent(int result, Intent data) {
        if (result != RESULT_OK || data == null) return null;
        ArrayList<Uri> files = new ArrayList<>();
        ClipData picks = data.getClipData();
        if (picks == null) {
            addPickedUri(files, data.getData());
        } else {
            for (int index = 0; index < picks.getItemCount(); index++) {
                addPickedUri(files, picks.getItemAt(index).getUri());
            }
        }
        return files.isEmpty() ? null : files.toArray(new Uri[0]);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (githubUpdates.onActivityResult(request)) return;
        if (request == PICK_FILE) {
            finishFileChoice(pickedContent(result, data));
        } else if (request == PICK_OCR_IMAGE && imageTextResult != null) {
            Uri[] images = pickedContent(result, data);
            if (images == null) {
                finishImageText(ImageTextRecognition.status(result == RESULT_OK ? "unreadable" : "cancelled"));
            } else {
                imageTextWorker.execute(() -> {
                    JSONObject recognition = ImageTextRecognition.recognize(getApplicationContext(), images[0]);
                    runOnUiThread(() -> finishImageText(recognition));
                });
            }
        } else if (request == CAPTURE_PHOTO) {
            File photo = takeCapturedPhoto();
            if (result == RESULT_OK && photo != null && photo.length() > 0 && fileCallback != null) {
                finishFileChoice(new Uri[]{CapturedPhotoProvider.uriFor(this, photo)});
            } else {
                if (photo != null) photo.delete();
                if (result == RESULT_OK && fileCallback != null) notifyCameraFailure();
                finishFileChoice(null);
            }
        } else if (request == SAVE_HISTORY && exportRequestId != 0) {
            int id = exportRequestId;
            exportRequestId = 0;
            WebMessagePort port = exportPort;
            if (port == null || port != hostPort) return;
            Uri target = data == null ? null : data.getData();
            if (result != RESULT_OK || target == null || !"content".equals(target.getScheme())) {
                exportPort = null;
                reply(port, id, true, false);
                return;
            }
            exportWorker.execute(() -> {
                try {
                    exportOutput = getContentResolver().openOutputStream(target, "wt");
                    if (exportOutput == null) throw new IOException("Could not open document");
                    runOnUiThread(() -> reply(port, id, true, true));
                } catch (IOException | RuntimeException e) {
                    runOnUiThread(() -> {
                        if (exportPort == port) exportPort = null;
                        reply(port, id, false, null);
                    });
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request == RECORD_AUDIO && audioRequest != null) {
            PermissionRequest pending = audioRequest;
            audioRequest = null;
            if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) {
                pending.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } else {
                pending.deny();
            }
        }
    }

    void rendererStopped(WebView stopped) {
        if (web != stopped) return;
        disconnectPage();
        if (stopped.getParent() instanceof ViewGroup) {
            ((ViewGroup) stopped.getParent()).removeView(stopped);
        }
        web = null;
        stopped.destroy();
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
                .setTitle("对话页面已停止运行")
                .setMessage("重新打开后，可以从会话历史继续查看已保存的内容。")
                .setPositiveButton("重新打开", (dialog, which) -> recreate())
                .setNegativeButton("退出", (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript(
                "window.dispatchEvent(new Event('ds-android-back',{cancelable:true}))",
                consumed -> {
                    if (!"false".equals(consumed) && !isFinishing()) finish();
                });
    }

    @Override
    protected void onDestroy() {
        finishFileChoice(null);
        imageTextResult = null;
        imageTextWorker.shutdownNow();
        File photo = takeCapturedPhoto();
        if (photo != null) photo.delete();
        if (audioRequest != null) audioRequest.deny();
        disconnectPage();
        keyWorker.shutdown();
        exportWorker.shutdown();
        githubUpdates.close();
        if (web != null) {
            if (web.getParent() instanceof ViewGroup) {
                ((ViewGroup) web.getParent()).removeView(web);
            }
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private final class BrowserControls extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null || imageTextResult != null || !LocalWebClient.START_URL.equals(view.getUrl())) {
                callback.onReceiveValue(null);
                return true;
            }
            fileCallback = callback;
            String[] types = params.getAcceptTypes();
            boolean images = types.length == 1 && "image/*".equals(types[0]);
            boolean capture = images && params.isCaptureEnabled();
            try {
                if (capture) {
                    openCamera();
                } else if (images) {
                    openPhotoPicker(PICK_FILE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                } else {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                }
            } catch (ActivityNotFoundException | SecurityException | IOException e) {
                File photo = takeCapturedPhoto();
                if (photo != null) photo.delete();
                finishFileChoice(null);
                if (capture) notifyCameraFailure();
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (audioRequest != null
                    || !LocalWebClient.httpsHost(request.getOrigin(), LocalWebClient.APP_HOST)
                    || !Arrays.equals(request.getResources(),
                        new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE})) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } else {
                audioRequest = request;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, RECORD_AUDIO);
            }
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (audioRequest == request) audioRequest = null;
        }
    }
}
