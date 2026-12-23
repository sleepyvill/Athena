import { microphone } from './audio.js';

// Voice notes stay in this drawer until the sender explicitly confirms.
export function voiceNote(box, signal, send, notify) {
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return;
  const record = document.createElement('button');
  record.id = 'recordNote';
  record.className = 'wide';
  record.textContent = 'Record voice note';
  box.append(record);
  let stream, recorder, timer, url, deadline;
  function clear() {
    delete box.dataset.recording;
    clearInterval(timer);
    clearTimeout(deadline);
    if (recorder?.state === 'recording') recorder.stop();
    stream?.getTracks().forEach((t) => t.stop());
    if (url) URL.revokeObjectURL(url);
    recorder = stream = url = null;
    record.disabled = false;
    box.replaceChildren(record);
  }
  signal.addEventListener('abort', clear, { once: true });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden && stream) clear();
    },
    { signal }
  );
  record.onclick = async () => {
    record.disabled = true;
    box.dataset.recording = '';
    try {
      stream = await microphone();
      if (signal.aborted || document.hidden) return clear();
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'].find((t) =>
        MediaRecorder.isTypeSupported(t)
      );
      const current = (recorder = new MediaRecorder(stream, type ? { mimeType: type } : {}));
      const pieces = [];
      box.innerHTML =
        '<div class="row"><button>Discard</button><strong role="status">Recording</strong><button class="primary">Stop</button></div>';
      const [discard, done] = box.querySelectorAll('button');
      discard.onclick = clear;
      const start = Date.now();
      timer = setInterval(() => {
        box.querySelector('strong').textContent =
          'Recording · ' + Math.ceil((Date.now() - start) / 1000) + 's';
      }, 500);
      current.ondataavailable = (e) => {
        if (e.data.size) pieces.push(e.data);
      };
      current.onerror = () => {
        if (current === recorder) {
          clear();
          notify('Recording failed. Check your microphone.');
        }
      };
      current.onstop = () => {
        if (signal.aborted || current !== recorder) return;
        clearInterval(timer);
        clearTimeout(deadline);
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
        delete box.dataset.recording;
        const blob = new Blob(pieces, { type: current.mimeType.split(';')[0] });
        if (!blob.size) {
          clear();
          return notify('No audio recorded.');
        }
        const preview = document.createElement('audio');
        preview.controls = true;
        preview.src = url = URL.createObjectURL(blob);
        box.querySelector('strong').remove();
        box.prepend(preview);
        done.textContent = 'Send voice note';
        done.disabled = false;
        done.onclick = async () => {
          discard.disabled = done.disabled = true;
          try {
            const ext = blob.type === 'audio/mp4' ? 'm4a' : blob.type.split('/')[1];
            await send(blob, 'Voice note.' + ext);
            clear();
            notify('Voice note sent.');
          } catch (error) {
            notify(error.message);
            discard.disabled = done.disabled = false;
          }
        };
      };
      done.onclick = () => {
        if (current.state !== 'recording') return;
        done.disabled = true;
        clearTimeout(deadline);
        current.stop();
      };
      current.start();
      deadline = setTimeout(() => done.click(), 60000);
    } catch (error) {
      clear();
      notify(error.message);
    }
  };
}
