// Pure shared geometry helpers for authentic left-hand arched card fans (Pişti & Batak)
// Zero DOM / Three.js dependencies so both VR/3D scene, mobile 2D dock, and Node tests share one source of truth.

/**
 * Computes the 3D local transform inside `playerHandGroup` for card `idx` of `total`.
 * Uses a circular arc around a bottom-left palm pivot with strictly monotonic left-to-right Z
 * so every card overlaps like cards held in a real left hand and top-left indices stay uncovered.
 */
export function computeLeftHandFanCardTransform(idx, total) {
  if (total <= 1) {
    const angle = -0.05;
    return {
      x: 0,
      y: 0,
      z: 0,
      angle,
      rotZ: -angle,
      liftDirX: Math.sin(angle),
      liftDirY: Math.cos(angle),
      radius: 0.30,
    };
  }

  let radius;
  let stepAngle;
  if (total <= 4) {
    radius = 0.30;
    stepAngle = total === 2 ? 0.155 : total === 3 ? 0.15 : 0.145;
  } else if (total <= 6) {
    radius = 0.35;
    stepAngle = Math.min(0.135, 0.62 / (total - 1));
  } else {
    radius = 0.43;
    stepAngle = Math.min(0.125, 0.94 / (total - 1));
  }

  const wristBias = -0.035; // Slight natural left-wrist tilt (~-2 deg)
  const angle = (idx - (total - 1) / 2) * stepAngle + wristBias;

  const x = Math.sin(angle) * radius;
  const y = (Math.cos(angle) - 1) * radius;
  const z = idx * 0.0034; // Strictly increasing left-to-right depth
  const rotZ = -angle;
  const liftDirX = Math.sin(angle);
  const liftDirY = Math.cos(angle);

  return { x, y, z, angle, rotZ, liftDirX, liftDirY, radius };
}

/**
 * Computes mobile 2D CSS coordinates for a left-hand arched card fan.
 * Keeps every top-left corner rank/suit strip uncovered (>= 20px) and fits 13 Batak cards on 360px+ screens.
 */
export function computeMobileLeftHandFanLayout(count, containerWidth = 360, isLandscape = false) {
  const safeCount = Math.max(0, Math.floor(count || 0));
  const safeWidth = Math.max(260, Number(containerWidth) || 360);

  let cardW;
  let cardH;
  if (!isLandscape) {
    if (safeCount <= 5) {
      cardW = 68;
      cardH = 100;
    } else if (safeWidth >= 390) {
      cardW = 58;
      cardH = 88;
    } else if (safeWidth >= 340) {
      cardW = 54;
      cardH = 82;
    } else {
      cardW = 52;
      cardH = 78;
    }
  } else if (safeCount <= 5) {
    cardW = 58;
    cardH = 84;
  } else {
    cardW = 50;
    cardH = 74;
  }

  const topPad = isLandscape ? 16 : 22;
  if (safeCount === 0) {
    return {
      cardW,
      cardH,
      stepX: 0,
      fanWidth: 0,
      rotPadLeft: 0,
      rotPadRight: 0,
      visualWidth: 0,
      stageWidth: safeWidth,
      stageHeight: cardH + topPad + 14,
      topPad,
      needsScroll: false,
      isDense: false,
      cards: [],
    };
  }

  const wristBiasDeg = -1.8;
  const totalSpread =
    safeCount <= 1
      ? 0
      : safeCount === 2
        ? 12
        : safeCount === 3
          ? 20
          : safeCount === 4
            ? 26
            : Math.min(30, 12 + (safeCount - 2) * 1.7);

  const firstRotDeg = safeCount === 1 ? -4 : -(totalSpread / 2) + wristBiasDeg;
  const lastRotDeg = safeCount === 1 ? -4 : (totalSpread / 2) + wristBiasDeg;
  const leftRad = Math.abs(Math.min(0, firstRotDeg)) * (Math.PI / 180);
  const rightRad = Math.abs(Math.max(0, lastRotDeg)) * (Math.PI / 180);
  const rotPadLeft = Math.max(
    2,
    Math.ceil(cardW * 0.5 * (Math.cos(leftRad) - 1) + cardH * 0.88 * Math.sin(leftRad))
  );
  const rotPadRight = Math.max(
    2,
    Math.ceil(cardW * 0.5 * (Math.cos(rightRad) - 1) + cardH * 0.88 * Math.sin(rightRad))
  );

  const usableUnrotatedW = Math.max(210, safeWidth - rotPadLeft - rotPadRight - 4);
  const idealStep =
    safeCount <= 4
      ? Math.round(cardW * 0.56)
      : safeCount <= 6
        ? Math.round(cardW * 0.48)
        : Math.round(cardW * 0.42);
  const minStep = safeWidth < 340 ? 19 : 20;
  const fitStep = safeCount > 1 ? Math.floor((usableUnrotatedW - cardW) / (safeCount - 1)) : 0;
  const stepX = safeCount > 1 ? Math.max(minStep, Math.min(idealStep, fitStep)) : 0;
  const fanWidth = cardW + (safeCount - 1) * stepX;
  const visualWidth = rotPadLeft + fanWidth + rotPadRight;
  const needsScroll = visualWidth > safeWidth + 2;
  const startLeft = needsScroll
    ? rotPadLeft + 4
    : rotPadLeft + Math.max(0, Math.round((safeWidth - visualWidth) / 2));

  const maxArcDrop = isLandscape
    ? Math.min(12, 3 + safeCount * 0.7)
    : Math.min(20, 4 + safeCount * 1.25);
  const stageHeight = cardH + Math.ceil(maxArcDrop) + topPad + 14;

  const cards = [];
  for (let idx = 0; idx < safeCount; idx++) {
    const norm = safeCount > 1 ? (idx / (safeCount - 1)) * 2 - 1 : 0;
    const rotDeg =
      safeCount === 1 ? -4 : Number((norm * (totalSpread / 2) + wristBiasDeg).toFixed(2));
    const arcY =
      safeCount === 1
        ? 0
        : Math.round(norm * norm * maxArcDrop + (norm < 0 ? Math.abs(norm) * 2 : 0));
    cards.push({
      idx,
      left: startLeft + idx * stepX,
      top: topPad + arcY,
      rotDeg,
      zIndex: idx + 1,
    });
  }

  return {
    cardW,
    cardH,
    stepX,
    fanWidth,
    rotPadLeft,
    rotPadRight,
    visualWidth,
    stageWidth: needsScroll ? visualWidth + 8 : safeWidth,
    stageHeight,
    topPad,
    needsScroll,
    isDense: safeCount >= 7,
    cards,
  };
}
