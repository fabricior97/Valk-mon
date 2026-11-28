package com.fabricior97.valkmapeditor;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** Editor de mapas do Valkémon: a interface (HTML5 em assets/www) roda num WebView. */
public class MainActivity extends Activity {

    private static final int REQ_FILE = 1001;
    private static final int REQ_PERM = 1002;

    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private volatile boolean jsReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(0xFF14161E);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);

        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCb != null) {
                    fileCb.onReceiveValue(null);
                }
                fileCb = callback;
                String type = "*/*";
                String[] acc = params != null ? params.getAcceptTypes() : null;
                if (acc != null && acc.length > 0 && acc[0] != null && acc[0].startsWith("image/")) {
                    type = "image/*";
                }
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(type);
                try {
                    startActivityForResult(Intent.createChooser(i, "Escolher arquivo"), REQ_FILE);
                } catch (Exception e) {
                    fileCb = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);

        // Android 6 a 9: pede permissão para gravar em Download (Android 10+ não precisa)
        if (Build.VERSION.SDK_INT >= 23 && Build.VERSION.SDK_INT <= 28
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_PERM);
        }

        web.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCb != null) {
            Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            fileCb.onReceiveValue(result);
            fileCb = null;
        }
    }

    /** Ponte JS -> Android: salvar arquivos em Download/ValkMapas e guardar o autosave. */
    private class Bridge {
        @JavascriptInterface
        public void ready() {
            jsReady = true;
        }

        @JavascriptInterface
        public void exit() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            });
        }

        @JavascriptInterface
        public String saveText(String folder, String name, String mime, String text) {
            try {
                return save(folder, name, mime, text.getBytes("UTF-8"));
            } catch (Exception e) {
                return "ERRO: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String saveBase64(String folder, String name, String mime, String b64) {
            try {
                return save(folder, name, mime, Base64.decode(b64, Base64.DEFAULT));
            } catch (Exception e) {
                return "ERRO: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public void putPrivate(String name, String text) {
            try {
                FileOutputStream os = openFileOutput(name, MODE_PRIVATE);
                os.write(text.getBytes("UTF-8"));
                os.close();
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public String getPrivate(String name) {
            try {
                FileInputStream in = openFileInput(name);
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    bo.write(buf, 0, n);
                }
                in.close();
                return bo.toString("UTF-8");
            } catch (Exception e) {
                return "";
            }
        }
    }

    /** Grava em Download/<pasta>/<nome>. Devolve "OK: ..." ou "ERRO: ...". */
    private String save(String folder, String name, String mime, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = getContentResolver();
            String rel = Environment.DIRECTORY_DOWNLOADS + "/" + folder;
            try {
                // apaga a versão anterior com o mesmo nome (se tiver sido criada por este app)
                cr.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                        MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                        new String[]{name, rel + "%"});
            } catch (Exception ignored) {
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, rel);
            Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) {
                return "ERRO: não consegui criar " + name;
            }
            OutputStream os = cr.openOutputStream(uri);
            if (os == null) {
                return "ERRO: não consegui gravar " + name;
            }
            os.write(data);
            os.close();
            return "OK: Download/" + folder + "/" + name;
        }
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_PERM);
                }
            });
            return "ERRO: permita o acesso ao armazenamento e exporte de novo";
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), folder);
        if (!dir.exists() && !dir.mkdirs()) {
            return "ERRO: não consegui criar a pasta Download/" + folder;
        }
        FileOutputStream os = new FileOutputStream(new File(dir, name));
        os.write(data);
        os.close();
        return "OK: Download/" + folder + "/" + name;
    }

    @Override
    public void onBackPressed() {
        if (jsReady && web != null) {
            web.evaluateJavascript("window.ValkEd && ValkEd.back()", null);
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) {
            web.evaluateJavascript("window.ValkEd && ValkEd.autosave()", null);
            web.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
