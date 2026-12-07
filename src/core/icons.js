/* ============================================================
   PaperDeck · icons.js —— 内联图标集（24×24 线性，currentColor）
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});

  var P = {
    desk: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    board: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 8h6M7 11.5h10M3 20h18"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    palette:
      '<path d="M12 3a9 9 0 1 0 0 18h1.6a2.4 2.4 0 0 0 0-4.8H12a2.2 2.2 0 0 1 0-4.4h3.6a5.4 5.4 0 0 0 0-10.8z"/><circle cx="7.8" cy="9.2" r="1"/><circle cx="11" cy="6.6" r="1"/><circle cx="7.4" cy="14" r="1"/>',
    plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.2a2.7 2.7 0 1 1 3.8 2.5c-.7.3-1.2 1-1.2 1.8v.4"/><circle cx="12" cy="17.2" r=".75" fill="currentColor" stroke="none"/>',
    expand: '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M20 9V5.5A1.5 1.5 0 0 0 18.5 4H15M4 15v3.5A1.5 1.5 0 0 0 5.5 20H9M20 15v3.5A1.5 1.5 0 0 1 18.5 20H15"/>',
    shrink: '<path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M15 4v3.5A1.5 1.5 0 0 0 16.5 9H20M9 20v-3.5A1.5 1.5 0 0 0 7.5 15H4M15 20v-3.5A1.5 1.5 0 0 1 16.5 15H20"/>',
    book: '<path d="M4 5.6A2.6 2.6 0 0 1 6.6 3H19v14.6H6.6A2.6 2.6 0 0 0 4 20.2z"/><path d="M19 17.6V21H6.6A2.6 2.6 0 0 1 4 18.4"/>',
    upload: '<path d="M12 16V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 4v12M7.5 11.5 12 16l4.5-4.5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.4 15.4 21 21"/>',
    toc: '<path d="M4 6h16M4 12h10.5M4 18h13"/>',
    grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    pencil: '<path d="M4 20h4L18.5 9.5a2.6 2.6 0 0 0-3.7-3.7L4.3 16.4z"/><path d="m13.6 7 3.4 3.4"/>',
    marker: '<path d="M6.5 18.5H11l7.6-7.6a2.6 2.6 0 0 0-3.7-3.7L7.3 14.8z"/><path d="M3.5 21h7"/>',
    eraser: '<path d="M4.4 15.2 12 7.6l4.6 4.6-6 6H6z"/><path d="M4 21h16"/>',
    note: '<path d="M5 4h9l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M14 4v5h5"/>',
    comment: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-5 4z"/>',
    left: '<path d="M14.5 5 8 12l6.5 7"/>',
    right: '<path d="M9.5 5 16 12l-6.5 7"/>',
    down: '<path d="M5 9.5 12 16l7-6.5"/>',
    up: '<path d="M5 14.5 12 8l7 6.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
    fitWidth: '<path d="M3 12h18"/><path d="m7 8-4 4 4 4M17 8l4 4-4 4"/>',
    fitPage: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    scroll: '<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M12 6.5v2.5M12 15v2.5"/>',
    single: '<rect x="4.5" y="3" width="15" height="18" rx="2"/>',
    spread: '<rect x="2.5" y="4" width="8.5" height="16" rx="1.6"/><rect x="13" y="4" width="8.5" height="16" rx="1.6"/>',
    undo: '<path d="M4 10a8 8 0 1 1 2.6 5.9"/><path d="M4 4v6h6"/>',
    redo: '<path d="M20 10a8 8 0 1 0-2.6 5.9"/><path d="M20 4v6h-6"/>',
    trash: '<path d="M4 7h16"/><path d="M9.5 7V4.2h5V7"/><path d="M6.5 7 7.5 20h9l1-13"/>',
    laser: '<circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/><path d="M12 3v3.4M12 17.6V21M3 12h3.4M17.6 12H21M5.6 5.6l2.4 2.4M16 16l2.4 2.4M5.6 18.4 8 16M16 8l2.4-2.4"/>',
    spotlight: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M5.4 18.6 7 17M17 7l1.6-1.6"/>',
    curtain: '<path d="M3 4h7v16H3zM14 4h7v16h-7z"/><path d="M10.5 12h3"/>',
    loupe: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.4 15.4 21 21M8 10.5h5M10.5 8v5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.2V12l3.2 2"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    check: '<path d="M5 12.5 9.5 17 19 7"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.7M12 18.8v2.7M2.5 12h2.7M18.8 12h2.7M5.1 5.1l1.9 1.9M17 17l1.9 1.9M5.1 18.9 7 17M17 7l1.9-1.9"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1.6"/>',
    arrow: '<path d="M5 19 19 5"/><path d="M12.5 5H19v6.5"/>',
    save: '<path d="M5 4.5h11L20 8.5V20H5z"/><path d="M8.5 4.5V10h6.5V4.5M8.5 20v-5.5h8V20"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.2"/><circle cx="12" cy="8" r=".8" fill="currentColor" stroke="none"/>',
    play: '<path d="M8.5 5.2 19 12 8.5 18.8z"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    reset: '<path d="M4 12a8 8 0 1 0 3.1-6.3"/><path d="M4 4.5V10h5.5"/>',
    share: '<circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="m8.2 10.9 7.6-3.9M8.2 13.1l7.6 3.9"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8"/>',
    code: '<path d="M9 7.5 4 12l5 4.5M15 7.5 20 12l-5 4.5"/>',
    fx: '<path d="M7 20c2.6 0 2.6-3.4 2.6-8S9.6 4 12.2 4"/><path d="M4.6 12h6.6"/><path d="m14 12.5 5.5 5.5M19.5 12.5 14 18"/>',
    flag: '<path d="M6 21V4h11l-1.6 4L17 12H6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5.5H6a1 1 0 0 0-1 1V15"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7.5A1.5 1.5 0 0 1 5 6h4.5"/>',
    text: '<path d="M5 6h14M12 6v13M9 19h6"/>',
    hand: '<path d="M8 13.5V6.8a1.6 1.6 0 0 1 3.2 0v5"/><path d="M11.2 11.5V5.4a1.6 1.6 0 0 1 3.2 0v6"/><path d="M14.4 11.8V7.6a1.6 1.6 0 0 1 3.2 0v6.6c0 4.2-2.4 6.8-6 6.8-3 0-4.6-1.6-5.6-4l-1.6-3.8a1.6 1.6 0 0 1 2.7-1.7L8 13.5"/>',
    star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>',
    bulb: '<path d="M9.5 18.5h5M10.5 21.5h3"/><path d="M12 2.8a6 6 0 0 0-3.6 10.8c.5.4.9 1 .9 1.6v1.3h5.4v-1.3c0-.6.4-1.2.9-1.6A6 6 0 0 0 12 2.8z"/>',
    dot: '<circle cx="12" cy="12" r="5"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    full: '<path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>',
    hash: '<path d="M9 4 7.5 20M16.5 4 15 20M4 9h16M3 15h16"/>'
  };

  PD.icon = function (name, cls) {
    var d = P[name] || P.dot;
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round"' + (cls ? ' class="' + cls + '"' : '') +
      ' aria-hidden="true">' + d + '</svg>'
    );
  };

  PD.hasIcon = function (name) { return !!P[name]; };

  /** 把 [data-icon] 占位元素替换为 SVG */
  PD.mountIcons = function (root) {
    var nodes = (root || document).querySelectorAll('[data-icon]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var name = n.getAttribute('data-icon');
      n.innerHTML = PD.icon(name);
      n.removeAttribute('data-icon');
    }
  };

})(window);
