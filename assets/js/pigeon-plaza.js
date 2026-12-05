(() => {
  const ground = document.querySelector('[data-plaza-ground]');
  if (!ground) return;

  const birds = Array.from(ground.querySelectorAll('.pigeon-plaza__bird'), (element) => ({
    element,
    link: element.querySelector('[data-plaza-member]'),
    body: element.querySelectorAll('.rp-body'),
    head: element.querySelectorAll('.rp-head'),
    heading: (element.style.getPropertyValue('--bird-facing').trim() === '-1' ? Math.PI : 0) + randomBetween(-1, 1),
    hopsLeft: 0,
    action: 'idle',
    elapsed: 0,
    duration: randomBetween(0.15, 1.6)
  }));
  if (!birds.length) return;

  // The original two taps, measured from the start of its bow.
  const peckPoses = [
    { time: 0, bow: 0, dip: 0, drop: 0 },
    { time: 0.540, bow: 12, dip: 50, drop: 3 },
    { time: 0.702, bow: 12, dip: 50, drop: 3 },
    { time: 0.864, bow: 10, dip: 43, drop: 2 },
    { time: 0.972, bow: 12, dip: 50, drop: 3 },
    { time: 1.134, bow: 12, dip: 50, drop: 3 },
    { time: 1.998, bow: 0, dip: 0, drop: 0 }
  ];
  const headingOffsets = [0, 0.48, -0.48, 1.05, -1.05, 1.82, -1.82, Math.PI];
  let bounds;
  let birdWidth;
  let birdHeight;
  let frameId = 0;
  let previousTime;

  const intro = document.querySelector('[data-plaza-intro]');
  const touchLayout = window.matchMedia('(hover: none)');
  let currentProfile;

  function showProfile(link) {
    const profile = document.getElementById(link.getAttribute('aria-controls'));
    if (!profile || profile === currentProfile) return profile;
    if (currentProfile) currentProfile.hidden = true;
    if (intro) intro.hidden = true;
    profile.hidden = false;
    currentProfile = profile;
    return profile;
  }

  for (const bird of birds) {
    if (!bird.link) continue;
    const link = bird.link;
    link.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      bird.hovered = true;
      showProfile(link);
    });
    link.addEventListener('pointerleave', () => {
      bird.hovered = false;
    });
    link.addEventListener('focus', () => {
      bird.focused = link.matches(':focus-visible');
      showProfile(link);
    });
    link.addEventListener('blur', () => {
      bird.focused = false;
    });
    link.addEventListener('click', (event) => {
      if (event.detail === 0 || (event.pointerType !== 'touch' && !touchLayout.matches)) return;
      const profile = showProfile(link);
      if (!profile) return;
      event.preventDefault();
      profile.scrollIntoView({ block: 'nearest' });
    });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function mix(a, b, amount) {
    return a + (b - a) * amount;
  }

  function drawPosition(bird, lift = 0) {
    bird.element.style.setProperty('--bird-x', `${bird.x.toFixed(2)}px`);
    bird.element.style.setProperty('--bird-y', `${bird.y.toFixed(2)}px`);
    bird.element.style.setProperty('--bird-lift', `${(-lift).toFixed(2)}px`);
    bird.element.style.zIndex = Math.round(bird.y);
  }

  function setFacing(bird, facing) {
    bird.element.style.setProperty('--bird-facing', facing);
  }

  function setAction(bird, action, duration) {
    bird.action = action;
    bird.duration = duration;
    bird.elapsed = 0;
  }

  function resize() {
    const width = ground.clientWidth;
    const height = ground.clientHeight;
    birdWidth = birds[0].element.offsetWidth;
    birdHeight = birds[0].element.offsetHeight;
    if (!width || !height || !birdWidth || !birdHeight) return;

    const previousBounds = bounds;
    const inset = Math.min(width / 2, birdWidth / 2 + 8);
    const bottom = Math.max(0, height - birdHeight * 0.12 - 10);
    bounds = { left: inset, right: width - inset, top: Math.min(bottom, birdHeight + 10), bottom };
    birds.forEach((bird) => {
      if (previousBounds) {
        const xFraction = (bird.x - previousBounds.left) / (previousBounds.right - previousBounds.left || 1);
        const yFraction = (bird.y - previousBounds.top) / (previousBounds.bottom - previousBounds.top || 1);
        bird.x = clamp(mix(bounds.left, bounds.right, xFraction), bounds.left, bounds.right);
        bird.y = clamp(mix(bounds.top, bounds.bottom, yFraction), bounds.top, bounds.bottom);
        if (bird.action === 'hop') setAction(bird, 'idle', 0.2);
      } else {
        const restX = parseFloat(bird.element.style.getPropertyValue('--rest-x')) / 100;
        const restY = parseFloat(bird.element.style.getPropertyValue('--rest-y')) / 100;
        bird.x = clamp(width * restX, bounds.left, bounds.right);
        bird.y = clamp(height * restY, bounds.top, bounds.bottom);
      }
      drawPosition(bird);
    });
    ground.dataset.plazaActive = 'true';
    syncAnimation();
  }

  function spacingPenalty(bird, x, y) {
    let penalty = 0;
    birds.forEach((neighbor) => {
      if (neighbor === bird) return;
      const neighborX = neighbor.action === 'hop' ? neighbor.targetX : neighbor.x;
      const neighborY = neighbor.action === 'hop' ? neighbor.targetY : neighbor.y;
      const distance = Math.hypot((x - neighborX) / (birdWidth * 0.65), (y - neighborY) / (birdHeight * 0.48));
      penalty += Math.max(0, 1 - distance) * 2.1;
    });
    return penalty;
  }

  function beginHop(bird) {
    const stride = birdWidth * randomBetween(0.24, 0.44);
    const heading = bird.heading + randomBetween(-0.35, 0.35);
    let destination;

    headingOffsets.forEach((offset) => {
      const direction = heading + offset;
      const x = clamp(bird.x + Math.cos(direction) * stride, bounds.left, bounds.right);
      const y = clamp(bird.y + Math.sin(direction) * stride * 0.72, bounds.top, bounds.bottom);
      const distance = Math.hypot(x - bird.x, (y - bird.y) / 0.72);
      if (distance < stride * 0.25) return;
      const score = distance / stride - spacingPenalty(bird, x, y) - Math.abs(offset) * 0.15;
      if (!destination || score > destination.score) destination = { x, y, direction, score };
    });

    if (!destination) {
      bird.hopsLeft = 0;
      setAction(bird, 'idle', randomBetween(0.35, 0.6));
      return;
    }

    bird.heading = destination.direction;
    bird.startX = bird.x;
    bird.startY = bird.y;
    bird.targetX = destination.x;
    bird.targetY = destination.y;
    bird.hopHeight = birdHeight * randomBetween(0.09, 0.17);
    if (Math.abs(bird.targetX - bird.x) > 5) setFacing(bird, bird.targetX > bird.x ? 1 : -1);
    bird.hopsLeft -= 1;
    setAction(bird, 'hop', randomBetween(0.38, 0.55));
  }

  function drawPeck(bird) {
    const current = peckPoses.findIndex((pose) => pose.time >= bird.elapsed);
    const end = peckPoses[Math.max(1, current)];
    const start = peckPoses[Math.max(0, current - 1)];
    const progress = clamp((bird.elapsed - start.time) / (end.time - start.time), 0, 1);
    const eased = progress * progress * (3 - 2 * progress);
    const drop = mix(start.drop, end.drop, eased).toFixed(2);
    const bow = mix(start.bow, end.bow, eased).toFixed(2);
    const dip = mix(start.dip, end.dip, eased).toFixed(2);
    const pose = `${drop},${bow},${dip}`;
    if (pose === bird.lastPeck) return;
    bird.lastPeck = pose;
    bird.body.forEach((part) => part.setAttribute('transform', `translate(0 ${drop}) rotate(${bow} 141 177)`));
    bird.head.forEach((part) => part.setAttribute('transform', `rotate(${dip} 132 149)`));
  }

  function updateBird(bird, delta) {
    if (bird.hovered || bird.focused) return;
    bird.elapsed = Math.min(bird.duration, bird.elapsed + delta);

    if (bird.action === 'hop') {
      const progress = bird.elapsed / bird.duration;
      bird.x = mix(bird.startX, bird.targetX, progress);
      bird.y = mix(bird.startY, bird.targetY, progress);
      drawPosition(bird, 4 * bird.hopHeight * progress * (1 - progress));
      if (bird.elapsed === bird.duration) {
        const rest = bird.hopsLeft > 0 ? randomBetween(0.16, 0.38) : randomBetween(0.52, 1.12);
        setAction(bird, 'idle', rest);
      }
      return;
    }

    if (bird.action === 'peck') {
      drawPeck(bird);
      if (bird.elapsed === bird.duration) {
        bird.body.forEach((part) => part.removeAttribute('transform'));
        bird.head.forEach((part) => part.removeAttribute('transform'));
        bird.lastPeck = undefined;
        setAction(bird, 'idle', randomBetween(0.70, 1.55));
      }
      return;
    }

    if (bird.elapsed < bird.duration) return;
    if (bird.hopsLeft > 0) {
      beginHop(bird);
    } else if (Math.random() < 0.34) {
      setAction(bird, 'peck', peckPoses[peckPoses.length - 1].time);
    } else {
      bird.hopsLeft = Math.floor(randomBetween(2, 5));
      beginHop(bird);
    }
  }

  function tick(time) {
    const delta = previousTime === undefined ? 0 : Math.min((time - previousTime) / 1000, 0.05);
    previousTime = time;
    birds.forEach((bird) => updateBird(bird, delta));
    frameId = requestAnimationFrame(tick);
  }

  function syncAnimation() {
    if (document.hidden || !bounds) {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
      previousTime = undefined;
    } else if (!frameId) {
      frameId = requestAnimationFrame(tick);
    }
  }

  document.addEventListener('visibilitychange', syncAnimation);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(resize);
    observer.observe(ground);
    observer.observe(birds[0].element);
  } else {
    window.addEventListener('resize', resize);
  }
  resize();
})();
