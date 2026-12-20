import { fork } from 'node:child_process';
import { InputError } from './devices.js';

// Keep ONNX and the GPU language engine in separate native processes.
let worker,
  serial = 0;
const pending = new Map();
export function closeVoice() {
  worker?.disconnect();
  worker = undefined;
}
function start() {
  const child = fork(new URL('./voice-worker.js', import.meta.url), [], {
    serialization: 'advanced',
    execArgv: [],
    windowsHide: true
  });
  child.on('message', ({ id, value, error }) => {
    const task = pending.get(id);
    if (!task) return;
    pending.delete(id);
    if (error) task.reject(new InputError('Voice engine failed. Check the local speech models.'));
    else task.resolve(value);
  });
  function cleanup() {
    if (child === worker) worker = undefined;
    for (const [id, task] of pending) {
      if (task.child === child) {
        pending.delete(id);
        task.reject(new InputError('The voice engine stopped. Please try again.'));
      }
    }
  }
  child.on('error', cleanup);
  child.on('exit', cleanup);
  return child;
}
function submit(operation, args) {
  worker ??= start();
  const id = ++serial;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, child: worker });
    worker.send({ id, operation, args });
  });
}
export const transcribe = (...args) => submit('listen', args);
export const detectWake = (pcm) => submit('wake', [pcm]);
export const synthesize = (...args) => submit('talk', args);
