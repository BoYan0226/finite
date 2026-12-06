(() => {
  'use strict';
  const STEP = 24;
  const GESTURE_PAUSE_MS = 160;
  const fragments = [...document.querySelectorAll('[data-fragment]')].sort((a, b) => Number(a.dataset.fragment) - Number(b.dataset.fragment));
  const scene = document.querySelector('#scene');
  const button = document.querySelector('#continue');
  const ticks = document.querySelector('#ticks');
  const announcement = document.querySelector('#announcement');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let lost = 0;
  let wheelBudget = 0;
  let lastWheel = -Infinity;
  let gestureConsumed = false;
  let lastWheelMagnitude = 0;
  let gesturePeak = 0;
  let fallingSamples = 0;
  let inertiaTail = false;
  let strikeEnergy = 0;
  let touch = null;
  let depth = 0;
  let velocity = 0;
  let blur = 0;
  let blurEnergy = 0;
  let frame = null;
  let lastFrame = null;
  let resting = true;
  let impact = 0;
  let barImpact = 0;
  // Permanent stack: earlier fragments are always above later ones.
  const pieces = fragments.map((element, i) => {
    element.style.zIndex = String(fragments.length - i);
    element.setAttribute('data-next-label', `NEXT / ${String(i + 1).padStart(2, '0')}`);
    return { element, x: 0, y: 0, angle: 0, vx: 0, vy: 0, spin: 0,
      weight: [2, 4, 5, 6, 9].includes(i) ? 1 : 0.45 };
  });
  const progress = [];
  for (let i = 0; i < 10; i++) {
    const tick = document.createElement('i');
    ticks.appendChild(tick);
    progress.push(tick);
  }

  function updateCounter() {
    progress.forEach((tick, i) => tick.classList.toggle('spent', i >= 10 - lost));
    button.style.setProperty('--remaining', String((10 - lost) / 10));
    button.disabled = lost === 10;
    button.setAttribute('aria-label', `${10 - lost} fragments remaining.${lost < 10 ? ' Click to let one go.' : ' The encounter is complete.'}`);
    button.title = lost < 10 ? 'Scroll or click to let one go' : 'The encounter is complete';
    announcement.textContent = `${10 - lost} fragments remaining.`;
  }

  function present() {
    fragments.forEach((fragment, i) => {
      fragment.classList.toggle('is-presented', i === lost && lost < 10);
      if (i < lost) {
        fragment.classList.add('gone');
        fragment.setAttribute('aria-hidden', 'true');
      }
    });
    updateCounter();
  }

  function release() {
    if (lost >= 10) return;
    fragments[lost].classList.add('gone');
    fragments[lost].setAttribute('aria-hidden', 'true');
    lost += 1;
    barImpact = reducedMotion.matches ? 0 : 1;
    present();
  }

  function wake() {
    if (frame !== null || document.hidden) return;
    lastFrame = performance.now();
    frame = requestAnimationFrame(animate);
  }

  function nudgeTable() {
    if (reducedMotion.matches) return;
    impact += 1;
    pieces.forEach((piece, i) => {
      if (i < lost) return;
      const direction = i * 2.39996 + impact * 1.73;
      const gain = piece.weight / (1 + Math.hypot(piece.vx, piece.vy) / 150);
      piece.vx += Math.cos(direction) * 190 * gain;
      piece.vy += Math.sin(direction) * 100 * gain;
      piece.spin += Math.sin(direction + 0.8) * 32 * gain;
    });
  }

  function slidePieces(dt) {
    let sliding = false;
    const decay = Math.exp(-7 * dt);
    const travel = (1 - decay) / 7;
    pieces.forEach((piece, i) => {
      if (reducedMotion.matches || i < lost) piece.vx = piece.vy = piece.spin = 0;
      if (!piece.vx && !piece.vy && !piece.spin) return;
      // Friction absorbs the impulse; objects settle where they slid, without snapping back.
      piece.x = Math.max(-36, Math.min(36, piece.x + piece.vx * travel));
      piece.y = Math.max(-22, Math.min(22, piece.y + piece.vy * travel));
      piece.angle = Math.max(-9, Math.min(9, piece.angle + piece.spin * travel));
      piece.vx *= decay;
      piece.vy *= decay;
      piece.spin *= decay;
      if (Math.hypot(piece.vx, piece.vy) < 0.04 && Math.abs(piece.spin) < 0.01) {
        piece.vx = piece.vy = piece.spin = 0;
      } else sliding = true;
      piece.element.style.setProperty('--drift-x', `${piece.x.toFixed(3)}px`);
      piece.element.style.setProperty('--drift-y', `${piece.y.toFixed(3)}px`);
      piece.element.style.setProperty('--drift-angle', `${piece.angle.toFixed(3)}deg`);
    });
    return sliding;
  }

  function animate(now) {
    frame = null;
    if (document.hidden) { lastFrame = null; strikeEnergy = 0; return; }
    // Bound integration after a dropped frame.
    const dt = Math.min(0.034, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    // Commit removal and both motion impulses in the same render frame.
    // Input received within a single frame is combined, never replayed later.
    if (strikeEnergy > 0 && lost < 10) {
      const energy = strikeEnergy;
      strikeEnergy = 0;
      pushCamera(energy);
      nudgeTable();
      release();
    }
    if (barImpact > 0) {
      barImpact *= Math.exp(-18 * dt);
      if (barImpact < 0.005 || reducedMotion.matches) barImpact = 0;
      button.style.setProperty('--bar-impact', barImpact.toFixed(4));
    }
    const sliding = slidePieces(dt);
    if (reducedMotion.matches) {
      depth = velocity = blur = blurEnergy = 0;
    } else {
      // Exact solution of x'' + 13x' + 28x = 0. No frame-rate-dependent
      // integration, rebound, animation restart, or forced layout reads.
      const slow = (-13 + Math.sqrt(57)) / 2;
      const fast = (-13 - Math.sqrt(57)) / 2;
      const a = (velocity - fast * depth) / (slow - fast);
      const b = depth - a;
      const slowStep = a * Math.exp(slow * dt);
      const fastStep = b * Math.exp(fast * dt);
      depth = slowStep + fastStep;
      velocity = slow * slowStep + fast * fastStep;
      if (depth < 0) { depth = 0; velocity = 0; }
      blurEnergy *= Math.exp(-5.5 * dt);
      const targetBlur = Math.min(18, Math.max(0, velocity) * 2.8 + blurEnergy + Math.max(0, -velocity) * 0.28);
      blur += (targetBlur - blur) * (1 - Math.exp(-40 * dt));
      if (depth < 0.0008 && Math.abs(velocity) < 0.004 && blur < 0.025) depth = velocity = blur = blurEnergy = 0;
    }
    const moving = depth !== 0 || velocity !== 0 || blur !== 0;
    if (moving) {
      const compression = 1 - Math.exp(-depth);
      scene.style.transform = `translate3d(0,0,0) scale(${(1 - 0.34 * compression).toFixed(5)})`;
      scene.style.setProperty('--motion-blur', `${blur.toFixed(2)}px`);
      resting = false;
    } else if (!resting) {
      scene.style.transform = '';
      scene.style.setProperty('--motion-blur', '0px');
      scene.classList.remove('is-moving');
      resting = true;
    }
    if (moving || sliding || barImpact > 0) {
      frame = requestAnimationFrame(animate);
    }
  }

  function pushCamera(pixels) {
    if (reducedMotion.matches) return;
    const energy = 1 - Math.exp(-Math.min(pixels, 1000) / 85);
    // Continuous scroll steps add momentum with diminishing gains.
    const resistance = 1 + depth * 2.8 + Math.max(0, velocity) * 0.22;
    velocity += 11 * energy / resistance;
    blurEnergy = Math.min(24, blurEnergy + 14 * energy / resistance);
    scene.classList.add('is-moving');
  }

  function strike(pixels) {
    if (lost >= 10 || document.hidden) return;
    strikeEnergy = Math.min(240, strikeEnergy + pixels);
    wake();
  }

  function scrollForward(pixels) {
    if (pixels <= 0 || lost >= 10 || document.hidden) return;
    if (gestureConsumed) return;
    wheelBudget += pixels;
    if (wheelBudget >= STEP) {
      gestureConsumed = true;
      strike(Math.max(80, wheelBudget));
      wheelBudget = 0;
    }
  }

  window.addEventListener('wheel', event => {
    if (event.ctrlKey) return;
    event.preventDefault();
    const now = performance.now();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
    const magnitude = Math.abs(pixels);
    const forward = pixels > 0 && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
    // A fresh push can arrive while the device is still emitting old inertia.
    // Detect its renewed acceleration rather than waiting for the camera or tail to settle.
    const renewedPush = forward && gestureConsumed && inertiaTail &&
      magnitude >= Math.max(16, lastWheelMagnitude * 2.2, Math.min(80, gesturePeak * 0.35));
    if (now - lastWheel >= GESTURE_PAUSE_MS || renewedPush) {
      wheelBudget = 0;
      gestureConsumed = false;
      gesturePeak = 0;
      fallingSamples = 0;
      inertiaTail = false;
    }
    lastWheel = now;
    if (!forward) return;
    gesturePeak = Math.max(gesturePeak, magnitude);
    fallingSamples = magnitude <= lastWheelMagnitude && magnitude < gesturePeak * 0.5
      ? fallingSamples + 1 : 0;
    if (fallingSamples >= 3) inertiaTail = true;
    lastWheelMagnitude = magnitude;
    scrollForward(pixels);
  }, { passive: false });

  window.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) { touch = null; return; }
    touch = { x: event.touches[0].clientX, y: event.touches[0].clientY, travelled: 0 };
    wheelBudget = 0;
    gestureConsumed = false;
  }, { passive: true });
  window.addEventListener('touchmove', event => {
    if (!touch || event.touches.length !== 1) return;
    const point = event.touches[0];
    const dy = touch.y - point.clientY;
    const dx = touch.x - point.clientX;
    touch.x = point.clientX;
    touch.y = point.clientY;
    if (dy > 0 && dy > Math.abs(dx)) {
      touch.travelled += dy;
      scrollForward(dy * 1.5);
    }
  }, { passive: true });
  const endTouch = () => { touch = null; };
  window.addEventListener('touchend', endTouch, { passive: true });
  window.addEventListener('touchcancel', endTouch, { passive: true });

  function advance() {
    strike(110);
  }
  window.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (['ArrowDown', 'PageDown', ' '].includes(event.key) && !['BUTTON', 'A'].includes(event.target.tagName)) {
      event.preventDefault();
      advance();
    }
  });
  button.addEventListener('click', advance);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      strikeEnergy = 0; wheelBudget = 0; gestureConsumed = false; lastWheel = -Infinity;
      lastWheelMagnitude = gesturePeak = fallingSamples = 0; inertiaTail = false;
    }
    else wake();
  });
  reducedMotion.addEventListener('change', () => {
    resting = false;
    wake();
  });
  present();
  wake();
})();
