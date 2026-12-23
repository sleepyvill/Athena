// A select popup can lose focus as soon as a compositor maps its window.
// Keep the real form control, but show its choices as an in-page listbox
// for mouse users. Touch devices retain their platform picker.
export function attachChoices(drawer) {
  let current, list, openedAt;
  function dismiss(restore = false) {
    if (!list) return;
    const previous = current;
    const menu = list;
    current = list = null;
    menu.remove();
    previous.removeAttribute('aria-expanded');
    if (restore && previous.isConnected) previous.focus({ preventScroll: true });
  }
  function show(select) {
    if (current === select) return dismiss(true);
    dismiss();
    current = select;
    openedAt = drawer.scrollTop;
    const menu = document.createElement('select');
    list = menu;
    menu.id = 'choices';
    menu.setAttribute(
      'aria-label',
      select.labels[0]?.textContent || select.getAttribute('aria-label') || 'Options'
    );
    menu.size = Math.max(2, Math.min(7, select.options.length));
    for (const option of select.options) menu.append(option.cloneNode(true));
    menu.selectedIndex = select.selectedIndex;
    const box = select.getBoundingClientRect();
    const below = innerHeight - box.bottom - 14;
    const above = box.top - 14;
    const up = below < Math.min(300, menu.size * 42 + 10) && above > below;
    const width = Math.min(innerWidth - 20, Math.max(160, box.width));
    Object.assign(menu.style, {
      left: Math.max(10, Math.min(box.left, innerWidth - width - 10)) + 'px',
      width: width + 'px',
      maxHeight: Math.max(60, up ? above : below) + 'px',
      [up ? 'bottom' : 'top']: (up ? innerHeight - box.top + 4 : box.bottom + 4) + 'px'
    });
    function commit() {
      if (menu !== list || menu.selectedIndex < 0) return;
      const changed = select.selectedIndex !== menu.selectedIndex;
      select.selectedIndex = menu.selectedIndex;
      dismiss(true);
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    menu.onclick = (e) => {
      if (e.target.tagName === 'OPTION') commit();
    };
    menu.onkeydown = (e) => {
      if (!['Enter', 'Escape', ' '].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') dismiss(true);
      else commit();
    };
    menu.onblur = () => {
      if (menu === list) dismiss();
    };
    select.setAttribute('aria-expanded', 'true');
    drawer.append(menu);
    menu.focus({ preventScroll: true });
  }
  const isControl = (target) => target.matches('#panel select:not([disabled])') && target.options.length;
  drawer.addEventListener('pointerdown', (e) => {
    if (e.target === list || list?.contains(e.target)) return;
    if (e.button === 0 && e.pointerType === 'mouse' && isControl(e.target)) {
      e.preventDefault();
      show(e.target);
    } else dismiss();
  });
  drawer.addEventListener('keydown', (e) => {
    if (
      isControl(e.target) &&
      (e.key === ' ' || e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown'))
    ) {
      e.preventDefault();
      show(e.target);
    }
  });
  // A scroll event from focusing the field can arrive after its list opens.
  drawer.addEventListener('scroll', () => {
    if (drawer.scrollTop !== openedAt) dismiss();
  });
  drawer.addEventListener('close', () => dismiss());
  window.addEventListener('resize', () => dismiss());
  return dismiss;
}
