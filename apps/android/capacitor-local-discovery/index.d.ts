import type { PluginListenerHandle } from '@capacitor/core';
export interface NearbyDevice { name: string; host: string; port: number; }
export interface TuruDropLocalDiscoveryPlugin {
 startDiscovery(): Promise<void>; stopDiscovery(): Promise<void>;
 startAdvertising(options: { name: string; port: number }): Promise<void>; stopAdvertising(): Promise<void>;
 startBluetoothDiscovery(): Promise<void>; stopBluetoothDiscovery(): Promise<void>;
 beginReceive(options: { name: string; mime?: string }): Promise<{ token: string; uri: string }>;
 appendReceive(options: { token: string; data: string }): Promise<void>;
 finishReceive(options: { token: string }): Promise<{ uri: string }>;
 startBluetoothAdvertising(): Promise<void>; stopBluetoothAdvertising(): Promise<void>;
 addListener(eventName: 'deviceFound' | 'deviceLost' | 'bluetoothDeviceFound' | 'bluetoothError', listenerFunc: (device: NearbyDevice) => void): Promise<PluginListenerHandle>;
}
declare const TuruDropLocalDiscovery: TuruDropLocalDiscoveryPlugin;
export default TuruDropLocalDiscovery;
