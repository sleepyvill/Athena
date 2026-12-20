import { microphone, openAudio, rms, toPcm } from './audio.js';

// Buffer a little before the first voiced frame to avoid clipping the initial "A".
// Check only the opening seconds for a keyword. Only a hit can request transcription.
export function detector(rate, request, trigger, failed) {
  const seconds = 1024 / rate;
  const before = Math.ceil(0.22 / seconds);
  let pre = [],
    frames = [],
    duration = 0,
    quiet = 0,
    voiced = 0;
  let probe,
    checking,
    floor = 0.002;
  function reset() {
    probe?.abort();
    probe = undefined;
    checking = false;
    pre = [];
    frames = [];
    duration = quiet = voiced = 0;
  }
  function check() {
    const controller = new AbortController();
    probe = controller;
    const lookup = request('wake', toPcm(frames, rate), controller.signal);
    // Settle failure immediately even when speech continues for several seconds.
    lookup.then(
      ({ detected }) => {
        if (probe === controller && !detected) reset();
      },
      (error) => {
        if (probe === controller) failed(error);
      }
    );
    return lookup;
  }
  async function finish(candidate, controller) {
    checking = true;
    try {
      const { detected } = await candidate;
      if (controller !== probe || !detected) return;
      const { text } = await request('listen?activation=1', toPcm(frames, rate), controller.signal);
      if (controller === probe && typeof text === 'string') trigger(text);
    } catch (error) {
      if (controller === probe) failed(error);
    } finally {
      if (controller === probe) reset();
    }
  }
  let candidate;
  function push(frame) {
    if (checking) return;
    const volume = rms(frame);
    const speech = volume > Math.max(0.009, Math.min(0.045, floor * 3));
    if (!frames.length && !speech) {
      floor = floor * 0.97 + volume * 0.03;
      if (pre.length >= before) pre.shift();
      pre.push(frame);
      return;
    }
    if (!frames.length) {
      frames = pre;
      pre = [];
    }
    frames.push(frame);
    duration += seconds;
    if (speech) {
      quiet = 0;
      voiced += seconds;
    } else quiet += seconds;
    const done = quiet > 0.64 || duration >= 24;
    if (voiced < 0.12 && (done || duration > 1.25)) {
      reset();
      return;
    }
    if (!probe && (done || duration >= 2.7)) candidate = check();
    if (done) finish(candidate, probe);
  }
  return { push, reset };
}

// Only one page in this browser may hold the standby microphone.
export function wakeListener({ request, trigger, allowed, render, notify }) {
  let active,
    status = 'off',
    cooldown = 0;
  function show(value) {
    status = value;
    render(value);
  }
  function stop(forget = false) {
    if (forget) localStorage.removeItem('wakeWord');
    const old = active;
    active = undefined;
    old?.close.abort();
    old?.detector?.reset();
    old?.stream?.getTracks().forEach((t) => t.stop());
    old?.node?.disconnect();
    old?.source?.disconnect();
    old?.release?.();
    show('off');
  }
  function suspend() {
    active?.detector?.reset();
    cooldown = performance.now() + 450;
  }
  function start(manual = false) {
    if (active || (!manual && localStorage.wakeWord !== 'yes')) return;
    const session = { close: new AbortController() };
    active = session;
    show('starting');
    function fail(error) {
      if (active !== session) return;
      stop(error.name === 'NotAllowedError');
      show('paused');
      notify(
        error.name === 'NotAllowedError'
          ? 'Microphone permission is needed for “Hey Athena”.'
          : error.message
      );
    }
    async function run(lock) {
      if (active !== session) return;
      if (!lock) {
        show('elsewhere');
        return;
      }
      const context = await openAudio();
      if (active !== session) return;
      if (!navigator.mediaDevices?.getUserMedia || !context.audioWorklet)
        throw new Error('Wake word needs a microphone on localhost or HTTPS.');
      await context.audioWorklet.addModule('/capture.js');
      if (active !== session) return;
      const stream = await microphone();
      if (active !== session) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      session.stream = stream;
      stream.getAudioTracks()[0].onended = () =>
        fail(new Error('Microphone disconnected. Tap to resume.'));
      const node = (session.node = new AudioWorkletNode(context, 'recorder'));
      session.source = context.createMediaStreamSource(stream);
      session.detector = detector(
        context.sampleRate,
        request,
        (text) => {
          if (active === session && allowed()) trigger(text);
        },
        fail
      );
      node.port.onmessage = ({ data }) => {
        if (active !== session || !allowed() || performance.now() < cooldown) return;
        session.detector.push(data);
      };
      context.addEventListener(
        'statechange',
        () => {
          if (context.state !== 'running') fail(new Error('Audio paused. Tap to resume “Hey Athena”.'));
        },
        { signal: session.close.signal }
      );
      session.source.connect(node);
      node.connect(context.destination);
      localStorage.wakeWord = 'yes';
      show('on');
      await new Promise((resolve) => (session.release = resolve));
    }
    const job = navigator.locks
      ? navigator.locks.request('athena-standby', { ifAvailable: true }, run)
      : run(true);
    job.catch(fail);
  }
  return { start, stop, suspend, status: () => status, stream: () => active?.stream };
}
