import type { PluginListenerHandle } from '@capacitor/core';
export interface NearbyDevice { name: string; host: string; port: number; }
export interface TuruDropLocalDiscoveryPlugin {
 startDiscovery(): Promise<void>; stopDiscovery(): Promise<void>;
 startAdvertising(options: { name: string; port: number }): Promise<void>; stopAdvertising(): Promise<void>;
 addListener(eventName: 'deviceFound' | 'deviceLost', listenerFunc: (device: NearbyDevice) => void): Promise<PluginListenerHandle>;
}
declare const TuruDropLocalDiscovery: TuruDropLocalDiscoveryPlugin;
export default TuruDropLocalDiscovery;
