import { getLevel } from './stage.js';

let pipWindow;
let frame;

export function overlayOpen() {
  return Boolean(pipWindow && !pipWindow.closed);
}

// Always-on-top floating companion using Document Picture-in-Picture (Chromium).
// Falls back to a clear error elsewhere; it never moves the main page's nodes.
export async function toggleOverlay() {
  if (overlayOpen()) {
    pipWindow.close();
    pipWindow = undefined;
    return false;
  }
  if (!('documentPictureInPicture' in window))
    throw new Error('Floating overlay needs a Chromium-based browser (Document Picture-in-Picture).');
  const face = document.querySelector('#character .face');
  const markup = face ? face.outerHTML : '';
  pipWindow = await documentPictureInPicture.requestWindow({ width: 300, height: 340 });
  const doc = pipWindow.document;
  doc.head.innerHTML = `<style>
    *{box-sizing:border-box}
    body{margin:0;background:radial-gradient(ellipse at 50% 30%,#2b1d52,transparent 62%),#0a0919;color:#f8f5ff;font:13px/1.4 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;user-select:none}
    #ov{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px;width:100%}
    #ovStage{position:relative;width:190px;height:190px}
    #ovStage img,#ovStage svg{position:absolute;width:100%;height:100%;object-fit:contain;bottom:0;left:0}
    #ovStage img{-webkit-mask-image:linear-gradient(to bottom,#000 69%,transparent 99%);mask-image:linear-gradient(to bottom,#000 69%,transparent 99%)}
    #ovStage svg{overflow:visible}
    #blink,#mouth{opacity:0}
    #ovStage.speaking #mouth{opacity:1}
    #mouth{transform:scaleY(calc(.35 + var(--voice,0)*.9));transform-origin:50% 70%;transition:opacity .15s}
    #ovBars{display:flex;gap:4px;height:28px;align-items:center}
    #ovBars i{display:block;width:4px;height:24px;border-radius:2px;background:linear-gradient(#cebcff,#8b7bff);transform-origin:center;transform:scaleY(calc(.12 + var(--voice,0)*.88))}
    #ovText{font-size:12px;color:#cbc5df;text-align:center;max-width:260px;min-height:32px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}
    #ovLabel{font:15px Georgia,serif;color:#e5dbff}
  </style>`;
  doc.body.innerHTML = `<div id="ov">
    <div id="ovStage">${markup}<img src="/athena.png" alt=""></div>
    <div id="ovBars"><i></i><i></i><i></i><i></i><i></i></div>
    <div id="ovText"></div>
    <div id="ovLabel">Athena</div>
  </div>`;
  const stage = doc.getElementById('ovStage');
  const text = doc.getElementById('ovText');
  const sourceHint = () => {
    const player = document.getElementById('playerText')?.textContent?.trim();
    const hint = document.getElementById('hint')?.textContent?.trim();
    const reply = document.getElementById('replyText')?.textContent?.trim();
    return player || hint || (reply ? reply.slice(0, 180) : '');
  };
  const tick = () => {
    if (!pipWindow || pipWindow.closed) return;
    const value = Math.max(0, Math.min(1, getLevel()));
    doc.documentElement.style.setProperty('--voice', value.toFixed(2));
    stage.classList.toggle('speaking', value > 0.02);
    const label = sourceHint();
    if (text.textContent !== label) text.textContent = label;
    frame = pipWindow.requestAnimationFrame(tick);
  };
  tick();
  pipWindow.addEventListener('pagehide', () => {
    if (frame) pipWindow?.cancelAnimationFrame(frame);
    pipWindow = undefined;
  });
  return true;
}
