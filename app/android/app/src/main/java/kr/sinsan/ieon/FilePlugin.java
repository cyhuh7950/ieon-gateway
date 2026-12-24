package kr.sinsan.ieon;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

// F52-j 비서가 만든 파일(앱 안 코드, 새 부품·새 권한 없음): 서버에서 바로 받아 내려받기 폴더에 저장하고 연다.
// 안드로이드 9 이하는 권한 없이 쓸 수 있는 앱 폴더에 저장한다. 끊기면 받다 만 파일을 남기지 않는다. 주소·열쇠는 기록하지 않는다.
@CapacitorPlugin(name = "IeonFile")
public class FilePlugin extends Plugin {
  @PluginMethod
  public void save(PluginCall call) {
    String url = call.getString("url"), token = call.getString("token"), name = safeName(call.getString("name"));
    if (url == null || token == null) { call.reject("failed", "failed"); return; }
    new Thread(() -> {
      HttpURLConnection c = null;
      try {
        c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(false); // 앱 열쇠가 다른 주소로 가지 않게
        c.setConnectTimeout(15000); c.setReadTimeout(60000);
        c.setRequestProperty("Authorization", "Bearer " + token);
        int status = c.getResponseCode();
        if (status != 200) { String code = status == 404 ? "gone" : "failed"; call.reject(code, code); return; }
        Uri uri;
        try (InputStream in = c.getInputStream()) { uri = store(in, name); }
        JSObject r = new JSObject(); r.put("uri", uri.toString()); call.resolve(r);
      } catch (Exception e) {
        call.reject("failed", "failed");
      } finally { if (c != null) c.disconnect(); }
    }).start();
  }

  @PluginMethod
  public void open(PluginCall call) {
    try {
      Uri uri = Uri.parse(call.getString("uri", ""));
      Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, getContext().getContentResolver().getType(uri));
      i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(i); call.resolve();
    } catch (ActivityNotFoundException | SecurityException e) { call.reject("no app", "no_app"); }
  }

  private Uri store(InputStream in, String name) throws IOException {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ContentResolver cr = getContext().getContentResolver();
      ContentValues v = new ContentValues();
      v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, typeOf(name)); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
      Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
      if (uri == null) throw new IOException("no store");
      try {
        try (OutputStream out = cr.openOutputStream(uri)) { copy(in, out); }
        ContentValues done = new ContentValues(); done.put(MediaStore.MediaColumns.IS_PENDING, 0); cr.update(uri, done, null, null);
        return uri;
      } catch (IOException | RuntimeException e) { cr.delete(uri, null, null); throw e; }
    }
    File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
    if (dir == null) throw new IOException("no store");
    File f = new File(dir, name);
    int dot = name.lastIndexOf('.');
    for (int n = 1; f.exists(); n++) f = new File(dir, dot > 0 ? name.substring(0, dot) + " (" + n + ")" + name.substring(dot) : name + " (" + n + ")");
    try { try (OutputStream out = new FileOutputStream(f)) { copy(in, out); } } catch (IOException e) { f.delete(); throw e; }
    return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
  }

  private static void copy(InputStream in, OutputStream out) throws IOException {
    if (out == null) throw new IOException("no store");
    byte[] b = new byte[65536]; int n;
    while ((n = in.read(b)) > 0) out.write(b, 0, n);
  }

  private static String typeOf(String name) {
    int dot = name.lastIndexOf('.');
    String t = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
    return t == null ? "application/octet-stream" : t;
  }

  private static String safeName(String name) {
    String s = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").replaceAll("^\\.+", "_").trim();
    return s.isEmpty() ? "file" : s;
  }
}
