import { V10Synth } from './v10Synth';

declare const sampleRate: number;
declare function registerProcessor(name: string, c: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort }

/** Motor V10 en el hilo de audio. Recibe [rpm, carga, corte] en cada fotograma. */
class V10Processor extends AudioWorkletProcessor {
  private readonly synth: V10Synth;
  private alive = true;
  constructor(options: { processorOptions: { seed: number } }) {
    super();
    this.synth = new V10Synth(sampleRate, options.processorOptions.seed);
    this.port.onmessage = (e: MessageEvent<number[] | null>) => {
      if (!e.data) { this.alive = false; return; }
      const i = this.synth.input;
      i.rpm = e.data[0]; i.load = e.data[1]; i.cut = e.data[2] > 0;
    };
  }
  process(_in: unknown, outputs: Float32Array[][]) {
    this.synth.process(outputs[0][0]);
    return this.alive;
  }
}
registerProcessor('v10', V10Processor);
