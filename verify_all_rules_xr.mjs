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
assert(sw.includes('vr-kiraathane-v26'), 'Service worker cache must be bumped to v26');
assert(sw.includes('reqUrl.origin !== self.location.origin'), 'Service worker must bypass cross-origin Firebase requests');
assert(!audioJs.includes('cayci_caylar.m4a'), 'audio.js must not reference cayci_caylar.m4a');
assert(!audioJs.includes('speechSynthesis'), 'audio.js must not use speechSynthesis for çaylar callout');
assert(!fs.existsSync(path.join(ROOT, 'public/assets/cayci_caylar.m4a')), 'public/assets/cayci_caylar.m4a must be removed');
const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
assert(viteCfg.includes('inlineDynamicImports: true'), 'vite.config.js must inline dynamic imports (PeerJS) to avoid separate bundler chunk 404s');
assert(html.includes('id="avatar-picker-solo"'), 'avatar-picker-solo missing in index.html');

// Firebase Auth + Firestore shared user registry & admin permission panel checks
assert(fs.existsSync(path.join(ROOT, 'firebase-applet-config.json')), 'firebase-applet-config.json missing');
assert(fs.existsSync(path.join(ROOT, 'firebase-blueprint.json')), 'firebase-blueprint.json missing');
assert(fs.existsSync(path.join(ROOT, 'firestore.rules')), 'firestore.rules missing');
const fbConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8'));
assert(fbConfig.projectId && fbConfig.firestoreDatabaseId === 'kahvehane-vr-db', 'firebase-applet-config.json must bind to kahvehane-vr-db');
const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
assert(rulesSrc.startsWith("rules_version = '2';"), 'firestore.rules must start with rules_version = 2');
assert(rulesSrc.includes('mchtkrkmz@gmail.com') && rulesSrc.includes('email_verified == true'), 'firestore.rules must gate admin by verified email');
assert(rulesSrc.includes('isValidUser('), 'firestore.rules must define and call isValidUser');
const firebaseJs = fs.readFileSync(path.join(ROOT, 'src/engine/db/firebase.js'), 'utf8');
assert(firebaseJs.includes('getFirestore(app, firebaseConfig.firestoreDatabaseId)') && firebaseJs.includes('handleFirestoreError'), 'firebase.js must init named DB and structured error handler');
const userDbJs = fs.readFileSync(path.join(ROOT, 'src/engine/db/userDatabase.js'), 'utf8');
for (const sym of ['GoogleAuthProvider', 'signInWithPopup', 'listAllUsersForAdmin', 'subscribeAllUsersForAdmin', 'setUserAiAccess', 'subscribeAuth']) {
  assert(userDbJs.includes(sym), `userDatabase.js missing ${sym}`);
}
for (const aid of ['btn-google-signin', 'admin-ai-panel', 'admin-users-list', 'input-admin-user-search', 'admin-users-stats']) {
  assert(html.includes(`id="${aid}"`), `${aid} missing in index.html`);
}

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
assert.equal(pLive.currentTurn, 1, 'After seat 0 makes Pişti, turn MUST immediately pass to opponent (seat 1)');
assert.equal(pLive.playCard(0, 'c9'), false, 'Seat 0 must NOT be allowed to play again right after making Pişti');

// Next turn: Bot1 plays cJ onto empty table
assert.equal(pLive.playCard(1, 'cJ'), true, 'Playing Jack on empty table is normal play');
assert.equal(pLive.lastPlay?.type, 'play');
assert.equal(pLive.tableCards.length, 1, 'Jack on empty table must stay on table');
assert.equal(pLive.currentTurn, 0, 'Turn must pass back to seat 0');

// Next turn: Oyuncu plays dJ on single cJ -> ÇİFT PİŞTİ (jack_pisti, +20)!
assert.equal(pLive.playCard(0, 'dJ'), true, 'Playing Jack on single Jack should make jack_pisti');
assert.equal(pLive.lastPlay?.type, 'jack_pisti', 'lastPlay.type should be jack_pisti');
assert.equal(pLive.lastPlay?.points, 20, 'Jack Pişti should award 20 points');
assert.equal(pLive.currentTurn, 1, 'After seat 0 makes Jack Pişti, turn MUST pass to seat 1');

// Normal capture (2 cards already on table -> Jack captures without pisti)
pLive.tableCards = [
  { card: mkCard('c2', 'C', '2', 2), faceUp: true, isHiddenBase: false },
  { card: mkCard('h5', 'H', '5', 5), faceUp: true, isHiddenBase: false },
];
assert.equal(pLive.playCard(1, 'sJ'), true, 'Playing Jack on 2+ cards should capture');
assert.equal(pLive.lastPlay?.type, 'capture');
assert.equal(pLive.lastPlay?.capturedCount, 3);
assert.equal(pLive.currentTurn, 0, 'Turn must pass to seat 0 after capture');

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
assert.equal(pLiveGuest.roundStarterIndex, pLive.roundStarterIndex, 'Pisti snapshot must preserve roundStarterIndex');

// Prevent Pişti timers from keeping Node alive
pLive.clearTimers();
pLive.gameState = 'IDLE';

// 6b. Real-life Pişti edge cases: turn alternation across ALL 6 sub-deals, Pişti on last card of sub-deal,
// initial 4-card capture, Jack on single non-Jack, exact scoring, winner selection & tie-break overtime
const pRules = new PistiGameEngine(2, 101);
pRules.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Bot1', isBot: false },
]);
pRules.startNewMatch();
// Full 48-card Round 1 (6 sub-deals x 8 plays): turn MUST strictly alternate 0 -> 1 -> 0 -> 1 across every play & sub-deal
let expectedTurn = 0;
let totalPlays = 0;
while (pRules.gameState !== 'ROUND_OVER' && pRules.gameState !== 'GAME_OVER') {
  if (pRules.gameState === 'DEALING') {
    assert.equal(pRules.currentTurn, expectedTurn, `Sub-deal boundary must preserve next turn ${expectedTurn}`);
    pRules.clearTimers();
    pRules.dealHands();
    assert.equal(pRules.currentTurn, expectedTurn, `After dealHands(), turn must STILL be ${expectedTurn}`);
  }
  assert.equal(pRules.currentTurn, expectedTurn, `Play ${totalPlays + 1}: expected turn ${expectedTurn}, got ${pRules.currentTurn}`);
  const card = pRules.players[expectedTurn].hand[0];
  assert.equal(pRules.playCard(expectedTurn, card.id), true);
  expectedTurn = (expectedTurn + 1) % 2;
  totalPlays++;
  assert(totalPlays <= 48, '2-player Pişti round cannot exceed 48 plays');
}
assert.equal(totalPlays, 48, '2-player Pişti round must play all 48 cards');
assert.equal(pRules.tableCards.length, 0, 'Table cards must be empty after endRound');
pRules.clearTimers();

// Round 2 Deal 1 -> Deal 2: Seat 0 plays the 4th/last card of Deal 1 making a PİŞTİ!
pRules.startNewRound(); // round 2 -> starter is seat 1!
assert.equal(pRules.currentRound, 2);
assert.equal(pRules.roundStarterIndex, 1);
assert.equal(pRules.currentTurn, 1);
pRules.clearTimers();
pRules.players[1].hand = [mkCard('r2_s8', 'S', '8', 8)];
pRules.players[0].hand = [mkCard('r2_h8', 'H', '8', 8)];
pRules.tableCards = [];
assert.equal(pRules.playCard(1, 'r2_s8'), true);
assert.equal(pRules.currentTurn, 0);
assert.equal(pRules.playCard(0, 'r2_h8'), true, 'Seat 0 makes Pişti on the last card of Deal 1');
assert.equal(pRules.lastPlay?.type, 'pisti');
assert.equal(pRules.gameState, 'DEALING', 'Must enter DEALING state immediately when sub-deal ends');
assert.equal(pRules.currentTurn, 1, 'After Seat 0 Pişti on last card of Deal 1, opponent (Seat 1) MUST lead Deal 2');
assert.equal(pRules.playCard(0, 'any'), false, 'Cannot play during DEALING pause');
pRules.clearTimers();
pRules.dealHands();
assert.equal(pRules.currentTurn, 1, 'After Deal 2 is dealt, Seat 1 MUST play first (NOT Seat 0 again)');
pRules.clearTimers();

// 4-player sub-deal boundary: Seat 3 plays last card -> Seat 0 leads next sub-deal
const p4 = new PistiGameEngine(4, 101);
p4.initPlayers([
  { name: 'P0', isBot: false }, { name: 'P1', isBot: false },
  { name: 'P2', isBot: false }, { name: 'P3', isBot: false },
]);
p4.startNewMatch();
p4.clearTimers();
p4.players.forEach((p, idx) => { p.hand = idx === 3 ? [mkCard('p4_last', 'S', '5', 5)] : []; });
p4.currentTurn = 3;
p4.tableCards = [];
assert.equal(p4.playCard(3, 'p4_last'), true);
assert.equal(p4.gameState, 'DEALING');
assert.equal(p4.currentTurn, 0, '4-player sub-deal boundary must advance from Seat 3 to Seat 0');
p4.clearTimers();
p4.dealHands();
assert.equal(p4.currentTurn, 0);
p4.clearTimers();

// Initial 4-card table capture (matching top card AND Jack) is NOT Pişti
const pInit = new PistiGameEngine(2, 101);
pInit.initPlayers([{ name: 'A', isBot: false }, { name: 'B', isBot: false }]);
pInit.startNewMatch();
pInit.clearTimers();
pInit.tableCards = [
  { card: mkCard('i1', 'S', '2', 2), faceUp: false, isHiddenBase: true },
  { card: mkCard('i2', 'H', '3', 3), faceUp: false, isHiddenBase: true },
  { card: mkCard('i3', 'C', '4', 4), faceUp: false, isHiddenBase: true },
  { card: mkCard('i4', 'D', '9', 9), faceUp: true, isHiddenBase: false },
];
pInit.players[0].hand = [mkCard('m9', 'H', '9', 9)];
pInit.players[1].hand = [mkCard('x5', 'S', '5', 5)];
assert.equal(pInit.playCard(0, 'm9'), true);
assert.equal(pInit.lastPlay?.type, 'capture', 'Matching top of initial 4 cards is normal capture, NOT Pişti');
assert.equal(pInit.lastPlay?.points, 0);
assert.equal(pInit.lastPlay?.capturedCount, 5);
pInit.tableCards = [
  { card: mkCard('j1', 'S', '2', 2), faceUp: false, isHiddenBase: true },
  { card: mkCard('j2', 'H', '3', 3), faceUp: false, isHiddenBase: true },
  { card: mkCard('j3', 'C', '4', 4), faceUp: false, isHiddenBase: true },
  { card: mkCard('j4', 'D', '8', 8), faceUp: true, isHiddenBase: false },
];
pInit.players[1].hand = [mkCard('bJ', 'S', 'J', 11), mkCard('b4', 'C', '4', 4)];
pInit.currentTurn = 1;
assert.equal(pInit.playCard(1, 'bJ'), true);
assert.equal(pInit.lastPlay?.type, 'capture', 'Jack on initial 4 cards is normal capture, NOT Pişti');
assert.equal(pInit.lastPlay?.capturedCount, 5);

// Jack on single non-Jack card is normal capture, NOT Pişti
pInit.tableCards = [{ card: mkCard('one7', 'H', '7', 7), faceUp: true, isHiddenBase: false }];
pInit.players[0].hand = [mkCard('aJ', 'C', 'J', 11)];
pInit.currentTurn = 0;
assert.equal(pInit.playCard(0, 'aJ'), true);
assert.equal(pInit.lastPlay?.type, 'capture', 'Jack on single non-Jack must be capture, NOT Pişti');
assert.equal(pInit.lastPlay?.points, 0);
pInit.clearTimers();

// Exact scoring: all 13 card points + 3 most-cards bonus = 16; tied 26-26 = 13 total; remaining table cards -> lastCapturerIndex
const pScore = new PistiGameEngine(2, 101);
pScore.initPlayers([{ name: 'A', isBot: false }, { name: 'B', isBot: false }]);
pScore.currentRound = 1;
pScore.lastCapturerIndex = 0;
pScore.tableCards = [{ card: mkCard('remA', 'S', 'A', 14), faceUp: true, isHiddenBase: false }];
pScore.players[0].captured = [
  mkCard('d10', 'D', '10', 10), mkCard('c2', 'C', '2', 2),
  mkCard('hA', 'H', 'A', 14), mkCard('dA', 'D', 'A', 14), mkCard('cA', 'C', 'A', 14),
  mkCard('sJ', 'S', 'J', 11), mkCard('hJ', 'H', 'J', 11), mkCard('dJ', 'D', 'J', 11), mkCard('cJ', 'C', 'J', 11),
  ...Array.from({ length: 20 }, (_, i) => mkCard(`f0_${i}`, 'S', '5', 5)), // +1 remaining = 30 total
];
pScore.players[1].captured = Array.from({ length: 22 }, (_, i) => mkCard(`f1_${i}`, 'H', '6', 6));
pScore.endRound();
assert.equal(pScore.players[0].roundScore, 16, 'All card pts (13) + remaining Ace + most cards (+3) must equal 16');
assert.equal(pScore.players[1].roundScore, 0);
assert.equal(pScore.roundHistory.length, 1, 'roundHistory must record completed round');
const pScoreSnap = pScore.getSnapshot();
const pScoreGuest = new PistiGameEngine(2, 101);
pScoreGuest.applySnapshot(pScoreSnap);
assert.equal(pScoreGuest.roundHistory.length, 1, 'Snapshot roundtrip must preserve roundHistory');
assert.equal(pScoreGuest.roundHistory[0].scores[0].roundScore, 16);

// Tied 26-26 cards -> no most-cards bonus (13 total card points)
const pTieCards = new PistiGameEngine(2, 101);
pTieCards.initPlayers([{ name: 'A', isBot: false }, { name: 'B', isBot: false }]);
pTieCards.currentRound = 1;
pTieCards.players[0].captured = [
  mkCard('d10', 'D', '10', 10), mkCard('c2', 'C', '2', 2),
  ...Array.from({ length: 24 }, (_, i) => mkCard(`t0_${i}`, 'S', '5', 5)),
];
pTieCards.players[1].captured = [
  mkCard('sA', 'S', 'A', 14), mkCard('hA', 'H', 'A', 14), mkCard('dA', 'D', 'A', 14), mkCard('cA', 'C', 'A', 14),
  mkCard('sJ', 'S', 'J', 11), mkCard('hJ', 'H', 'J', 11), mkCard('dJ', 'D', 'J', 11), mkCard('cJ', 'C', 'J', 11),
  ...Array.from({ length: 18 }, (_, i) => mkCard(`t1_${i}`, 'H', '6', 6)),
];
pTieCards.endRound();
assert.equal(pTieCards.players[0].roundScore + pTieCards.players[1].roundScore, 13, '26-26 tie must award 0 most-cards bonus');

// Match winner picks highest score >= 101 (NOT first player >= 101)
const pWin = new PistiGameEngine(2, 101);
pWin.initPlayers([{ name: 'A', isBot: false }, { name: 'B', isBot: false }]);
pWin.currentRound = 3;
pWin.players[0].totalScore = 103;
pWin.players[1].totalScore = 115;
let emittedWinner = null;
pWin.onEvent((ev, d) => { if (ev === 'match_winner') emittedWinner = d.winner; });
pWin.endRound();
assert.equal(pWin.gameState, 'GAME_OVER');
assert.equal(emittedWinner?.name, 'B', 'Highest scorer (115) must win over first qualified (103)');

// Tie at >= 101 triggers overtime round (ROUND_OVER, NOT GAME_OVER)
const pOvertime = new PistiGameEngine(2, 101);
pOvertime.initPlayers([{ name: 'A', isBot: false }, { name: 'B', isBot: false }]);
pOvertime.currentRound = 3;
pOvertime.players[0].totalScore = 106;
pOvertime.players[1].totalScore = 106;
let overtimeMeta = null;
pOvertime.onEvent((ev, d) => { if (ev === 'round_ended') overtimeMeta = d; });
pOvertime.endRound();
assert.equal(pOvertime.gameState, 'ROUND_OVER', 'Tie at >=101 must trigger overtime round instead of ending match');
assert.equal(overtimeMeta?.overtime, true);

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

console.log('8. Verifying Left-Hand Arched Card Fan (3D Desktop/VR + Mobile 2D)...');
const { computeLeftHandFanCardTransform, computeMobileLeftHandFanLayout } = await import('./src/engine/leftHandFan.js');

for (const n of [4, 13]) {
  const transforms = Array.from({ length: n }, (_, i) => computeLeftHandFanCardTransform(i, n));
  for (let i = 1; i < n; i++) {
    assert(transforms[i].x > transforms[i - 1].x, `3D fan (${n}): x must strictly increase left-to-right at ${i}`);
    assert(transforms[i].z > transforms[i - 1].z, `3D fan (${n}): z must strictly increase left-to-right at ${i}`);
  }
  assert(transforms[0].rotZ > 0, `3D fan (${n}): leftmost card must tilt counter-clockwise (rotZ > 0)`);
  assert(transforms[n - 1].rotZ < 0, `3D fan (${n}): rightmost card must tilt clockwise (rotZ < 0)`);
  const mid = transforms[Math.floor(n / 2)];
  assert(mid.y > transforms[0].y && mid.y > transforms[n - 1].y, `3D fan (${n}): center card must arch higher than outer cards`);
  if (n === 13) {
    const span = transforms[12].x - transforms[0].x + 0.092;
    assert(span < 0.55, `3D Batak 13-card span should be compact (< 0.55m), got ${span.toFixed(3)}m`);
    for (let i = 1; i < n; i++) {
      assert(transforms[i].x - transforms[i - 1].x >= 0.028, `3D Batak step >= 0.028m at ${i}`);
    }
  }
}

const checkRotatedMobileBounds = (trayW, minExpectedStep, label) => {
  const layout = computeMobileLeftHandFanLayout(13, trayW, false);
  assert.equal(layout.needsScroll, false, `${label}: 13-card fan must fit without scroll at tray ${trayW}px`);
  assert(layout.stepX >= minExpectedStep, `${label}: stepX must be >= ${minExpectedStep}px, got ${layout.stepX}`);
  assert(layout.topPad >= 16, `${label}: topPad must be >= 16px for unclipped selected lift`);
  assert(layout.isDense === true, `${label}: 13-card Batak must enable fan-dense corner styling`);
  for (let i = 1; i < 13; i++) {
    assert(layout.cards[i].left > layout.cards[i - 1].left, `${label}: left must strictly increase`);
    assert(layout.cards[i].zIndex > layout.cards[i - 1].zIndex, `${label}: zIndex must strictly increase`);
  }
  const c0 = layout.cards[0];
  const c12 = layout.cards[12];
  const r0 = Math.abs(c0.rotDeg) * (Math.PI / 180);
  const r12 = Math.abs(c12.rotDeg) * (Math.PI / 180);
  const topLeftX0 = c0.left + layout.cardW * 0.5 - layout.cardW * 0.5 * Math.cos(r0) - layout.cardH * 0.88 * Math.sin(r0);
  const topRightX12 = c12.left + layout.cardW * 0.5 + layout.cardW * 0.5 * Math.cos(r12) + layout.cardH * 0.88 * Math.sin(r12);
  assert(topLeftX0 >= 0, `${label}: rotated top-left corner of card 0 must be >= 0 (got ${topLeftX0.toFixed(1)}px)`);
  assert(topRightX12 <= trayW, `${label}: rotated top-right corner of card 12 must be <= ${trayW}px (got ${topRightX12.toFixed(1)}px)`);
  assert(c0.rotDeg < 0 && c12.rotDeg > 0, `${label}: fan must arch left-to-right`);
};

checkRotatedMobileBounds(352, 20, 'Mobile 390px phone (352px tray)');
checkRotatedMobileBounds(322, 19, 'Mobile 360px phone (322px tray)');

const mobPisti390 = computeMobileLeftHandFanLayout(4, 352, false);
assert(mobPisti390.stepX >= 20 && mobPisti390.stepX < mobPisti390.cardW * 0.7, 'Mobile Pişti 4 cards must overlap cleanly');
assert(mobPisti390.cards[0].rotDeg < 0 && mobPisti390.cards[3].rotDeg > 0, 'Mobile Pişti 4 cards must form left-hand fan angles');
assert(mobPisti390.topPad >= 16, 'Mobile Pişti topPad must be >= 16px');

// 3D Desktop 1280x800 camera-frustum projection check
const THREE = await import('three');
const cam = new THREE.PerspectiveCamera(70, 1280 / 800, 0.05, 100);
cam.position.set(0, 1.32, 1.04);
cam.lookAt(0, 0.85, 0.02);
cam.updateMatrixWorld();
cam.updateProjectionMatrix();

const handGroup = new THREE.Group();
handGroup.position.set(-0.045, 0.82 + 0.165, 0.59);
handGroup.rotation.set(-0.44, 0.07, -0.04);
handGroup.updateMatrixWorld();

const hw = 0.046;
const hh = 0.066;
for (const n of [4, 13]) {
  let prevIdxX = -Infinity;
  const first = computeLeftHandFanCardTransform(0, n);
  const thumbLocal = new THREE.Vector3(
    first.x * 0.55 - 0.022 + 0.024 + 0.004,
    first.y * 0.45 - 0.068 + 0.006 + 0.008,
    Math.max(0.008, (n - 1) * 0.0034 + 0.008) + 0.001
  );
  const thumbNdc = thumbLocal.clone().applyMatrix4(handGroup.matrixWorld).project(cam);

  for (let i = 0; i < n; i++) {
    const t = computeLeftHandFanCardTransform(i, n);
    const cardM = new THREE.Matrix4()
      .makeTranslation(t.x, t.y, t.z)
      .multiply(new THREE.Matrix4().makeRotationZ(t.rotZ));
    const worldM = new THREE.Matrix4().multiplyMatrices(handGroup.matrixWorld, cardM);

    for (const [cx, cy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) {
      const ndc = new THREE.Vector3(cx, cy, 0).applyMatrix4(worldM).project(cam);
      assert(ndc.x >= -0.95 && ndc.x <= 0.95, `3D (${n}) card ${i} corner X out of frame: ${ndc.x.toFixed(3)}`);
      assert(ndc.y >= -0.95 && ndc.y <= 0.85, `3D (${n}) card ${i} corner Y out of frame: ${ndc.y.toFixed(3)}`);
    }

    const idxNdc = new THREE.Vector3(-0.037, 0.056, 0).applyMatrix4(worldM).project(cam);
    assert(idxNdc.x > prevIdxX, `3D (${n}) card ${i} top-left index screen X must strictly increase`);
    prevIdxX = idxNdc.x;

    const centerNdc = new THREE.Vector3(0, 0, 0).applyMatrix4(worldM).project(cam);
    assert(thumbNdc.y < centerNdc.y, `3D (${n}) left-hand thumb must sit strictly below card ${i} center`);
    assert(thumbNdc.y < idxNdc.y, `3D (${n}) left-hand thumb must sit strictly below card ${i} top-left index`);
  }
}

assert(sceneJs.includes('_getOrCreateLeftHandGrip') && sceneJs.includes('computeLeftHandFanCardTransform'), 'scene.js missing left-hand grip/fan helpers');
assert(css.includes('.m-hand-fan-stage') && css.includes('.m-left-hand-cue'), 'style.css missing mobile left-hand fan classes');

console.log('9. Verifying Eşli Batak rules, partner control, no-forced-under-trump, team scoring, overtime & UI/VR wiring...');
const esli = new BatakGameEngine('ESLI', 10);
esli.initPlayers([
  { name: 'Oyuncu', isBot: false },
  { name: 'Rakip1', isBot: true },
  { name: 'EsBot', isBot: true },
  { name: 'Rakip2', isBot: true },
]);
assert.equal(esli.isPairedMode(), true, 'ESLI mode must report isPairedMode() === true');
assert.equal(esli.getPartnerIndex(0), 2, 'Partner of seat 0 must be seat 2');
assert.equal(esli.getPartnerIndex(1), 3, 'Partner of seat 1 must be seat 3');
assert.equal(esli.getTeamIndex(0), 0);
assert.equal(esli.getTeamIndex(2), 0);
assert.equal(esli.getTeamIndex(1), 1);
assert.equal(esli.getTeamIndex(3), 1);
assert.equal(esli.arePartners(0, 2), true);
assert.equal(esli.arePartners(0, 1), false);

// 9a. All-pass forced bid in Eşli mode = 5 (vs 4 in Tekli mode)
esli.startNewMatch();
esli.clearTimers();
const startBidder = esli.bidTurn;
for (let i = 0; i < 4; i++) {
  assert.equal(esli.submitBid((startBidder + i) % 4, 0), true);
  esli.clearTimers();
}
assert.equal(esli.highestBid, 5, 'All-pass forced bid in Eşli Batak must be 5');
assert.equal(esli.gameState, 'CHOOSE_TRUMP');
assert.equal(esli.setTrump(esli.highestBidderIndex, 'S'), true);
esli.clearTimers();
assert.equal(esli.gameState, 'PLAYING');
assert.equal(esli.exposedPartnerSeat, (esli.highestBidderIndex + 2) % 4, 'exposedPartnerSeat must sit opposite highestBidderIndex');

// 9b. Compare Tekli all-pass forced bid = 4
const tekliPass = new BatakGameEngine('IHALELI', 10);
tekliPass.initPlayers([
  { name: 'A', isBot: false }, { name: 'B', isBot: true },
  { name: 'C', isBot: true }, { name: 'D', isBot: true },
]);
tekliPass.startNewMatch();
tekliPass.clearTimers();
const tStart = tekliPass.bidTurn;
for (let i = 0; i < 4; i++) {
  assert.equal(tekliPass.submitBid((tStart + i) % 4, 0), true);
  tekliPass.clearTimers();
}
assert.equal(tekliPass.highestBid, 4, 'All-pass forced bid in Tekli Batak must stay 4');
tekliPass.clearTimers();

// 9c. Partner control flag & toggle
esli.highestBidderIndex = 0;
esli.exposedPartnerSeat = 2;
esli.gameState = 'PLAYING';
esli.currentTurn = 2;
esli.setDeclarerControlsPartner(true);
assert.equal(esli.isPartnerControlledBySeat(0, 2), true, 'Human declarer (0) must control exposed bot partner (2)');
assert.equal(esli.isPartnerControlledBySeat(1, 2), false, 'Other seats must NOT control exposed partner');
let partnerCtrlEvent = null;
esli.onEvent((ev, data) => { if (ev === 'partner_control_changed') partnerCtrlEvent = data; });
esli.setDeclarerControlsPartner(false);
esli.clearTimers();
assert.equal(esli.isPartnerControlledBySeat(0, 2), false, 'Disabling declarerControlsPartner must release control');
assert.equal(partnerCtrlEvent?.declarerControlsPartner, false, 'partner_control_changed event must fire');

// 9d. Authentic no-forced-under-trump vs mandatory over-trump
esli.trumpSuit = 'S';
esli.trumpBroken = true;
esli.currentTrick = [
  { playerIndex: 0, card: mkCard('hK', 'H', 'K', 13) },
  { playerIndex: 1, card: mkCard('s8', 'S', '8', 8) },
];
// Holding only a LOWER trump (s5) + off-suit (d2): may play either (no forced under-trump)
esli.players[2].hand = [mkCard('s5', 'S', '5', 5), mkCard('d2', 'D', '2', 2)];
const underLegal = esli.getLegalCards(2).map((c) => c.id);
assert(underLegal.includes('s5') && underLegal.includes('d2'), 'No-forced-under-trump: may discard off-suit or under-trump when lacking higher trump');
// Holding a HIGHER trump (sJ) + lower trump (s5) + off-suit (d2): MUST over-trump with sJ
esli.players[2].hand = [mkCard('sJ', 'S', 'J', 11), mkCard('s5', 'S', '5', 5), mkCard('d2', 'D', '2', 2)];
const overLegal = esli.getLegalCards(2).map((c) => c.id);
assert.deepEqual(overLegal, ['sJ'], 'Mandatory over-trump: must play higher trump when able');

// 9e. Partner-aware bot: ruffing lead + conserving high cards/trumps when partner is already winning
esli.currentTrick = [];
esli.players[0].hand = [mkCard('s4', 'S', '4', 4), mkCard('hK', 'H', 'K', 13)]; // Partner void in D, holds trump s4
esli.players[2].hand = [mkCard('cA', 'C', 'A', 14), mkCard('d2', 'D', '2', 2)];
const ruffLead = esli.chooseBotPlayCard(esli.players[2]);
assert.equal(ruffLead?.id, 'd2', 'Partner-aware bot should lead partner void suit (d2) for a ruff instead of cA');

esli.currentTrick = [
  { playerIndex: 1, card: mkCard('h9', 'H', '9', 9) },
  { playerIndex: 0, card: mkCard('s8', 'S', '8', 8) }, // Partner (0) already winning with trump s8
  { playerIndex: 3, card: mkCard('h4', 'H', '4', 4) },
];
esli.players[2].hand = [mkCard('sA', 'S', 'A', 14), mkCard('s9', 'S', '9', 9), mkCard('d2', 'D', '2', 2)];
const botChoiceOver = esli.chooseBotPlayCard(esli.players[2]);
assert.equal(botChoiceOver?.id, 's9', 'Partner-aware bot on 4th seat must conserve Ace of trumps (play s9) when partner wins');

esli.players[2].hand = [mkCard('hA', 'H', 'A', 14), mkCard('h2', 'H', '2', 2)]; // Follow suit after partner ruffed
const botChoiceFollow = esli.chooseBotPlayCard(esli.players[2]);
assert.equal(botChoiceFollow?.id, 'h2', 'Partner-aware bot must conserve hA and play h2 when partner already ruffed the trick');

// 9f. Team scoring: bid made, bid failed, defender 0-trick (-10 çıkmaz), and tie-break overtime
const makeScoringTest = (bid, tricksArr, initScores = [0, 0], round = 1, total = 10) => {
  const e = new BatakGameEngine('ESLI', total);
  e.initPlayers([
    { name: 'P0', isBot: false }, { name: 'P1', isBot: true },
    { name: 'P2', isBot: true }, { name: 'P3', isBot: true },
  ]);
  e.currentRound = round;
  e.teamScores = [...initScores];
  e.highestBidderIndex = 0; // Team 0
  e.highestBid = bid;
  e.trumpSuit = 'S';
  e.players.forEach((p, idx) => { p.tricksTaken = tricksArr[idx]; p.bid = idx === 0 ? bid : 0; });
  e.endRound();
  e.clearTimers();
  return e;
};
// Made bid 7 with 4+4=8 tricks -> Team 0: +80, Team 1: 5 tricks -> +50
const scMade = makeScoringTest(7, [4, 3, 4, 2]);
assert.deepEqual(scMade.teamRoundScores, [80, 50]);
assert.deepEqual(scMade.teamScores, [80, 50]);
assert.equal(scMade.roundHistory[0].bidTeam, 0);
// Failed bid 7 with 3+2=5 tricks -> Team 0: -70, Team 1: 8 tricks -> +80
const scFail = makeScoringTest(7, [3, 4, 2, 4]);
assert.deepEqual(scFail.teamRoundScores, [-70, 80]);
assert.deepEqual(scFail.teamScores, [-70, 80]);
// Defender 0-trick çıkmaz penalty: Team 0 bids 10 takes 13/0 -> +130, -10
const scShutout = makeScoringTest(10, [7, 0, 6, 0]);
assert.deepEqual(scShutout.teamRoundScores, [130, -10]);
// Overtime tie-break on round 10/10 when team scores tie: [40, 70] + [80, 50] => [120, 120]
let overtimeEmitted = false;
const scTie = new BatakGameEngine('ESLI', 10);
scTie.initPlayers([
  { name: 'P0', isBot: false }, { name: 'P1', isBot: true },
  { name: 'P2', isBot: true }, { name: 'P3', isBot: true },
]);
scTie.currentRound = 10;
scTie.teamScores = [40, 70];
scTie.highestBidderIndex = 0;
scTie.highestBid = 7;
scTie.players[0].tricksTaken = 4;
scTie.players[2].tricksTaken = 4; // Team 0 = 8 -> +80 -> 120
scTie.players[1].tricksTaken = 3;
scTie.players[3].tricksTaken = 2; // Team 1 = 5 -> +50 -> 120
scTie.onEvent((ev, data) => { if (ev === 'round_ended' && data.overtime) overtimeEmitted = true; });
scTie.endRound();
scTie.clearTimers();
assert.deepEqual(scTie.teamScores, [120, 120]);
assert.equal(scTie.gameState, 'ROUND_OVER', 'Tie at round 10/10 must stay in ROUND_OVER for overtime');
assert.equal(overtimeEmitted, true, 'Tie at round 10/10 must emit round_ended with overtime: true');

// 9g. Snapshot roundtrip for Eşli Batak
const esliSnap = esli.getSnapshot();
assert.equal(esliSnap.gameType, 'ESLI_BATAK');
assert.equal(esliSnap.mode, 'ESLI');
const esliGuest = new BatakGameEngine('ESLI', 10);
esliGuest.applySnapshot(esliSnap);
esliGuest.clearTimers();
assert.equal(esliGuest.mode, 'ESLI');
assert.equal(esliGuest.exposedPartnerSeat, esli.exposedPartnerSeat);
assert.deepEqual(esliGuest.teamScores, esli.teamScores);
esli.clearTimers();

// 9h. UI / 3D / CSS wiring checks for Eşli Batak & realism upgrades
for (const domId of ['wcard-esli-batak', 'opt-esli-batak', 'partner-hand-drawer', 'btn-toggle-partner-hand']) {
  assert(html.includes(`id="${domId}"`), `${domId} missing in index.html`);
}
assert(sceneJs.includes('renderBatakTableMarkers'), 'scene.js missing renderBatakTableMarkers');
assert(sceneJs.includes('isPairedBatak'), 'scene.js missing isPairedBatak flag');
assert(css.includes('.card-felt-mode'), 'style.css missing .card-felt-mode styling');
assert(mainJs.includes('startEsliBatakGame') && mainJs.includes('EŞLİ BATAK YAZBOZ'), 'main.js missing Eşli Batak startup/scoreboard');

console.log('ALL GAME RULES, ACOUSTICS, HAND TRACKING & VR/MR/MOBILE CHECKS PASSED!');
