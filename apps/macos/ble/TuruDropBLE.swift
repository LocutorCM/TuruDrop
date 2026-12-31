import Foundation
import Darwin
import CoreBluetooth

final class TuruDropBLE: NSObject, CBCentralManagerDelegate, CBPeripheralManagerDelegate {
    private let service = CBUUID(string: "8f3a7c10-6d2b-4e91-a5c8-545552554452")
    private var central: CBCentralManager!
    private var peripheral: CBPeripheralManager!
    private let localName: String
    private var seen = Set<String>()

    init(name: String) {
        self.localName = name.isEmpty ? "Mac" : name
        super.init()
        central = CBCentralManager(delegate: self, queue: nil)
        peripheral = CBPeripheralManager(delegate: self, queue: nil)
    }

    private func emit(_ object: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let line = String(data: data, encoding: .utf8) else { return }
        print(line)
        fflush(stdout)
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        if central.state == .poweredOn {
            central.scanForPeripherals(withServices: [service], options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
        } else if central.state == .unauthorized {
            emit(["type": "error", "message": "Permiso Bluetooth denegado en macOS."])
        }
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        guard peripheral.state == .poweredOn else {
            if peripheral.state == .unauthorized { emit(["type": "error", "message": "Permiso Bluetooth denegado en macOS."]) }
            return
        }
        peripheral.startAdvertising([
            CBAdvertisementDataServiceUUIDsKey: [service],
            CBAdvertisementDataLocalNameKey: localName
        ])
    }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String : Any], rssi RSSI: NSNumber) {
        let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? "Dispositivo TuruDrop"
        let key = peripheral.identifier.uuidString
        if seen.insert(key).inserted {
            emit(["type": "deviceFound", "device": ["name": name, "id": key, "source": "bluetooth"]])
        }
    }
}

let name = CommandLine.arguments.dropFirst().first ?? Host.current().localizedName ?? "Mac"
let manager = TuruDropBLE(name: name)
RunLoop.main.run()
