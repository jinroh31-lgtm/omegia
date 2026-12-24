// Capture du micro : échantillons bruts envoyés à la page, qui sert aussi d'horloge d'enregistrement (repères à l'échantillon près).
registerProcessor('capture', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; }
  process(i) { const c = i[0][0]; if (c) for (let k = 0; k < c.length; k++) { this.b[this.n++] = c[k]; if (this.n === this.b.length) { this.port.postMessage(this.b); this.b = new Float32Array(2048); this.n = 0; } } return true; }
});
