/** Mensajes entre el hilo principal y el hilo de red. */
export type WorkerIn =
  | { type: 'connect'; url: string; netsim: string | null }
  | { type: 'send'; data: string | ArrayBuffer }
  | { type: 'close' }
  /** Marcar el paso 30 veces por segundo (pestaña oculta) */
  | { type: 'tick'; on: boolean };

export type WorkerOut =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'tick' }
  | { type: 'clock'; offset: number; rtt: number; synced: boolean }
  | { type: 'msg'; data: string; at: number }
  | { type: 'state'; data: ArrayBuffer; at: number };
