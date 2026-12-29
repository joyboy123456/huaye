package com.xmyin.huaye.tablet;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class Service {
    static final class Failure extends Exception {
        Failure(String reason) { super(reason); }
    }
    private static final String CLOUD = "https://huaye.xmyin.com";
    private static final String ALIAS = "huaye.llm";
    private static final String STORE = "AndroidKeyStore";
    private final SharedPreferences preferences;
    private final ConcurrentHashMap<Integer,HttpsURLConnection> requests = new ConcurrentHashMap<>();
    private volatile String session;

    Service(Context context) {
        preferences = context.getSharedPreferences("model", Context.MODE_PRIVATE);
    }

    private SecretKey deviceKey() throws Exception {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private String config() throws Exception {
        if (!preferences.contains("url")) return "null";
        return new JSONObject().put("url", preferences.getString("url", ""))
            .put("model",preferences.getString("model","")).put("hasKey", preferences.contains("token")).toString();
    }

    private String configure(JSONObject data) throws Exception {
        String url = data.getString("url");
        URI uri = new URI(url);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
            || uri.getQuery() != null || uri.getFragment() != null || !uri.getPath().endsWith("/chat/completions"))
            throw new Failure("请填写有效 HTTPS 地址");
        String key = data.getString("key");
        if (key.length()>4096 || key.contains("\n") || key.contains("\r")) throw new Failure("密钥格式有误");
        SharedPreferences.Editor edit = preferences.edit().putString("url", url).putString("model", data.getString("model"));
        if (!key.isEmpty()) {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, deviceKey());
            cipher.updateAAD(url.getBytes(StandardCharsets.UTF_8));
            edit.putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
            edit.putString("token", Base64.encodeToString(cipher.doFinal(key.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
        } else if (!data.optBoolean("keep") || !url.equals(preferences.getString("url", ""))) {
            edit.remove("iv").remove("token");
        }
        if (!edit.commit()) throw new Failure("配置未能保存");
        return config();
    }

    private String keyFor(String url) throws Exception {
        if (!preferences.contains("token")) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        byte[] iv = Base64.decode(preferences.getString("iv",""), Base64.NO_WRAP);
        cipher.init(Cipher.DECRYPT_MODE, deviceKey(), new GCMParameterSpec(128, iv));
        cipher.updateAAD(url.getBytes(StandardCharsets.UTF_8));
        byte[] secret = cipher.doFinal(Base64.decode(preferences.getString("token",""), Base64.NO_WRAP));
        return new String(secret, StandardCharsets.UTF_8);
    }

    String call(int id, String method, JSONObject data) throws Exception {
        switch (method) {
            case "model": return config();
            case "configure": return configure(data);
            case "clear":
                if (!preferences.edit().clear().commit()) throw new Failure("无法移除配置");
                return "true";
            case "chat":
                String url = preferences.getString("url","");
                if (url.isEmpty()) throw new Failure("请先配置模型");
                JSONObject chat = new JSONObject().put("model", preferences.getString("model",""))
                    .put("messages", data.getJSONArray("messages")).put("stream",false);
                return send(id, url, method, chat.toString(), keyFor(url));
            case "signedIn": return session == null ? "false" : "true";
            case "login":
                String form = "username=" + URLEncoder.encode(data.getString("username"),"UTF-8")
                    + "&password=" + URLEncoder.encode(data.getString("password"),"UTF-8");
                return send(id, CLOUD+"/login", method, form, "");
            case "list": return send(id,CLOUD+"/api/list",method,null,"");
            case "open":
                String board = data.getString("id");
                if (!board.matches("[a-zA-Z][a-zA-Z0-9_-]{0,62}")) throw new Failure("画稿编号无效");
                return send(id,CLOUD+"/api/open?id="+board,method,null,"");
            case "save": return send(id,CLOUD+"/api/save",method,data.toString(),"");
            case "logout":
                try { return send(id,CLOUD+"/logout",method,"{}",""); }
                finally { session = null; }
            default: throw new Failure("未支持的操作");
        }
    }

    private String send(int id, String url, String method, String payload, String key) throws Exception {
        boolean chat = method.equals("chat"), login = method.equals("login");
        HttpsURLConnection conn = (HttpsURLConnection)new URL(url).openConnection();
        requests.put(id,conn);
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(chat ? 85000 : 30000);
            if (chat) {
                if (!key.isEmpty()) conn.setRequestProperty("Authorization","Bearer "+key);
            } else {
                if (!login) {
                    if (session == null) throw new Failure("请登录画页");
                    conn.setRequestProperty("Cookie",session);
                }
                conn.setRequestProperty("Origin",CLOUD);
                conn.setRequestProperty("X-Huaye","canvas");
            }
            if (payload != null) {
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type",login?"application/x-www-form-urlencoded":"application/json");
                byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = conn.getOutputStream()) { out.write(bytes); }
            }
            int status = conn.getResponseCode();
            if (login && status == 303) {
                String header = conn.getHeaderField("Set-Cookie");
                if (header == null || !header.startsWith("__Host-Huaye=")) throw new Failure("登录会话无效");
                session = header.split(";",2)[0];
                return "true";
            }
            if (method.equals("logout") && status == 303) return "true";
            if (status == 401 && !chat) {
                session = null;
                throw new Failure(login?"账号或密码错误":"登录已过期，请重新登录");
            }
            if (method.equals("save") && (status==409 || status==400))
                throw new Failure("云端版本已变化或画稿不合法。请下载最新副本核对，本机稿件已保留。");
            if (status != 200 || login) throw new Failure((chat?"模型":"画页")+"请求失败 · HTTP "+status);
            int limit = chat ? 1024*1024 : 24*1024*1024;
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                byte[] chunk = new byte[16384];
                int n;
                while ((n = in.read(chunk)) != -1) {
                    if (buffer.size()+n>limit) throw new Failure("服务返回内容过大");
                    buffer.write(chunk,0,n);
                }
                return buffer.toString("UTF-8");
            }
        } finally {
            requests.remove(id);
            conn.disconnect();
        }
    }

    void cancel(int id) {
        HttpsURLConnection conn = requests.remove(id);
        if (conn != null) conn.disconnect();
    }

    void shutdown() {
        for (int id : requests.keySet()) cancel(id);
    }
}
