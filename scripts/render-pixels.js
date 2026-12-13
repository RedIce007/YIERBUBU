// Loaded by check-rendering.sh alongside the unmodified and current bundles.
window.addEventListener('load', () => {
  let frames = 0;
  let standalone = 0;
  let nextTimer = 0;
  const timers = new Map();
  // Run the actual delayed release callbacks for both bundles between presses.
  window.setTimeout = callback => { timers.set(++nextTimer, callback); return nextTimer; };
  window.clearTimeout = id => timers.delete(id);
  function release() {
    const callbacks = [...timers.values()];
    timers.clear();
    for (const callback of callbacks) callback();
  }

  function compare(width, character, layout, reverse) {
    const height = Math.round(width * 5 / 6);
    const pair = [reference, current].map(lib => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.scale(width / 600, height / 500);
      return { lib, ctx, keys: lib.testKeys(layout) };
    });

    if (pair[0].keys.length !== pair[1].keys.length) throw new Error('Keyboard layout changed');
    function check(label, draw, top = 0) {
      const [expected, actual] = pair.map(({ lib, ctx, keys }) => {
        ctx.clearRect(0, 0, 600, 500);
        draw(lib, ctx, keys);
        return new Uint32Array(ctx.getImageData(0, top, width, height - top).data.buffer);
      });
      for (let i = 0; i < actual.length; i++) {
        if (actual[i] === expected[i]) continue;
        throw new Error(JSON.stringify({
          width, character, layout, reverse, label, x: i % width, y: top + Math.floor(i / width),
          expected: expected[i].toString(16), actual: actual[i].toString(16),
        }));
      }
      frames++;
      if (top) standalone++;
    }

    function presses(keys, i) {
      const depths = new Map();
      if (i < keys.length) {
        depths.set(keys[i], [0.00001, .15, .38275, .63, .999999, 1][i % 6]);
        if (i % 5 === 0) depths.set(keys[(i + 1) % keys.length], .842653);
        if (i % 9 === 0) depths.set(keys[(i + 14) % keys.length], .21);
      }
      return depths;
    }

    // Keep the canvas alive across presses to catch stale patches and overlaps.
    for (let i = 0; i <= pair[0].keys.length; i++) {
      check(pair[0].keys[i]?.code ?? 'release', (lib, ctx, keys) => {
        const depths = presses(keys, i);
        lib.paintKeys(ctx, depths, character, reverse, layout);
      }, Math.floor(height * .6));
    }
    release();
    // Also exercise the opaque patches on the live, cleared scene. These
    // scales include positions where WebKit's subpixel coverage changes.
    if ([498, 520, 650, 672].includes(width)) {
      for (let i = 0; i <= pair[0].keys.length; i++) {
        check('scene key ' + (pair[0].keys[i]?.code ?? 'release'), (lib, ctx, keys) => {
          const key = keys[i] ?? keys[0];
          const depths = presses(keys, i);
          const desk = { mouse: lib.mouseHomeFor(layout), keyboardLayout: layout, devicesFacePet: reverse, pressDepths: depths };
          const paw = { aim: lib.keyPoint(key, .39, reverse, layout), swing: .68, pressDepth: .3 };
          lib.drawBearScene(ctx, paw, paw, desk, character, 'left', { x: 0, y: 0, amount: 0 },
            null, undefined, 1, null, false, undefined, 1, lib === current);
        });
      }
      release();
    }

    // WebKit changed an outline if the keyboard cutout leaked
    // into vector drawing. Exercise the chord and head rub together.
    if (width === 337) {
      check('key clip isolation', (lib, ctx) => {
        const leftKey = lib.keyForCode('Digit2', layout);
        const rightKey = lib.keyForCode('Enter', layout);
        const depths = new Map([[leftKey, .447], [lib.keyForCode('KeyS', layout), .447]]);
        const mouse = { ...lib.mouseHomeFor(layout) };
        mouse.x -= 6;
        mouse.y -= 7;
        const desk = { mouse, keyboardLayout: layout, devicesFacePet: reverse, pressDepths: depths };
        const left = { aim: lib.keyPoint(leftKey, .447, reverse, layout), swing: .093, pressDepth: .447 };
        const right = { aim: lib.keyPoint(rightKey, .929, reverse, layout), swing: .276, pressDepth: .174 };
        lib.drawBearScene(ctx, left, right, desk, character, 'left', { x: -6.35, y: -77.74, amount: 1 },
          null, undefined, 1, null, false, undefined, .369, lib === current);
      });
    }

    if (width === 672 && layout === '87' && !reverse) {
      const desk = lib => ({
        mouse: lib.mouseHomeFor(layout), keyboardLayout: layout, devicesFacePet: reverse, pressDepths: new Map(),
      });
      // On the first visible frame after a hide, a key can already be down.
      // Borrow the blank scene without retaining a full-size key buffer.
      for (const code of ['KeyA', 'Digit1']) {
        current.releaseInteractionLayers();
        for (const depth of [.43, .91, 0]) {
          check('resume with ' + code + ' ' + depth, (lib, ctx) => {
            const work = desk(lib);
            if (depth) work.pressDepths.set(lib.keyForCode(code, layout), depth);
            lib.drawBearScene(ctx, null, null, work, character, 'left', { x: 0, y: 0, amount: 0 },
              null, undefined, 1, null, false, undefined, 0, lib === current);
          });
          if (current.scratchPixels() > 128 * 64) throw new Error('Full-size buffer on resume with ' + code);
        }
        release();
        if (current.scratchPixels()) throw new Error('Key buffer survived the release timer');
      }
      for (const code of ['Space', 'Digit1', 'Backspace']) {
        for (const depth of [.37, 1, 1, .68]) {
          check('compact ' + code + ' ' + depth, (lib, ctx) => {
            const work = desk(lib);
            work.pressDepths.set(lib.keyForCode(code, layout), depth);
            lib.drawBearScene(ctx, null, null, work, character, 'left', { x: 0, y: 0, amount: 0 },
              null, undefined, 1, null, false, undefined, 0, lib === current);
          });
          if (current.scratchPixels() > 128 * 64) throw new Error('Oversized key buffer for ' + code);
          if (code === 'Digit1' && !current.scratchPixels()) throw new Error('Missed obstructed key');
        }
      }
      for (const codes of [['ShiftLeft', 'KeyO', 'Digit2'], ['Digit1', 'Digit2'], ['ShiftLeft', 'Backspace']]) {
        for (const depth of [.3, 1, 1, .2]) {
          check('chord ' + codes + ' ' + depth, (lib, ctx) => {
            const work = desk(lib);
            for (const code of codes) work.pressDepths.set(lib.keyForCode(code, layout), depth);
            lib.drawBearScene(ctx, null, null, work, character, 'left', { x: 0, y: 0, amount: 0 },
              null, undefined, 1, null, false, undefined, 0, lib === current);
          });
        }
        if (codes.length === 3 && !(current.scratchPixels() > 0 && current.scratchPixels() <= 128 * 64)) {
          throw new Error('Distant keys retained an oversized working layer: ' + current.scratchPixels());
        }
      }
      current.releaseInteractionLayers(true);
      if (current.scratchPixels() || !current.basePixels()) throw new Error('Incorrect transient cache state');
      check('resume after brief occlusion', (lib, ctx) => lib.paintKeys(ctx, new Map(), character, reverse, layout));
      current.releaseInteractionLayers();
      if (current.scratchPixels() || current.basePixels()) throw new Error('Keyboard cache survived hide');
      check('resume after hide', (lib, ctx) => lib.paintKeys(ctx, new Map(), character, reverse, layout));

      const to = character === '一二' ? '布布' : '一二';
      const swap = (lib, ctx, t) => lib.drawCharacterSwitch(ctx, t, character, to, 'left', desk(lib));
      const exit = (lib, ctx, t) => lib.drawExit(ctx, t, character, desk(lib));
      // Reusing a resting path under the retreating camera changed a Bubu pixel.
      check('moving chair', (lib, ctx) => swap(lib, ctx, (1000 / 60) * 20));
      for (const [draw, until, start, end] of [
        [swap, current.switchHoldUntil, 1655, 2980],
        [exit, current.exitHoldUntil, 160, 160 + 3 * (2700 - 160) / 21],
      ]) {
        if (until(start - 1) || until(end + 1)) throw new Error('Delayed a moving frame');
        for (let at = start; at < end; ) {
          const next = until(at);
          if (!(next > at && next <= end)) throw new Error('Invalid frame deadline at ' + at);
          check('held sprite ' + at, (lib, ctx) => draw(lib, ctx, lib === current ? at : next - .01));
          at = next + .01;
        }
      }
    }

    // Reuse a key across frames, including held depth, overlaps and a cold restart.
    for (const [i, depth] of [0.08, .42, .8, 1, 1, 1, .78, .16, 0, .63, 0].entries()) {
      if (i === 5) current.releaseInteractionLayers(); // hidden during a chord
      if (i === 9) release();
      check('hold ' + i, (lib, ctx) => {
        const depths = new Map();
        if (depth) depths.set(lib.keyForCode('KeyA', layout), depth);
        if (i >= 4 && i <= 6) depths.set(lib.keyForCode('KeyS', layout), .88);
        lib.paintKeys(ctx, depths, character, reverse, layout);
      }, Math.floor(height * .6));
    }
    release();

    for (let i = 0; i < 32; i++) {
      if (i === 4 || i === 16) current.releaseInteractionLayers();
      if (i === 18) release();
      check('scene ' + i, (lib, ctx) => {
        const key = lib.keyForCode(['KeyA', 'KeyP', 'KeyS', 'KeyL', 'Enter', 'Space'][i % 6], layout);
        const mouse = { ...lib.mouseHomeFor(layout) };
        if (i >= 12) { mouse.x += 10; mouse.y -= 12; }
        const rubbing = i >= 14 && i < 26;
        const typing = i < 14 || i === 27;
        const depths = new Map();
        if (typing && i % 5 !== 4) depths.set(key, Math.min(1, (i % 5 + 1) * .29));
        const desk = { mouse, keyboardLayout: layout, devicesFacePet: reverse, pressDepths: depths };
        if (i === 9 || i === 20) desk.mouseButtons = { left: .5, right: .31, middle: .9 };
        const paw = typing ? { aim: lib.keyPoint(key, .83, reverse, layout), swing: (i % 7 + 1) / 7, pressDepth: .4 } : null;
        const rub = rubbing ? { x: Math.sin(i) * 78, y: Math.cos(i) * 78, amount: i === 14 ? .35 : 1 }
          : { x: 0, y: 0, amount: 0 };
        const chair = i > 28 ? lib.fishingChairMotion((i - 28) * .2) : undefined;
        lib.drawBearScene(ctx, i === 6 ? null : paw, i === 5 ? null : paw, desk, character, ['left', 'center', 'right'][i % 3], rub,
          i % 3 ? null : { elapsedMs: i * 123, opacity: .7 }, chair, 1, null, false, undefined,
          typing ? (i === 1 ? .3 : 1) : 0, lib === current && !chair);
      });
    }
    release();
    // The mouse can share a device pixel with the slanted keyboard edge.
    // Cover both travel limits and an overlap beyond the usual pointer range.
    for (const [dx, dy] of [[10, 12], [10, -12], [18, -14], [0, 0]]) {
      check('mouse edge ' + dx + ',' + dy, (lib, ctx) => {
        const home = lib.mouseHomeFor(layout);
        const mouse = { x: home.x + dx, y: home.y + dy };
        const desk = { mouse, keyboardLayout: layout, devicesFacePet: reverse, pressDepths: new Map() };
        lib.drawBearScene(ctx, null, null, desk, character, 'left', { x: 12, y: 5, amount: 1 },
          null, undefined, 1, null, false, undefined, 0, lib === current);
      });
    }
    release();
    for (const { ctx } of pair) ctx.canvas.width = 0;
  }

  try {
    if (!current.switchSpritesReady() || !reference.switchSpritesReady()) throw new Error('Switch sprites missing');
    // Fractional device scales that exercise subpixel key edges.
    compare(337, '一二', '87', false);
    compare(670, '一二', '104', true);
    for (const width of [84, 168, 333, 445, 498, 520, 650, 672, 1008]) {
      for (const name of ['一二', '布布']) {
        for (const layout of ['87', '98', '104', '108']) {
          for (const reverse of [false, true]) compare(width, name, layout, reverse);
        }
      }
    }
    document.body.textContent = 'PASS ' + frames + ' frames (' + standalone + ' keyboard, ' + (frames - standalone) + ' scene), zero changed pixels';
  } catch (error) {
    document.body.textContent = 'FAIL after ' + frames + ' frames: ' + error + '\n' + error.stack;
  }
});
