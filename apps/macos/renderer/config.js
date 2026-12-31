/* Set the deployed WSS endpoint to activate TuruDrop ID. */
window.TURUDROP_SIGNAL_URL = "";
if (window.TuruDropNative) {
  window.TuruDropNative.beginReceive = name => window.TuruDropNative.beginReceive(name);
} else {
  window.TuruDropNative = {
    beginReceive: name => window.TuruDropNativeBridge?.beginReceive(name),
    appendReceive: (token, bytes) => window.TuruDropNativeBridge?.appendReceive(token, bytes),
    finishReceive: token => window.TuruDropNativeBridge?.finishReceive(token)
  };
}
