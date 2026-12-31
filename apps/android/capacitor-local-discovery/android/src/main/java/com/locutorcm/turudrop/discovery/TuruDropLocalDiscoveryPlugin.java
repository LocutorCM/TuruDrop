package com.locutorcm.turudrop.discovery;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.*;
import android.os.ParcelUuid;
import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.UUID;

@CapacitorPlugin(name = "TuruDropLocalDiscovery", permissions = { @Permission(alias = "nearbyWifi", strings = { Manifest.permission.NEARBY_WIFI_DEVICES }), @Permission(alias = "bleScan", strings = { Manifest.permission.BLUETOOTH_SCAN }), @Permission(alias = "bleAdvertise", strings = { Manifest.permission.BLUETOOTH_ADVERTISE }), @Permission(alias = "bleConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }), @Permission(alias = "bleLocation", strings = { Manifest.permission.ACCESS_FINE_LOCATION }) })
public class TuruDropLocalDiscoveryPlugin extends Plugin {
    private static final String TYPE = "_turudrop._tcp.";
    private static final int MAX_SIGNAL = 64 * 1024;
    private static final int MAX_QUEUE = 500;
    private NsdManager nsd;
    private NsdManager.DiscoveryListener discovery;
    private NsdManager.RegistrationListener registration;
    private volatile String ownServiceName;
    private WifiManager.MulticastLock lock;
    private final Map<String, NsdServiceInfo> resolving = new ConcurrentHashMap<>();
    private final Map<String, OutputStream> receiveOutputs = new ConcurrentHashMap<>();
    private final Map<String, Uri> receiveUris = new ConcurrentHashMap<>();
    private final ArrayDeque<JSONObject> inbox = new ArrayDeque<>();
    private ServerSocket server;
    private volatile boolean serving;
    private static final ParcelUuid BLE_SERVICE = new ParcelUuid(UUID.fromString("8f3a7c10-6d2b-4e91-a5c8-545552554452"));
    private BluetoothAdapter bluetooth;
    private String ownBluetoothAddress;
    private BluetoothLeScanner bleScanner;
    private BluetoothLeAdvertiser bleAdvertiser;
    private ScanCallback bleScanCallback;
    private AdvertiseCallback bleAdvertiseCallback;
    private final Map<String, String> blePeers = new ConcurrentHashMap<>();

    @Override public void load() {
        nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
    }

    private boolean hasAndroidPermission(String permission) { return Build.VERSION.SDK_INT < 23 || getContext().checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED; }
    private void withBlePermissions(PluginCall call, boolean scanning) {
        if (Build.VERSION.SDK_INT >= 31) {
            String[] needed = scanning ? new String[] { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT } : new String[] { Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT };
            boolean missing = false; for (String permission : needed) if (!hasAndroidPermission(permission)) missing = true;
            if (missing) { requestPermissionForAliases(scanning ? new String[] {"bleScan", "bleConnect"} : new String[] {"bleAdvertise", "bleConnect"}, call, scanning ? "bleScanPermissionCallback" : "bleAdvertisePermissionCallback"); return; }
        } else if (Build.VERSION.SDK_INT >= 23 && !hasAndroidPermission(Manifest.permission.ACCESS_FINE_LOCATION)) { requestPermissionForAlias("bleLocation", call, scanning ? "bleScanPermissionCallback" : "bleAdvertisePermissionCallback"); return; }
        if (scanning) startBleScan(call); else startBleAdvertise(call);
    }
    @PermissionCallback private void bleScanPermissionCallback(PluginCall call) { if (Build.VERSION.SDK_INT >= 31 && (!hasAndroidPermission(Manifest.permission.BLUETOOTH_SCAN) || !hasAndroidPermission(Manifest.permission.BLUETOOTH_CONNECT))) { call.reject("Permite Bluetooth para buscar dispositivos cercanos."); return; } if (Build.VERSION.SDK_INT < 31 && Build.VERSION.SDK_INT >= 23 && !hasAndroidPermission(Manifest.permission.ACCESS_FINE_LOCATION)) { call.reject("Permite el acceso necesario para detectar Bluetooth."); return; } startBleScan(call); }
    @PermissionCallback private void bleAdvertisePermissionCallback(PluginCall call) { if (Build.VERSION.SDK_INT >= 31 && (!hasAndroidPermission(Manifest.permission.BLUETOOTH_ADVERTISE) || !hasAndroidPermission(Manifest.permission.BLUETOOTH_CONNECT))) { call.reject("Permite Bluetooth para anunciar este dispositivo."); return; } if (Build.VERSION.SDK_INT < 31 && Build.VERSION.SDK_INT >= 23 && !hasAndroidPermission(Manifest.permission.ACCESS_FINE_LOCATION)) { call.reject("Permite el acceso necesario para anunciar Bluetooth."); return; } startBleAdvertise(call); }
    @PluginMethod public void beginReceive(PluginCall call) {
        String name = call.getString("name", "archivo");
        String mime = call.getString("mime", "application/octet-stream");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime == null || mime.trim().isEmpty() ? "*/*" : mime);
        intent.putExtra(Intent.EXTRA_TITLE, name == null || name.trim().isEmpty() ? "archivo" : name);
        startActivityForResult(call, intent, "createReceiveDocumentResult");
    }

    @ActivityCallback private void createReceiveDocumentResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Guardado cancelado por el usuario.");
            return;
        }
        Uri uri = result.getData().getData();
        try {
            OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w");
            if (output == null) throw new IOException("No se pudo abrir el destino seleccionado.");
            String token = UUID.randomUUID().toString();
            receiveOutputs.put(token, output);
            receiveUris.put(token, uri);
            JSObject response = new JSObject();
            response.put("token", token);
            response.put("uri", uri.toString());
            call.resolve(response);
        } catch (Exception error) {
            call.reject("No se pudo crear el archivo en la ubicación elegida.", error);
        }
    }

    @PluginMethod public void appendReceive(PluginCall call) {
        String token = call.getString("token", "");
        String data = call.getString("data", "");
        OutputStream output = receiveOutputs.get(token);
        if (output == null) { call.reject("El destino de guardado ya no está disponible."); return; }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            synchronized (output) { output.write(bytes); }
            call.resolve();
        } catch (Exception error) {
            call.reject("No se pudo escribir el bloque recibido.", error);
        }
    }

    @PluginMethod public void cancelReceive(PluginCall call) {
        String token = call.getString("token", "");
        OutputStream output = receiveOutputs.remove(token);
        Uri uri = receiveUris.remove(token);
        try { if (output != null) output.close(); } catch (Exception ignored) {}
        try { if (uri != null) getContext().getContentResolver().delete(uri, null, null); } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod public void finishReceive(PluginCall call) {
        String token = call.getString("token", "");
        OutputStream output = receiveOutputs.remove(token);
        Uri uri = receiveUris.remove(token);
        if (output == null || uri == null) { call.reject("El archivo de destino no existe."); return; }
        try {
            output.flush();
            output.close();
            JSObject response = new JSObject();
            response.put("uri", uri.toString());
            call.resolve(response);
        } catch (Exception error) {
            call.reject("No se pudo finalizar el archivo guardado.", error);
        }
    }

    @PluginMethod public void startBluetoothDiscovery(PluginCall call) { withBlePermissions(call, true); }
    @PluginMethod public void startBluetoothAdvertising(PluginCall call) { withBlePermissions(call, false); }
    @PluginMethod public void stopBluetoothDiscovery(PluginCall call) { stopBleScan(); call.resolve(); }
    @PluginMethod public void stopBluetoothAdvertising(PluginCall call) { stopBleAdvertise(); call.resolve(); }
    private BluetoothAdapter getBluetoothAdapter() { BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE); return manager == null ? null : manager.getAdapter(); }
    private void startBleScan(PluginCall call) {
        try { bluetooth = getBluetoothAdapter(); if (bluetooth == null || !bluetooth.isEnabled()) { call.reject("Activa Bluetooth para buscar dispositivos TuruDrop."); return; } try { ownBluetoothAddress = bluetooth.getAddress(); } catch (SecurityException ignored) {} bleScanner = bluetooth.getBluetoothLeScanner(); if (bleScanner == null) { call.reject("El escáner Bluetooth LE no está disponible."); return; } if (bleScanCallback != null) { call.resolve(); return; }
            bleScanCallback = new ScanCallback() { @Override public void onScanResult(int callbackType, ScanResult result) { if (ownBluetoothAddress != null && ownBluetoothAddress.equalsIgnoreCase(result.getDevice().getAddress())) return; String name = result.getScanRecord() == null ? null : result.getScanRecord().getDeviceName(); if (name == null || name.trim().isEmpty()) name = result.getDevice().getName(); if (name == null || name.trim().isEmpty()) name = "Dispositivo TuruDrop"; String display = name.replaceFirst("(?i)^TuruDrop\\s*[•:-]?\\s*", "").trim(); if (display.isEmpty()) display = "Dispositivo TuruDrop"; JSObject event = new JSObject(); event.put("name", display); event.put("id", result.getDevice().getAddress()); event.put("source", "bluetooth"); notifyListeners("bluetoothDeviceFound", event); } @Override public void onScanFailed(int errorCode) { JSObject event = new JSObject(); event.put("message", "Bluetooth scan error " + errorCode); notifyListeners("bluetoothError", event); } };
            ScanFilter filter = new ScanFilter.Builder().setServiceUuid(BLE_SERVICE).build(); ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(); bleScanner.startScan(java.util.Collections.singletonList(filter), settings, bleScanCallback); call.resolve();
        } catch (Exception error) { stopBleScan(); call.reject("No se pudo iniciar Bluetooth BLE.", error); }
    }
    private void startBleAdvertise(PluginCall call) {
        try { bluetooth = getBluetoothAdapter(); if (bluetooth == null || !bluetooth.isEnabled()) { call.reject("Activa Bluetooth para anunciar TuruDrop."); return; } bleAdvertiser = bluetooth.getBluetoothLeAdvertiser(); if (bleAdvertiser == null) { call.reject("Este dispositivo no admite anuncios Bluetooth LE."); return; } if (bleAdvertiseCallback != null) { call.resolve(); return; }
            AdvertiseSettings settings = new AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY).setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM).setConnectable(false).setTimeout(0).build(); AdvertiseData data = new AdvertiseData.Builder().addServiceUuid(BLE_SERVICE).setIncludeDeviceName(true).build();
            bleAdvertiseCallback = new AdvertiseCallback() { @Override public void onStartSuccess(AdvertiseSettings actual) { android.util.Log.i("TuruDrop", "BLE advertising active"); } @Override public void onStartFailure(int errorCode) { JSObject event = new JSObject(); event.put("message", "Bluetooth advertise error " + errorCode); notifyListeners("bluetoothError", event); } }; bleAdvertiser.startAdvertising(settings, data, bleAdvertiseCallback); call.resolve();
        } catch (Exception error) { stopBleAdvertise(); call.reject("No se pudo anunciar por Bluetooth BLE.", error); }
    }
    private void stopBleScan() { if (bleScanner != null && bleScanCallback != null) { try { bleScanner.stopScan(bleScanCallback); } catch (Exception ignored) {} } bleScanCallback = null; blePeers.clear(); }
    private void stopBleAdvertise() { if (bleAdvertiser != null && bleAdvertiseCallback != null) { try { bleAdvertiser.stopAdvertising(bleAdvertiseCallback); } catch (Exception ignored) {} } bleAdvertiseCallback = null; }
    @PluginMethod public void startDiscovery(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("nearbyWifi") != PermissionState.GRANTED) {
            requestPermissionForAlias("nearbyWifi", call, "startDiscoveryPermissionCallback");
            return;
        }
        startDiscoveryInternal(call);
    }

    @PermissionCallback private void startDiscoveryPermissionCallback(PluginCall call) {
        if (getPermissionState("nearbyWifi") != PermissionState.GRANTED) {
            call.reject("TuruDrop necesita permiso de dispositivos cercanos para buscar equipos por Wi-Fi.");
            return;
        }
        startDiscoveryInternal(call);
    }

    private void startDiscoveryInternal(PluginCall call) {
        if (discovery != null) { call.resolve(); return; }
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            lock = wifi.createMulticastLock("TuruDrop-NSD");
            lock.setReferenceCounted(false);
            lock.acquire();
            discovery = new NsdManager.DiscoveryListener() {
                public void onDiscoveryStarted(String type) {}
                public void onServiceFound(NsdServiceInfo service) {
                    if (!TYPE.equals(service.getServiceType())) return;
                    String key = service.getServiceName();
                    if (key.equals(ownServiceName)) return;
                    if (resolving.putIfAbsent(key, service) != null) return;
                    if (Build.VERSION.SDK_INT >= 34) {
                        nsd.registerServiceInfoCallback(service, getContext().getMainExecutor(), new NsdManager.ServiceInfoCallback() {
                            public void onServiceInfoCallbackRegistrationFailed(int error) { resolving.remove(key); }
                            public void onServiceUpdated(NsdServiceInfo info) { emit(info); }
                            public void onServiceLost() { resolving.remove(key); notifyListeners("deviceLost", json(key, "", 0)); }
                            public void onServiceInfoCallbackUnregistered() { resolving.remove(key); }
                        });
                    } else {
                        nsd.resolveService(service, new NsdManager.ResolveListener() {
                            public void onResolveFailed(NsdServiceInfo info, int error) { resolving.remove(key); }
                            public void onServiceResolved(NsdServiceInfo info) { emit(info); }
                        });
                    }
                }
                public void onServiceLost(NsdServiceInfo service) {
                    resolving.remove(service.getServiceName());
                    notifyListeners("deviceLost", json(service.getServiceName(), "", 0));
                }
                public void onDiscoveryStopped(String type) {}
                public void onStartDiscoveryFailed(String type, int error) { stopDiscoveryInternal(); }
                public void onStopDiscoveryFailed(String type, int error) { stopDiscoveryInternal(); }
            };
            nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, discovery);
            call.resolve();
        } catch (Exception error) {
            stopDiscoveryInternal();
            call.reject("No se pudo iniciar el descubrimiento Wi-Fi", error);
        }
    }

    @PluginMethod public void stopDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        call.resolve();
    }

    @PluginMethod public void startAdvertising(PluginCall call) {
        String name = call.getString("name", "TuruDrop Android");
        try { BluetoothAdapter adapter = getBluetoothAdapter(); if (adapter != null && adapter.getName() != null && !adapter.getName().trim().isEmpty()) name = adapter.getName().trim(); } catch (SecurityException ignored) {}
        Integer port = call.getInt("port");
        if (port == null || port < 1 || port > 65535) { call.reject("Puerto inválido"); return; }
        if (registration != null) { call.resolve(); return; }
        try {
            server = new ServerSocket();
            server.setReuseAddress(true);
            server.bind(new InetSocketAddress(port));
            serving = true;
            synchronized (inbox) { inbox.clear(); }
            new Thread(() -> {
                while (serving) {
                    try {
                        Socket socket = server.accept();
                        new Thread(() -> handleRequest(socket), "TuruDrop-LAN-Request").start();
                    } catch (IOException error) {
                        if (serving) android.util.Log.e("TuruDrop", "accept", error);
                    }
                }
            }, "TuruDrop-LAN").start();
        } catch (Exception error) {
            call.reject("No se pudo iniciar el servicio de señalización local", error);
            return;
        }
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(name.replaceAll("[^A-Za-z0-9_-]", "-"));
        info.setServiceType(TYPE);
        info.setPort(port);
        registration = new NsdManager.RegistrationListener() {
            public void onServiceRegistered(NsdServiceInfo service) { ownServiceName = service.getServiceName(); call.resolve(); }
            public void onRegistrationFailed(NsdServiceInfo service, int error) {
                registration = null;
                stopServer();
                call.reject("No se pudo publicar el dispositivo: " + error);
            }
            public void onServiceUnregistered(NsdServiceInfo service) { ownServiceName = null; }
            public void onUnregistrationFailed(NsdServiceInfo service, int error) { ownServiceName = null; }
        };
        nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, registration);
    }

    private void handleRequest(Socket socket) {
        try (Socket client = socket;
             InputStream input = new BufferedInputStream(client.getInputStream());
             OutputStream output = new BufferedOutputStream(client.getOutputStream())) {
            String requestLine = readLine(input);
            if (requestLine == null) return;
            String[] first = requestLine.split(" ");
            if (first.length < 2) { reply(output, 400, "Bad request"); return; }
            Map<String, String> headers = new java.util.HashMap<>();
            String line;
            while ((line = readLine(input)) != null && !line.isEmpty()) {
                int split = line.indexOf(':');
                if (split > 0) headers.put(line.substring(0, split).trim().toLowerCase(), line.substring(split + 1).trim());
            }
            String method = first[0];
            String path = first[1].split("\\?", 2)[0];
            if ("OPTIONS".equals(method)) { reply(output, 204, ""); return; }
            if ("GET".equals(method) && "/poll".equals(path)) {
                JSONArray batch = new JSONArray();
                synchronized (inbox) {
                    while (!inbox.isEmpty() && batch.length() < 100) batch.put(inbox.removeFirst());
                }
                reply(output, 200, batch.toString());
                return;
            }
            if ("POST".equals(method) && "/signal".equals(path)) {
                int length;
                try { length = Integer.parseInt(headers.getOrDefault("content-length", "-1")); }
                catch (NumberFormatException error) { length = -1; }
                if (length < 1 || length > MAX_SIGNAL) { reply(output, 413, "Invalid signal size"); return; }
                byte[] bytes = new byte[length];
                int offset = 0;
                while (offset < length) {
                    int count = input.read(bytes, offset, length - offset);
                    if (count < 0) throw new EOFException("Incomplete signal");
                    offset += count;
                }
                JSONObject message = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                String type = message.optString("type", "");
                if (!("offer".equals(type) || "answer".equals(type) || "ice".equals(type) ||
                      "transfer-request".equals(type) || "transfer-response".equals(type) || "cancel".equals(type))) {
                    reply(output, 400, "Invalid signal type"); return;
                }
                int replyPort = message.optInt("_replyPort", -1);
                String senderId = message.optString("_fromId", "TuruDrop local");
                if (senderId.length() > 80) senderId = senderId.substring(0, 80);
                if (replyPort < 1 || replyPort > 65535) { reply(output, 400, "Invalid reply port"); return; }
                message.remove("_replyPort");
                message.remove("_fromId");
                message.put("from", senderId);
                String source = client.getInetAddress().getHostAddress();
                if (source.startsWith("::ffff:")) source = source.substring(7);
                message.put("_sourceHost", source);
                message.put("_sourcePort", replyPort);
                synchronized (inbox) {
                    if (inbox.size() >= MAX_QUEUE) { reply(output, 429, "Signal queue full"); return; }
                    inbox.addLast(message);
                }
                reply(output, 202, "{\"ok\":true}");
                return;
            }
            if ("POST".equals(method) && "/upload".equals(path)) {
                reply(output, 410, "Unencrypted HTTP file uploads have been disabled");
                return;
            }
            reply(output, 404, "Not found");
        } catch (Exception error) {
            android.util.Log.w("TuruDrop", "local signaling request", error);
        }
    }

    private String readLine(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int value;
        while ((value = input.read()) != -1) {
            if (value == 10) break;
            if (value != 13) bytes.write(value);
            if (bytes.size() > 8192) throw new IOException("HTTP header too long");
        }
        return value == -1 && bytes.size() == 0 ? null : bytes.toString("UTF-8");
    }

    private void reply(OutputStream output, int code, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String reason = code == 200 ? "OK" : code == 202 ? "Accepted" : code == 204 ? "No Content" :
            code == 400 ? "Bad Request" : code == 404 ? "Not Found" : code == 410 ? "Gone" :
            code == 413 ? "Payload Too Large" : code == 429 ? "Too Many Requests" : "Error";
        output.write(("HTTP/1.1 " + code + " " + reason + "\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Content-Type\r\n" +
            "Access-Control-Allow-Private-Network: true\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Cache-Control: no-store\r\n" +
            "Content-Length: " + bytes.length + "\r\n" +
            "Connection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        output.write(bytes);
        output.flush();
    }

    private void emit(NsdServiceInfo service) {
        InetAddress address = service.getHost();
        notifyListeners("deviceFound", json(service.getServiceName(), address == null ? "" : address.getHostAddress(), service.getPort()));
    }
    private JSObject json(String name, String host, int port) {
        JSObject value = new JSObject();
        value.put("name", name); value.put("host", host); value.put("port", port);
        return value;
    }
    private void stopServer() {
        serving = false;
        synchronized (inbox) { inbox.clear(); }
        if (server != null) { try { server.close(); } catch (Exception ignored) {} server = null; }
    }
    private void stopDiscoveryInternal() {
        if (discovery != null) { try { nsd.stopServiceDiscovery(discovery); } catch (Exception ignored) {} discovery = null; }
        resolving.clear();
        if (lock != null && lock.isHeld()) { lock.release(); lock = null; }
    }
    @Override protected void handleOnDestroy() {
        stopDiscoveryInternal();
        stopBleScan(); stopBleAdvertise();
        if (registration != null) { try { nsd.unregisterService(registration); } catch (Exception ignored) {} registration = null; }
        stopServer();
        for (OutputStream output : receiveOutputs.values()) { try { output.close(); } catch (Exception ignored) {} }
        receiveOutputs.clear(); receiveUris.clear();
    }
}
