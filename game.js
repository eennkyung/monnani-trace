/* =========================================================
   못난이 사생대회 — game.js
   ========================================================= */

const CANVAS_SIZE = 340;
const BRUSH_RADIUS = 5;           // 브러시 두께 (px)
const WHITE_THRESHOLD = 230;      // 흰 배경 제거 임계값
const EDGE_TOLERANCE = 15;        // 테두리에서 몇 px 이내면 정답으로 인정

// ── 상태 ──────────────────────────────────────────────────
let currentStage = 0;
let scores = [];
let isDrawing = false;
let lastX = 0, lastY = 0;
let silhouetteMask = null;        // Uint8Array: 실루엣 픽셀 맵
let edgeMask = null;              // Uint8Array: 테두리 픽셀 맵

// ── 캔버스 ────────────────────────────────────────────────
const guideCanvas = document.getElementById('canvas-guide');
const drawCanvas  = document.getElementById('canvas-draw');
const guideCtx    = guideCanvas.getContext('2d');
const drawCtx     = drawCanvas.getContext('2d');

[guideCanvas, drawCanvas].forEach(c => {
  c.width  = CANVAS_SIZE;
  c.height = CANVAS_SIZE;
});

// ── 화면 전환 ─────────────────────────────────────────────
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ── 참여자 카운터 애니메이션 ──────────────────────────────
function animateParticipants() {
  const el = document.getElementById('participant-count');
  const target = 8264012;
  let current = target - 1024;
  const step = () => {
    current = Math.min(current + Math.floor(Math.random() * 5 + 1), target);
    el.textContent = current.toLocaleString('ko-KR');
    if (current < target) requestAnimationFrame(step);
  };
  step();
}

// ── 이미지 로드 ───────────────────────────────────────────
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload  = () => resolve(img);
    img.onerror = () => reject(new Error(`이미지 로드 실패: ${src}`));
    img.src = src;
  });
}

// ── 흰 배경 제거 ──────────────────────────────────────────
// near-white 픽셀의 alpha를 0으로 설정
function removeWhiteBg(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (r > WHITE_THRESHOLD && g > WHITE_THRESHOLD && b > WHITE_THRESHOLD) {
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imageData, 0, 0);
}

// ── 실루엣 마스크 생성 ────────────────────────────────────
function buildSilhouetteMask(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = d[i * 4 + 3] > 20 ? 1 : 0;
  }
  return mask;
}

// ── 테두리(엣지) 마스크 생성 ─────────────────────────────
// 실루엣 픽셀 중 인접 픽셀에 배경이 있으면 테두리로 판정
function buildEdgeMask(mask, width, height) {
  const edge = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!mask[i]) continue;
      // 상하좌우 중 하나라도 배경이면 → 테두리
      if (!mask[i - 1] || !mask[i + 1] || !mask[i - width] || !mask[i + width]) {
        edge[i] = 1;
      }
    }
  }
  return edge;
}

// ── 실루엣 이미지를 guide 캔버스에 그리기 ────────────────
async function drawGuide(item) {
  guideCtx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

  try {
    const img = await loadImage(item.image);

    // 이미지를 캔버스 중앙에 맞게 (패딩 5px, 110% 확대) 그리기
    const padding = 5;
    const maxW = CANVAS_SIZE - padding * 2;
    const maxH = CANVAS_SIZE - padding * 2;
    const scale = Math.min(maxW / img.width, maxH / img.height) * 1.1;
    const w = img.width  * scale;
    const h = img.height * scale;
    const x = (CANVAS_SIZE - w) / 2;
    const y = (CANVAS_SIZE - h) / 2;

    guideCtx.drawImage(img, x, y, w, h);

    // 흰 배경 제거 (배경있는 이미지)
    if (item.hasWhiteBg) {
      removeWhiteBg(guideCtx, CANVAS_SIZE, CANVAS_SIZE);
    }

    // 실루엣 마스크 & 테두리 마스크 생성
    silhouetteMask = buildSilhouetteMask(guideCtx, CANVAS_SIZE, CANVAS_SIZE);
    edgeMask = buildEdgeMask(silhouetteMask, CANVAS_SIZE, CANVAS_SIZE);

    // 가이드를 40% 투명도로 표시 (사용자가 선 위에 그릴 수 있도록)
    const imageData = guideCtx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 0) d[i + 3] = Math.round(d[i + 3] * 0.38);
    }
    guideCtx.putImageData(imageData, 0, 0);

  } catch (e) {
    // 이미지 없을 때 폴백: 글자 안내
    console.warn(e.message);
    guideCtx.fillStyle = '#e0d5c8';
    guideCtx.fillRect(40, 60, 260, 220);
    guideCtx.fillStyle = '#a09080';
    guideCtx.font = 'bold 18px sans-serif';
    guideCtx.textAlign = 'center';
    guideCtx.fillText('images/ 폴더에', CANVAS_SIZE / 2, 160);
    guideCtx.fillText(`${item.image.split('/')[1]} 를`, CANVAS_SIZE / 2, 185);
    guideCtx.fillText('넣어주세요!', CANVAS_SIZE / 2, 210);

    // 폴백용 더미 마스크 (가운데 사각형)
    silhouetteMask = new Uint8Array(CANVAS_SIZE * CANVAS_SIZE);
    for (let y = 60; y < 280; y++) {
      for (let x = 40; x < 300; x++) {
        silhouetteMask[y * CANVAS_SIZE + x] = 1;
      }
    }
    edgeMask = buildEdgeMask(silhouetteMask, CANVAS_SIZE, CANVAS_SIZE);
  }
}

// ── 단계 시작 ─────────────────────────────────────────────
async function startStage(index) {
  currentStage = index;
  const item = ITEMS[index];

  document.getElementById('stage-label').textContent = `${index + 1} / ${ITEMS.length}`;
  document.getElementById('item-name').textContent = item.name;
  document.getElementById('score-live').textContent = '0%';

  clearCanvas();
  showScreen('screen-game');

  await drawGuide(item);
}

// ── 드로잉: 좌표 추출 ─────────────────────────────────────
function getPos(e) {
  const rect = drawCanvas.getBoundingClientRect();
  const scaleX = CANVAS_SIZE / rect.width;
  const scaleY = CANVAS_SIZE / rect.height;
  if (e.touches) {
    return {
      x: (e.touches[0].clientX - rect.left) * scaleX,
      y: (e.touches[0].clientY - rect.top)  * scaleY,
    };
  }
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top)  * scaleY,
  };
}

// ── 드로잉: 시작 ─────────────────────────────────────────
function startDrawing(e) {
  e.preventDefault();
  isDrawing = true;
  const { x, y } = getPos(e);
  lastX = x; lastY = y;

  // 점 찍기
  drawCtx.beginPath();
  drawCtx.arc(x, y, BRUSH_RADIUS / 2, 0, Math.PI * 2);
  drawCtx.fillStyle = '#1a1a1a';
  drawCtx.fill();
}

// ── 드로잉: 선 그리기 ─────────────────────────────────────
function draw(e) {
  if (!isDrawing) return;
  e.preventDefault();

  const { x, y } = getPos(e);

  drawCtx.beginPath();
  drawCtx.moveTo(lastX, lastY);
  drawCtx.lineTo(x, y);
  drawCtx.strokeStyle = '#1a1a1a';
  drawCtx.lineWidth   = BRUSH_RADIUS;
  drawCtx.lineCap     = 'round';
  drawCtx.lineJoin    = 'round';
  drawCtx.stroke();

  lastX = x; lastY = y;
}

function stopDrawing(e) {
  if (e) e.preventDefault();
  if (!isDrawing) return;
  isDrawing = false;
  submitDrawing();
}

// ── 지우기 ────────────────────────────────────────────────
function clearCanvas() {
  drawCtx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  document.getElementById('score-live').textContent = '0%';
}

// ── 점수 계산: 거리 가중치 테두리 트레이싱 ───────────────
//
// [A] 정확도 점수 (70%)
//   - 테두리 픽셀마다 가장 가까운 획까지 거리를 측정
//   - 거리 0 → 1.0점 / 거리 MAX_DIST → 0점 (코사인 감쇠)
//   - 전체 테두리 픽셀 평균 → 0~1
//
// [B] 커버리지 점수 (30%)
//   - 테두리 픽셀 중 MAX_DIST 이내에 획이 지나간 비율
//   - 얼마나 빠짐없이 따라 그렸는지 측정
//
// [C] 외곽 이탈 패널티
//   - 실루엣 밖에 그린 획이 많을수록 감점
//
function calculateScore() {
  if (!edgeMask || !silhouetteMask) return 0;

  const MAX_DIST = EDGE_TOLERANCE; // 인정 반경 (px)

  const drawData = drawCtx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE).data;

  // 그린 픽셀 맵
  const drawn = new Uint8Array(CANVAS_SIZE * CANVAS_SIZE);
  let drawnCount = 0;
  let outsideCount = 0;
  for (let i = 0; i < drawn.length; i++) {
    if (drawData[i * 4 + 3] > 10) {
      drawn[i] = 1;
      drawnCount++;
      if (!silhouetteMask[i]) outsideCount++;
    }
  }

  if (drawnCount === 0) return 0;

  // 테두리 픽셀마다 거리 기반 점수 집계
  let edgeTotal     = 0;
  let accuracySum   = 0; // 거리 가중치 합산
  let coveredCount  = 0; // MAX_DIST 이내에 획이 있는 테두리 수

  for (let y = 0; y < CANVAS_SIZE; y++) {
    for (let x = 0; x < CANVAS_SIZE; x++) {
      const i = y * CANVAS_SIZE + x;
      if (!edgeMask[i]) continue;
      edgeTotal++;

      // 이 테두리 픽셀에서 가장 가까운 획까지의 거리
      let minDist = MAX_DIST + 1;
      outer: for (let dy = -MAX_DIST; dy <= MAX_DIST; dy++) {
        for (let dx = -MAX_DIST; dx <= MAX_DIST; dx++) {
          if (dx * dx + dy * dy > MAX_DIST * MAX_DIST) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= CANVAS_SIZE || ny < 0 || ny >= CANVAS_SIZE) continue;
          if (drawn[ny * CANVAS_SIZE + nx]) {
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d < minDist) {
              minDist = d;
              if (minDist === 0) break outer;
            }
          }
        }
      }

      if (minDist <= MAX_DIST) {
        coveredCount++;
        // 코사인 감쇠: 거리 0 → 1.0, 거리 MAX_DIST → 0
        const t = minDist / MAX_DIST;
        accuracySum += (1 + Math.cos(Math.PI * t)) / 2;
      }
    }
  }

  if (edgeTotal === 0) return 0;

  const accuracyScore  = accuracySum / edgeTotal;          // [A] 0~1
  const coverageScore  = coveredCount / edgeTotal;         // [B] 0~1
  const outsideRatio   = outsideCount / drawnCount;        // 이탈 비율
  const penalty        = outsideRatio * 0.25;              // [C] 패널티

  const combined = accuracyScore * 0.7 + coverageScore * 0.3;
  const final    = combined * (1 - penalty);

  return Math.round(Math.min(final * 100, 100));
}

// ── 채점 ──────────────────────────────────────────────────
function submitDrawing() {
  document.getElementById('score-live').textContent = '…';
  const score = calculateScore();
  scores.push({ name: ITEMS[currentStage].name, emoji: ITEMS[currentStage].emoji, score });

  const { title, emoji, comment, tag } = getResultText(score);
  document.getElementById('result-tag').textContent   = tag;
  document.getElementById('result-title').textContent = title;
  document.getElementById('result-emoji').textContent = emoji;
  document.getElementById('result-score-val').textContent = score;
  document.getElementById('result-comment').textContent   = comment;

  showScreen('screen-result');
}

function getResultText(score) {
  if (score >= 85) return {
    tag: '완벽해요!', emoji: '🌟',
    title: '천재 화가!',
    comment: '테두리를 아주 정확하게 따라 그렸어요!\n못난이 농산물 박스가 기다리고 있어요! 🎁',
  };
  if (score >= 65) return {
    tag: '잘했어요!', emoji: '😊',
    title: '꽤 잘 그렸어요!',
    comment: '테두리의 대부분을 따라 그렸네요.\n빠진 부분만 좀 더 채워볼까요?',
  };
  if (score >= 40) return {
    tag: '괜찮아요~', emoji: '🙂',
    title: '절반은 성공!',
    comment: '테두리를 더 꼼꼼히 따라 그려보세요.\n못난이처럼 개성 있게 도전해봐요!',
  };
  return {
    tag: '아쉬워요', emoji: '😅',
    title: '다시 도전해봐요!',
    comment: '실루엣의 외곽선을 따라 선을 그어보세요.\n삐뚤빼뚤해도 괜찮아요!',
  };
}

// ── 다음 단계 or 최종 결과 ────────────────────────────────
function nextStage() {
  if (currentStage + 1 < ITEMS.length) {
    startStage(currentStage + 1);
  } else {
    showFinal();
  }
}

// ── 최종 결과 ─────────────────────────────────────────────
function showFinal() {
  const total = Math.round(scores.reduce((s, r) => s + r.score, 0) / scores.length);

  document.getElementById('total-score-val').textContent = total;

  let grade = '';
  if (total >= 85) grade = '🥇 농산물 박스 획득!\n진짜 사생대회 우승자!';
  else if (total >= 65) grade = '🥈 훌륭한 솜씨예요!\n다음엔 만점 도전!';
  else if (total >= 40) grade = '🥉 못난이처럼 개성 있어요!\n조금만 더 연습해봐요.';
  else grade = '😅 못난이보다 더 못난이!\n그래도 귀여워요 💚';

  document.getElementById('final-grade').textContent = grade;

  // 점수표
  const board = document.getElementById('score-board');
  board.innerHTML = '';
  scores.forEach(r => {
    const row = document.createElement('div');
    row.className = 'score-row';
    row.innerHTML = `
      <span class="sname">${r.emoji} ${r.name}</span>
      <div class="score-bar-bg"><div class="score-bar-fill" data-pct="${r.score}"></div></div>
      <span class="sval">${r.score}점</span>
    `;
    board.appendChild(row);
  });

  showScreen('screen-final');

  // 바 애니메이션
  requestAnimationFrame(() => {
    document.querySelectorAll('.score-bar-fill').forEach(bar => {
      bar.style.width = bar.dataset.pct + '%';
    });
  });
}

// ── 재시작 ────────────────────────────────────────────────
function restart() {
  scores = [];
  currentStage = 0;
  clearCanvas();
  showScreen('screen-start');
}

// ── 이벤트 바인딩 ─────────────────────────────────────────
document.getElementById('btn-start').addEventListener('click', () => startStage(0));
document.getElementById('btn-clear').addEventListener('click', clearCanvas);
document.getElementById('btn-submit').addEventListener('click', submitDrawing);
document.getElementById('btn-next').addEventListener('click', nextStage);
document.getElementById('btn-restart').addEventListener('click', restart);

// 마우스
drawCanvas.addEventListener('mousedown',  startDrawing);
drawCanvas.addEventListener('mousemove',  draw);
drawCanvas.addEventListener('mouseup',    stopDrawing);
drawCanvas.addEventListener('mouseleave', stopDrawing);

// 터치
drawCanvas.addEventListener('touchstart',  startDrawing, { passive: false });
drawCanvas.addEventListener('touchmove',   draw,         { passive: false });
drawCanvas.addEventListener('touchend',    stopDrawing,  { passive: false });
drawCanvas.addEventListener('touchcancel', stopDrawing,  { passive: false });

// ── 초기화 ───────────────────────────────────────────────
animateParticipants();
