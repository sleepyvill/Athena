import { voiceNote } from './note.js';
import { wake, onMeter } from './audio.js';
import { remoteLevel } from './stage.js';

const $ = (selector) => document.querySelector(selector);
const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const icon = (name) => `<svg aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
const bytes = (n) => (n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const button = (id, text, primary = false) =>
  `<button class="wide ${primary ? 'primary' : ''}" id="${id}">${text}</button>`;

export function createConnect({
  request,
  open,
  close,
  notify,
  refresh,
  awareness,
  submit,
  state,
  muted,
  mirror,
  reset,
  modal
}) {
  let link,
    grant,
    selected,
    controller,
    unread = 0,
    remoteTimer,
    viewKey,
    playingUrl,
    displaying = false;
  const pending = [];
  const viewer = $('#viewer'),
    prompt = $('#incoming');
  const action = (action, body = {}) => request('relay', { action, ...body });
  const mode = () => (link ? 'Live' : state()?.solo ? 'Independent' : 'Shared');
  const sharing = () =>
    awareness.desktop()?.sources.screen === 'on'
      ? 'desktop'
      : awareness.active('screen')
        ? 'screen'
        : '';
  function renderBadge() {
    const badge = $('#linkBadge');
    badge.hidden = !link && !grant && !state()?.solo && !unread;
    badge.textContent = [
      link ? 'Live · ' + link.name : state()?.solo ? 'Independent' : '',
      grant ? 'Screenshots on' : '',
      unread ? unread + ' new' : ''
    ]
      .filter(Boolean)
      .join('  ·  ');
    $('#connectDevices').classList.toggle('linked', !!link || !!unread);
  }
  const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop());
  function endGrant() {
    if (!grant) return;
    stopStream(grant.temporary);
    grant = null;
    renderBadge();
    if ($('#grantShot')) {
      $('#grantShot').textContent = 'Allow for 10 minutes';
      $('#grantStatus').textContent = 'Ask each time. Only a shared screen can be sent.';
    }
  }
  async function permit(id, signal) {
    const source = sharing();
    if (!source && !navigator.mediaDevices?.getDisplayMedia)
      throw Error('Use a desktop browser with screen sharing.');
    const temporary = source
      ? null
      : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    if (signal.aborted) {
      stopStream(temporary);
      return;
    }
    const access = (grant = {
      id,
      source,
      stream: temporary || awareness.screenStream(),
      temporary,
      until: Date.now() + 600000
    });
    access.stream?.getVideoTracks()[0]?.addEventListener(
      'ended',
      () => {
        if (grant === access) endGrant();
      },
      { once: true }
    );
    setTimeout(() => {
      if (grant === access) endGrant();
    }, 600000);
    renderBadge();
  }
  function checkGrant() {
    if (
      grant &&
      (grant.until <= Date.now() ||
        (grant.stream && !grant.stream.active) ||
        (!grant.temporary &&
          (grant.source !== sharing() || grant.stream !== awareness.screenStream())) ||
        !state()?.phones?.some((p) => p.id === grant.id))
    ) {
      endGrant();
      notify('Screenshot permission ended.');
    }
  }
  setInterval(checkGrant, 1000);
  function setLink(next) {
    if (next?.key !== link?.key) {
      mirror({ mode: 'idle', disconnected: !!link });
      if (link) remoteStage('idle');
      if (next)
        notify(
          'Live with ' + next.name + (next.speaker === next.me && muted() ? ' · Voice muted here' : '')
        );
      else if (link) notify('Live session ended');
    }
    link = next;
    renderBadge();
    const status = $('#liveSettings');
    if (status && status.dataset.signature !== JSON.stringify(link)) drawLive(status);
  }
  let lastMeter = 0,
    sending = false;
  onMeter((value, voice) => {
    if (!link || sending || performance.now() - lastMeter < 170) return;
    lastMeter = performance.now();
    sending = true;
    action('stage', { key: link.key, mode: 'meter', value: Math.round(value * 100), voice })
      .catch(() => {})
      .finally(() => (sending = false));
  });
  function remoteStage(mode) {
    remoteLevel(0);
    clearTimeout(remoteTimer);
    document.body.dataset.remote = mode;
    if (mode !== 'idle') remoteTimer = setTimeout(() => remoteStage('idle'), 45000);
  }
  function bind(id, fn) {
    const el = $('#' + id);
    if (!el) return;
    el.onclick = async () => {
      el.disabled = true;
      try {
        await fn(el);
      } catch (e) {
        notify(e.message);
      } finally {
        el.disabled = false;
      }
    };
  }
  function target() {
    return state().owner ? $('#destination')?.value : 'owner';
  }
  function drawLive(el) {
    el.dataset.signature = JSON.stringify(link);
    if (link) {
      el.innerHTML = `<strong>Live with ${escape(link.name)}</strong><p>Chat or speak on either device. Both show your conversation. Keep Athena open and sound on at the chosen speaker.</p>
      <label for="speaker">Play Athena’s voice on</label>
      <select id="speaker"><option value="${link.me}">This device</option><option value="${link.peer}">${escape(link.name)}</option></select>
      ${link.me === link.speaker && muted() ? button('enableLiveVoice', icon('volume-2') + ' Unmute this device', true) : ''}
      ${button('unlink', 'End live session')}`;
      $('#speaker').value = link.speaker;
      $('#speaker').onchange = async (e) => {
        wake();
        try {
          setLink((await action('speaker', { speaker: e.target.value })).link);
        } catch (error) {
          notify(error.message);
          drawLive(el);
        }
      };
      bind('enableLiveVoice', () => {
        if (muted()) $('#sound').click();
        drawLive(el);
        notify('Spoken replies enabled on this device.');
      });
      bind('unlink', async () => setLink((await action('leave')).link));
    } else {
      el.innerHTML = `<strong>${mode()} conversation</strong>
      <p>${state().solo ? 'This device has its own history and notes on the PC. The model and profile are still shared.' : 'History and saved notes sync. Go live to animate both screens and choose where Athena speaks.'}</p>
      ${state().solo ? '' : button('goLive', icon('radio') + ' Invite to live session', true)}
      ${button('switchSpace', state().solo ? 'Return to shared chat' : 'Use independent chat')}`;
      bind('switchSpace', async () => {
        await request('space', { solo: !state().solo });
        await refresh(true);
        reset();
        open('connect');
      });
      bind('goLive', async () => {
        wake();
        await action('invite', { to: target() });
        close();
        notify('Invite sent · Accept on the other device within a minute.');
      });
    }
  }
  async function upload(to, blob, name, shot) {
    if (!blob || !blob.size || blob.size > 32 * 1024 * 1024)
      throw Error('Choose a nonempty file up to 32 MB.');
    const query = new URLSearchParams({ to, name });
    if (shot) query.set('shot', shot);
    return request('upload?' + query, blob);
  }
  async function capture(to, shot, auto = false) {
    const access = auto ? grant : null;
    const kind = access?.temporary ? 'temporary' : sharing();
    if (shot && kind && prompt.open) {
      prompt.classList.add('capturing');
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    if (kind === 'desktop') await request('desktopShot', { to, shot });
    else {
      const blob = await awareness.snapshot(!auto, access?.stream);
      if (auto && (grant !== access || !grant || grant.id !== to || grant.until <= Date.now()))
        throw Error('Permission ended.');
      await upload(to, blob, 'PC screenshot.jpg', shot);
    }
    notify('Screenshot sent to ' + (state().phones.find((p) => p.id === to)?.name || 'phone'));
    await gallery();
  }
  async function gallery() {
    const list = $('#mediaList');
    if (!list) return;
    const data = await action('list');
    if (!list.isConnected) return;
    unread = 0;
    setLink(data.link);
    list.replaceChildren();
    if (!data.files.length) list.textContent = 'Your recent transfers will appear here.';
    for (const f of data.files) {
      const card = document.createElement('button');
      card.className = 'transfer';
      const sent = state().owner ? f.from === 'owner' : f.to === 'owner';
      card.innerHTML = `<span>${icon(f.type.startsWith('image') ? 'image' : f.type.startsWith('video') ? 'play' : 'audio-lines')}</span><div><strong>${escape(f.title)}</strong>
      <small>${sent ? 'To ' + escape(f.recipient) : 'From ' + escape(f.sender)} · ${bytes(f.size)} · ${new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></div>`;
      card.onclick = () => view(f);
      list.append(card);
    }
  }
  function cleanup() {
    viewKey = null;
    $('#saveFile').onclick = null;
    $('#mediaBody').replaceChildren();
    if (playingUrl) URL.revokeObjectURL(playingUrl);
    playingUrl = null;
  }
  viewer.onclose = () => {
    cleanup();
    modal(false);
    next();
  };
  $('#closeViewer').onclick = () => viewer.close();
  async function view(f) {
    if (viewer.open || prompt.open) return;
    cleanup();
    viewKey = f.key;
    if (f.shot) {
      unread = Math.max(0, unread - 1);
      renderBadge();
    }
    $('#mediaName').textContent = f.title;
    const body = $('#mediaBody');
    body.textContent = 'Opening…';
    $('#saveFile').hidden = true;
    modal(true);
    viewer.showModal();
    $('#removeFile').onclick = async () => {
      if (!confirm('Remove this transfer from both devices?')) return;
      try {
        await action('delete', { key: f.key });
        viewer.close();
        await gallery();
      } catch (e) {
        body.textContent = e.message;
      }
    };
    try {
      const blob = await request('media', { key: f.key });
      if (viewKey !== f.key || !viewer.open) return;
      playingUrl = URL.createObjectURL(blob);
      const tag = f.type.split('/')[0];
      const el = document.createElement(tag === 'image' ? 'img' : tag);
      el.controls = true;
      el.playsInline = true;
      el.alt = f.title;
      el.src = playingUrl;
      el.onerror = () => {
        if (viewKey === f.key)
          body.textContent = 'This device cannot preview this format. Try another player.';
      };
      body.replaceChildren(el);
      const save = $('#saveFile');
      const ext =
        { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'video/quicktime': 'mov' }[f.type] ||
        f.type.split('/')[1];
      const safeName = f.title.replace(/[\/:*?"<>|\u202e]/g, '_').replace(/\.[^.]*$/, '') + '.' + ext;
      const file = new File([blob], safeName, { type: f.type });
      const share = navigator.canShare?.({ files: [file] });
      save.hidden = false;
      save.textContent = share ? 'Share or save' : 'Download';
      save.onclick = async () => {
        if (share)
          try {
            await navigator.share({ files: [file] });
          } catch {}
        else {
          const a = document.createElement('a');
          a.href = playingUrl;
          a.download = safeName;
          a.click();
        }
      };
    } catch (e) {
      body.textContent = e.message;
    }
  }
  function panel(signal) {
    const s = state();
    const peers = s.owner ? s.phones : [{ name: 'PC', id: 'owner' }];
    if (!peers.some((p) => p.id === selected)) selected = link?.peer || peers[0]?.id;
    $('#panel').innerHTML = `${
      peers.length
        ? `<div class="relayTarget"><span>${icon(s.owner ? 'smartphone' : 'monitor')}</span><label for="destination">Send to</label><select id="destination" ${peers.length === 1 ? 'disabled' : ''}>${peers.map((p, i) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${escape(p.name)}${peers.length > 1 ? ' · ' + (i + 1) : ''}</option>`).join('')}</select></div>
      <div class="sendTools">${button('chooseFile', icon('image') + ' Media', true)}${button('screenFile', icon('screen-share') + (s.owner ? ' Send screen' : ' Screenshot'))}</div>
      <input type="file" id="mediaFile" accept="image/*,audio/*,video/*" hidden>
      <div id="noteBox"></div>
      <p id="transferStatus" role="status">Photos, audio and videos · up to 32 MB each</p>
      <article id="liveSettings"></article>
      ${s.owner ? '<article><strong>Screenshot requests</strong><p id="grantStatus"></p>' + button('grantShot', '') + '</article>' : ''}
      <h3>Recent transfers</h3><p>Files stay in PC memory for up to 10 minutes. Only the sender and recipient can open them.</p><div id="mediaList">Loading…</div>`
        : '<p>Pair a phone to send files and use live conversations.</p>' +
          button('pairPhone', 'Pair a phone', true) +
          (s.solo ? '<article id="liveSettings"></article>' : '')
    }`;
    if (!peers.length) {
      bind('pairPhone', () => open('sync'));
      if (s.solo) drawLive($('#liveSettings'));
      return;
    }
    function drawGrant() {
      if (!s.owner) return;
      $('#grantStatus').textContent = grant
        ? 'Allowed for ' +
          (s.phones.find((p) => p.id === grant.id)?.name || 'phone') +
          ' until ' +
          new Date(grant.until).toLocaleTimeString() +
          '.'
        : 'Ask each time, or let this phone request screenshots for 10 minutes. Athena uses the shared screen or asks you to choose one.';
      $('#grantShot').textContent = grant ? 'Stop screenshot access' : 'Allow for 10 minutes';
    }
    drawGrant();
    bind('grantShot', async () => {
      if (grant) endGrant();
      else await permit(target(), signal);
      drawGrant();
    });
    voiceNote(
      $('#noteBox'),
      signal,
      async (blob, name) => {
        await upload(target(), blob, name);
        await gallery();
      },
      notify
    );
    $('#destination').onchange = (e) => {
      selected = e.target.value;
      drawGrant();
    };
    bind('chooseFile', () => $('#mediaFile').click());
    $('#mediaFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const status = $('#transferStatus'),
        button = $('#chooseFile');
      button.disabled = true;
      status.textContent = 'Sending ' + file.name + '…';
      try {
        await upload(target(), file, file.name);
        status.textContent = 'Sent · ' + file.name;
        await gallery();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
        e.target.value = '';
      }
    };
    bind('screenFile', () => {
      if (s.owner) return capture(target());
      close();
      return submit('ask', { text: 'Take a screenshot of my PC' }, 'Take a screenshot of my PC');
    });
    drawLive($('#liveSettings'));
    gallery().catch((e) => notify(e.message));
  }
  function next() {
    if (displaying || viewer.open || prompt.open) return;
    const e = pending.shift();
    if (!e) return;
    if (e.until < Date.now()) return next();
    if (e.type === 'media') return view(e.item);
    displaying = true;
    const invite = e.type === 'invite';
    const blocked = invite && state().solo;
    prompt.dataset.key = e.key;
    $('#incomingTitle').textContent = invite ? 'Go live with ' + e.name + '?' : 'Send a PC screenshot?';
    $('#incomingText').textContent = invite
      ? blocked
        ? 'Return to shared chat first.'
        : e.name +
          ' will see your prompts and replies live. Athena will speak here. You can change the speaker or end the session in Connect.'
      : e.name +
        ' requested a screenshot. ' +
        (sharing()
          ? 'Send a fresh image of your shared screen.'
          : 'Choose the screen or window you want to send.');
    const accept = $('#incomingYes'),
      deny = $('#incomingNo'),
      err = $('#incomingError');
    err.textContent = '';
    accept.hidden = blocked;
    accept.textContent = invite ? 'Go live' : sharing() ? 'Send once' : 'Choose screen';
    deny.textContent = blocked ? 'Close' : 'Decline';
    prompt.onclose = () => {
      displaying = false;
      modal(false);
      next();
    };
    const decide = async (yes) => {
      accept.disabled = deny.disabled = true;
      try {
        if (invite) {
          if (yes) wake();
          const response = await action(yes ? 'accept' : 'decline', { key: e.key });
          setLink(response.link);
          if (yes && $('#drawer').open) close();
        } else if (yes) await capture(e.phone, e.key);
        else await action('declineShot', { key: e.key });
        if (prompt.dataset.key === e.key) prompt.close();
      } catch (error) {
        err.textContent = error.message;
        if (!yes) prompt.close();
      } finally {
        prompt.classList.remove('capturing');
        accept.disabled = deny.disabled = false;
      }
    };
    accept.onclick = () => decide(true);
    deny.onclick = () => decide(false);
    prompt.oncancel = (event) => {
      event.preventDefault();
      if (!deny.disabled) deny.click();
    };
    modal(true);
    prompt.showModal();
    deny.focus();
    setTimeout(
      () => {
        if (prompt.open && prompt.dataset.key === e.key) prompt.close();
      },
      Math.max(0, e.until - Date.now())
    );
  }
  function event(e) {
    if (e.type === 'stage' && link?.key === e.key) {
      if (e.mode === 'meter') {
        remoteLevel(e.value / 100);
        document.body.dataset.remote = e.voice ? 'speak' : 'listen';
        clearTimeout(remoteTimer);
        remoteTimer = setTimeout(() => remoteStage('idle'), 1400);
        return;
      }
      remoteStage(e.mode === 'reply' ? 'wait' : e.mode);
      mirror(e);
    }
    if (e.type === 'notice') notify(e.text);
    if (e.type === 'dismiss') {
      if (prompt.open && prompt.dataset.key === e.key) prompt.close();
      const i = pending.findIndex((p) => p.key === e.key);
      if (i >= 0) pending.splice(i, 1);
    }
    if (e.type === 'media') {
      unread++;
      renderBadge();
      if ($('#mediaList')) gallery().catch(() => {});
      if (e.item.shot) {
        pending.push(e);
        next();
      } else if (!$('#mediaList')) notify(e.item.sender + ' sent ' + e.item.title + ' · Open Connect');
    }
    if (e.type === 'removed') {
      if (viewKey === e.key) viewer.close();
      gallery().catch(() => {});
    }
    if (e.type === 'shot' || e.type === 'invite') {
      checkGrant();
      if (e.type === 'shot' && grant?.id === e.phone) {
        capture(e.phone, e.key, true).catch(() => {
          pending.push(e);
          next();
        });
      } else {
        pending.push(e);
        next();
      }
    }
  }
  function start() {
    renderBadge();
    if (controller || !state() || (state().owner && !state().phones.length)) return;
    const abort = (controller = new AbortController());
    (async () => {
      while (!abort.signal.aborted) {
        try {
          const data = await request('events', {}, abort.signal);
          if (abort.signal.aborted) break;
          setLink(data.link);
          for (const e of data.events) event(e);
        } catch {
          if (!abort.signal.aborted) await new Promise((r) => setTimeout(r, 2500));
        }
      }
    })();
  }
  function stop() {
    controller?.abort();
    controller = null;
    endGrant();
    link = null;
    pending.length = 0;
    viewer.close();
    prompt.close();
    remoteStage('idle');
    renderBadge();
  }
  $('#linkBadge').onclick = () => open('connect');
  return {
    panel,
    start,
    stop,
    stage(mode) {
      if (link) action('stage', { key: link.key, mode }).catch(() => {});
    }
  };
}
