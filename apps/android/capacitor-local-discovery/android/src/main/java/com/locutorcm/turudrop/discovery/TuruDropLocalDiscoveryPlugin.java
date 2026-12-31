package com.locutorcm.turudrop.discovery;
import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.InetAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "TuruDropLocalDiscovery")
public class TuruDropLocalDiscoveryPlugin extends Plugin {
 private static final String TYPE = "_turudrop._tcp.";
 private NsdManager nsd; private NsdManager.DiscoveryListener discovery;
 private NsdManager.RegistrationListener registration; private WifiManager.MulticastLock lock;
 private final Map<String,NsdServiceInfo> resolving = new ConcurrentHashMap<>();
 @Override public void load(){ nsd=(NsdManager)getContext().getSystemService(Context.NSD_SERVICE); }
 @PluginMethod public void startDiscovery(PluginCall call){
  if(discovery!=null){call.resolve();return;}
  try{
   WifiManager wifi=(WifiManager)getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
   lock=wifi.createMulticastLock("TuruDrop-NSD");lock.setReferenceCounted(false);lock.acquire();
   discovery=new NsdManager.DiscoveryListener(){
    public void onDiscoveryStarted(String t){}
    public void onServiceFound(NsdServiceInfo s){
     if(!TYPE.equals(s.getServiceType()))return;String key=s.getServiceName();if(resolving.putIfAbsent(key,s)!=null)return;
     if(Build.VERSION.SDK_INT>=34){
      nsd.registerServiceInfoCallback(s,getContext().getMainExecutor(),new NsdManager.ServiceInfoCallback(){
       public void onServiceInfoCallbackRegistrationFailed(int e){resolving.remove(key);}
       public void onServiceUpdated(NsdServiceInfo info){emit(info);}
       public void onServiceLost(){resolving.remove(key);notifyListeners("deviceLost",json(key,"",0));}
       public void onServiceInfoCallbackUnregistered(){resolving.remove(key);}
      });
     }else nsd.resolveService(s,new NsdManager.ResolveListener(){
      public void onResolveFailed(NsdServiceInfo x,int e){resolving.remove(key);}
      public void onServiceResolved(NsdServiceInfo x){emit(x);}
     });
    }
    public void onServiceLost(NsdServiceInfo s){resolving.remove(s.getServiceName());notifyListeners("deviceLost",json(s.getServiceName(),"",0));}
    public void onDiscoveryStopped(String t){}
    public void onStartDiscoveryFailed(String t,int e){stopInternal();}
    public void onStopDiscoveryFailed(String t,int e){stopInternal();}
   };
   nsd.discoverServices(TYPE,NsdManager.PROTOCOL_DNS_SD,discovery);call.resolve();
  }catch(Exception e){stopInternal();call.reject("No se pudo iniciar el descubrimiento Wi-Fi",e);}
 }
 @PluginMethod public void stopDiscovery(PluginCall c){stopInternal();c.resolve();}
 @PluginMethod public void startAdvertising(PluginCall c){
  String name=c.getString("name","TuruDrop Android");Integer port=c.getInt("port");
  if(port==null||port<1||port>65535){c.reject("Puerto local inválido");return;}
  if(registration!=null){c.resolve();return;}
  NsdServiceInfo info=new NsdServiceInfo();info.setServiceName(name.replaceAll("[^A-Za-z0-9_-]","-"));info.setServiceType(TYPE);info.setPort(port);
  registration=new NsdManager.RegistrationListener(){
   public void onServiceRegistered(NsdServiceInfo s){c.resolve();}
   public void onRegistrationFailed(NsdServiceInfo s,int e){registration=null;c.reject("No se pudo publicar el dispositivo: "+e);}
   public void onServiceUnregistered(NsdServiceInfo s){}
   public void onUnregistrationFailed(NsdServiceInfo s,int e){}
  };nsd.registerService(info,NsdManager.PROTOCOL_DNS_SD,registration);
 }
 @PluginMethod public void stopAdvertising(PluginCall c){if(registration!=null){try{nsd.unregisterService(registration);}catch(Exception ignored){}registration=null;}c.resolve();}
 private void emit(NsdServiceInfo s){InetAddress a=s.getHost();notifyListeners("deviceFound",json(s.getServiceName(),a==null?"":a.getHostAddress(),s.getPort()));}
 private JSObject json(String n,String h,int p){JSObject o=new JSObject();o.put("name",n);o.put("host",h);o.put("port",p);return o;}
 private void stopInternal(){if(discovery!=null){try{nsd.stopServiceDiscovery(discovery);}catch(Exception ignored){}discovery=null;}resolving.clear();if(lock!=null&&lock.isHeld()){lock.release();lock=null;}}
 @Override protected void handleOnDestroy(){stopInternal();if(registration!=null){try{nsd.unregisterService(registration);}catch(Exception ignored){}registration=null;}}
}
