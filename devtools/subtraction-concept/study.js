/**
 * Comparison page: three-way switch, two phone-sized frames and a live effort counter under each.
 * Counters listen on the same-origin frame's window in the capture phase, so they see every event even
 * when the page inside stops propagation (the read-only "現在" frame does). Nothing here reads or writes saves.
 */
const panes = document.getElementById('panes');
const counters = [...document.querySelectorAll('.pane')].map((pane) => {
  const frame = pane.querySelector('iframe');
  const state = { clicks: 0, chars: 0, started: 0 };
  const show = () => {
    pane.querySelector('[data-clicks]').textContent = `點 ${state.clicks} 下`;
    pane.querySelector('[data-chars]').textContent = `打 ${state.chars} 字`;
    const secs = state.started ? Math.floor((Date.now() - state.started) / 1000) : 0;
    pane.querySelector('[data-secs]').textContent = `${secs} 秒`;
  };
  const touch = () => { state.started ||= Date.now(); };
  let attachedTo = null;
  let attachedDoc = null;
  const attach = () => {
    const win = frame.contentWindow;
    if (!win || (win === attachedTo && win.document === attachedDoc)) return;
    attachedTo = win;
    attachedDoc = win.document;
    win.addEventListener('click', () => { touch(); state.clicks += 1; show(); }, true);
    win.addEventListener('input', (event) => {
      if (event.isComposing || !event.data || event.inputType?.startsWith('delete')) return;
      touch();
      state.chars += [...event.data].length;
      show();
    }, true);
    // IME text is counted once, when the composition is committed.
    win.addEventListener('compositionend', (event) => {
      touch();
      state.chars += [...(event.data || '')].length;
      show();
    }, true);
  };
  frame.addEventListener('load', attach);
  // The frame may finish loading before this script runs; attach() ignores a window it already has.
  if (frame.contentDocument?.readyState === 'complete') attach();
  setInterval(show, 1000);
  return { state, show, frame };
});

function setMode(mode) {
  if (mode === 'split' && innerWidth <= 860) mode = 'concept';
  panes.dataset.mode = mode;
  document.querySelectorAll('.switch button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
}
document.querySelectorAll('.switch button').forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));
setMode(innerWidth > 860 ? 'split' : 'concept');

document.getElementById('reset').addEventListener('click', () => {
  for (const { state, show, frame } of counters) {
    Object.assign(state, { clicks: 0, chars: 0, started: 0 });
    show();
    frame.contentWindow?.location.reload();
  }
});
