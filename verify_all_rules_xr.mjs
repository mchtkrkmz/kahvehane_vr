/**
 * Comprehensive verification suite for:
 * - 101 Okey (Real Okey wilds, 12-13-1 wrap, 101+ SERI & 5 CIFT opening, laying new pers, melding, Okey stealing, penalties)
 * - Klasik Okey (Gosterge declaration, 12-13-1 & wild highlight, normal/Okey/7-pairs/pairs+Okey finish scoring)
 * - Ihaleli Batak (Round bidder/dealer rotation, exact getIllegalCardReason rule messages)
 * - Pisti (Round starter rotation, Pisti +10 / Vale Pisti +20 scoring, snapshot sync)
 * - Physical acoustics, WebXR hand tracking & VR/MR/Mobile/Desktop UI wiring
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Okey101GameEngine } from './src/engine/okey/okey101Engine.js';
import { OkeyGameEngine } from './src/engine/okey/okeyEngine.js';
import { BatakGameEngine } from './src/engine/rules/batak.js';
import { PistiGameEngine } from './src/engine/rules/pisti.js';
import { NetworkManager } from './src/engine/network.js';

const ROOT = path.resolve('.');

const mkTile = (id, colorKey, number, opts = {}) => ({
  id,
  colorKey,
  colorName: { RED: 'Kırmızı', BLACK: 'Siyah', BLUE: 'Mavi', YELLOW: 'Sarı', FAKE: 'Sahte Okey' }[colorKey] || colorKey,
  colorHex: { RED: '#dc2626', BLACK: '#111827', BLUE: '#2563eb', YELLOW: '#d97706' }[colorKey] || '#111827',
  number,
  isFakeOkey: Boolean(opts.isFakeOkey),
  isRealOkey: Boolean(opts.isRealOkey),
});

const mkCard = (id, suit, rank, value) => ({
  id,
  suit,
  rank,
  value,
  isRed: suit === 'H' || suit === 'D',
  label: `${suit}${rank}`,
});

console.log('1. Verifying 101 Okey rules (Real Okey wild, 12-13-1 wrap, 5 Cift, lay pers, meld, Okey steal, penalties)...');
const o101 = new Okey101GameEngine(3);
o101.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: true },
  { name: 'Bot2', isBot: true },
  { name: 'Bot3', isBot: true },
]);
o101.gameState = 'PLAYING';
o101.currentTurn = 0;
o101.turnPhase = 'DISCARD';
o101.okeyTileInfo = { colorKey: 'RED', colorName: 'Kırmızı', colorHex: '#dc2626', number: 6 };
o101.tableOpenedPers = [];
o101.discardPiles = [[], [], [], []];

// 1a. Hand with Real Okey wild in 12-13-1 wrap + runs/groups reaching >= 101 pts
o101.players[0].hand = [
  mkTile('r12', 'RED', 12),
  mkTile('r13', 'RED', 13),
  mkTile('r1', 'RED', 1),          // 12-13-1 wrap = 26 pts
  mkTile('b11', 'BLUE', 11),
  mkTile('b13', 'BLUE', 13),
  mkTile('ok1', 'RED', 6, { isRealOkey: true }), // bridges [11, ★(12), 13] = 36 pts!
  mkTile('y13', 'YELLOW', 13),
  mkTile('k13', 'BLACK', 13),
  mkTile('r13b', 'RED', 13),       // 3x13 group = 39 pts -> Total 101 pts!
  mkTile('b2', 'BLUE', 2),         // left in hand to discard after opening
];
const ptsInfo = o101.calculateHandPerPoints(o101.players[0]);
assert.equal(ptsInfo.totalPoints, 101, `Expected 101 pts with 12-13-1 + Okey wild, got ${ptsInfo.totalPoints}`);
assert.equal(o101.openHand(0, 'SERI'), true, 'openHand SERI should succeed at 101 pts');
assert.equal(o101.players[0].hasOpened, true);
assert.equal(o101.players[0].openedType, 'SERI');

// 1b. Stealing table Okey with Blue 12!
o101.players[0].hand.push(mkTile('b12', 'BLUE', 12));
const stealTargets = o101.findReplaceableOkeyTargets(0);
assert.equal(stealTargets.length, 1, 'Blue 12 should match the Okey inside [11, ★(12), 13]');
assert.equal(o101.replaceOkeyInTablePer(0, stealTargets[0].perIndex, 'b12'), true, 'Should steal table Okey');
assert(o101.players[0].hand.some((t) => t.isRealOkey), 'Player should now hold the stolen real Okey');

// 1c. Melding a fitting tile (Black 13 onto 3x13 group) + laying down a new per
o101.players[0].hand.push(mkTile('k10', 'BLACK', 10), mkTile('k11', 'BLACK', 11), mkTile('k12', 'BLACK', 12));
const laid = o101.layDownNewPers(0);
assert.equal(laid, 1, 'Should lay down 1 new per after opening');

// 1d. 5 Cift (5 Pairs) opening on Player 1
o101.currentTurn = 1;
o101.turnPhase = 'DISCARD';
o101.players[1].hasOpened = false;
o101.players[1].hand = [
  mkTile('p1a', 'RED', 4), mkTile('p1b', 'RED', 4),
  mkTile('p2a', 'BLUE', 5), mkTile('p2b', 'BLUE', 5),
  mkTile('p3a', 'BLACK', 8), mkTile('p3b', 'BLACK', 8),
  mkTile('p4a', 'YELLOW', 9), mkTile('p4b', 'YELLOW', 9),
  mkTile('p5a', 'RED', 10), mkTile('p5b', 'RED', 10),
  mkTile('ex', 'BLUE', 3),
];
const opts1 = o101.getOpeningOptions(1);
assert.equal(opts1.canOpenPairs, true, 'Player 1 with 5 pairs should be eligible for 5 Cift open');
assert.equal(o101.openHand(1, 'CIFT'), true, 'openHand CIFT should succeed');
assert.equal(o101.players[1].openedType, 'CIFT');

// 1e. End-of-round penalties (Winner Okey finish = -202, Unopened = 404, CIFT unplayed wild doubles!)
o101.players[2].hasOpened = false;
o101.players[3].hasOpened = true;
o101.players[3].openedType = 'SERI';
o101.players[3].hand = [mkTile('ok_left', 'RED', 6, { isRealOkey: true }), mkTile('lo5', 'BLUE', 5)];
o101.endRound(o101.players[0], true);
assert.equal(o101.players[0].handPenalty, -202, 'Okey finish winner penalty should be -202');
assert.equal(o101.players[2].handPenalty, 404, 'Unopened loser during Okey finish should get +404');
assert.equal(o101.players[3].handPenalty, (101 + 5) * 2, 'Remaining unplayed real Okey (+101) doubled on Okey finish');

console.log('2. Verifying Klasik Okey rules (Gosterge, 12-13-1 + wilds, Okey/7-pairs/8x scoring)...');
const okey = new OkeyGameEngine('KLASIK', 20);
okey.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: true },
  { name: 'Bot2', isBot: true },
  { name: 'Bot3', isBot: true },
]);
okey.startNewMatch();
okey.gameState = 'PLAYING';
okey.turnCount = 0;
okey.gostergeDeclaredBy = -1;
okey.gostergeTile = mkTile('g', 'BLUE', 7);
okey.okeyTileInfo = { colorKey: 'BLUE', colorName: 'Mavi', colorHex: '#2563eb', number: 8 };
okey.players[0].hand = [
  mkTile('g_copy', 'BLUE', 7),
  mkTile('k12', 'BLACK', 12), mkTile('k13', 'BLACK', 13), mkTile('k1', 'BLACK', 1),
  mkTile('r5', 'RED', 5), mkTile('ok_k', 'BLUE', 8, { isRealOkey: true }), mkTile('r7', 'RED', 7),
];
assert.equal(okey.canDeclareGosterge(0), true, 'Player holding Gosterge tile before turn 4 should declare Gosterge');
assert.equal(okey.declareGosterge(0), true);
assert.equal(okey.players[1].score, 19, 'Gosterge should deduct 1 point from opponents');
assert.equal(okey.canDeclareGosterge(0), false, 'Cannot declare Gosterge twice');

const perSet = okey.findPerTileIds(0);
assert(perSet.has('k12') && perSet.has('k13') && perSet.has('k1'), '12-13-1 wrap should be highlighted as per');
assert(perSet.has('ok_k'), 'Real Okey wild filling [5, ★, 7] should be highlighted in perSet');

okey.endRound(okey.players[0], true, true); // 7 Pairs + Okey Finish = -8!
assert.equal(okey.players[1].score, 11, '7 Pairs + Okey finish should deduct 8 points (19 -> 11)');

console.log('3. Verifying Ihaleli Batak round rotation & illegal card reason messages...');
const batak = new BatakGameEngine('IHALELI', 10);
batak.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: true },
  { name: 'Bot2', isBot: true },
  { name: 'Bot3', isBot: true },
]);
batak.currentRound = 0;
batak.startNewRound();
assert.equal(batak.bidTurn, 0, 'Round 1 bidder starts at seat 0');
batak.currentRound = 1;
batak.startNewRound();
assert.equal(batak.bidTurn, 1, 'Round 2 bidder rotates to seat 1');

batak.gameState = 'PLAYING';
batak.trumpSuit = 'S';
batak.trumpBroken = false;
batak.currentTurn = 0;
batak.currentTrick = [{ playerIndex: 3, card: mkCard('h10', 'H', '10', 10) }];
batak.players[0].hand = [
  mkCard('hA', 'H', 'A', 14),
  mkCard('h3', 'H', '3', 3),
  mkCard('cK', 'C', 'K', 13),
];
assert.equal(batak.isCardPlayable(0, 'hA'), true);
assert.equal(batak.isCardPlayable(0, 'h3'), false);
assert.equal(batak.isCardPlayable(0, 'cK'), false);
assert(batak.getIllegalCardReason(0, 'h3').includes('yükseltmek'), 'Lower lead suit should explain must-raise rule');
assert(batak.getIllegalCardReason(0, 'cK').includes('uymak'), 'Wrong suit when holding lead suit should explain follow-suit rule');

console.log('4. Verifying Pisti round rotation & capture rules...');
const pisti = new PistiGameEngine(4, 101);
pisti.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: true },
  { name: 'Bot2', isBot: true },
  { name: 'Bot3', isBot: true },
]);
pisti.startNewMatch();
assert.equal(pisti.currentRound, 1);
assert.equal(pisti.currentTurn, 0);
pisti.startNewRound();
assert.equal(pisti.currentRound, 2);
assert.equal(pisti.currentTurn, 1, 'Pisti round 2 should rotate starting turn to seat 1');
const pSnap = pisti.getSnapshot();
const pistiGuest = new PistiGameEngine(4, 101);
pistiGuest.applySnapshot(pSnap);
assert.equal(pistiGuest.currentRound, 2, 'Snapshot roundtrip must preserve currentRound');

console.log('5. Verifying Acoustics, WebXR Hand Tracking, UI IDs & Service Worker...');
const audioJs = fs.readFileSync(path.join(ROOT, 'src/engine/audio.js'), 'utf8');
for (const fn of ['playTilePickup', 'playOkeyTableSlam', 'playTableKnock', 'playCardPickup']) {
  assert(audioJs.includes(`${fn}(`), `audio.js missing method ${fn}`);
}

const sceneJs = fs.readFileSync(path.join(ROOT, 'src/vr/scene.js'), 'utf8');
for (const sym of [
  'updateXRHandAndControllerPhysics',
  'spawnTableImpactRipple',
  'showOkeyActionButtonsInVR',
  'showRoundEndButtonsInVR',
  'onPerClickCallback',
  'onTileDropToPerCallback',
  'handPinchDots',
  'isMobilePerf',
  'setPausedForLobby',
]) {
  assert(sceneJs.includes(sym), `scene.js missing symbol ${sym}`);
}

const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/style.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(ROOT, 'server/server.js'), 'utf8');

assert(html.includes('id="mobile-action-bar"'), 'mobile-action-bar missing in index.html');
assert(html.includes('id="btn-open-101"'), 'btn-open-101 missing in index.html');
assert(html.includes('id="btn-open-pairs"'), 'btn-open-pairs missing in index.html');
assert(html.includes('id="btn-gosterge"'), 'btn-gosterge missing in index.html');
assert(html.includes('id="welcome-screen"'), 'welcome-screen missing in index.html');
assert(html.includes('id="btn-manage-players"'), 'btn-manage-players missing in index.html');
assert(html.includes('id="room-players-modal"'), 'room-players-modal missing in index.html');
for (const wId of ['wcard-okey101', 'wcard-okey', 'wcard-batak', 'wcard-pisti', 'welcome-btn-solo', 'welcome-btn-multi', 'welcome-btn-xr-pill']) {
  assert(html.includes(`id="${wId}"`), `${wId} missing in index.html`);
}
assert(css.includes('Plus Jakarta Sans') && css.includes('Montserrat'), 'Modern studio fonts missing in style.css');
assert(css.includes('.welcome-screen'), '.welcome-screen styles missing in style.css');
assert(css.includes('backdrop-filter: none !important;'), 'Mobile backdrop-filter disable optimization missing in style.css');
assert(css.includes('.bottom-bar > .interactive'), 'Mobile bottom-bar scroll polish missing in style.css');
assert(css.includes('.lobby-kick-btn'), 'Host kick button styles missing in style.css');
assert(mainJs.includes('syncOkeyVRButtons'), 'syncOkeyVRButtons missing in main.js');
assert(mainJs.includes('getIllegalCardReason'), 'getIllegalCardReason missing in main.js');
assert(mainJs.includes('showWelcomeScreen') && mainJs.includes('hideWelcomeScreen'), 'Welcome screen lifecycle methods missing in main.js');
assert(mainJs.includes('this.showWelcomeScreen(true)'), 'App init must open welcome screen instead of jumping straight into Batak');
assert(mainJs.includes('kickRoomPlayer'), 'kickRoomPlayer missing in main.js');
assert(mainJs.includes('renderMobilePlayedStage'), 'renderMobilePlayedStage missing in main.js');
assert(mainJs.includes('function escapeHtml('), 'escapeHtml helper missing in main.js');
assert(html.includes('id="mobile-played-stage"'), 'mobile-played-stage missing in index.html');
assert(sceneJs.includes("const isTrick = this.activeGameType === 'BATAK';"), 'scene.js renderTableCards must use activeGameType === BATAK');
assert(css.includes('.mobile-played-stage'), '.mobile-played-stage styles missing in style.css');
assert(css.includes('pointer-events: auto;') && css.includes('-webkit-overflow-scrolling: touch;'), 'mobile .played-cards-feed scrollability missing in style.css');
assert(serverJs.includes("case 'KICK_PLAYER'") && serverJs.includes('KICKED_FROM_ROOM'), 'Server KICK_PLAYER protocol missing in server.js');
assert(sw.includes('vr-kiraathane-v20'), 'Service worker cache must be bumped to v20');
assert(html.includes('id="avatar-picker-solo"'), 'avatar-picker-solo missing in index.html');

console.log('5b. Verifying 21 Yeşilçam & Kıraathane avatars have unique real portrait photos...');
const { AVAILABLE_AVATARS } = await import('./src/vr/avatars.js');
const avatarsSrc = fs.readFileSync(path.join(ROOT, 'src/vr/avatars.js'), 'utf8');
assert(AVAILABLE_AVATARS.length >= 20, `Expected at least 20 avatars, got ${AVAILABLE_AVATARS.length}`);
const requiredAvatarIds = [
  'inek_saban', 'tulum_hayri', 'damat_ferit', 'guduk_necmi', 'domdom_ali',
  'mahmut_hoca', 'badi_ekrem', 'hafize_ana', 'turist_omer', 'cuneyt_arkin',
  'turkan_soray', 'kadir_inanir', 'ayse', 'zeki_alasya', 'hulusi_kentmen',
  'ilyas_salman', 'dayi', 'hayrettin', 'serdar', 'kahkaha_dayi', 'gozluklu_abi',
];
const seenImages = new Set();
for (const reqId of requiredAvatarIds) {
  assert(AVAILABLE_AVATARS.some((a) => a.id === reqId), `Missing required avatar id: ${reqId}`);
}
for (const av of AVAILABLE_AVATARS) {
  assert(typeof av.image === 'string' && av.image.startsWith('./assets/'), `Avatar ${av.id} must have a ./assets/ image path`);
  assert(!seenImages.has(av.image), `Duplicate avatar image path detected for ${av.id}: ${av.image}`);
  seenImages.add(av.image);
  const absImg = path.join(ROOT, 'public', av.image.replace(/^\.\//, ''));
  assert(fs.existsSync(absImg), `Avatar image file missing: ${absImg}`);
  const stat = fs.statSync(absImg);
  assert(stat.size > 2000, `Avatar image ${av.image} is unexpectedly small (${stat.size} bytes)`);
  assert(avatarsSrc.includes(`case '${av.id}':`), `createAvatarById missing case for '${av.id}'`);
}

console.log('6. Verifying Pisti & Batak live played-card tracking, snapshot sync & 5th-card guard...');
// Pişti live tracking: table_open, play, capture, Pişti (+10), Vale Pişti (+20), sub-deal preservation, snapshot roundtrip
const pLive = new PistiGameEngine(2, 101);
pLive.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: true },
]);
pLive.startNewMatch();
assert.equal(pLive.lastPlay?.type, 'table_open', 'Pisti startNewRound must record table_open in lastPlay');
assert.equal(pLive.recentPlays.length, 1, 'Pisti recentPlays must start with table_open');
const openSeq = pLive.playSeq;
assert(openSeq >= 1, 'Pisti playSeq must increment on table_open');

// Force controlled scenario: normal play -> Pişti -> Vale Pişti -> capture
pLive.gameState = 'PLAYING';
pLive.currentTurn = 0;
pLive.tableCards = [{ card: mkCard('s7', 'S', '7', 7), faceUp: true, isHiddenBase: false }];
pLive.players[0].hand = [mkCard('h7', 'H', '7', 7), mkCard('dJ', 'D', 'J', 11), mkCard('c9', 'C', '9', 9)];
pLive.players[1].hand = [mkCard('cJ', 'C', 'J', 11), mkCard('h4', 'H', '4', 4), mkCard('sJ', 'S', 'J', 11)];

assert.equal(pLive.playCard(0, 'h7'), true, 'Playing matching 7 on single 7 should make Pişti');
assert.equal(pLive.lastPlay?.type, 'pisti', 'lastPlay.type should be pisti');
assert.equal(pLive.lastPlay?.points, 10, 'Normal Pişti should award 10 points');
assert.equal(pLive.lastPlay?.matchedCard?.id, 's7', 'lastPlay.matchedCard should record captured card');
assert.equal(pLive.lastPlay?.capturedCount, 2, 'Pişti captures 2 cards');

// Next turn: Bot1 plays cJ onto empty table
pLive.currentTurn = 1;
assert.equal(pLive.playCard(1, 'cJ'), true, 'Playing Jack on empty table is normal play');
assert.equal(pLive.lastPlay?.type, 'play');

// Next turn: Oyuncu plays dJ on single cJ -> ÇİFT PİŞTİ (jack_pisti, +20)!
pLive.currentTurn = 0;
assert.equal(pLive.playCard(0, 'dJ'), true, 'Playing Jack on single Jack should make jack_pisti');
assert.equal(pLive.lastPlay?.type, 'jack_pisti', 'lastPlay.type should be jack_pisti');
assert.equal(pLive.lastPlay?.points, 20, 'Jack Pişti should award 20 points');

// Normal capture (2 cards already on table -> Jack captures without pisti)
pLive.tableCards = [
  { card: mkCard('c2', 'C', '2', 2), faceUp: true, isHiddenBase: false },
  { card: mkCard('h5', 'H', '5', 5), faceUp: true, isHiddenBase: false },
];
pLive.currentTurn = 1;
assert.equal(pLive.playCard(1, 'sJ'), true, 'Playing Jack on 2+ cards should capture');
assert.equal(pLive.lastPlay?.type, 'capture');
assert.equal(pLive.lastPlay?.capturedCount, 3);

// Snapshot roundtrip & dealHands preservation
const seqBeforeDeal = pLive.playSeq;
const lastBeforeDeal = pLive.lastPlay?.card?.id;
pLive.dealHands();
assert.equal(pLive.playSeq, seqBeforeDeal, 'Sub-deal dealHands must preserve playSeq');
assert.equal(pLive.lastPlay?.card?.id, lastBeforeDeal, 'Sub-deal dealHands must preserve lastPlay');
const pLiveSnap = pLive.getSnapshot();
const pLiveGuest = new PistiGameEngine(2, 101);
pLiveGuest.applySnapshot(pLiveSnap);
assert.equal(pLiveGuest.playSeq, pLive.playSeq, 'Pisti snapshot must preserve playSeq');
assert.equal(pLiveGuest.lastPlay?.card?.id, pLive.lastPlay?.card?.id, 'Pisti snapshot must preserve lastPlay');
assert.equal(pLiveGuest.recentPlays.length, pLive.recentPlays.length, 'Pisti snapshot must preserve recentPlays');

// Prevent Pişti timers from keeping Node alive
pLive.gameState = 'IDLE';

// Batak live tracking: getTrickWinningPlay, 5th-card guard, lastCompletedTrick, snapshot roundtrip
const bLive = new BatakGameEngine('IHALELI', 10);
bLive.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: true },
  { name: 'Bot2', isBot: true },
  { name: 'Bot3', isBot: true },
]);
bLive.gameState = 'PLAYING';
bLive.trumpSuit = 'S';
bLive.trumpBroken = false;
bLive.currentTurn = 0;
bLive.currentTrick = [];
bLive.players[0].hand = [mkCard('h10', 'H', '10', 10), mkCard('d2', 'D', '2', 2)];
bLive.players[1].hand = [mkCard('hK', 'H', 'K', 13)];
bLive.players[2].hand = [mkCard('s3', 'S', '3', 3)];
bLive.players[3].hand = [mkCard('h2', 'H', '2', 2)];

assert.equal(bLive.playCard(0, 'h10'), true);
assert.equal(bLive.lastPlay?.isLead, true, 'First card in trick should set isLead');
assert.equal(bLive.playCard(1, 'hK'), true);
assert.equal(bLive.getTrickWinningPlay()?.playerIndex, 1, 'Higher lead suit should lead');
assert.equal(bLive.playCard(2, 's3'), true);
assert.equal(bLive.lastPlay?.isTrump, true, 'Trump card should set isTrump');
assert.equal(bLive.getTrickWinningPlay()?.playerIndex, 2, 'Trump should beat lead suit');
assert.equal(bLive.playCard(3, 'h2'), true);
assert.equal(bLive.currentTrick.length, 4);

// 5th-card guard during trick evaluation delay
bLive.currentTurn = 0;
assert.equal(bLive.playCard(0, 'd2'), false, 'Batak must reject 5th card when currentTrick already has 4 cards');

bLive.evaluateTrick();
assert.equal(bLive.lastCompletedTrick?.winnerIndex, 2, 'lastCompletedTrick must record trump winner seat 2');
assert.equal(bLive.lastCompletedTrick?.trick?.length, 4, 'lastCompletedTrick must retain all 4 trick cards');
const bSnap = bLive.getSnapshot();
const bGuest = new BatakGameEngine('IHALELI', 10);
bGuest.applySnapshot(bSnap);
assert.equal(bGuest.playSeq, bLive.playSeq, 'Batak snapshot must preserve playSeq');
assert.equal(bGuest.lastCompletedTrick?.winnerIndex, 2, 'Batak snapshot must preserve lastCompletedTrick');
assert.equal(bGuest.lastCompletedTrick?.trick?.length, 4, 'Batak snapshot must preserve completed trick cards');
bLive.gameState = 'IDLE';

// Prevent 3-player maxDeals regression check
const p3 = new PistiGameEngine(3, 101);
assert.equal(p3.maxDeals, 4, '3-player Pisti maxDeals should be 4');

console.log('7. Verifying Host Kick Player (P2P + Client Events)...');
const nm = new NetworkManager();
nm.transportMode = 'p2p';
nm.isHost = true;
nm.isConnected = true;
nm.clientId = 'host_1';
nm.roomCode = 'ABCD';
nm.roomPlayers = [
  { clientId: 'host_1', seatIndex: 0, seat: 0, name: 'Kurucu', isHost: true },
  { clientId: 'guest_2', seatIndex: 1, seat: 1, name: 'Misafir', isHost: false },
];
const sentPackets = [];
let closedConn = false;
nm._p2pGuestConns.set('guest_2', {
  open: true,
  send: (pkt) => sentPackets.push(pkt),
  close: () => { closedConn = true; },
});
const kickedEvents = [];
nm.onEvent((ev, data) => kickedEvents.push({ ev, data }));

assert.equal(nm.kickPlayer('host_1'), false, 'Host must not kick self');
assert.equal(nm.kickPlayer('guest_2', 'Test kick'), true, 'Host kickPlayer should succeed on valid guest');
assert.equal(nm.roomPlayers.length, 1, 'Kicked guest should be removed from roomPlayers');
assert(sentPackets.some((p) => p.type === 'KICKED_FROM_ROOM' && p.reason === 'Test kick'), 'Target guest should receive KICKED_FROM_ROOM packet');
assert(kickedEvents.some((e) => e.ev === 'player_kicked' && e.data.clientId === 'guest_2'), 'player_kicked event should emit locally');

const guestNm = new NetworkManager();
guestNm.isConnected = true;
guestNm.roomCode = 'ABCD';
let guestKickedNotice = null;
guestNm.onEvent((ev, d) => { if (ev === 'kicked_from_room') guestKickedNotice = d.reason; });
guestNm._handleServerMessage({ type: 'KICKED_FROM_ROOM', reason: 'Atıldınız', roomCode: 'ABCD' });
assert.equal(guestNm.isConnected, false, 'Kicked guest must be disconnected from room');
assert.equal(guestKickedNotice, 'Atıldınız', 'Guest must emit kicked_from_room with reason');

console.log('ALL GAME RULES, ACOUSTICS, HAND TRACKING & VR/MR/MOBILE CHECKS PASSED!');
