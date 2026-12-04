package com.workoutevents.agendastaff.movil;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Agenda Staff móvil. Muestra la app web (https://rasekes86.github.io/agenda-staff/pwa/)
 * y le pasa los PDF que llegan desde "Abrir con…" o "Compartir". La app web hace todo
 * lo demás (editor, firmas, notas), así que se actualiza sin reinstalar el APK.
 */
public class MainActivity extends Activity {
    private static final String APP_URL = "https://rasekes86.github.io/agenda-staff/pwa/";
    private static final String APP_HOST = "rasekes86.github.io";
    private static final int FILE_CHOOSER_REQUEST = 4102;
    private static final int MAX_PDF_BYTES = 40 * 1024 * 1024;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private boolean pageReady = false;
    private String pendingPdfBase64;
    private String pendingPdfName;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setBuiltInZoomControls(false);
        settings.setUserAgentString(settings.getUserAgentString() + " AgendaStaffMovil/1.0");

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                // Enlaces externos (correo, teléfono, otras webs) se abren fuera de la app.
                if (APP_HOST.equals(url.getHost()) || "blob".equals(url.getScheme()) || "data".equals(url.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                pageReady = true;
                deliverPendingPdf();
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(intent, FILE_CHOOSER_REQUEST); }
                catch (Exception error) { fileCallback = null; toast("No hay selector de archivos disponible"); }
                return true;
            }
        });

        readPdfFromIntent(getIntent());
        if (state != null) webView.restoreState(state); else webView.loadUrl(APP_URL);
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readPdfFromIntent(intent);
        deliverPendingPdf();
    }

    /** Lee el PDF de "Abrir con…" (ACTION_VIEW) o "Compartir" (ACTION_SEND). */
    private void readPdfFromIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Object extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (extra instanceof Uri) uri = (Uri) extra;
        }
        if (uri == null) return;
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            if (input == null) throw new Exception("sin datos");
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[64 * 1024];
            int read;
            while ((read = input.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
                if (buffer.size() > MAX_PDF_BYTES) throw new Exception("El PDF es demasiado grande");
            }
            pendingPdfBase64 = Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP);
            pendingPdfName = displayName(uri);
        } catch (Exception error) {
            toast("No se pudo abrir el PDF: " + error.getMessage());
        }
        // Que al volver no se reabra el mismo PDF.
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
    }

    private String displayName(Uri uri) {
        String name = null;
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        } catch (Exception ignored) { }
        if (name == null || name.trim().isEmpty()) name = uri.getLastPathSegment();
        if (name == null || name.trim().isEmpty()) name = "documento.pdf";
        return name;
    }

    /** Entrega el PDF a la app web en cuanto está cargada. */
    private void deliverPendingPdf() {
        if (!pageReady || pendingPdfBase64 == null || webView == null) return;
        String script = "(function(b,n){var t=0;(function go(){if(window.AgendaStaffOpenPdf){window.AgendaStaffOpenPdf(b,n);}else if(t++<100){setTimeout(go,200);}})();})("
                + quote(pendingPdfBase64) + "," + quote(pendingPdfName) + ");";
        pendingPdfBase64 = null;
        pendingPdfName = null;
        webView.evaluateJavascript(script, null);
    }

    private static String quote(String value) {
        StringBuilder out = new StringBuilder("'");
        for (char c : value.toCharArray()) {
            if (c == '\\' || c == '\'') out.append('\\').append(c);
            else if (c == '\n') out.append("\\n");
            else if (c == '\r') out.append("\\r");
            else if (c < 0x20 || c == 0x2028 || c == 0x2029) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append('\'').toString();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
        fileCallback = null;
    }

    @Override public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack(); else super.onBackPressed();
    }

    private void toast(String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
    }

    /** Guarda en Descargas/Agenda Staff y devuelve su dirección (o null si falla). */
    private Uri saveToDownloads(String requestedName, String mimeType, byte[] bytes) throws Exception {
        String name = requestedName.replaceAll("[\\\\/:*?\"<>|]", "_");
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Agenda Staff");
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("No se pudo crear el archivo");
            try (OutputStream stream = getContentResolver().openOutputStream(uri)) { stream.write(bytes); }
            return uri;
        }
        File folder = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Agenda Staff");
        if (!folder.exists() && !folder.mkdirs()) throw new Exception("No se pudo crear Descargas/Agenda Staff");
        try (FileOutputStream stream = new FileOutputStream(new File(folder, name))) { stream.write(bytes); }
        return null;
    }

    /** Funciones que la app web puede usar dentro del APK. */
    public class Bridge {
        @JavascriptInterface public boolean isApp() { return true; }

        @JavascriptInterface public void saveBase64File(String name, String mimeType, String encoded) {
            try {
                saveToDownloads(name, mimeType, Base64.decode(encoded, Base64.DEFAULT));
                toast("Guardado en Descargas/Agenda Staff");
            } catch (Exception error) {
                toast("No se pudo guardar: " + error.getMessage());
            }
        }

        @JavascriptInterface public void shareBase64File(String name, String mimeType, String encoded) {
            try {
                Uri uri = saveToDownloads(name, mimeType, Base64.decode(encoded, Base64.DEFAULT));
                if (uri == null) { toast("Guardado en Descargas/Agenda Staff"); return; }
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mimeType);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "Compartir " + name);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(chooser));
            } catch (Exception error) {
                toast("No se pudo compartir: " + error.getMessage());
            }
        }
    }
}
