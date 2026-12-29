import confetti from 'canvas-confetti';
import { VRCardScene, KIRAATHANE_THEMES } from './vr/scene.js';
import { BatakGameEngine } from './engine/rules/batak.js';
import { PistiGameEngine } from './engine/rules/pisti.js';
import { OkeyGameEngine } from './engine/okey/okeyEngine.js';
import { Okey101GameEngine } from './engine/okey/okey101Engine.js';
import { soundFx } from './engine/audio.js';
import { SUITS } from './engine/cards.js';
import { computeMobileLeftHandFanLayout } from './engine/leftHandFan.js';
import { aiAdvisor } from './engine/aiAdvisor.js';
import { networkManager } from './engine/network.js';
import { AVAILABLE_AVATARS } from './vr/avatars.js';
import { spatialVoice } from './engine/voiceChat.js';
import { userDb, ADMIN_EMAIL, getStandaloneAuthUrl } from './engine/db/userDatabase.js';
import {
  arrangeHandTilesOnIstaka,
  assignRawIstakaSlots,
  createPhotoDemoHand,
  moveTileToIstakaSlot,
  sortHandTilesByNumber,
  syncHandIstakaSlots,
  ISTAKA_SLOTS_PER_TIER,
} from './engine/okey/tiles.js';

const CARD_SUIT_SVG_PATHS = {
  S: 'M12 2C9 6.5 3.5 10.2 3.5 14.5c0 2.6 2 4.5 4.4 4.5 1.4 0 2.5-.6 3.1-1.5-.1 1.6-.6 3-1.8 4.5h5.6c-1.2-1.5-1.7-2.9-1.8-4.5.6.9 1.7 1.5 3.1 1.5 2.4 0 4.4-1.9 4.4-4.5C20.5 10.2 15 6.5 12 2z',
  H: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  D: 'M12 2L4.5 12 12 22l7.5-10L12 2z',
  C: 'M12 2.5a4.2 4.2 0 0 0-4.2 4.2c0 1.2.5 2.3 1.3 3a4.3 4.3 0 0 0-5.6 4.1A4.3 4.3 0 0 0 7.8 18c1.3 0 2.4-.5 3.2-1.4-.1 1.8-.7 3.4-2 4.9h6c-1.3-1.5-1.9-3.1-2-4.9.8.9 1.9 1.4 3.2 1.4a4.3 4.3 0 0 0 4.3-4.2 4.3 4.3 0 0 0-5.6-4.1c.8-.7 1.3-1.8 1.3-3A4.2 4.2 0 0 0 12 2.5z',
};

function getCardMeta(card) {
  const idStr = typeof card?.id === 'string' ? card.id : '';
  const inferredSuit = idStr.includes('_') ? idStr.split('_')[1] : '';
  const suitObj = SUITS[card?.suit] || SUITS[inferredSuit] || SUITS.S;
  const rank = String(card?.rank ?? card?.label ?? (idStr.includes('_') ? idStr.split('_')[0] : '?'));
  const courtMap = { J: 'Vale', Q: 'Kız', K: 'Papaz', A: 'As' };
  return {
    suitId: suitObj.id,
    symbol: card?.symbol || suitObj.symbol,
    suitName: card?.suitName || suitObj.name,
    isRed: typeof card?.isRed === 'boolean' ? card.isRed : suitObj.isRed,
    rank,
    court: card?.court || courtMap[rank] || null,
  };
}

function getSuitSvg(suitId, className = '') {
  const pathD = CARD_SUIT_SVG_PATHS[suitId] || CARD_SUIT_SVG_PATHS.S;
  return `<svg viewBox="0 0 24 24" aria-hidden="true" class="${className}"><path fill="currentColor" d="${pathD}"/></svg>`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

class AppManager {
  constructor() {
    this.scene = null;
    this.currentGameType = 'OKEY101'; // 'OKEY101', 'OKEY', 'BATAK', 'ESLI_BATAK', 'PISTI'
    this.gameEngine = null;
    this.welcomeVisible = true;
    this.aiEnabled = false;
    this.currentAdvice = null;
    this.partnerHandVisible = false;
    this.selectedPartnerCardId = null;

    // Multiplayer & Solo Avatar State
    const savedAvatar = typeof localStorage !== 'undefined' ? localStorage.getItem('vr52_avatar') : null;
    this.selectedCreateAvatar = savedAvatar || 'inek_saban';
    this.selectedJoinAvatar = savedAvatar || 'damat_ferit';
    this.selectedCreateGame = 'OKEY101';
    this.selectedCreateCount = 4;

    // DOM Elements
    this.dom = {
      container: document.getElementById('canvas-container'),
      uiOverlay: document.getElementById('ui-overlay'),
      welcomeScreen: document.getElementById('welcome-screen'),
      btnHomeLogo: document.getElementById('btn-home-logo'),
      welcomeBtnProfile: document.getElementById('welcome-btn-profile'),
      welcomeBtnSound: document.getElementById('welcome-btn-sound'),
      welcomeBtnXr: document.getElementById('welcome-btn-xr'),
      welcomeBtnSolo: document.getElementById('welcome-btn-solo'),
      welcomeBtnMulti: document.getElementById('welcome-btn-multi'),
      welcomeBtnXrPill: document.getElementById('welcome-btn-xr-pill'),
      welcomeXrPopover: document.getElementById('welcome-xr-popover'),
      welcomeLaunchMr: document.getElementById('welcome-launch-mr'),
      welcomeLaunchVr: document.getElementById('welcome-launch-vr'),
      wcardOkey101: document.getElementById('wcard-okey101'),
      wcardOkey: document.getElementById('wcard-okey'),
      wcardBatak: document.getElementById('wcard-batak'),
      wcardEsliBatak: document.getElementById('wcard-esli-batak'),
      wcardPisti: document.getElementById('wcard-pisti'),
      hudGameName: document.getElementById('hud-game-name'),
      hudTrump: document.getElementById('hud-trump'),
      trumpContainer: document.getElementById('trump-info-container'),
      trumpInfoLabel: document.getElementById('trump-info-label'),
      hudStatus: document.getElementById('hud-status'),
      gameLogBox: document.getElementById('game-log-box'),
      actionPanel: document.getElementById('action-panel'),
      actionTitle: document.getElementById('action-title'),
      actionButtonsContainer: document.getElementById('action-buttons-container'),
      btnMenu: document.getElementById('btn-menu'),
      btnMultiplayer: document.getElementById('btn-multiplayer'),
      btnThemeModal: document.getElementById('btn-theme-modal'),
      themeModal: document.getElementById('theme-modal'),
      btnCloseThemeModal: document.getElementById('btn-close-theme-modal'),
      themeGridContainer: document.getElementById('theme-grid-container'),
      btnAmbiance: document.getElementById('btn-ambiance'),
      ambianceIcon: document.getElementById('ambiance-icon'),
      btnOrderTea: document.getElementById('btn-order-tea'),
      btnMobileMenu: document.getElementById('btn-mobile-menu'),
      secondaryControls: document.getElementById('secondary-controls'),
      btnToggleLog: document.getElementById('btn-toggle-log'),
      btnSound: document.getElementById('btn-sound'),
      soundIcon: document.getElementById('sound-icon'),
      soundPct: document.getElementById('sound-pct'),
      audioPopover: document.getElementById('audio-settings-popover'),
      btnToggleSpeakerMute: document.getElementById('btn-toggle-speaker-mute'),
      sliderSpeakerVolume: document.getElementById('slider-speaker-volume'),
      btnTestMic: document.getElementById('btn-test-mic'),
      micMeterFill: document.getElementById('mic-meter-fill'),
      btnToggleAI: document.getElementById('btn-toggle-ai'),
      aiToggleLabel: document.getElementById('ai-toggle-label'),
      aiCoachPanel: document.getElementById('ai-coach-panel'),
      aiCoachMiniPill: document.getElementById('ai-coach-mini-pill'),
      btnCollapseAI: document.getElementById('btn-collapse-ai'),
      aiCoachContent: document.getElementById('ai-coach-content'),
      btnApplyAI: document.getElementById('btn-apply-ai'),
      btnEnterMR: document.getElementById('btn-enter-mr'),
      btnEnterVR: document.getElementById('btn-enter-vr'),
      btnCloseLog: document.getElementById('btn-close-log'),
      btnNewHand: document.getElementById('btn-new-hand'),
      btnScoreboard: document.getElementById('btn-scoreboard'),
      btnLeaveGame: document.getElementById('btn-leave-game'),
      scoreboardPanel: document.getElementById('scoreboard-panel'),
      scoreboardTitleText: document.getElementById('scoreboard-title-text'),
      scoreboardRoundBadge: document.getElementById('scoreboard-round-badge'),
      scoreboardLiveBar: document.getElementById('scoreboard-live-bar'),
      scoreboardThead: document.getElementById('scoreboard-thead'),
      scoreboardTbody: document.getElementById('scoreboard-tbody'),
      scoreboardTfoot: document.getElementById('scoreboard-tfoot'),
      btnCloseScoreboard: document.getElementById('btn-close-scoreboard'),
      menuModal: document.getElementById('menu-modal'),
      btnCloseMenu: document.getElementById('btn-close-menu'),
      optBatak: document.getElementById('opt-batak'),
      optEsliBatak: document.getElementById('opt-esli-batak'),
      optOkey101: document.getElementById('opt-okey101'),
      optOkey: document.getElementById('opt-okey'),
      optPisti: document.getElementById('opt-pisti'),
      btnStartGame: document.getElementById('btn-start-game'),
      okeyRackControls: document.getElementById('okey-rack-controls'),
      batakControls: document.getElementById('batak-card-controls'),
      btnTogglePartnerHand: document.getElementById('btn-toggle-partner-hand'),
      btnTogglePartnerAuto: document.getElementById('btn-toggle-partner-auto'),
      btnSortCards: document.getElementById('btn-sort-cards'),
      btnAISort: document.getElementById('btn-ai-sort'),
      btnOpen101: document.getElementById('btn-open-101'),
      btnOpenPairs: document.getElementById('btn-open-pairs'),
      btnLayPers: document.getElementById('btn-lay-pers'),
      btnStealOkey: document.getElementById('btn-steal-okey'),
      btnGosterge: document.getElementById('btn-gosterge'),
      btnMeldTiles: document.getElementById('btn-meld-tiles'),
      btnSortRuns: document.getElementById('btn-sort-runs'),
      btnSortPairs: document.getElementById('btn-sort-pairs'),
      btnSortColor: document.getElementById('btn-sort-color'),
      btnSortNumber: document.getElementById('btn-sort-number'),
      btnPhotoDemo: document.getElementById('btn-photo-demo'),
      partnerHandDrawer: document.getElementById('partner-hand-drawer'),
      partnerHandTitle: document.getElementById('partner-hand-title'),
      btnPartnerDrawerAuto: document.getElementById('btn-partner-drawer-auto'),
      btnClosePartnerDrawer: document.getElementById('btn-close-partner-drawer'),
      partnerHandCards: document.getElementById('partner-hand-cards'),
      mobilePlayedStage: document.getElementById('mobile-played-stage'),
      mobileHandDock: document.getElementById('mobile-hand-dock'),
      mobileInfoStrip: document.getElementById('mobile-info-strip'),
      mobileActionBar: document.getElementById('mobile-action-bar'),
      mobileHandToolbar: document.getElementById('mobile-hand-toolbar'),
      mobileCardsTray: document.getElementById('mobile-cards-tray'),
      mobileIstakaTray: document.getElementById('mobile-istaka-tray'),
      mobileIstakaRow0: document.getElementById('mobile-istaka-row-0'),
      mobileIstakaRow1: document.getElementById('mobile-istaka-row-1'),

      // Game Over Elements
      gameOverModal: document.getElementById('game-over-modal'),
      gameOverTitle: document.getElementById('game-over-title'),
      gameOverWinner: document.getElementById('game-over-winner'),
      gameOverSummary: document.getElementById('game-over-summary'),
      btnGameOverRestart: document.getElementById('btn-game-over-restart'),
      btnGameOverExitVR: document.getElementById('btn-game-over-exit-vr'),
      btnGameOverMenu: document.getElementById('btn-game-over-menu'),

      // Multiplayer Elements
      multiplayerModal: document.getElementById('multiplayer-modal'),
      mpServerStatus: document.getElementById('mp-server-status'),
      inputServerUrl: document.getElementById('input-server-url'),
      btnReconnectServer: document.getElementById('btn-reconnect-server'),
      mpPublicRoomsList: document.getElementById('mp-public-rooms-list'),
      btnRefreshRooms: document.getElementById('btn-refresh-rooms'),
      tabCreateRoom: document.getElementById('tab-create-room'),
      tabJoinRoom: document.getElementById('tab-join-room'),
      viewCreateRoom: document.getElementById('view-create-room'),
      viewJoinRoom: document.getElementById('view-join-room'),
      inputCreateName: document.getElementById('input-create-name'),
      inputCreatePassword: document.getElementById('input-create-password'),
      avatarPickerSolo: document.getElementById('avatar-picker-solo'),
      avatarPickerCreate: document.getElementById('avatar-picker-create'),
      btnSubmitCreateRoom: document.getElementById('btn-submit-create-room'),
      btnCloseMpModal: document.getElementById('btn-close-mp-modal'),
      btnCloseMpModal2: document.getElementById('btn-close-mp-modal-2'),
      inputJoinCode: document.getElementById('input-join-code'),
      inputJoinPassword: document.getElementById('input-join-password'),
      inputJoinName: document.getElementById('input-join-name'),
      avatarPickerJoin: document.getElementById('avatar-picker-join'),
      btnSubmitJoinRoom: document.getElementById('btn-submit-join-room'),

      // Lobby Modal Elements
      lobbyModal: document.getElementById('lobby-modal'),
      lobbyCodeDisplay: document.getElementById('lobby-code-display'),
      btnCopyCode: document.getElementById('btn-copy-code'),
      lobbyGameTag: document.getElementById('lobby-game-tag'),
      lobbyPlayersGrid: document.getElementById('lobby-players-grid'),
      btnLobbyStartGame: document.getElementById('btn-lobby-start-game'),
      btnLobbyLeave: document.getElementById('btn-lobby-leave'),
      btnLobbyMic: document.getElementById('btn-lobby-mic'),
      lobbyMicIcon: document.getElementById('lobby-mic-icon'),
      lobbyMicLabel: document.getElementById('lobby-mic-label'),
      btnManagePlayers: document.getElementById('btn-manage-players'),
      roomPlayersModal: document.getElementById('room-players-modal'),
      roomPlayersList: document.getElementById('room-players-list'),
      btnCloseRoomPlayers: document.getElementById('btn-close-room-players'),
      playedCardsFeed: document.getElementById('played-cards-feed'),

      // Voice & PWA Controls
      btnVoice: document.getElementById('btn-voice'),
      voiceIcon: document.getElementById('voice-icon'),
      voiceLabel: document.getElementById('voice-label'),
      btnInstallPwa: document.getElementById('btn-install-pwa'),

      // User Profile & VIP Auth Elements
      btnProfile: document.getElementById('btn-profile'),
      profileIcon: document.getElementById('profile-icon'),
      profileLabel: document.getElementById('profile-label'),
      authModal: document.getElementById('auth-modal'),
      btnCloseAuthModal: document.getElementById('btn-close-auth-modal'),
      authLoggedInView: document.getElementById('auth-logged-in-view'),
      authFormsContainer: document.getElementById('auth-forms-container'),
      authAvatarIcon: document.getElementById('auth-avatar-icon'),
      authUserName: document.getElementById('auth-user-name'),
      authUserEmailDisplay: document.getElementById('auth-user-email-display'),
      authVipBadge: document.getElementById('auth-vip-badge'),
      authAiGrantedBadge: document.getElementById('auth-ai-granted-badge'),
      authRegularBadge: document.getElementById('auth-regular-badge'),
      adminAiPanel: document.getElementById('admin-ai-panel'),
      adminUsersStats: document.getElementById('admin-users-stats'),
      inputAdminUserSearch: document.getElementById('input-admin-user-search'),
      adminUsersList: document.getElementById('admin-users-list'),
      btnRefreshAdminUsers: document.getElementById('btn-refresh-admin-users'),
      btnAuthLogout: document.getElementById('btn-auth-logout'),
      btnGoogleSignin: document.getElementById('btn-google-signin'),
      authOpenBrowserWrap: document.getElementById('auth-open-browser-wrap'),
      authOpenBrowserLink: document.getElementById('auth-open-browser-link'),
      authMsg: document.getElementById('auth-msg'),
    };

    this.currentUser = null;
    this._cachedAdminUsers = [];
    this._adminUsersUnsub = null;
    this._adminUsersLoading = false;
    this.aiEnabled = this.hasAIAccess();
    this.autoSortOkeyOnDraw = true;
    this.okeySortMode = 'RUNS';
    this.mobileAiCollapsed = true;

    this.selectedTileIndex = -1;
    this.selectedCardId = null;
    this.lastRenderedPlaySeq = -1;
    this._lastMobileStageKey = '';
    this.mobileStageCollapsed = false;
    this._pistiCaptureHoldUntil = 0;
    this._pistiCaptureHoldCards = null;
    this._batakTrickSweepUntil = 0;
    this.init();
  }

  // --- PERSPECTIVE / MULTIPLAYER SEAT HELPERS ---
  getMySeat() {
    if (networkManager.isConnected) {
      return networkManager.localPlayerId ?? 0;
    }
    return 0;
  }

  isMultiplayerGuest() {
    return networkManager.isConnected && !networkManager.isHost;
  }

  isMultiplayerHost() {
    return networkManager.isConnected && networkManager.isHost;
  }

  getTotalPlayersCount() {
    return this.gameEngine?.players?.length || 4;
  }

  toVisualSeat(engineSeat, totalPlayers = this.getTotalPlayersCount()) {
    const mySeat = this.getMySeat();
    if (totalPlayers === 2) {
      return engineSeat === mySeat ? 0 : 2;
    }
    return (engineSeat - mySeat + totalPlayers) % totalPlayers;
  }

  toVisualArray(arr = []) {
    const total = this.getTotalPlayersCount();
    const out = [null, null, null, null];
    for (let s = 0; s < arr.length; s++) {
      const vSeat = this.toVisualSeat(s, total);
      out[vSeat] = arr[s];
    }
    return out;
  }

  getMyPlayer() {
    return this.gameEngine?.players?.[this.getMySeat()] || null;
  }

  getLeftEngineSeat() {
    const total = this.getTotalPlayersCount();
    return (this.getMySeat() + total - 1) % total;
  }

  setSelectedTile(idx) {
    this.selectedTileIndex = idx;
    if (this.scene) this.scene.setSelectedTileIndex(idx);
    this.renderMobileHandDock();
  }

  isMobileHandMode() {
    if (typeof window === 'undefined') return false;
    if (this.scene?.isVRActive) return false;
    return window.innerWidth <= 960 || window.innerHeight <= 540;
  }

  syncMobileHandMode() {
    const active = this.isMobileHandMode();
    this.scene?.setMobileHandDockActive?.(active);
    this.syncAiCoachVisibility();
    this.renderMobileHandDock();
    this.renderMobilePlayedStage();
    this.renderPlayedCardsFeed();
  }

  isBatakGame(type = this.currentGameType) {
    return type === 'BATAK' || type === 'ESLI_BATAK';
  }

  isEsliBatak() {
    return this.currentGameType === 'ESLI_BATAK' || this.gameEngine?.mode === 'ESLI';
  }

  getPartnerEngineSeat() {
    return (this.getMySeat() + 2) % 4;
  }

  canControlPartnerNow() {
    if (!this.isEsliBatak() || !this.gameEngine) return false;
    const mySeat = this.getMySeat();
    const pSeat = this.getPartnerEngineSeat();
    return Boolean(
      this.gameEngine.isPartnerControlledBySeat?.(mySeat, pSeat) &&
        this.gameEngine.currentTurn === pSeat &&
        (this.gameEngine.currentTrick?.length || 0) < 4
    );
  }

  triggerHapticFeedback(pattern = 15) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore unsupported vibration API
    }
  }

  togglePartnerHand(forceState = null) {
    if (!this.isEsliBatak()) return;
    this.partnerHandVisible = typeof forceState === 'boolean' ? forceState : !this.partnerHandVisible;
    this.refreshCurrentGameViews();
  }

  togglePartnerAutoControl() {
    if (!this.isEsliBatak() || !this.gameEngine) return;
    const next = !this.gameEngine.declarerControlsPartner;
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('BATAK_PARTNER_CONTROL', { enabled: next });
    } else {
      this.gameEngine.setDeclarerControlsPartner?.(next);
    }
    this.appendLog(
      next
        ? '🎮 İhaleyi aldığınızda eşinizin kartlarını siz oynayacaksınız.'
        : '🤖 Eşinizin kartlarını artık yardımcı bot oynayacak.'
    );
    this.refreshCurrentGameViews();
  }

  dispatchPlayCardForSeat(targetSeat, cardId) {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('PLAY_CARD', { cardId, targetSeat });
    } else {
      this.gameEngine?.playCard(targetSeat, cardId);
    }
    if (targetSeat === mySeat) this.selectedCardId = null;
    else this.selectedPartnerCardId = null;
  }

  handlePartnerCardSelected(card) {
    if (!card || !this.isEsliBatak() || !this.gameEngine) return;
    const pSeat = this.getPartnerEngineSeat();
    if (!this.canControlPartnerNow()) {
      soundFx.playButtonClick();
      this.appendLog('ℹ️ Eşinizin kartlarını yalnızca ihaleyi aldığınızda ve sıra eşinizdeyken oynayabilirsiniz.');
      return;
    }
    if (!this.gameEngine.isCardPlayable(pSeat, card.id)) {
      soundFx.playButtonClick();
      this.triggerHapticFeedback([18, 28, 18]);
      const reason = this.gameEngine.getIllegalCardReason?.(pSeat, card.id);
      this.appendLog(`⚠️ Eş Kural İhlali: ${reason || 'Bu kart eşin elinden oynanamaz!'}`);
      return;
    }
    this.triggerHapticFeedback(20);
    this.dispatchPlayCardForSeat(pSeat, card.id);
  }

  renderPartnerHandDrawer() {
    const drawer = this.dom.partnerHandDrawer;
    const cardsEl = this.dom.partnerHandCards;
    if (!drawer || !cardsEl) return;

    const isPaired = this.isEsliBatak() && Boolean(this.gameEngine) && !this.welcomeVisible;
    const gs = this.gameEngine?.gameState;
    const canShowGamePhase = gs === 'BIDDING' || gs === 'CHOOSE_TRUMP' || gs === 'PLAYING';
    const isPartnerControlTurn = this.canControlPartnerNow();
    const shouldShow = isPaired && canShowGamePhase && (this.partnerHandVisible || isPartnerControlTurn);

    // Keep desktop/toolbar buttons synced
    if (this.dom.btnTogglePartnerHand) {
      this.dom.btnTogglePartnerHand.style.display = isPaired ? 'inline-flex' : 'none';
      this.dom.btnTogglePartnerHand.classList.toggle('active', Boolean(this.partnerHandVisible));
      this.dom.btnTogglePartnerHand.innerHTML = this.partnerHandVisible
        ? '<span>🙈</span> Eşin Elini Gizle'
        : '<span>👁️</span> Eşin Eli';
    }
    const isDeclarerMe =
      isPaired &&
      this.gameEngine?.highestBidderIndex === this.getMySeat() &&
      Boolean(this.gameEngine?.players?.[this.getPartnerEngineSeat()]?.isBot);
    const manualOn = Boolean(this.gameEngine?.declarerControlsPartner !== false);
    if (this.dom.btnTogglePartnerAuto) {
      this.dom.btnTogglePartnerAuto.style.display = isDeclarerMe ? 'inline-flex' : 'none';
      this.dom.btnTogglePartnerAuto.innerHTML = manualOn
        ? '<span>🎮</span> Eş: Ben Oynat'
        : '<span>🤖</span> Eş: Bot Oynasın';
    }
    if (this.dom.btnPartnerDrawerAuto) {
      this.dom.btnPartnerDrawerAuto.style.display = isDeclarerMe ? 'inline-flex' : 'none';
      this.dom.btnPartnerDrawerAuto.classList.toggle('active', manualOn);
      this.dom.btnPartnerDrawerAuto.textContent = manualOn ? '🎮 Ben Oynat' : '🤖 Bot Oynasın';
    }

    if (!shouldShow) {
      drawer.classList.add('hidden');
      drawer.classList.remove('partner-turn-active');
      return;
    }

    const pSeat = this.getPartnerEngineSeat();
    const partner = this.gameEngine.players?.[pSeat];
    const rawHand = Array.isArray(partner?.hand) ? partner.hand : [];
    const suitOrder = { S: 0, H: 1, D: 2, C: 3 };
    const sorted = [...rawHand].sort((a, b) => {
      const sDiff = (suitOrder[a.suit] ?? 0) - (suitOrder[b.suit] ?? 0);
      if (sDiff !== 0) return sDiff;
      return (b.value ?? 0) - (a.value ?? 0);
    });

    const pName = String(partner?.name || 'Eşiniz').replace(/\s*\(Bot\)/i, '').trim();
    if (this.dom.partnerHandTitle) {
      this.dom.partnerHandTitle.textContent = isPartnerControlTurn
        ? `🤝 SIRA EŞİNİZDE (${pName}) — Bir kart seçip oynayın (${sorted.length} kart)`
        : `🤝 Eşinizin Eli: ${pName} (${sorted.length} kart • ${partner?.tricksTaken || 0} el)`;
    }
    drawer.classList.remove('hidden');
    drawer.classList.toggle('partner-turn-active', isPartnerControlTurn);

    const legalSet = isPartnerControlTurn
      ? new Set((this.gameEngine.getLegalCards(pSeat) || []).map((c) => c.id))
      : null;
    const activeTrump = gs === 'PLAYING' ? this.gameEngine.trumpSuit : null;

    cardsEl.innerHTML = '';
    if (sorted.length === 0) {
      cardsEl.innerHTML = '<span style="color:#a7f3d0; font-size:0.78rem; padding:4px;">Eşinizin elinde kart kalmadı.</span>';
      return;
    }

    sorted.forEach((card) => {
      const meta = getCardMeta(card);
      const isPlayable = !isPartnerControlTurn || !legalSet || legalSet.has(card.id);
      const isTrump = Boolean(activeTrump && card.suit === activeTrump);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `partner-mini-card ${meta.isRed ? 'red' : 'black'}${isPartnerControlTurn ? ' controllable' : ''}${isTrump ? ' trump-card' : ''}${isPartnerControlTurn && !isPlayable ? ' disabled' : ''}${this.selectedPartnerCardId === card.id ? ' selected' : ''}`;
      btn.setAttribute('aria-label', `Eş kartı: ${meta.suitName} ${meta.court || meta.rank}`);
      btn.innerHTML = `
        ${isTrump ? '<span class="partner-mini-crown">★</span>' : ''}
        <span class="partner-mini-rank">${escapeHtml(meta.rank)}</span>
        ${getSuitSvg(meta.suitId, 'partner-mini-suit')}
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!isPartnerControlTurn) return;
        this.handlePartnerCardSelected(card);
      });
      cardsEl.appendChild(btn);
    });
  }

  renderMobileHandDock() {
    const dock = this.dom.mobileHandDock;
    if (!dock) return;
    if (!this.isMobileHandMode() || !this.gameEngine || this.welcomeVisible) {
      dock.style.display = 'none';
      if (this.dom.mobilePlayedStage) this.dom.mobilePlayedStage.style.display = 'none';
      return;
    }

    dock.style.display = 'flex';
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const hand = Array.isArray(myPlayer?.hand) ? myPlayer.hand : [];
    const isOkeyType = this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101';
    const isBatak = this.isBatakGame();
    const isPaired = this.isEsliBatak();
    dock.classList.toggle('card-felt-mode', !isOkeyType);
    const hasAI = this.hasAIAccess();
    const canSort = this.canAutoSort();
    const advice = hasAI && this.aiEnabled ? this.currentAdvice : null;

    if (this.selectedCardId && !hand.some((c) => c.id === this.selectedCardId)) {
      this.selectedCardId = null;
    }

    const isPlayingState = isOkeyType
      ? this.gameEngine.gameState !== 'GAME_OVER'
      : this.gameEngine.gameState === 'PLAYING';
    const isMyTurn =
      this.gameEngine.currentTurn === mySeat &&
      isPlayingState &&
      (!isBatak || (this.gameEngine.currentTrick?.length || 0) < 4);

    const prevCardScroll = this.dom.mobileCardsTray?.scrollLeft || 0;
    const prevIstakaScroll = this.dom.mobileIstakaTray?.scrollLeft || 0;

    // 0. Detailed Non-Blocking Mobile Info Strip (Okey: Gösterge/Okey/Deste | Batak: Koz/İhale/Takım El/Eşin Eli)
    const infoStrip = this.dom.mobileInfoStrip;
    if (infoStrip) {
      infoStrip.innerHTML = '';
      if (isOkeyType) {
        const toneFor = (tile) => {
          const k = String(tile?.colorKey || '').toUpperCase();
          return k === 'RED' ? 'red' : k === 'BLUE' ? 'blue' : k === 'BLACK' ? 'black' : 'gold';
        };
        const gosterge = this.gameEngine.gostergeTile;
        const okeyInfo = this.gameEngine.okeyTileInfo;
        const stackCount = Array.isArray(this.gameEngine.drawStack) ? this.gameEngine.drawStack.length : 0;
        const leftSeat = this.getLeftEngineSeat();
        const leftPile = this.gameEngine.discardPiles?.[leftSeat] || [];
        const leftTop = leftPile.length > 0 ? leftPile[leftPile.length - 1] : null;

        if (gosterge) {
          const b = document.createElement('span');
          b.className = 'm-info-badge';
          b.innerHTML = `<span>Gösterge</span><span class="m-mini-stone ${toneFor(gosterge)}">${gosterge.number}</span>`;
          infoStrip.appendChild(b);
        }
        if (okeyInfo) {
          const b = document.createElement('span');
          b.className = 'm-info-badge okey';
          b.innerHTML = `<span>★ Okey</span><span class="m-mini-stone ${toneFor(okeyInfo)}">${okeyInfo.number}</span>`;
          infoStrip.appendChild(b);
        }
        const stackBadge = document.createElement('span');
        stackBadge.className = 'm-info-badge';
        stackBadge.textContent = `🎲 Deste: ${stackCount}`;
        infoStrip.appendChild(stackBadge);

        if (leftTop) {
          const canTakeLeft = isMyTurn && this.gameEngine.turnPhase === 'DRAW';
          const b = document.createElement(canTakeLeft ? 'button' : 'span');
          if (canTakeLeft) b.type = 'button';
          b.className = `m-info-badge${canTakeLeft ? ' actionable' : ''}`;
          b.innerHTML = `<span>${canTakeLeft ? '📥 Yandan Al' : 'Sol'}</span><span class="m-mini-stone ${toneFor(leftTop)}">${leftTop.isFakeOkey ? '★' : leftTop.number}</span>`;
          if (canTakeLeft) {
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              soundFx.playButtonClick();
              this.dispatchOkeyDrawDiscard();
            });
          }
          infoStrip.appendChild(b);
        }

        if (this.currentGameType === 'OKEY101' && myPlayer && this.gameEngine.calculateHandPerPoints) {
          const pts = this.gameEngine.calculateHandPerPoints(myPlayer)?.totalPoints || 0;
          const b = document.createElement('span');
          b.className = `m-info-badge${myPlayer.hasOpened || pts >= 101 ? ' okey' : ''}`;
          b.textContent = myPlayer.hasOpened ? `🔓 Açık (${myPlayer.totalPenalty || 0} Ceza)` : `📊 Per: ${pts}/101`;
          infoStrip.appendChild(b);
        }
        infoStrip.style.display = 'flex';
      } else if (isBatak) {
        const gs = this.gameEngine.gameState;
        if (gs === 'PLAYING' || gs === 'ROUND_OVER') {
          const trumpObj = SUITS[this.gameEngine.trumpSuit] || SUITS.S;
          const tb = document.createElement('span');
          tb.className = 'm-info-badge okey';
          tb.innerHTML = `Koz <strong style="color:${trumpObj.isRed ? '#fca5a5' : '#93c5fd'}">${trumpObj.symbol} ${trumpObj.name}</strong>`;
          infoStrip.appendChild(tb);
        }
        if (this.gameEngine.highestBidderIndex >= 0) {
          const bidderName = String(this.gameEngine.players?.[this.gameEngine.highestBidderIndex]?.name || '')
            .replace(/\s*\(Bot\)/i, '')
            .trim();
          const bb = document.createElement('span');
          bb.className = 'm-info-badge';
          bb.textContent = `🔔 İhale: ${this.gameEngine.highestBid} (${bidderName || 'İhaleci'})`;
          infoStrip.appendChild(bb);
        }
        if (isPaired) {
          const myTeam = this.gameEngine.getTeamIndex?.(mySeat) ?? (mySeat % 2);
          const oppTeam = 1 - myTeam;
          const ourTricks = this.gameEngine.getTeamTricks?.(myTeam) || 0;
          const oppTricks = this.gameEngine.getTeamTricks?.(oppTeam) || 0;
          const teamBadge = document.createElement('span');
          teamBadge.className = 'm-info-badge';
          teamBadge.textContent = `🤝 Biz: ${ourTricks} • ⚔️ Rakip: ${oppTricks}`;
          infoStrip.appendChild(teamBadge);

          const pSeat = this.getPartnerEngineSeat();
          const pCount = this.gameEngine.players?.[pSeat]?.hand?.length || 0;
          const pBtn = document.createElement('button');
          pBtn.type = 'button';
          pBtn.className = `m-info-badge actionable${this.partnerHandVisible ? ' okey' : ''}`;
          pBtn.textContent = `${this.partnerHandVisible ? '🙈 Gizle' : '👁️ Eşin Eli'} (${pCount})`;
          pBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundFx.playButtonClick();
            this.triggerHapticFeedback(14);
            this.partnerHandVisible = !this.partnerHandVisible;
            this.refreshCurrentGameViews();
          });
          infoStrip.appendChild(pBtn);
        } else {
          const trBadge = document.createElement('span');
          trBadge.className = 'm-info-badge';
          trBadge.textContent = `🏆 El: ${myPlayer?.tricksTaken || 0}`;
          infoStrip.appendChild(trBadge);
        }
        infoStrip.style.display = 'flex';
      } else {
        infoStrip.style.display = 'none';
      }
    }

    // 0b. Contextual Mobile Action Strip (Okey Actions | Batak Bidding/Trump/Round-End | Pişti Round-End)
    const actionBar = this.dom.mobileActionBar;
    if (actionBar) {
      actionBar.innerHTML = '';
      actionBar.classList.remove('bidding-grid');
      if (isOkeyType) {
        const actions = this.getOkeyAvailableActions();
        if (actions.length > 0) {
          actions.forEach((act) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `m-act-btn ${act.mobileCls || ''}`.trim();
            btn.textContent = act.label;
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              soundFx.playButtonClick();
              act.onClick();
            });
            actionBar.appendChild(btn);
          });
          actionBar.style.display = 'flex';
        } else {
          actionBar.style.display = 'none';
        }
      } else if (isBatak && this.gameEngine.gameState === 'BIDDING' && this.gameEngine.bidTurn === mySeat) {
        actionBar.classList.add('bidding-grid');
        const passBtn = document.createElement('button');
        passBtn.type = 'button';
        passBtn.className = 'm-act-btn danger';
        passBtn.textContent = 'Pas';
        passBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          soundFx.playButtonClick();
          this.triggerHapticFeedback(18);
          this.dispatchBatakBid(0);
          this.hideActionPanel();
        });
        actionBar.appendChild(passBtn);

        const minBid = Math.max(5, (this.gameEngine.highestBid || 0) + 1);
        for (let b = minBid; b <= 13; b++) {
          const bidBtn = document.createElement('button');
          bidBtn.type = 'button';
          bidBtn.className = 'm-act-btn gold';
          bidBtn.textContent = `${b}`;
          bidBtn.title = `${b} El Teklif Ver`;
          bidBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundFx.playButtonClick();
            this.triggerHapticFeedback(22);
            this.dispatchBatakBid(b);
            this.hideActionPanel();
          });
          actionBar.appendChild(bidBtn);
        }
        actionBar.style.display = 'flex';
      } else if (isBatak && this.gameEngine.gameState === 'CHOOSE_TRUMP' && this.gameEngine.highestBidderIndex === mySeat) {
        actionBar.classList.add('bidding-grid');
        [
          { key: 'S', label: '♠ Maça', cls: 'primary' },
          { key: 'H', label: '♥ Kupa', cls: 'danger' },
          { key: 'D', label: '♦ Karo', cls: 'danger' },
          { key: 'C', label: '♣ Sinek', cls: 'emerald' },
        ].forEach((s) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `m-act-btn ${s.cls}`;
          btn.textContent = s.label;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundFx.playButtonClick();
            this.triggerHapticFeedback(25);
            this.dispatchBatakTrump(s.key);
            this.hideActionPanel();
          });
          actionBar.appendChild(btn);
        });
        actionBar.style.display = 'flex';
      } else if (isBatak && this.gameEngine.gameState === 'ROUND_OVER') {
        const batakEndActions = [];
        const round = this.gameEngine.currentRound || 1;
        const total = this.gameEngine.totalRounds || 10;
        const hasTieOvertime = isPaired && this.gameEngine.teamScores?.[0] === this.gameEngine.teamScores?.[1] && round >= total;
        if (!this.isMultiplayerGuest() && (round < total || hasTieOvertime)) {
          batakEndActions.push({
            label: hasTieOvertime ? '⚖️ Uzatma Eli' : `▶️ ${round + 1}. Tur`,
            cls: 'emerald',
            onClick: () => {
              this.hideActionPanel();
              this.gameEngine?.startNewRound();
            },
          });
        }
        batakEndActions.push({
          label: '📋 Skorlar',
          cls: 'primary',
          onClick: () => {
            this.dom.scoreboardPanel?.classList.remove('hidden');
            this.renderScoreboard();
          },
        });
        batakEndActions.push({
          label: '🚪 Ayrıl',
          cls: 'danger',
          onClick: () => this.leaveCurrentGame(true),
        });
        batakEndActions.forEach((act) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `m-act-btn ${act.cls}`.trim();
          btn.textContent = act.label;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundFx.playButtonClick();
            act.onClick();
          });
          actionBar.appendChild(btn);
        });
        actionBar.style.display = 'flex';
      } else if (this.currentGameType === 'PISTI' && this.gameEngine.gameState === 'ROUND_OVER') {
        const pistiActions = [];
        if (!this.isMultiplayerGuest()) {
          pistiActions.push({
            label: '▶️ Yeni Ele Başla',
            cls: 'emerald',
            onClick: () => {
              this.hideActionPanel();
              this.gameEngine?.startNewRound();
            },
          });
        }
        pistiActions.push({
          label: '📋 Skor',
          cls: 'primary',
          onClick: () => {
            this.dom.scoreboardPanel?.classList.remove('hidden');
            this.renderScoreboard();
          },
        });
        pistiActions.push({
          label: '🚪 Ayrıl',
          cls: 'danger',
          onClick: () => this.leaveCurrentGame(true),
        });
        pistiActions.forEach((act) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `m-act-btn ${act.cls}`.trim();
          btn.textContent = act.label;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundFx.playButtonClick();
            act.onClick();
          });
          actionBar.appendChild(btn);
        });
        actionBar.style.display = 'flex';
      } else {
        actionBar.style.display = 'none';
      }
    }

    // 1. Build compact mobile dock toolbar
    const toolbar = this.dom.mobileHandToolbar;
    if (toolbar) {
      toolbar.innerHTML = '';

      const partnerActive = this.canControlPartnerNow();
      const statusPill = document.createElement('span');
      statusPill.className = `m-toolbar-pill${isMyTurn || partnerActive ? ' turn' : ''}`;
      if (isOkeyType) {
        const phaseTxt = isMyTurn
          ? this.gameEngine.turnPhase === 'DRAW'
            ? '🟢 Taş Çek'
            : '🟢 Taş At'
          : '⏳ Rakip';
        let extra = '';
        if (this.currentGameType === 'OKEY101' && this.gameEngine.calculateHandPerPoints && myPlayer) {
          const pts = this.gameEngine.calculateHandPerPoints(myPlayer)?.totalPoints || 0;
          extra = ` • ${pts}p`;
        }
        statusPill.textContent = `${phaseTxt}${extra}`;
      } else {
        const phaseTxt =
          this.gameEngine.gameState === 'DEALING'
            ? '🃏 Dağıtılıyor'
            : this.gameEngine.gameState === 'ROUND_OVER'
              ? '🏁 El Bitti'
              : isBatak && this.gameEngine.gameState === 'BIDDING'
                ? this.gameEngine.bidTurn === mySeat ? '🔔 Teklifiniz' : '🔔 İhale'
                : isBatak && this.gameEngine.gameState === 'CHOOSE_TRUMP'
                  ? this.gameEngine.highestBidderIndex === mySeat ? '👑 Koz Seçin' : '👑 Koz'
                  : partnerActive
                    ? '🤝 Eşin Sırası'
                    : isMyTurn
                      ? '🟢 Sıranız'
                      : '⏳ Rakip';
        statusPill.textContent = `${phaseTxt} • ${hand.length} Kart`;
      }
      toolbar.appendChild(statusPill);

      if (isBatak && this.gameEngine.trumpSuit && this.gameEngine.gameState === 'PLAYING') {
        const trumpSuit = SUITS[this.gameEngine.trumpSuit] || SUITS.S;
        const trumpPill = document.createElement('span');
        trumpPill.className = 'm-toolbar-pill';
        trumpPill.innerHTML = `Koz: <strong style="color:${trumpSuit.isRed ? '#f87171' : '#93c5fd'}">${trumpSuit.symbol} ${trumpSuit.name}</strong>`;
        toolbar.appendChild(trumpPill);
      } else if (this.currentGameType === 'PISTI') {
        const tableCards = this.gameEngine.tableCards || [];
        const tablePill = document.createElement('span');
        tablePill.className = 'm-toolbar-pill';
        if (tableCards.length > 0) {
          const topMeta = getCardMeta(tableCards[tableCards.length - 1].card || tableCards[tableCards.length - 1]);
          tablePill.innerHTML = `Masa (${tableCards.length}): <strong style="color:${topMeta.isRed ? '#f87171' : '#f8fafc'}">${topMeta.symbol} ${topMeta.rank}</strong>`;
        } else if (this.gameEngine.lastPlay?.card) {
          const lastMeta = getCardMeta(this.gameEngine.lastPlay.card);
          const tag = this.gameEngine.lastPlay.type === 'jack_pisti'
            ? 'Çift Pişti'
            : this.gameEngine.lastPlay.type === 'pisti'
              ? 'Pişti'
              : 'Aldı';
          tablePill.innerHTML = `Son: <strong style="color:${lastMeta.isRed ? '#f87171' : '#f8fafc'}">${lastMeta.symbol} ${lastMeta.rank}</strong> (${tag})`;
        } else {
          tablePill.textContent = 'Masa: Boş';
        }
        toolbar.appendChild(tablePill);
      }

      const addToolBtn = (label, cls, onClick) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `m-toolbar-btn ${cls || ''}`.trim();
        btn.textContent = label;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          soundFx.playButtonClick();
          onClick();
        });
        toolbar.appendChild(btn);
      };

      if (isOkeyType) {
        const isMyDiscardTurn = isMyTurn && this.gameEngine.turnPhase === 'DISCARD';
        const highlights = this.getOkeyTileHighlights();
        const meldables =
          this.currentGameType === 'OKEY101' && isMyDiscardTurn && myPlayer?.hasOpened && this.gameEngine.findMeldableTiles
            ? this.gameEngine.findMeldableTiles(mySeat)
            : [];

        if (isMyTurn && this.gameEngine.turnPhase === 'DRAW') {
          addToolBtn('➕ Deste', 'primary', () => this.dispatchOkeyDrawStack());
          const leftSeat = this.getLeftEngineSeat();
          const leftPile = this.gameEngine.discardPiles?.[leftSeat];
          if (leftPile && leftPile.length > 0) {
            const topTile = leftPile[leftPile.length - 1];
            addToolBtn(`↩️ Yandan (${topTile.isFakeOkey ? 'Sahte' : topTile.number})`, 'warn', () => this.dispatchOkeyDrawDiscard());
          }
        } else if (isMyDiscardTurn) {
          const selTile = this.selectedTileIndex >= 0 ? hand[this.selectedTileIndex] : null;
          if (this.currentGameType === 'OKEY101' && meldables.length > 0) {
            if (selTile && highlights.meldIds.has(selTile.id)) {
              addToolBtn(`✨ İşle (${selTile.isFakeOkey ? 'Sahte' : selTile.number})`, 'primary', () =>
                this.dispatchOkey101Meld(selTile.id)
              );
            } else {
              addToolBtn(`✨ İşle (${meldables.length})`, 'primary', () => this.dispatchOkey101Meld(null));
            }
          } else if (this.currentGameType === 'OKEY' && highlights.winIds.size > 0) {
            const winId =
              selTile && highlights.winIds.has(selTile.id) ? selTile.id : Array.from(highlights.winIds)[0];
            addToolBtn('🏆 Eli Bitir', 'primary', () => this.dispatchOkeyDiscard(winId));
          }
          if (selTile) {
            const penInfo = highlights.penaltyMap.get(selTile.id) || { willPenalize: false };
            if (penInfo.willPenalize) {
              addToolBtn(`🚨 At (+${penInfo.penaltyPoints} CEZA)`, 'danger', () =>
                this.dispatchOkeyDiscard(selTile.id)
              );
              const warnPill = document.createElement('span');
              warnPill.className = 'm-toolbar-pill';
              warnPill.style.background = 'rgba(220, 38, 38, 0.25)';
              warnPill.style.borderColor = 'rgba(248, 113, 113, 0.7)';
              warnPill.style.color = '#fecaca';
              warnPill.textContent = `⚠️ ${penInfo.reason}`;
              toolbar.appendChild(warnPill);
            } else {
              addToolBtn(`🗑️ At (${selTile.isFakeOkey ? 'Sahte' : selTile.number})`, 'warn', () =>
                this.dispatchOkeyDiscard(selTile.id)
              );
            }
          }
          if (this.currentGameType === 'OKEY101' && myPlayer && !myPlayer.hasOpened && this.gameEngine.calculateHandPerPoints) {
            const pts = this.gameEngine.calculateHandPerPoints(myPlayer)?.totalPoints || 0;
            if (pts >= 101) {
              addToolBtn(`✨ 101 Aç (${pts})`, 'primary', () => this.dispatchOkey101Open());
            }
          }
        }

        if (canSort) {
          addToolBtn('📐 Seri', this.okeySortMode === 'RUNS' ? 'primary' : '', () => this.sortHandRuns());
          addToolBtn('👥 Çift', this.okeySortMode === 'PAIRS' ? 'primary' : '', () => this.sortHandPairs());
          addToolBtn('🎨 Renk', this.okeySortMode === 'COLOR' ? 'primary' : '', () => this.sortHandByColor());
          addToolBtn('🔢 1-13', this.okeySortMode === 'NUMBER' ? 'primary' : '', () => this.sortHandByNumber());
          addToolBtn(
            this.autoSortOkeyOnDraw ? '🔁 Oto: Açık' : '⏸ Oto: Kapalı',
            this.autoSortOkeyOnDraw ? 'primary' : '',
            () => {
              this.autoSortOkeyOnDraw = !this.autoSortOkeyOnDraw;
              if (this.autoSortOkeyOnDraw) this.applyActiveOkeySort(false);
              else this.renderMobileHandDock();
            }
          );
        }
        if (hasAI) {
          addToolBtn('🧠 AI Diz', 'ai', () => this.sortHandAI());
          if (advice) {
            addToolBtn('⚡ AI Hamle', 'ai', () => this.applyAIRecommendation());
          }
        }
        const legendEl = document.createElement('span');
        legendEl.className = 'okey-legend-pill';
        legendEl.textContent =
          this.currentGameType === 'OKEY101' ? '🟢 İşle  🔴 Ceza  🔵 Per' : '🟢 Bitir  🔴 Ceza  🔵 Per';
        toolbar.appendChild(legendEl);
      } else {
        const selCard = this.selectedCardId ? hand.find((c) => c.id === this.selectedCardId) : null;
        if (selCard) {
          const selIdx = hand.findIndex((c) => c.id === selCard.id);
          const selMeta = getCardMeta(selCard);
          const isPlayable =
            isMyTurn && (!isBatak || this.gameEngine.isCardPlayable(mySeat, selCard.id));
          if (isPlayable) {
            addToolBtn(`🃏 Oyna (${selMeta.symbol} ${selMeta.rank})`, 'primary', () => {
              this.selectedCardId = null;
              this.triggerHapticFeedback(20);
              this.dispatchPlayCard(selCard.id);
            });
          }
          if (selIdx > 0) {
            addToolBtn('◀', '', () => this.handleUserCardReorder(selCard, selIdx - 1));
          }
          if (selIdx >= 0 && selIdx < hand.length - 1) {
            addToolBtn('▶', '', () => this.handleUserCardReorder(selCard, selIdx + 1));
          }
        }

        if (canSort) {
          addToolBtn('🃏 Sırala', '', () => this.sortBatakCards());
        }
        if (hasAI && advice) {
          addToolBtn('⚡ AI Öneri', 'ai', () => this.applyAIRecommendation());
        }
      }
    }

    // 2. Render Card Tray (Batak / Eşli Batak & Pişti) or 2-Row Okey Istaka Tray (Okey & 101)
    const cardsTray = this.dom.mobileCardsTray;
    const istakaTray = this.dom.mobileIstakaTray;
    if (!cardsTray || !istakaTray) return;

    if (!isOkeyType) {
      cardsTray.style.display = 'flex';
      istakaTray.style.display = 'none';

      const trayWidth =
        cardsTray.clientWidth ||
        dock.clientWidth ||
        Math.max(300, (typeof window !== 'undefined' ? window.innerWidth : 390) - 20);
      const isLandscape =
        typeof window !== 'undefined' && window.innerHeight <= 500 && window.innerWidth > window.innerHeight;
      const layout = computeMobileLeftHandFanLayout(hand.length, trayWidth, isLandscape);

      cardsTray.classList.add('left-hand-fan');
      cardsTray.classList.toggle('compact-hand', hand.length <= 5);
      cardsTray.classList.toggle('fanned-hand', hand.length > 5);
      cardsTray.classList.toggle('scrollable-fan', layout.needsScroll);
      cardsTray.innerHTML = '';

      const stageEl = document.createElement('div');
      stageEl.className = 'm-hand-fan-stage';
      stageEl.style.width = `${layout.stageWidth}px`;
      stageEl.style.height = `${layout.stageHeight}px`;

      if (hand.length > 0 && layout.cards[0]) {
        const firstCard = layout.cards[0];
        const cueEl = document.createElement('div');
        cueEl.className = 'm-left-hand-cue';
        cueEl.setAttribute('aria-hidden', 'true');
        cueEl.style.left = `${Math.max(-8, firstCard.left - 18)}px`;
        cueEl.style.top = `${firstCard.top + layout.cardH - 36}px`;
        cueEl.innerHTML = `<svg width="64" height="52" viewBox="0 0 64 52" fill="none"><path d="M12 52C10 38 14 22 24 14C31 8 42 10 47 18C52 26 53 38 48 52H12Z" fill="#d8a882" fill-opacity="0.78"/><path d="M4 52C6 42 11 33 19 29C25 26 35 28 38 35C41 41 40 47 36 52H4Z" fill="#1e293b" fill-opacity="0.88"/></svg>`;
        stageEl.appendChild(cueEl);

        const thumbEl = document.createElement('div');
        thumbEl.className = 'm-left-hand-thumb';
        thumbEl.setAttribute('aria-hidden', 'true');
        thumbEl.style.left = `${Math.max(0, firstCard.left + 2)}px`;
        thumbEl.style.top = `${firstCard.top + layout.cardH - 12}px`;
        thumbEl.innerHTML = `<svg width="24" height="16" viewBox="0 0 24 16" fill="none"><ellipse cx="12" cy="8.5" rx="10" ry="6.2" transform="rotate(-18 12 8.5)" fill="#d8a882" stroke="#b5835f" stroke-width="1"/><ellipse cx="15.5" cy="7.2" rx="4.2" ry="3.1" transform="rotate(-18 15.5 7.2)" fill="#f3d6c4" fill-opacity="0.85"/></svg>`;
        stageEl.appendChild(thumbEl);
      }

      const legalSet =
        isBatak && isMyTurn ? new Set(this.gameEngine.getLegalCards(mySeat).map((c) => c.id)) : null;
      const recCardId = advice?.recommendedCard?.id || null;
      const activeTrump = isBatak && this.gameEngine.gameState === 'PLAYING' ? this.gameEngine.trumpSuit : null;

      hand.forEach((card, idx) => {
        const meta = getCardMeta(card);
        const pos = layout.cards[idx];
        const el = document.createElement('button');
        el.type = 'button';
        const isDisabled = Boolean(isMyTurn && legalSet && !legalSet.has(card.id));
        const isSelected = this.selectedCardId === card.id;
        const isRec = recCardId === card.id && !this.canControlPartnerNow();
        const isTrumpCard = Boolean(activeTrump && card.suit === activeTrump);

        el.className = `m-card ${meta.isRed ? 'red' : 'black'}${layout.isDense ? ' fan-dense' : ''}${isTrumpCard ? ' is-trump-card' : ''}${isDisabled ? ' disabled' : ''}${isSelected ? ' selected' : ''}${isRec ? ' recommended' : ''}`;
        el.setAttribute('aria-label', `${meta.suitName} ${meta.court || meta.rank}${isTrumpCard ? ' (Koz)' : ''}`);
        if (pos) {
          el.style.width = `${layout.cardW}px`;
          el.style.height = `${layout.cardH}px`;
          el.style.zIndex = String(pos.zIndex);
          el.style.setProperty('--fan-x', `${pos.left}px`);
          el.style.setProperty('--fan-y', `${pos.top}px`);
          el.style.setProperty('--fan-rot', `${pos.rotDeg}deg`);
        }

        el.innerHTML = `
          ${isRec ? '<span class="m-card-ai-badge">AI</span>' : ''}
          ${isTrumpCard ? '<span class="m-card-trump-crown" title="Koz">★</span>' : ''}
          <div class="m-card-face">
            <div class="m-card-corner top">
              <span class="m-card-rank">${meta.rank}</span>
              ${getSuitSvg(meta.suitId, 'm-card-suit-svg')}
            </div>
            <div class="m-card-center">
              ${getSuitSvg(meta.suitId, 'm-card-center-svg')}
              ${meta.court ? `<span class="m-card-court">${meta.court.toUpperCase()}</span>` : ''}
            </div>
            <div class="m-card-corner bottom">
              <span class="m-card-rank">${meta.rank}</span>
              ${getSuitSvg(meta.suitId, 'm-card-suit-svg')}
            </div>
          </div>
        `;

        // Swipe-up-to-play mobile gesture for snappy card play
        let touchStartX = 0;
        let touchStartY = 0;
        let swipedUp = false;
        el.addEventListener(
          'touchstart',
          (e) => {
            const t = e.touches?.[0];
            if (!t) return;
            touchStartX = t.clientX;
            touchStartY = t.clientY;
            swipedUp = false;
          },
          { passive: true }
        );
        el.addEventListener(
          'touchend',
          (e) => {
            const t = e.changedTouches?.[0];
            if (!t || !isMyTurn) return;
            const dy = t.clientY - touchStartY;
            const dx = Math.abs(t.clientX - touchStartX);
            if (dy < -42 && dx < 36) {
              if (isBatak && !this.gameEngine.isCardPlayable(mySeat, card.id)) {
                soundFx.playButtonClick();
                this.triggerHapticFeedback([18, 28, 18]);
                const reason = this.gameEngine.getIllegalCardReason?.(mySeat, card.id);
                this.appendLog(`⚠️ Kural ihlali: ${reason || 'Bu kartı oynayamazsınız!'}`);
                swipedUp = true;
                return;
              }
              swipedUp = true;
              this.selectedCardId = null;
              this.triggerHapticFeedback(22);
              this.dispatchPlayCard(card.id);
            }
          },
          { passive: true }
        );

        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (swipedUp) {
            swipedUp = false;
            return;
          }
          if (this.selectedCardId === card.id) {
            if (isMyTurn) {
              if (isBatak && !this.gameEngine.isCardPlayable(mySeat, card.id)) {
                soundFx.playButtonClick();
                this.triggerHapticFeedback([18, 28, 18]);
                const reason = this.gameEngine.getIllegalCardReason?.(mySeat, card.id);
                this.appendLog(`⚠️ Kural ihlali: ${reason || 'Bu kartı oynayamazsınız!'}`);
                return;
              }
              this.selectedCardId = null;
              this.triggerHapticFeedback(20);
              this.dispatchPlayCard(card.id);
            } else {
              soundFx.playButtonClick();
              this.selectedCardId = null;
              this.renderMobileHandDock();
            }
          } else {
            soundFx.playButtonClick();
            this.triggerHapticFeedback(10);
            this.selectedCardId = card.id;
            this.renderMobileHandDock();
          }
        });

        stageEl.appendChild(el);
      });
      cardsTray.appendChild(stageEl);
      cardsTray.scrollLeft = layout.needsScroll ? prevCardScroll : 0;
    } else {
      cardsTray.style.display = 'none';
      istakaTray.style.display = 'flex';
      syncHandIstakaSlots(hand);

      const tiers = [
        new Array(ISTAKA_SLOTS_PER_TIER).fill(null),
        new Array(ISTAKA_SLOTS_PER_TIER).fill(null),
      ];
      hand.forEach((tile, idx) => {
        const tier = tile._istakaTier === 1 ? 1 : 0;
        const slot = Math.max(0, Math.min(ISTAKA_SLOTS_PER_TIER - 1, tile._istakaSlot ?? 0));
        if (!tiers[tier][slot]) {
          tiers[tier][slot] = { tile, idx };
        }
      });

      const recTileId = advice?.bestDiscard?.tile?.id || null;
      const colorClassFor = (tile) => {
        const key = (tile.colorKey || tile.colorName || '').toString().toUpperCase();
        if (key === 'RED' || key === 'KIRMIZI') return 'color-red';
        if (key === 'BLACK' || key === 'SİYAH' || key === 'SIYAH') return 'color-black';
        if (key === 'BLUE' || key === 'MAVİ' || key === 'MAVI') return 'color-blue';
        return 'color-gold';
      };

      const rowEls = [this.dom.mobileIstakaRow0, this.dom.mobileIstakaRow1];
      const highlights = this.getOkeyTileHighlights();
      const meldActionLabel = this.currentGameType === 'OKEY101' ? 'İŞLE' : 'BİTİR';

      rowEls.forEach((rowEl, tier) => {
        if (!rowEl) return;
        rowEl.innerHTML = '';

        for (let slot = 0; slot < ISTAKA_SLOTS_PER_TIER; slot++) {
          const entry = tiers[tier][slot];
          if (entry) {
            const { tile, idx } = entry;
            const tileBtn = document.createElement('button');
            tileBtn.type = 'button';
            const isSelected = this.selectedTileIndex === idx;
            const isRec = recTileId === tile.id;
            const isRealOkey = Boolean(tile.isRealOkey);
            const isMeldable = highlights.meldIds.has(tile.id);
            const isPenaltyWarn = highlights.penaltyIds.has(tile.id);
            const isInPer = !isMeldable && !isPenaltyWarn && highlights.perIds.has(tile.id);

            tileBtn.className = `m-tile ${colorClassFor(tile)}${tile.isFakeOkey ? ' joker' : ''}${isRealOkey ? ' okey-wild' : ''}${isInPer ? ' in-per' : ''}${isMeldable ? ' meldable' : ''}${isPenaltyWarn ? ' penalty-warn' : ''}${isSelected ? ' selected' : ''}${isRec ? ' recommended' : ''}`;
            tileBtn.setAttribute(
              'aria-label',
              `${tile.colorName || ''} ${tile.isFakeOkey ? 'Sahte Okey' : tile.number}${isMeldable ? ` (${meldActionLabel})` : ''}${isPenaltyWarn ? ' (Ceza Riski)' : ''}${isInPer ? ' (Hazır Per)' : ''}`
            );
            tileBtn.innerHTML = `
              ${isRec ? '<span class="m-tile-ai-badge">AT</span>' : isRealOkey ? '<span class="m-tile-okey-badge">★</span>' : ''}
              ${isPenaltyWarn ? '<span class="m-tile-penalty-badge">CEZA</span>' : isInPer ? '<span class="m-tile-per-dot" title="Hazır Per"></span>' : ''}
              ${isMeldable ? `<span class="m-tile-meld-badge">${meldActionLabel}</span>` : ''}
              <span class="m-tile-num">${tile.isFakeOkey ? '★' : tile.number}</span>
              <span class="m-tile-dimple" aria-hidden="true"></span>
            `;
            tileBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              this.handleUserTileSelected(tile);
            });
            rowEl.appendChild(tileBtn);
          } else {
            const emptyEl = document.createElement('button');
            emptyEl.type = 'button';
            emptyEl.className = `m-slot-empty${this.selectedTileIndex !== -1 ? ' drop-ready' : ''}`;
            emptyEl.setAttribute('aria-label', `Boş slot ${tier + 1}-${slot + 1}`);
            emptyEl.addEventListener('click', (e) => {
              e.stopPropagation();
              if (this.selectedTileIndex !== -1) {
                this.handleTileDropToSlot(null, tier, slot);
              }
            });
            rowEl.appendChild(emptyEl);
          }
        }
      });
      istakaTray.scrollLeft = prevIstakaScroll;
    }
    this.renderMobilePlayedStage();
  }

  init() {
    this.scene = new VRCardScene(this.dom.container);
    this.scene.onCardSelectedCallback = this.handleUserCardSelected.bind(this);
    this.scene.onPartnerCardSelectedCallback = this.handlePartnerCardSelected.bind(this);
    this.scene.onCardReorderCallback = this.handleUserCardReorder.bind(this);
    this.scene.onTileSelectedCallback = this.handleUserTileSelected.bind(this);
    this.scene.onTileDropToSlotCallback = this.handleTileDropToSlot.bind(this);
    this.scene.onTileDropToDiscardCallback = this.handleTileDropToDiscard.bind(this);
    this.scene.onTileDropToPerCallback = this.handleTileDropToPer.bind(this);
    this.scene.onPerClickCallback = this.handle101TablePerClick.bind(this);
    this.scene.onCenterStackClickCallback = this.handleCenterStackClick.bind(this);
    this.scene.onSortAiCallback = () => this.sortHandAI();
    this.scene.onSortRunsCallback = () => this.sortHandRuns();
    this.scene.onSortPairsCallback = () => this.sortHandPairs();
    this.scene.onSortPhotoDemoCallback = () => this.loadPhotoDemoIstaka();
    this.scene.onSortCardsCallback = () => this.sortBatakCards();
    this.scene.onDrawDiscardCallback = () => this.dispatchOkeyDrawDiscard();
    this.scene.onAiAdviceClickCallback = () => this.applyAIRecommendation();
    this.scene.onVRMicToggleCallback = () => this.toggleMicrophone();
    this.scene.onVRSpeakerToggleCallback = () => this.toggleSpeakerMute();

    spatialVoice.attachNetwork(networkManager, (remoteClientId) => {
      const p = (networkManager.roomPlayers || []).find((x) => x.clientId === remoteClientId);
      if (!p) return 1;
      return this.toVisualSeat(p.seatIndex ?? p.seat ?? 1, networkManager.maxPlayers || 4);
    });

    spatialVoice.onMicLevel((level) => {
      if (this.dom.micMeterFill) {
        this.dom.micMeterFill.style.width = `${Math.round(level * 100)}%`;
      }
    });

    try {
      this.renderAvatarPickers();
      this.renderThemeSelector();
      this.updateVIPState();
    } catch (err) {
      console.warn('Başlangıç arayüz kurulumu uyarısı:', err);
    }
    this.setupUIEventListeners();
    this.setupMultiplayerListeners();
    this.syncAudioUI();

    // Auto-connect WebSocket in background if server is running
    networkManager.connect().catch(() => {});

    // Real-time Firebase Auth & Firestore member profile sync (updates AI access instantly)
    userDb.subscribeAuth((user, err) => {
      const prevUid = this.currentUser?.uid || null;
      const prevAi = Boolean(this.currentUser?.aiAccess);
      const isSameUser = Boolean(user && prevUid && user.uid === prevUid);

      this.currentUser = user;
      if (!user) {
        this.stopAdminUsersListener();
        this._cachedAdminUsers = [];
      }
      this.aiEnabled = this.hasAIAccess();
      this.updateVIPState();
      this.refreshCurrentGameViews();
      this.updateAIAdvisor();

      if (isSameUser && !this.isAdminUser() && prevAi !== Boolean(user.aiAccess)) {
        this.appendLog(
          this.hasAIAccess()
            ? '🤖 Yönetici tarafından hesabınıza Yapay Zeka desteği yetkisi tanımlandı!'
            : '🔒 Hesabınızdaki Yapay Zeka desteği yetkisi yönetici tarafından kaldırıldı.'
        );
      }

      if (this.dom.authModal && !this.dom.authModal.classList.contains('hidden')) {
        if (err) {
          this.openAuthModal(err.message || 'Hesap doğrulaması başarısız oldu.', 'error');
        } else {
          this.openAuthModal();
        }
      }
    });

    this.showWelcomeScreen(true);
    const onViewportChange = () => {
      this.syncMobileHandMode();
      this.scene?.onWindowResize?.();
    };
    window.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', () => setTimeout(onViewportChange, 180));
    this.syncMobileHandMode();
  }

  // --- AUDIO / MICROPHONE / SPEAKER CONTROLS ---
  syncAudioUI() {
    const micActive = spatialVoice.isVoiceActive;
    const micMuted = spatialVoice.isMuted;
    const spMuted = spatialVoice.speakerMuted;
    const spPct = Math.round(spatialVoice.speakerVolume * 100);

    if (this.dom.btnVoice) {
      this.dom.btnVoice.classList.toggle('active', micActive && !micMuted);
    }
    if (this.dom.voiceIcon) {
      this.dom.voiceIcon.textContent = !micActive ? '🎙️' : micMuted ? '🔇' : '🎤';
    }
    if (this.dom.voiceLabel) {
      this.dom.voiceLabel.textContent = !micActive ? 'Mikrofon' : micMuted ? 'Mik Kapalı' : 'Mik Açık';
    }
    if (this.dom.btnLobbyMic) {
      this.dom.btnLobbyMic.classList.toggle('active', micActive && !micMuted);
    }
    if (this.dom.lobbyMicIcon) {
      this.dom.lobbyMicIcon.textContent = !micActive ? '🎙️' : micMuted ? '🔇' : '🎤';
    }
    if (this.dom.lobbyMicLabel) {
      this.dom.lobbyMicLabel.textContent = !micActive ? 'Mikrofonu Aç' : micMuted ? 'Mikrofon Kapalı' : 'Mikrofon Açık';
    }

    if (this.dom.soundIcon) {
      this.dom.soundIcon.textContent = spMuted || spPct === 0 ? '🔇' : '🔊';
    }
    if (this.dom.soundPct) {
      this.dom.soundPct.textContent = spMuted ? 'Sessiz' : `${spPct}%`;
    }
    if (this.dom.welcomeBtnSound) {
      this.dom.welcomeBtnSound.classList.toggle('muted', spMuted || spPct === 0);
    }
    if (this.dom.btnToggleSpeakerMute) {
      this.dom.btnToggleSpeakerMute.textContent = spMuted ? 'Sessiz' : 'Açık';
      this.dom.btnToggleSpeakerMute.classList.toggle('pass', spMuted);
    }
    if (this.dom.sliderSpeakerVolume) {
      this.dom.sliderSpeakerVolume.value = String(spPct);
    }
    if (this.dom.btnTestMic) {
      this.dom.btnTestMic.textContent = spatialVoice.isMicTesting ? 'Testi Durdur' : 'Test Et';
      this.dom.btnTestMic.classList.toggle('pass', spatialVoice.isMicTesting);
    }
    if (this.scene) {
      this.scene.updateVRDockAudioLabels(micActive, micMuted, spMuted);
    }
  }

  async toggleMicrophone() {
    soundFx.unlockAudio();
    if (!spatialVoice.isVoiceActive) {
      const ok = await spatialVoice.initVoiceChat();
      if (ok) {
        this.appendLog('🎙️ Mikrofon açıldı! Masadaki oyuncular sesinizi 3D olarak duyabilir.');
      } else {
        const msg = spatialVoice.lastError || 'Mikrofon erişimi sağlanamadı.';
        this.appendLog(`⚠️ ${msg}`);
        if (
          typeof window !== 'undefined' &&
          !window.isSecureContext &&
          location.hostname !== 'localhost' &&
          location.hostname !== '127.0.0.1'
        ) {
          const httpsUrl = `https://${location.hostname}:3443${location.pathname}`;
          if (confirm(`${msg}\n\nMobil cihazda mikrofonun çalışması için güvenli HTTPS adresine (${httpsUrl}) geçmek ister misiniz?`)) {
            location.href = httpsUrl;
          }
        } else if (!this.scene?.isVRActive) {
          alert(msg);
        }
      }
    } else {
      const muted = spatialVoice.toggleMute();
      this.appendLog(muted ? '🔇 Mikrofon sessize alındı.' : '🎤 Mikrofon tekrar açıldı.');
    }
    this.syncAudioUI();
  }

  toggleSpeakerMute() {
    const muted = spatialVoice.toggleSpeakerMute();
    this.appendLog(muted ? '🔇 Hoparlör sessize alındı.' : '🔊 Hoparlör açıldı.');
    this.syncAudioUI();
  }

  renderThemeSelector() {
    if (!this.dom.themeGridContainer) return;
    this.dom.themeGridContainer.innerHTML = '';
    const currentThemeId = this.scene ? this.scene.currentThemeId : 'balat';

    KIRAATHANE_THEMES.forEach((theme) => {
      const card = document.createElement('div');
      const isActive = theme.id === currentThemeId;
      card.className = `theme-card ${isActive ? 'active' : ''}`;
      card.innerHTML = `
        <div class="theme-card-img-wrapper">
          <img src="${theme.image}" class="theme-card-img" alt="${theme.name}" />
          <span class="theme-card-badge">${theme.badge}</span>
        </div>
        <div class="theme-card-content">
          <div class="theme-card-title">${theme.name}</div>
          <div class="theme-card-location">📍 ${theme.location}</div>
          <div class="theme-card-desc">${theme.desc}</div>
        </div>
      `;

      card.onclick = () => {
        soundFx.playButtonClick();
        if (this.scene) this.scene.setKiraathaneEnvironment(theme.id);
        this.renderThemeSelector();
        this.dom.themeModal.classList.add('hidden');
        this.appendLog(`🌆 Mekan Değiştirildi: ${theme.name}`);
      };

      this.dom.themeGridContainer.appendChild(card);
    });
  }

  getAvatarObj(avatarId) {
    return AVAILABLE_AVATARS.find((a) => a.id === avatarId) || AVAILABLE_AVATARS[0];
  }

  renderAvatarPickers() {
    const createPicker = (container, mode = 'create') => {
      if (!container) return;
      container.innerHTML = '';
      const activeId = mode === 'join' ? this.selectedJoinAvatar : this.selectedCreateAvatar;
      AVAILABLE_AVATARS.forEach((av) => {
        const card = document.createElement('div');
        const isSelected = av.id === activeId;
        card.className = `avatar-card ${isSelected ? 'selected' : ''}`;
        const imgHtml = av.image
          ? `<img src="${av.image}" class="avatar-photo-thumb" alt="${escapeHtml(av.name)}" loading="lazy" />`
          : `<div class="avatar-icon">${av.icon}</div>`;
        card.innerHTML = `
          <div class="avatar-visual-wrapper">${imgHtml}</div>
          <div class="avatar-info">
            <span class="avatar-name">${escapeHtml(av.name)}</span>
            <span class="avatar-role">${escapeHtml(av.role)}</span>
          </div>
        `;
        card.onclick = () => {
          soundFx.playButtonClick();
          this.selectedCreateAvatar = av.id;
          this.selectedJoinAvatar = av.id;
          if (typeof localStorage !== 'undefined') localStorage.setItem('vr52_avatar', av.id);
          this.renderAvatarPickers();
        };
        container.appendChild(card);
      });
    };

    createPicker(this.dom.avatarPickerCreate, 'create');
    createPicker(this.dom.avatarPickerJoin, 'join');
    createPicker(this.dom.avatarPickerSolo, 'solo');
  }

  setupUIEventListeners() {
    // Theme Modal
    this.dom.btnThemeModal?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.renderThemeSelector();
      this.dom.themeModal.classList.remove('hidden');
    });
    this.dom.btnCloseThemeModal?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.themeModal.classList.add('hidden');
    });

    // User Profile / VIP Auth Modal
    this.dom.btnProfile?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.openAuthModal();
    });
    this.dom.btnCloseAuthModal?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.stopAdminUsersListener();
      this.dom.authModal?.classList.add('hidden');
    });

    this.dom.btnGoogleSignin?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      const btn = this.dom.btnGoogleSignin;
      const origHtml = btn.innerHTML;
      try {
        btn.disabled = true;
        btn.textContent = 'Google ile doğrulanıyor...';
        if (this.dom.authMsg) this.dom.authMsg.style.display = 'none';
        const user = await userDb.signInWithGoogle(this.selectedCreateAvatar || 'dayi');
        if (!user) return; // e.g., redirected from 127.0.0.1 to localhost
        this.currentUser = user;
        this.aiEnabled = this.hasAIAccess();
        this.updateVIPState();
        this.refreshCurrentGameViews();
        this.updateAIAdvisor();
        const notice = this.isAdminUser()
          ? '👑 Yönetici girişi başarılı! Tüm kayıtlı üyeler ve AI yetki yönetimi aşağıda canlı olarak listeleniyor.'
          : this.hasAIAccess()
            ? '🤖 Yapay Zeka destekli üye girişi başarılı!'
            : `Hoş geldiniz ${user.name}! Giriş başarılı.`;
        if (this.isAdminUser()) {
          this.openAuthModal(notice, 'success');
        } else {
          this.showAuthMsg(notice, 'success');
          setTimeout(() => {
            this.dom.authModal?.classList.add('hidden');
          }, 700);
        }
      } catch (err) {
        this.showAuthMsg(err?.message || 'Google ile giriş başarısız oldu.', 'error');
        if (err?.showOpenInBrowser || window.self !== window.top) {
          this.showOpenInBrowserFallback();
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    });

    this.dom.btnAuthLogout?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      this.stopAdminUsersListener();
      this._cachedAdminUsers = [];
      try {
        await userDb.signOutUser();
      } catch (err) {
        console.warn('Sign out error:', err);
      }
      this.currentUser = null;
      this.aiEnabled = false;
      this.currentAdvice = null;
      this.updateVIPState();
      this.refreshCurrentGameViews();
      this.openAuthModal();
    });

    this.dom.btnRefreshAdminUsers?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.renderAdminUsersList(true);
    });

    this.dom.inputAdminUserSearch?.addEventListener('input', () => {
      this.renderAdminUsersFromCache();
    });

    this.dom.btnToggleAI?.addEventListener('click', () => {
      if (!this.isVIPUser()) return;
      soundFx.playButtonClick();
      this.aiEnabled = !this.aiEnabled;
      this.dom.btnToggleAI.classList.toggle('active', this.aiEnabled);
      this.dom.aiToggleLabel.textContent = this.aiEnabled ? 'AI Asistan' : 'AI Kapalı';
      this.syncAiCoachVisibility();
      this.updateAIAdvisor();
    });

    this.dom.btnCollapseAI?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.mobileAiCollapsed = true;
      this.syncAiCoachVisibility();
    });

    this.dom.aiCoachMiniPill?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.mobileAiCollapsed = false;
      this.syncAiCoachVisibility();
    });

    this.dom.btnCloseLog?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.gameLogBox?.classList.remove('mobile-open');
    });

    this.dom.btnEnterMR?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      if (!this.scene?.enterXRSession) return;
      const res = await this.scene.enterXRSession('immersive-ar');
      if (!res?.ok) {
        alert(res?.message || 'Mixed Reality (Passthrough) bu tarayıcıda desteklenmiyor. Meta Quest 3 tarayıcısından HTTPS ile bağlanın.');
      }
    });

    this.dom.btnEnterVR?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      if (!this.scene?.enterXRSession) return;
      const res = await this.scene.enterXRSession('immersive-vr');
      if (!res?.ok) {
        alert(res?.message || 'WebXR VR modu bu tarayıcıda desteklenmiyor. Meta Quest 3 veya PC VR başlık tarayıcısından HTTPS ile bağlanın.');
      }
    });

    this.dom.btnApplyAI?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.applyAIRecommendation();
    });

    this.dom.btnAISort?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.sortHandAI();
    });
    this.dom.btnOpen101?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dispatchOkey101Open('SERI');
    });
    this.dom.btnOpenPairs?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dispatchOkey101Open('CIFT');
    });
    this.dom.btnLayPers?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dispatchOkey101LayPers();
    });
    this.dom.btnStealOkey?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dispatchOkey101StealOkey();
    });
    this.dom.btnGosterge?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dispatchOkeyDeclareGosterge();
    });
    this.dom.btnMeldTiles?.addEventListener('click', () => {
      soundFx.playButtonClick();
      if (this.currentGameType === 'OKEY101') {
        this.dispatchOkey101Meld(null);
      } else if (this.currentGameType === 'OKEY') {
        const hl = this.getOkeyTileHighlights();
        const winId = Array.from(hl.winIds)[0];
        if (winId) this.dispatchOkeyDiscard(winId);
      }
    });
    this.dom.btnSortRuns?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.sortHandRuns();
    });
    this.dom.btnSortPairs?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.sortHandPairs();
    });
    this.dom.btnSortColor?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.sortHandByColor();
    });
    this.dom.btnSortNumber?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.sortHandByNumber();
    });
    this.dom.btnPhotoDemo?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.loadPhotoDemoIstaka();
    });
    this.dom.btnSortCards?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.sortBatakCards();
    });
    this.dom.btnTogglePartnerHand?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.togglePartnerHand();
    });
    this.dom.btnTogglePartnerAuto?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.togglePartnerAutoControl();
    });
    this.dom.btnPartnerDrawerAuto?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.togglePartnerAutoControl();
    });
    this.dom.btnClosePartnerDrawer?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.partnerHandVisible = false;
      this.renderPartnerHandDrawer();
    });

    // Game Over Actions
    this.dom.btnGameOverRestart?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.hideGameOverModal();
      if (this.isMultiplayerGuest()) {
        this.appendLog('ℹ️ Yeni oyunu masa sahibi başlatabilir.');
        return;
      }
      if (this.isMultiplayerHost()) {
        networkManager.startGame(this.currentGameType, networkManager.maxPlayers);
      }
      this.startActiveGameMode();
    });
    this.dom.btnGameOverExitVR?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.hideGameOverModal();
      this.scene.exitVR();
    });
    this.dom.btnGameOverMenu?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.hideGameOverModal();
      this.showWelcomeScreen(true);
    });

    // Welcome Screen (Tasarım A — Boğaz Terası) Actions
    const selectWelcomeGame = (type) => {
      soundFx.playButtonClick();
      this.selectWelcomeGame(type);
    };
    const attachWelcomeCard = (el, type) => {
      if (!el) return;
      el.addEventListener('click', () => selectWelcomeGame(type));
      el.addEventListener('dblclick', () => {
        this.selectWelcomeGame(type);
        networkManager.disconnect();
        this.hideWelcomeScreen();
        this.startActiveGameMode();
      });
    };
    attachWelcomeCard(this.dom.wcardOkey101, 'OKEY101');
    attachWelcomeCard(this.dom.wcardOkey, 'OKEY');
    attachWelcomeCard(this.dom.wcardBatak, 'BATAK');
    attachWelcomeCard(this.dom.wcardEsliBatak, 'ESLI_BATAK');
    attachWelcomeCard(this.dom.wcardPisti, 'PISTI');

    this.dom.welcomeBtnSolo?.addEventListener('click', () => {
      soundFx.unlockAudio();
      soundFx.playButtonClick();
      networkManager.disconnect();
      this.hideWelcomeScreen();
      this.startActiveGameMode();
    });

    this.dom.welcomeBtnMulti?.addEventListener('click', () => {
      soundFx.unlockAudio();
      soundFx.playButtonClick();
      this.selectedCreateGame = this.currentGameType || 'OKEY101';
      document.querySelectorAll('.mp-choice-btn[data-game]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.game === this.selectedCreateGame);
      });
      this.dom.btnMultiplayer?.click();
    });

    this.dom.welcomeBtnProfile?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.openAuthModal();
    });

    this.dom.welcomeBtnSound?.addEventListener('click', () => {
      soundFx.unlockAudio();
      soundFx.playButtonClick();
      this.toggleSpeakerMute();
    });

    const toggleWelcomeXrPopover = (e) => {
      e.stopPropagation();
      soundFx.playButtonClick();
      this.dom.welcomeXrPopover?.classList.toggle('hidden');
    };
    this.dom.welcomeBtnXr?.addEventListener('click', toggleWelcomeXrPopover);
    this.dom.welcomeBtnXrPill?.addEventListener('click', toggleWelcomeXrPopover);

    document.addEventListener('click', (e) => {
      if (this.dom.welcomeXrPopover && !this.dom.welcomeXrPopover.classList.contains('hidden')) {
        if (!e.target.closest('#welcome-xr-popover')) {
          this.dom.welcomeXrPopover.classList.add('hidden');
        }
      }
    });

    const launchWelcomeXR = async (mode) => {
      soundFx.unlockAudio();
      soundFx.playButtonClick();
      this.dom.welcomeXrPopover?.classList.add('hidden');
      if (!this.gameEngine) {
        networkManager.disconnect();
        this.hideWelcomeScreen();
        this.startActiveGameMode();
      } else {
        this.hideWelcomeScreen();
      }
      if (!this.scene?.enterXRSession) return;
      const res = await this.scene.enterXRSession(mode);
      if (!res?.ok) {
        alert(
          res?.message ||
            (mode === 'immersive-ar'
              ? 'Mixed Reality (Passthrough) bu tarayıcıda desteklenmiyor. Meta Quest 3 tarayıcısından HTTPS ile bağlanın.'
              : 'WebXR VR modu bu tarayıcıda desteklenmiyor.')
        );
      }
    };
    this.dom.welcomeLaunchMr?.addEventListener('click', () => launchWelcomeXR('immersive-ar'));
    this.dom.welcomeLaunchVr?.addEventListener('click', () => launchWelcomeXR('immersive-vr'));

    this.dom.btnHomeLogo?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.leaveCurrentGame(false);
    });

    // Single Player Menu
    this.dom.btnMenu.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.showWelcomeScreen(true);
    });
    this.dom.btnCloseMenu.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.menuModal.classList.add('hidden');
    });

    const selectOption = (type, el) => {
      soundFx.playButtonClick();
      this.currentGameType = type;
      [this.dom.optBatak, this.dom.optEsliBatak, this.dom.optOkey101, this.dom.optOkey, this.dom.optPisti].forEach((b) =>
        b?.classList.remove('selected')
      );
      el?.classList.add('selected');
    };

    this.dom.optBatak.addEventListener('click', () => selectOption('BATAK', this.dom.optBatak));
    this.dom.optEsliBatak?.addEventListener('click', () => selectOption('ESLI_BATAK', this.dom.optEsliBatak));
    this.dom.optOkey101.addEventListener('click', () => selectOption('OKEY101', this.dom.optOkey101));
    this.dom.optOkey.addEventListener('click', () => selectOption('OKEY', this.dom.optOkey));
    this.dom.optPisti.addEventListener('click', () => selectOption('PISTI', this.dom.optPisti));

    this.dom.btnStartGame.addEventListener('click', () => {
      soundFx.playButtonClick();
      networkManager.disconnect();
      this.dom.menuModal.classList.add('hidden');
      this.startActiveGameMode();
    });

    // Multiplayer Modal (Direct Guest & Registered Play!)
    this.dom.btnMultiplayer?.addEventListener('click', () => {
      soundFx.playButtonClick();
      const savedGuest = localStorage.getItem('vr52_guest_name');
      const fallbackName = this.currentUser?.name || savedGuest || `Oyuncu_${Math.floor(100 + Math.random() * 899)}`;
      if (this.dom.inputCreateName && (!this.dom.inputCreateName.value || this.dom.inputCreateName.value === 'Masa Sahibi')) {
        this.dom.inputCreateName.value = fallbackName;
      }
      if (this.dom.inputJoinName && (!this.dom.inputJoinName.value || this.dom.inputJoinName.value === 'Misafir Oyuncu')) {
        this.dom.inputJoinName.value = fallbackName;
      }
      if (this.dom.inputServerUrl && networkManager.customServerUrl) {
        this.dom.inputServerUrl.value = networkManager.customServerUrl;
      }
      this.dom.multiplayerModal.classList.remove('hidden');
      this.updateServerStatusBadge();
      networkManager.listRooms().then(() => this.renderPublicRoomsList()).catch(() => this.renderPublicRoomsList());
    });

    const closeMpModal = () => {
      soundFx.playButtonClick();
      this.dom.multiplayerModal.classList.add('hidden');
    };
    this.dom.btnCloseMpModal?.addEventListener('click', closeMpModal);
    this.dom.btnCloseMpModal2?.addEventListener('click', closeMpModal);

    this.dom.btnReconnectServer?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      const custom = this.dom.inputServerUrl?.value || '';
      try {
        await networkManager.setServerUrl(custom);
        await networkManager.listRooms();
        this.renderPublicRoomsList();
      } catch (err) {
        this.updateServerStatusBadge(err.message);
      }
    });

    this.dom.btnRefreshRooms?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      try {
        await networkManager.listRooms();
        this.renderPublicRoomsList();
      } catch {}
    });

    if (this.dom.tabCreateRoom && this.dom.tabJoinRoom) {
      this.dom.tabCreateRoom.addEventListener('click', () => {
        soundFx.playButtonClick();
        this.dom.tabCreateRoom.classList.add('active');
        this.dom.tabJoinRoom.classList.remove('active');
        this.dom.viewCreateRoom.classList.remove('hidden');
        this.dom.viewJoinRoom.classList.add('hidden');
      });

      this.dom.tabJoinRoom.addEventListener('click', () => {
        soundFx.playButtonClick();
        this.dom.tabJoinRoom.classList.add('active');
        this.dom.tabCreateRoom.classList.remove('active');
        this.dom.viewJoinRoom.classList.remove('hidden');
        this.dom.viewCreateRoom.classList.add('hidden');
        networkManager.listRooms().then(() => this.renderPublicRoomsList()).catch(() => {});
      });
    }

    // Voice / Mic & Audio Popover Controls (Works without forced login!)
    this.dom.btnVoice?.addEventListener('click', () => this.toggleMicrophone());

    this.dom.btnSound?.addEventListener('click', (e) => {
      e.stopPropagation();
      soundFx.unlockAudio();
      this.dom.audioPopover?.classList.toggle('hidden');
    });

    document.addEventListener('click', (e) => {
      if (this.dom.audioPopover && !this.dom.audioPopover.classList.contains('hidden')) {
        if (!e.target.closest('.audio-popover-wrap')) {
          this.dom.audioPopover.classList.add('hidden');
        }
      }
    });

    this.dom.btnToggleSpeakerMute?.addEventListener('click', () => this.toggleSpeakerMute());

    this.dom.sliderSpeakerVolume?.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      spatialVoice.setSpeakerVolume(val);
      this.syncAudioUI();
    });

    this.dom.btnTestMic?.addEventListener('click', async () => {
      soundFx.unlockAudio();
      const testing = await spatialVoice.toggleMicTest();
      if (!testing && spatialVoice.lastError) {
        alert(spatialVoice.lastError);
      } else {
        this.appendLog(testing ? '🔊 Mikrofon testi açık (kendi sesinizi hoparlörden duyuyorsunuz).' : '⏹️ Mikrofon testi durduruldu.');
      }
      this.syncAudioUI();
    });

    // PWA Install Handler
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }

    let deferredPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (this.dom.btnInstallPwa) this.dom.btnInstallPwa.style.display = 'inline-flex';
    });

    this.dom.btnInstallPwa?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') this.dom.btnInstallPwa.style.display = 'none';
        deferredPrompt = null;
      }
    });

    // Multiplayer Game & Player Count Selectors
    document.querySelectorAll('.mp-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundFx.playButtonClick();
        document.querySelectorAll('.mp-choice-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedCreateGame = btn.dataset.game;
        if (this.selectedCreateGame !== 'PISTI') {
          this.selectedCreateCount = 4;
          document.querySelectorAll('.mp-count-btn').forEach((b) => {
            b.classList.toggle('selected', parseInt(b.dataset.count, 10) === 4);
          });
        }
      });
    });

    document.querySelectorAll('.mp-count-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundFx.playButtonClick();
        const cnt = parseInt(btn.dataset.count, 10);
        if (this.selectedCreateGame !== 'PISTI' && cnt !== 4) {
          this.appendLog('ℹ️ Batak, Eşli Batak ve Okey oyunları 4 kişilik oynanır.');
          return;
        }
        document.querySelectorAll('.mp-count-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedCreateCount = cnt;
      });
    });

    this.dom.btnSubmitCreateRoom?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      const playerName = (this.dom.inputCreateName.value || '').trim() || 'Masa Sahibi';
      localStorage.setItem('vr52_guest_name', playerName);
      const password = this.dom.inputCreatePassword.value || '';
      try {
        this.dom.btnSubmitCreateRoom.textContent = 'Oda Kuruluyor...';
        await networkManager.createRoom({
          gameType: this.selectedCreateGame,
          maxPlayers: this.selectedCreateCount,
          password,
          playerName,
          avatarId: this.selectedCreateAvatar,
          isVip: this.isVIPUser(),
        });
        this.dom.multiplayerModal.classList.add('hidden');
        this.showLobbyModal();
        spatialVoice.syncPeersWithRoom(networkManager.roomPlayers);
        if (typeof window !== 'undefined' && window.isSecureContext && !spatialVoice.isVoiceActive) {
          spatialVoice.initVoiceChat().then(() => this.syncAudioUI()).catch(() => {});
        }
      } catch (err) {
        alert(`Oda oluşturulamadı: ${err.message}`);
      } finally {
        this.dom.btnSubmitCreateRoom.textContent = '🚀 Odayı Oluştur';
      }
    });

    this.dom.btnSubmitJoinRoom?.addEventListener('click', async () => {
      soundFx.playButtonClick();
      const roomCode = this.dom.inputJoinCode.value.trim();
      const password = this.dom.inputJoinPassword.value.trim();
      const playerName = (this.dom.inputJoinName.value || '').trim() || 'Misafir';
      localStorage.setItem('vr52_guest_name', playerName);

      if (!roomCode) {
        alert('Lütfen 4 haneli oda kodunu girin!');
        return;
      }

      try {
        this.dom.btnSubmitJoinRoom.textContent = 'Bağlanılıyor...';
        await networkManager.joinRoom({
          roomCode,
          password,
          playerName,
          avatarId: this.selectedJoinAvatar,
          isVip: this.isVIPUser(),
        });
        this.dom.multiplayerModal.classList.add('hidden');
        this.showLobbyModal();
        spatialVoice.syncPeersWithRoom(networkManager.roomPlayers);
        if (typeof window !== 'undefined' && window.isSecureContext && !spatialVoice.isVoiceActive) {
          spatialVoice.initVoiceChat().then(() => this.syncAudioUI()).catch(() => {});
        }
      } catch (err) {
        alert(`Odaya bağlanılamadı: ${err.message}`);
      } finally {
        this.dom.btnSubmitJoinRoom.textContent = '🔗 Odaya Bağlan';
      }
    });

    this.dom.btnCopyCode?.addEventListener('click', () => {
      soundFx.playButtonClick();
      if (networkManager.roomCode) {
        navigator.clipboard?.writeText(networkManager.roomCode).catch(() => {});
        this.dom.btnCopyCode.textContent = 'Kopyalandı!';
        setTimeout(() => {
          this.dom.btnCopyCode.textContent = 'Kopyala';
        }, 1500);
      }
    });

    // Lobby Start Game (Host only)
    this.dom.btnLobbyStartGame?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.lobbyModal.classList.add('hidden');
      this.currentGameType = networkManager.gameType;
      networkManager.startGame(networkManager.gameType, networkManager.maxPlayers);
      this.startActiveGameMode();
    });

    // Lobby Mic & Leave
    this.dom.btnLobbyMic?.addEventListener('click', () => this.toggleMicrophone());
    this.dom.btnLobbyLeave?.addEventListener('click', () => {
      soundFx.playButtonClick();
      networkManager.leaveRoom();
      spatialVoice.closeAllPeers();
      this.dom.lobbyModal.classList.add('hidden');
      this.appendLog('Odadan ayrıldınız.');
    });

    // Ambiance toggle
    this.dom.btnAmbiance.addEventListener('click', () => {
      const nextState = !soundFx.ambianceEnabled;
      soundFx.setAmbiance(nextState);
      this.dom.ambianceIcon.textContent = nextState ? '☕' : '🔇';
      soundFx.playButtonClick();
    });

    // Summon walking Çaycı Hüseyin ("Çaylarrrrrrr!")
    this.dom.btnOrderTea?.addEventListener('click', () => {
      soundFx.unlockAudio();
      soundFx.playButtonClick();
      this.scene?.summonCayciForTea();
    });

    // Mobile hamburger drawer & log visibility toggle
    this.dom.btnMobileMenu?.addEventListener('click', (e) => {
      e.stopPropagation();
      soundFx.playButtonClick();
      this.dom.audioPopover?.classList.add('hidden');
      this.dom.secondaryControls?.classList.toggle('open');
    });

    this.dom.btnToggleLog?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.gameLogBox?.classList.toggle('mobile-open');
    });

    document.addEventListener('click', (e) => {
      if (this.dom.secondaryControls?.classList.contains('open')) {
        if (!e.target.closest('.top-controls')) {
          this.dom.secondaryControls.classList.remove('open');
        }
      }
    });

    this.dom.secondaryControls?.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.dom.secondaryControls?.classList.remove('open');
      });
    });

    // Scoreboard & Host Room Players Management Modals
    this.dom.btnManagePlayers?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.renderRoomPlayersModal();
      this.dom.roomPlayersModal?.classList.remove('hidden');
    });

    this.dom.btnCloseRoomPlayers?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.roomPlayersModal?.classList.add('hidden');
    });

    this.dom.btnScoreboard?.addEventListener('click', () => {
      soundFx.playButtonClick();
      if (!this.dom.scoreboardPanel) return;
      const willShow = this.dom.scoreboardPanel.classList.contains('hidden');
      this.dom.scoreboardPanel.classList.toggle('hidden', !willShow);
      if (willShow) this.renderScoreboard();
    });

    this.dom.btnCloseScoreboard?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.dom.scoreboardPanel?.classList.add('hidden');
    });

    this.dom.btnLeaveGame?.addEventListener('click', () => {
      soundFx.playButtonClick();
      this.leaveCurrentGame();
    });

    // New Hand button
    this.dom.btnNewHand.addEventListener('click', () => {
      soundFx.playButtonClick();
      if (this.isMultiplayerGuest()) {
        this.appendLog('ℹ️ Yeni eli sadece masa sahibi başlatabilir.');
        return;
      }
      if (this.gameEngine) {
        this.hideActionPanel();
        this.gameEngine.startNewRound();
      }
    });
  }

  updateServerStatusBadge(errorHint = null) {
    if (!this.dom.mpServerStatus) return;
    if (networkManager.serverStatus === 'connected' && networkManager.transportMode === 'p2p') {
      this.dom.mpServerStatus.textContent = '🟢 Bulut P2P Bağlı (Mobil & Quest 3 Sunucusuz Oda Hazır)';
      this.dom.mpServerStatus.style.color = '#4ade80';
    } else if (networkManager.serverStatus === 'connected') {
      this.dom.mpServerStatus.textContent = `🟢 Sunucu Bağlı (${networkManager.clientId})`;
      this.dom.mpServerStatus.style.color = '#4ade80';
    } else if (networkManager.serverStatus === 'connecting') {
      this.dom.mpServerStatus.textContent = '🟡 Bağlanılıyor...';
      this.dom.mpServerStatus.style.color = '#facc15';
    } else {
      this.dom.mpServerStatus.textContent = errorHint
        ? `🔴 Bağlantı Yok (${errorHint})`
        : '🔴 Özel Sunucuya Ulaşılamadı (Boş bırakıp Bağlan derseniz Bulut P2P açılır)';
      this.dom.mpServerStatus.style.color = '#f87171';
    }
  }

  renderPublicRoomsList() {
    if (!this.dom.mpPublicRoomsList) return;
    const rooms = networkManager.publicRooms || [];
    if (rooms.length === 0) {
      if (networkManager.transportMode === 'p2p') {
        this.dom.mpPublicRoomsList.innerHTML =
          '<div style="color:#93c5fd; font-size:0.82rem; padding:8px; line-height:1.45;">🌐 <strong>Bulut P2P Modu Aktif:</strong> Ek sunucu gerekmeden <strong>Oda Kur</strong> sekmesinden 4 haneli kod oluşturup arkadaşınıza verebilir veya size verilen kodu aşağıya yazarak Mobil / Quest 3\'ten katılabilirsiniz.</div>';
      } else {
        this.dom.mpPublicRoomsList.innerHTML =
          '<div style="color:#94a3b8; font-size:0.82rem; padding:8px;">Şu anda açık masa yok. Oda Kur sekmesinden yeni masa açabilirsiniz.</div>';
      }
      return;
    }

    const gameNames = { BATAK: '♠️ Batak', ESLI_BATAK: '🤝 Eşli Batak', OKEY101: '💯 101', OKEY: '🀄 Okey', PISTI: '🃏 Pişti' };
    this.dom.mpPublicRoomsList.innerHTML = '';
    rooms.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'mp-room-item';
      row.innerHTML = `
        <span><strong>${r.code}</strong> • ${gameNames[r.gameType] || r.gameType} • ${r.hostName}</span>
        <span style="color:${r.started ? '#f87171' : '#4ade80'}; font-weight:700;">
          ${r.hasPassword ? '🔒 ' : ''}${r.playerCount}/${r.maxPlayers} ${r.started ? '(Başladı)' : 'Katıl'}
        </span>
      `;
      row.onclick = () => {
        soundFx.playButtonClick();
        if (this.dom.inputJoinCode) this.dom.inputJoinCode.value = r.code;
      };
      this.dom.mpPublicRoomsList.appendChild(row);
    });
  }

  setupMultiplayerListeners() {
    networkManager.onEvent((event, data) => {
      if (event === 'connection_status') {
        this.updateServerStatusBadge(data.error);
      } else if (event === 'rooms_list') {
        this.renderPublicRoomsList();
      } else if (event === 'room_updated') {
        this.renderLobbySlots();
        this.renderRoomPlayersModal();
        this.syncHostControlsVisibility();
        spatialVoice.syncPeersWithRoom(data.players);
      } else if (event === 'host_changed') {
        if (data.isMeHost) {
          this.appendLog('👑 Önceki masa sahibi ayrıldığı için masa yönetimi size geçti!');
          if (this.gameEngine) {
            this.syncHostStateToGuests({ type: 'host_sync' });
          }
        }
        this.syncHostControlsVisibility();
        this.renderLobbySlots();
        this.renderRoomPlayersModal();
      } else if (event === 'player_kicked') {
        this.appendLog(`🚫 ${data.playerName || 'Bir oyuncu'} masa sahibi tarafından oyundan çıkarıldı.`);
        if (this.isMultiplayerHost() && this.gameEngine && typeof data.seatIndex === 'number') {
          const p = this.gameEngine.players[data.seatIndex];
          if (p) {
            p.isBot = true;
            p.clientId = null;
            if (!String(p.name || '').includes('(Bot)')) p.name = `${p.name} (Bot)`;
            if (this.gameEngine.gameState === 'BIDDING' && this.gameEngine.bidTurn === p.id) {
              this.gameEngine.checkBidTurn?.();
            } else {
              this.gameEngine.checkTurnAction?.();
            }
            this.syncHostStateToGuests({ type: 'player_bot_takeover', seatIndex: p.id });
            this.refreshCurrentGameViews();
          }
        }
        this.renderLobbySlots();
        this.renderRoomPlayersModal();
        spatialVoice.syncPeersWithRoom(networkManager.roomPlayers || []);
      } else if (event === 'kicked_from_room') {
        spatialVoice.closeAllPeers();
        this.dom.lobbyModal?.classList.add('hidden');
        this.dom.roomPlayersModal?.classList.add('hidden');
        this.resetActiveEngine();
        this.syncHostControlsVisibility();
        this.showWelcomeScreen(true);
        const reason = data?.reason || 'Masa sahibi tarafından oyundan çıkarıldınız.';
        this.appendLog(`🚫 ${reason}`);
        setTimeout(() => alert(`🚫 ${reason}`), 80);
      } else if (event === 'player_disconnected') {
        this.appendLog(`⚠️ ${data.playerName || 'Bir oyuncu'} masadan ayrıldı. Koltuğu bot devraldı.`);
        if (this.isMultiplayerHost() && this.gameEngine && typeof data.seatIndex === 'number') {
          const p = this.gameEngine.players[data.seatIndex];
          if (p) {
            p.isBot = true;
            p.clientId = null;
            if (!String(p.name || '').includes('(Bot)')) p.name = `${p.name} (Bot)`;
            if (this.gameEngine.gameState === 'BIDDING' && this.gameEngine.bidTurn === p.id) {
              this.gameEngine.checkBidTurn?.();
            } else {
              this.gameEngine.checkTurnAction?.();
            }
            this.syncHostStateToGuests({ type: 'player_bot_takeover', seatIndex: p.id });
            this.refreshCurrentGameViews();
          }
        }
        this.renderLobbySlots();
        this.renderRoomPlayersModal();
      } else if (event === 'host_disconnected') {
        this.appendLog(`⚠️ ${data.message || 'Sunucu bağlantısı kesildi.'}`);
        this.syncHostControlsVisibility();
      } else if (event === 'game_started_by_host') {
        this.dom.lobbyModal.classList.add('hidden');
        this.currentGameType = data.gameType || networkManager.gameType;
        this.syncHostControlsVisibility();
        if (!networkManager.isHost) {
          this.prepareGuestGameView(this.currentGameType);
        }
      } else if (event === 'network_action') {
        this.handleHostIncomingPlayerAction(data);
      } else if (event === 'game_state') {
        if (!networkManager.isHost) {
          this.applyRemoteGameSnapshot(data.snapshot, data.event);
        }
      }
    });
  }

  // --- HOST RECEIVES ACTION FROM REMOTE GUEST ---
  handleHostIncomingPlayerAction(pkt) {
    if (!this.isMultiplayerHost() || !this.gameEngine) return;
    const seat = pkt.fromSeat;
    const action = pkt.actionType;
    const payload = pkt.payload || {};

    switch (action) {
      case 'BATAK_BID':
        this.gameEngine.submitBid?.(seat, Number(payload.bid) || 0);
        break;
      case 'BATAK_TRUMP':
        this.gameEngine.setTrump?.(seat, payload.suit);
        break;
      case 'BATAK_PARTNER_CONTROL':
        if (this.gameEngine.isPairedMode?.() && this.gameEngine.highestBidderIndex === seat) {
          this.gameEngine.setDeclarerControlsPartner?.(Boolean(payload.enabled));
          this.syncHostStateToGuests({ type: 'partner_control_changed' });
          this.refreshCurrentGameViews();
        }
        break;
      case 'PLAY_CARD': {
        const targetSeat =
          payload.targetSeat !== undefined &&
          this.gameEngine.isPartnerControlledBySeat?.(seat, Number(payload.targetSeat))
            ? Number(payload.targetSeat)
            : seat;
        this.gameEngine.playCard?.(targetSeat, payload.cardId);
        break;
      }
      case 'DRAW_STACK':
        this.gameEngine.drawFromStack?.(seat);
        break;
      case 'DRAW_DISCARD':
        this.gameEngine.drawFromDiscard?.(seat);
        break;
      case 'DISCARD_TILE':
        this.gameEngine.discardTile?.(seat, payload.tileId);
        break;
      case 'OPEN_101':
        this.gameEngine.openHand?.(seat, payload.mode || 'AUTO');
        break;
      case 'OPEN_101_PAIRS':
        this.gameEngine.openHand?.(seat, 'CIFT');
        break;
      case 'LAY_NEW_PERS':
        this.gameEngine.layDownNewPers?.(seat);
        break;
      case 'STEAL_OKEY':
        this.gameEngine.replaceOkeyInTablePer?.(seat, payload.perIndex ?? null, payload.tileId ?? null);
        break;
      case 'DECLARE_GOSTERGE':
        this.gameEngine.declareGosterge?.(seat);
        break;
      case 'MELD_TILE':
        if (payload.tileId) {
          this.gameEngine.meldTile?.(seat, payload.tileId, payload.perIndex);
        } else {
          this.gameEngine.meldAllPossible?.(seat);
        }
        break;
    }
  }

  syncHostStateToGuests(eventMeta = null) {
    if (!this.isMultiplayerHost() || !this.gameEngine?.getSnapshot) return;
    networkManager.broadcastGameState(this.gameEngine.getSnapshot(), eventMeta);
  }

  // --- GUEST INITIALIZES LOCAL VIEW BEFORE RECEIVING FIRST SNAPSHOT ---
  prepareGuestGameView(gameType) {
    this.hideWelcomeScreen();
    this.resetActiveEngine();
    this.currentGameType = gameType;
    this.scene.setGameModeView(gameType);

    if (this.isBatakGame(gameType)) {
      const isPaired = gameType === 'ESLI_BATAK';
      this.dom.hudGameName.textContent = isPaired
        ? 'Eşli Batak (Çok Oyunculu)'
        : 'İhaleli Batak (Çok Oyunculu)';
      this.dom.trumpContainer.style.display = 'flex';
      this.dom.trumpInfoLabel.textContent = 'Koz';
      this.gameEngine = new BatakGameEngine(isPaired ? 'ESLI' : 'IHALELI', 10);
      if (this.dom.scoreboardPanel && window.innerWidth > 960) {
        this.dom.scoreboardPanel.classList.remove('hidden');
      }
    } else if (gameType === 'OKEY101') {
      this.dom.hudGameName.textContent = '101 Okey (Çok Oyunculu)';
      this.dom.trumpContainer.style.display = 'flex';
      this.dom.trumpInfoLabel.textContent = 'Okey';
      this.gameEngine = new Okey101GameEngine(3);
    } else if (gameType === 'OKEY') {
      this.dom.hudGameName.textContent = 'Klasik Okey (Çok Oyunculu)';
      this.dom.trumpContainer.style.display = 'flex';
      this.dom.trumpInfoLabel.textContent = 'Okey';
      this.gameEngine = new OkeyGameEngine('KLASIK', 20);
    } else {
      this.dom.hudGameName.textContent = 'Pişti (Çok Oyunculu)';
      this.dom.trumpContainer.style.display = 'none';
      const maxP = networkManager.maxPlayers || 2;
      this.gameEngine = new PistiGameEngine(maxP, 101);
    }

    this.updateGameControls(gameType);
    this.dom.hudStatus.textContent = 'Masa sahibinden veri bekleniyor...';
  }

  // --- GUEST APPLIES AUTHORITATIVE STATE FROM HOST ---
  applyRemoteGameSnapshot(snapshot, evt = null) {
    if (!snapshot) return;
    if (!this.gameEngine || this.currentGameType !== snapshot.gameType) {
      this.prepareGuestGameView(snapshot.gameType);
    }

    const prevMyHand = this.getMyPlayer()?.hand ? [...this.getMyPlayer().hand] : [];
    const wasRoundWinnerShown = this.gameEngine.gameState === 'GAME_OVER';

    this.gameEngine.applySnapshot(snapshot);

    // Preserve guest's manual Istaka slot positions, or sort cleanly on fresh deal!
    if (this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101') {
      const myPlayer = this.getMyPlayer();
      if (myPlayer) {
        if (evt?.type === 'deal_complete') {
          this.autoSortOkeyOnDraw = true;
          this.okeySortMode = 'RUNS';
          arrangeHandTilesOnIstaka(myPlayer.hand, true);
        } else {
          syncHandIstakaSlots(myPlayer.hand, prevMyHand);
          if (evt?.type === 'tile_drawn' && evt?.playerIndex === this.getMySeat() && this.autoSortOkeyOnDraw) {
            this.applyActiveOkeySort(false);
          }
        }
      }
    } else if (this.isBatakGame()) {
      const myPlayer = this.getMyPlayer();
      if (myPlayer && Array.isArray(myPlayer.hand)) {
        if (evt?.type === 'deal_complete') {
          const suitOrder = { S: 0, H: 1, C: 2, D: 3 };
          const rankOrder = {
            A: 14, K: 13, Q: 12, J: 11, '10': 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2,
          };
          myPlayer.hand.sort((a, b) => {
            const sA = suitOrder[a.suit] ?? 0;
            const sB = suitOrder[b.suit] ?? 0;
            if (sA !== sB) return sA - sB;
            return (rankOrder[b.rank] ?? 0) - (rankOrder[a.rank] ?? 0);
          });
        } else if (prevMyHand.length > 0) {
          const orderMap = new Map();
          prevMyHand.forEach((c, i) => orderMap.set(c.id, i));
          myPlayer.hand.sort((a, b) => {
            const oa = orderMap.has(a.id) ? orderMap.get(a.id) : 999;
            const ob = orderMap.has(b.id) ? orderMap.get(b.id) : 999;
            return oa - ob;
          });
        }
      }
    }

    // Visual avatars mapped relative to guest's seated viewpoint
    const visualPlayers = this.toVisualArray(this.gameEngine.players).map((p, i) =>
      p || { name: `Oyuncu ${i + 1}`, avatarId: 'dayi' }
    );
    this.scene.updateTableAvatars(visualPlayers);
    spatialVoice.syncPeersWithRoom(networkManager.roomPlayers);

    // Trigger remote animations / sounds cleanly
    if (evt?.type === 'table_deal' || (evt?.type === 'deal_complete' && this.currentGameType !== 'PISTI')) {
      this.clearPlayedFeed();
      this._pistiCaptureHoldUntil = 0;
      this._pistiCaptureHoldCards = null;
      this._batakTrickSweepUntil = 0;
      if (evt?.type === 'table_deal' && this.currentGameType === 'PISTI' && this.gameEngine.tableCards?.length > 0) {
        const topTable = this.gameEngine.tableCards[this.gameEngine.tableCards.length - 1];
        this.recordPlayedMove(0, topTable.card || topTable, 'card', 'Ortada');
      }
    } else if (evt?.type === 'card_played' && evt.card) {
      this.recordPlayedMove(evt.playerIndex, evt.card, 'card');
      if (this.currentGameType === 'PISTI') {
        if (evt.isCaptured || evt.isPisti) {
          const total = this.getTotalPlayersCount();
          const vSeat = this.toVisualSeat(evt.playerIndex, total);
          const snapTable = Array.isArray(this.gameEngine.tableCards) ? this.gameEngine.tableCards : [];
          this._pistiCaptureHoldCards = snapTable.length > 0
            ? snapTable.map((tc) => ({
                ...tc,
                playerIndex: tc.playerIndex !== undefined ? this.toVisualSeat(tc.playerIndex, total) : undefined,
              }))
            : [{ card: evt.card, faceUp: true, playerIndex: vSeat }];
          this._pistiCaptureHoldUntil = performance.now() + 720;
        } else {
          this._pistiCaptureHoldUntil = 0;
          this._pistiCaptureHoldCards = null;
        }
      } else if (this.isBatakGame()) {
        this._batakTrickSweepUntil = 0;
      }
    } else if (evt?.type === 'tile_discarded' && evt.tile) {
      this.recordPlayedMove(evt.playerIndex, evt.tile, 'tile');
    }
    if (evt?.type === 'deal_complete') {
      soundFx.playCardShuffle();
      this.hideGameOverModal();
    } else if (evt?.type === 'trump_chosen') {
      soundFx.playTrumpFanfare();
    } else if (evt?.type === 'pisti_event') {
      soundFx.playPistiChime();
      this.triggerVictoryCelebration(0.5);
    } else if (evt?.type === 'tile_drawn') {
      soundFx.playOkeyTileSlide();
    } else if (evt?.type === 'hand_opened' || evt?.type === 'tile_melded') {
      if (evt.type === 'hand_opened') soundFx.playTrumpFanfare();
      else soundFx.playOkeyTileSlide();
    } else if (evt?.type === 'penalty_incurred') {
      soundFx.playButtonClick();
      if (evt.playerIndex === this.getMySeat()) {
        this.appendLog(`🚨 CEZA (+${evt.points} Puan): ${evt.reason}`);
      }
    } else if (evt?.type === 'card_played' && evt.card) {
      const vSeat = this.toVisualSeat(evt.playerIndex);
      if (vSeat !== 0) {
        this.scene.animateCardPlay(evt.card, vSeat, null, () => this.refreshCurrentGameViews());
      }
    } else if (evt?.type === 'pile_captured' && this.currentGameType === 'PISTI') {
      const vCapturer = this.toVisualSeat(evt.playerIndex, this.getTotalPlayersCount());
      const captureSeq = this.gameEngine?.playSeq;
      setTimeout(() => {
        if (!this.gameEngine || this.currentGameType !== 'PISTI') return;
        if (this.gameEngine.playSeq !== captureSeq || (this.gameEngine.tableCards?.length || 0) > 0) {
          this._pistiCaptureHoldUntil = 0;
          this._pistiCaptureHoldCards = null;
          this.refreshCurrentGameViews();
          return;
        }
        this.scene.animateTrickCollection(vCapturer, () => {
          this._pistiCaptureHoldUntil = 0;
          this._pistiCaptureHoldCards = null;
          this.refreshCurrentGameViews();
        });
      }, 550);
    } else if (evt?.type === 'trick_completed' && this.isBatakGame()) {
      const vWinner = this.toVisualSeat(evt.winnerIndex, 4);
      this._batakTrickSweepUntil = performance.now() + 1050;
      setTimeout(() => {
        this.scene.animateTrickCollection(vWinner, () => {
          this._batakTrickSweepUntil = 0;
          this.refreshCurrentGameViews();
        });
      }, 450);
    } else if (evt?.type === 'tile_discarded' && evt.tile) {
      const vSeat = this.toVisualSeat(evt.playerIndex);
      if (vSeat !== 0) {
        this.scene.animateTileDiscard(evt.tile, vSeat, () => this.renderOkeyDiscardsHelper());
      }
    } else if (evt?.type === 'match_winner' && evt.winner && !wasRoundWinnerShown) {
      soundFx.playOkeyWinSlam();
      this.triggerVictoryCelebration(1.0);
      this.showGameOverModal({
        winnerName: evt.winner.name,
        details: `${this.isEsliBatak() ? 'Eşli Batak' : this.currentGameType} karşılaşması tamamlandı! Şampiyon: ${evt.winner.name}`,
        gameType: this.currentGameType,
      });
    }

    this.refreshCurrentGameViews();
  }

  renderBatakOpponentHandsAndMarkers() {
    if (!this.scene || !this.gameEngine || !this.isBatakGame()) return;
    const isPaired = this.isEsliBatak();
    const mySeat = this.getMySeat();
    const partnerEngineSeat = this.getPartnerEngineSeat();
    const partnerVisualSeat = isPaired ? this.toVisualSeat(partnerEngineSeat, 4) : -1;
    const canControlPartner = this.canControlPartnerNow();
    const exposedVisualSeats = new Set();

    if (isPaired && this.gameEngine.exposedPartnerSeat >= 0) {
      const ev = this.toVisualSeat(this.gameEngine.exposedPartnerSeat, 4);
      if (ev >= 1 && ev <= 3) exposedVisualSeats.add(ev);
    }
    const showPartnerFaceUp = Boolean(
      isPaired && (this.partnerHandVisible || canControlPartner || exposedVisualSeats.has(partnerVisualSeat))
    );
    const playablePartnerIds = canControlPartner
      ? new Set((this.gameEngine.getLegalCards(partnerEngineSeat) || []).map((c) => c.id))
      : null;

    this.scene.renderOpponentHands(this.toVisualArray(this.gameEngine.players), {
      exposedVisualSeats,
      partnerVisualSeat,
      showPartnerFaceUp,
      controllablePartnerSeat: canControlPartner ? partnerVisualSeat : -1,
      playablePartnerCardIds: playablePartnerIds,
    });

    const visualPlayers = this.toVisualArray(this.gameEngine.players);
    this.scene.renderBatakTableMarkers?.({
      trumpSuit: this.gameEngine.trumpSuit || 'S',
      highestBid: this.gameEngine.highestBid || 0,
      isPaired,
      tricksByVisualSeat: visualPlayers.map((p) => p?.tricksTaken || 0),
    });
    this.renderPartnerHandDrawer();
  }

  refreshCurrentGameViews() {
    if (!this.gameEngine) return;
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();

    if (this.isBatakGame()) {
      const suit = SUITS[this.gameEngine.trumpSuit] || SUITS.S;
      this.dom.hudTrump.innerHTML = `<span style="color:${suit.isRed ? '#ef4444' : '#60a5fa'}">${suit.symbol} ${suit.name}</span>`;
      const isMyTurn =
        this.gameEngine.gameState === 'PLAYING' &&
        this.gameEngine.currentTurn === mySeat &&
        (this.gameEngine.currentTrick?.length || 0) < 4;
      const legalIds = isMyTurn ? this.gameEngine.getLegalCards(mySeat).map((c) => c.id) : null;
      const recId =
        this.hasAIAccess() && this.aiEnabled && !this.canControlPartnerNow()
          ? this.currentAdvice?.recommendedCard?.id || null
          : null;
      this.scene.renderPlayerHand(myPlayer?.hand || [], legalIds, recId);
      this.renderBatakOpponentHandsAndMarkers();
      const visualTrick = (this.gameEngine.currentTrick || []).map((tc) => ({
        ...tc,
        playerIndex: this.toVisualSeat(tc.playerIndex, 4),
      }));
      if (visualTrick.length > 0) {
        this.scene.renderTableCards(visualTrick);
      } else if (performance.now() >= (this._batakTrickSweepUntil || 0)) {
        this.scene.renderTableCards([]);
      }
      this.updateBatakHUD();

      const isMob = this.isMobileHandMode();
      if (this.gameEngine.gameState === 'BIDDING' && this.gameEngine.bidTurn === mySeat) {
        if (!isMob) this.showBatakBiddingUI(this.gameEngine.highestBid);
        else this.hideActionPanel();
        this.scene.showBiddingButtonsInVR(this.gameEngine.highestBid, (bid) => {
          this.dispatchBatakBid(bid);
          this.hideActionPanel();
        });
      } else if (this.gameEngine.gameState === 'CHOOSE_TRUMP' && this.gameEngine.highestBidderIndex === mySeat) {
        if (!isMob) this.showTrumpSelectionUI();
        else this.hideActionPanel();
        this.scene.showTrumpSelectionButtonsInVR((s) => {
          this.dispatchBatakTrump(s);
          this.hideActionPanel();
        });
      } else if (this.gameEngine.gameState === 'ROUND_OVER') {
        this.showBatakRoundEndUI();
      } else {
        this.hideActionPanel();
        this.scene.clearVRButtons();
      }
    } else if (this.currentGameType === 'PISTI') {
      const total = this.getTotalPlayersCount();
      const recId = this.hasAIAccess() && this.aiEnabled ? this.currentAdvice?.recommendedCard?.id || null : null;
      this.scene.renderPlayerHand(myPlayer?.hand || [], null, recId);
      this.scene.renderOpponentHands(this.toVisualArray(this.gameEngine.players));
      const visualTable = (this.gameEngine.tableCards || []).map((tc) => ({
        ...tc,
        playerIndex: tc.playerIndex !== undefined ? this.toVisualSeat(tc.playerIndex, total) : undefined,
      }));
      if (visualTable.length > 0) {
        this.scene.renderTableCards(visualTable);
      } else if (performance.now() < (this._pistiCaptureHoldUntil || 0) && this._pistiCaptureHoldCards) {
        this.scene.renderTableCards(this._pistiCaptureHoldCards);
      } else {
        this.scene.renderTableCards([]);
      }
      this.updatePistiHUD();
      if (this.gameEngine.gameState === 'ROUND_OVER' || this.gameEngine.gameState === 'HAND_OVER') {
        this.showRoundEndUI();
      } else {
        this.hideActionPanel();
        this.scene.clearVRButtons();
      }
    } else if (this.currentGameType === 'OKEY') {
      const okey = this.gameEngine.okeyTileInfo;
      if (okey) {
        this.dom.hudTrump.innerHTML = `<span style="color:${okey.colorHex}">★ ${okey.colorName} ${okey.number}</span>`;
      }
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.scene.renderCenterOkeyStack(this.gameEngine.drawStack.length, this.gameEngine.gostergeTile);
      this.renderOkeyDiscardsHelper();
      this.updateOkeyHUD();

      if (this.gameEngine.gameState === 'ROUND_OVER') {
        this.showRoundEndUI();
      } else if (this.gameEngine.currentTurn === mySeat && this.gameEngine.turnPhase === 'DRAW') {
        this.showOkeyDrawUI();
      } else {
        this.hideActionPanel();
        this.syncOkeyVRButtons();
      }
    } else if (this.currentGameType === 'OKEY101') {
      const okey = this.gameEngine.okeyTileInfo;
      if (okey) {
        this.dom.hudTrump.innerHTML = `<span style="color:${okey.colorHex}">★ ${okey.colorName} ${okey.number}</span>`;
      }
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.scene.renderCenterOkeyStack(this.gameEngine.drawStack.length, this.gameEngine.gostergeTile);
      this.renderOkeyDiscardsHelper();
      this.render101OpenedPersWithHighlights();
      this.updateOkey101HUD();

      if (this.gameEngine.gameState === 'HAND_OVER' || this.gameEngine.gameState === 'ROUND_OVER') {
        this.showRoundEndUI();
      } else if (this.gameEngine.currentTurn === mySeat && this.gameEngine.turnPhase === 'DRAW') {
        this.showOkey101DrawUI(true);
      } else if (this.gameEngine.currentTurn === mySeat && this.gameEngine.turnPhase === 'DISCARD') {
        const opts = this.gameEngine.getOpeningOptions?.(mySeat);
        this.showOkey101DiscardUI(Boolean(opts?.canOpenSeri || opts?.canOpenPairs));
      } else {
        this.hideActionPanel();
        this.syncOkeyVRButtons();
      }
    }

    this.renderMobilePlayedStage();
    this.updateAIAdvisor();
  }

  // --- DISPATCHERS (Works identically for Solo, Multiplayer Host, and Multiplayer Guest) ---
  dispatchBatakBid(bidVal) {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('BATAK_BID', { bid: bidVal });
    } else {
      this.gameEngine?.submitBid(mySeat, bidVal);
    }
  }

  dispatchBatakTrump(suit) {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('BATAK_TRUMP', { suit });
    } else {
      this.gameEngine?.setTrump(mySeat, suit);
    }
  }

  dispatchPlayCard(cardId) {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('PLAY_CARD', { cardId });
    } else {
      this.gameEngine?.playCard(mySeat, cardId);
    }
  }

  dispatchOkeyDrawStack() {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('DRAW_STACK', {});
    } else {
      this.gameEngine?.drawFromStack(mySeat);
    }
    this.hideActionPanel();
  }

  dispatchOkeyDrawDiscard() {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('DRAW_DISCARD', {});
    } else {
      this.gameEngine?.drawFromDiscard(mySeat);
    }
    this.hideActionPanel();
  }

  dispatchOkeyDiscard(tileId) {
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const tileObj = myPlayer?.hand?.find((t) => t.id === tileId);
    if (
      (this.currentGameType === 'OKEY101' || this.currentGameType === 'OKEY') &&
      tileObj &&
      this.gameEngine?.getDiscardPenaltyInfo &&
      !this.scene?.isVRActive
    ) {
      const info = this.gameEngine.getDiscardPenaltyInfo(mySeat, tileObj);
      if (info?.willPenalize) {
        const proceed = confirm(
          `⚠️ DİKKAT (+${info.penaltyPoints} CEZA): ${info.reason}\n\nYine de bu taşı atmak istiyor musunuz?`
        );
        if (!proceed) return;
      }
    }
    this.setSelectedTile(-1);
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('DISCARD_TILE', { tileId });
    } else {
      this.gameEngine?.discardTile(mySeat, tileId);
    }
    this.hideActionPanel();
  }

  dispatchOkey101Open(mode = 'AUTO') {
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('OPEN_101', { mode });
    } else {
      this.gameEngine?.openHand(mySeat, mode);
    }
    this.hideActionPanel();
  }

  dispatchOkey101LayPers() {
    if (this.currentGameType !== 'OKEY101' || !this.gameEngine) return;
    const mySeat = this.getMySeat();
    this.setSelectedTile(-1);
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('LAY_NEW_PERS', {});
    } else {
      this.gameEngine.layDownNewPers?.(mySeat);
    }
    this.hideActionPanel();
  }

  dispatchOkey101StealOkey(perIndex = null, tileId = null) {
    if (this.currentGameType !== 'OKEY101' || !this.gameEngine) return;
    const mySeat = this.getMySeat();
    this.setSelectedTile(-1);
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('STEAL_OKEY', { perIndex, tileId });
    } else {
      this.gameEngine.replaceOkeyInTablePer?.(mySeat, perIndex, tileId);
    }
    this.hideActionPanel();
  }

  dispatchOkeyDeclareGosterge() {
    if (this.currentGameType !== 'OKEY' || !this.gameEngine) return;
    const mySeat = this.getMySeat();
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('DECLARE_GOSTERGE', {});
    } else {
      this.gameEngine.declareGosterge?.(mySeat);
    }
    this.hideActionPanel();
  }

  dispatchOkey101Meld(tileId = null, perIndex = null) {
    if (this.currentGameType !== 'OKEY101' || !this.gameEngine) return;
    const mySeat = this.getMySeat();
    this.setSelectedTile(-1);
    if (this.isMultiplayerGuest()) {
      networkManager.sendPlayerAction('MELD_TILE', { tileId, perIndex });
    } else if (tileId) {
      this.gameEngine.meldTile?.(mySeat, tileId, perIndex);
    } else {
      this.gameEngine.meldAllPossible?.(mySeat);
    }
    this.hideActionPanel();
  }

  showLobbyModal() {
    this.dom.lobbyModal.classList.remove('hidden');
    this.dom.lobbyCodeDisplay.textContent = networkManager.roomCode;
    const gameTitles = { BATAK: 'İhaleli Batak', ESLI_BATAK: 'Eşli Batak (2v2)', OKEY101: '101 Okey', OKEY: 'Klasik Okey', PISTI: 'Pişti' };
    this.dom.lobbyGameTag.textContent = `${gameTitles[networkManager.gameType] || networkManager.gameType} • ${networkManager.maxPlayers} Kişilik`;

    if (this.dom.btnLobbyStartGame) {
      this.dom.btnLobbyStartGame.style.display = networkManager.isHost ? 'inline-flex' : 'none';
    }
    this.renderLobbySlots();
  }

  renderLobbySlots() {
    if (!this.dom.lobbyPlayersGrid) return;
    this.dom.lobbyPlayersGrid.innerHTML = '';

    const max = networkManager.maxPlayers || 4;
    const players = networkManager.roomPlayers || [];
    const isPairedLobby = networkManager.gameType === 'ESLI_BATAK';

    for (let s = 0; s < max; s++) {
      const p = players.find((player) => (player.seatIndex ?? player.seat) === s);
      const slot = document.createElement('div');
      const teamBadge = isPairedLobby
        ? s % 2 === 0
          ? '<span class="mp-team-badge team-a">🤝 Takım A (Eşler)</span>'
          : '<span class="mp-team-badge team-b">⚔️ Takım B (Eşler)</span>'
        : '';

      if (p) {
        const avObj = this.getAvatarObj(p.avatarId);
        const avThumb = avObj.image
          ? `<img src="${avObj.image}" class="lobby-avatar-thumb" alt="${escapeHtml(avObj.name)}" />`
          : `<div class="slot-avatar">${avObj.icon}</div>`;
        slot.className = 'lobby-player-slot occupied';
        slot.innerHTML = `
          ${avThumb}
          <div class="slot-details">
            <span class="slot-name">${escapeHtml(p.name)} ${p.isHost ? '⭐ (Kurucu)' : ''}</span>
            <span class="slot-status">✓ Hazır (${escapeHtml(avObj.name)})</span>
            ${teamBadge}
          </div>
        `;
        if (networkManager.isHost && !p.isHost && p.clientId) {
          const kickBtn = document.createElement('button');
          kickBtn.type = 'button';
          kickBtn.className = 'lobby-kick-btn';
          kickBtn.textContent = '🚫 At';
          kickBtn.title = `${p.name} oyuncusunu odadan çıkar`;
          kickBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundFx.playButtonClick();
            this.kickRoomPlayer(p.clientId, p.name);
          });
          slot.appendChild(kickBtn);
        }
      } else {
        slot.className = 'lobby-player-slot empty';
        slot.innerHTML = `
          <div class="slot-avatar">🤖</div>
          <div class="slot-details">
            <span class="slot-name">Koltuk ${s + 1} (Boş)</span>
            <span class="slot-status slot-bot-tag">Otomatik Bot Eklenecek</span>
            ${teamBadge}
          </div>
        `;
      }
      this.dom.lobbyPlayersGrid.appendChild(slot);
    }
  }

  selectWelcomeGame(type) {
    this.currentGameType = type || 'OKEY101';
    const cardMap = {
      OKEY101: this.dom.wcardOkey101,
      OKEY: this.dom.wcardOkey,
      BATAK: this.dom.wcardBatak,
      ESLI_BATAK: this.dom.wcardEsliBatak,
      PISTI: this.dom.wcardPisti,
    };
    Object.values(cardMap).forEach((el) => el?.classList.remove('selected'));
    cardMap[this.currentGameType]?.classList.add('selected');

    const menuMap = {
      BATAK: this.dom.optBatak,
      ESLI_BATAK: this.dom.optEsliBatak,
      OKEY101: this.dom.optOkey101,
      OKEY: this.dom.optOkey,
      PISTI: this.dom.optPisti,
    };
    Object.values(menuMap).forEach((el) => el?.classList.remove('selected'));
    menuMap[this.currentGameType]?.classList.add('selected');
  }

  syncHostControlsVisibility() {
    if (this.dom.btnManagePlayers) {
      const show = this.isMultiplayerHost() && !this.welcomeVisible;
      this.dom.btnManagePlayers.style.display = show ? 'inline-flex' : 'none';
    }
  }

  kickRoomPlayer(clientId, playerName = 'Oyuncu') {
    if (!this.isMultiplayerHost() || !clientId) return false;
    const ok = confirm(`"${playerName}" oyuncusunu masadan atmak istediğinize emin misiniz?`);
    if (!ok) return false;
    const sent = networkManager.kickPlayer(clientId, `${networkManager.localPlayerName || 'Masa sahibi'} sizi masadan çıkardı.`);
    if (sent) {
      this.renderLobbySlots();
      this.renderRoomPlayersModal();
    }
    return sent;
  }

  renderRoomPlayersModal() {
    const listEl = this.dom.roomPlayersList;
    if (!listEl) return;
    listEl.innerHTML = '';

    const players = networkManager.roomPlayers || [];
    if (players.length === 0) {
      listEl.innerHTML = '<div style="color:#94a3b8; font-size:0.86rem; text-align:center; padding:12px;">Masada aktif çok oyunculu üye yok.</div>';
      return;
    }

    players.forEach((p) => {
      const avObj = this.getAvatarObj(p.avatarId);
      const avThumb = avObj.image
        ? `<img src="${avObj.image}" class="lobby-avatar-thumb" alt="${escapeHtml(avObj.name)}" />`
        : `<span style="font-size:1.35rem;">${avObj.icon}</span>`;
      const row = document.createElement('div');
      row.className = 'room-player-row';

      const info = document.createElement('div');
      info.className = 'room-player-info';
      info.innerHTML = `
        ${avThumb}
        <div style="min-width:0;">
          <div class="room-player-name">${escapeHtml(p.name)} ${p.isHost ? '👑' : ''}</div>
          <div class="room-player-seat">Koltuk ${(p.seatIndex ?? p.seat ?? 0) + 1}${p.isHost ? ' • Masa Sahibi' : ''}</div>
        </div>
      `;
      row.appendChild(info);

      if (networkManager.isHost && !p.isHost && p.clientId) {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'lobby-kick-btn';
        kickBtn.textContent = '🚫 Oyundan At';
        kickBtn.addEventListener('click', () => {
          soundFx.playButtonClick();
          this.kickRoomPlayer(p.clientId, p.name);
        });
        row.appendChild(kickBtn);
      }

      listEl.appendChild(row);
    });
  }

  showWelcomeScreen(preserveSelection = false) {
    this.welcomeVisible = true;
    this.hideActionPanel();
    this.dom.scoreboardPanel?.classList.add('hidden');
    this.dom.menuModal?.classList.add('hidden');
    this.dom.roomPlayersModal?.classList.add('hidden');
    this.dom.welcomeXrPopover?.classList.add('hidden');
    if (this.dom.welcomeScreen) this.dom.welcomeScreen.classList.remove('hidden');
    if (this.dom.uiOverlay) this.dom.uiOverlay.classList.add('lobby-hidden');
    if (!preserveSelection) this.currentGameType = 'OKEY101';
    this.selectWelcomeGame(this.currentGameType);
    this.scene?.setPausedForLobby?.(true);
    this.syncHostControlsVisibility();
    this.syncAudioUI();
    this.syncMobileHandMode();
  }

  hideWelcomeScreen() {
    this.welcomeVisible = false;
    this.dom.welcomeXrPopover?.classList.add('hidden');
    if (this.dom.welcomeScreen) this.dom.welcomeScreen.classList.add('hidden');
    if (this.dom.uiOverlay) this.dom.uiOverlay.classList.remove('lobby-hidden');
    this.scene?.setPausedForLobby?.(false);
    this.syncHostControlsVisibility();
    this.syncMobileHandMode();
  }

  startActiveGameMode() {
    this.hideWelcomeScreen();
    this.hideGameOverModal();
    if (this.currentGameType === 'ESLI_BATAK') this.startEsliBatakGame();
    else if (this.currentGameType === 'BATAK') this.startBatakGame('IHALELI');
    else if (this.currentGameType === 'OKEY101') this.startOkey101Game();
    else if (this.currentGameType === 'OKEY') this.startOkeyGame();
    else this.startPistiGame();
  }

  getActiveSeatedPlayers(count = 4) {
    const myAvatarId = this.selectedCreateAvatar || 'inek_saban';
    const starIds = [
      'inek_saban',
      'tulum_hayri',
      'damat_ferit',
      'guduk_necmi',
      'mahmut_hoca',
      'badi_ekrem',
      'hafize_ana',
      'turist_omer',
    ];
    const defaultBots = starIds
      .filter((id) => id !== myAvatarId)
      .map((id) => {
        const av = this.getAvatarObj(id);
        return { name: av.name, avatarId: av.id };
      });

    const result = [];
    let botCursor = 0;
    for (let i = 0; i < count; i++) {
      if (networkManager.isConnected && networkManager.roomPlayers) {
        const mpPlayer = networkManager.roomPlayers.find((p) => (p.seatIndex ?? p.seat) === i);
        if (mpPlayer) {
          result.push({
            name: mpPlayer.name,
            avatarId: mpPlayer.avatarId || 'inek_saban',
            isBot: false,
            clientId: mpPlayer.clientId,
            isLocal: i === networkManager.localPlayerId,
          });
          continue;
        }
        // Empty multiplayer seat -> Bot
        const bot = defaultBots[botCursor++ % defaultBots.length];
        result.push({
          name: `${bot.name} (Bot)`,
          avatarId: bot.avatarId,
          isBot: true,
          isLocal: false,
        });
        continue;
      }

      if (i === 0) {
        result.push({
          name: this.currentUser?.name || localStorage.getItem('vr52_guest_name') || 'Siz',
          avatarId: myAvatarId,
          isBot: false,
          isLocal: true,
        });
      } else {
        const bot = defaultBots[botCursor++ % defaultBots.length];
        result.push({
          name: bot.name,
          avatarId: bot.avatarId,
          isBot: true,
          isLocal: false,
        });
      }
    }
    return result;
  }

  resetActiveEngine() {
    if (this.gameEngine) {
      this.gameEngine.clearTimers?.();
      this.gameEngine.gameState = 'IDLE';
      this.gameEngine.eventListeners = [];
      this.gameEngine = null;
    }
    this.hideActionPanel();
    if (this.scene) this.scene.resetSceneObjects();
    this.setSelectedTile(-1);
    this.partnerHandVisible = false;
    this.selectedPartnerCardId = null;
    this.lastRenderedPlaySeq = -1;
    this._lastMobileStageKey = '';
    this._pistiCaptureHoldUntil = 0;
    this._pistiCaptureHoldCards = null;
    this._batakTrickSweepUntil = 0;
    this.clearPlayedFeed();
    this.renderPartnerHandDrawer();
    this.renderMobilePlayedStage();
  }

  // --- MOBILE LIVE PLAYED-CARDS STAGE (Detailed Pişti & Batak View) ---
  getMobileSeatLabel(engineSeat, totalPlayers = this.getTotalPlayersCount()) {
    const vSeat = this.toVisualSeat(engineSeat, totalPlayers);
    const posMap = { 0: 'Siz', 1: 'Sağ', 2: 'Karşı', 3: 'Sol' };
    return {
      vSeat,
      posLabel: posMap[vSeat] || `Koltuk ${vSeat + 1}`,
      dotCls: `seat-${vSeat}`,
    };
  }

  getPistiCardScoreTag(card) {
    if (!card) return '';
    if (card.suit === 'D' && card.rank === '10') return '+3P';
    if (card.suit === 'C' && card.rank === '2') return '+2P';
    if (card.rank === 'J') return 'Vale +1P';
    if (card.rank === 'A') return '+1P';
    return '';
  }

  renderMobilePlayedStage() {
    const stage = this.dom.mobilePlayedStage;
    if (!stage) return;

    const isBatak = this.isBatakGame();
    const isPaired = this.isEsliBatak();
    const isCardGame = isBatak || this.currentGameType === 'PISTI';
    const gs = this.gameEngine?.gameState;
    const hideForBatakPhase = isBatak && (gs === 'BIDDING' || gs === 'CHOOSE_TRUMP');
    stage.classList.toggle('card-felt-mode', isCardGame);
    if (!this.isMobileHandMode() || !this.gameEngine || this.welcomeVisible || !isCardGame || hideForBatakPhase) {
      stage.style.display = 'none';
      this._lastMobileStageKey = '';
      return;
    }

    const players = this.gameEngine.players || [];
    const total = players.length || (isBatak ? 4 : 2);
    const mySeat = this.getMySeat();
    const partnerSeat = isPaired ? this.getPartnerEngineSeat() : -1;
    const playSeq = this.gameEngine.playSeq || 0;
    const lastPlay = this.gameEngine.lastPlay || null;
    const isNewPlay = Boolean(lastPlay && lastPlay.seq !== this.lastRenderedPlaySeq);

    const playerCountsKey = players
      .map((p) => (isBatak ? p.tricksTaken || 0 : p.captured?.length || 0))
      .join(',');
    const trickLen = isBatak ? this.gameEngine.currentTrick?.length || 0 : 0;
    const tableLen = this.currentGameType === 'PISTI' ? this.gameEngine.tableCards?.length || 0 : 0;
    const lastDoneSeq = this.gameEngine.lastCompletedTrick?.seq ?? '';
    const deckLen = this.currentGameType === 'PISTI' ? this.gameEngine.deck?.length || 0 : 0;
    const stageKey = `${this.currentGameType}|${gs}|${playSeq}|${this.gameEngine.currentTurn}|${trickLen}|${tableLen}|${lastDoneSeq}|${this.gameEngine.trumpSuit || ''}|${deckLen}|${this.mobileStageCollapsed ? 1 : 0}|${this.partnerHandVisible ? 1 : 0}|${playerCountsKey}`;

    stage.style.display = 'flex';
    if (stageKey === this._lastMobileStageKey) return;

    const cleanName = (engineSeat, fallbackName) => {
      if (engineSeat === mySeat) return 'Siz';
      const raw = fallbackName || players[engineSeat]?.name || `Oyuncu ${Number(engineSeat) + 1}`;
      return String(raw).replace(/\s*\(Bot\)/i, '').trim();
    };

    const cardPillHtml = (card) => {
      const m = getCardMeta(card);
      return `<span class="m-stage-card-pill ${m.isRed ? 'red' : 'black'}">${getSuitSvg(m.suitId, 'm-stage-pill-svg')}${escapeHtml(m.suitName)} ${escapeHtml(m.court || m.rank)}</span>`;
    };

    const seatAvatarHtml = (engineSeat, dotCls = 'seat-0') => {
      const p = players[engineSeat];
      const avObj = this.getAvatarObj(p?.avatarId || this.selectedCreateAvatar);
      return avObj?.image
        ? `<img class="m-slot-avatar ${dotCls}" src="${avObj.image}" alt="" />`
        : `<span class="m-slot-dot ${dotCls}"></span>`;
    };

    const toggleLabel = this.mobileStageCollapsed ? '▴ Göster' : '▾ Gizle';

    if (isBatak) {
      const currentTrick = Array.isArray(this.gameEngine.currentTrick) ? this.gameEngine.currentTrick : [];
      const completed = currentTrick.length === 0 ? this.gameEngine.lastCompletedTrick : null;
      const shownTrick = currentTrick.length > 0 ? currentTrick : completed?.trick || [];
      const isCompletedView = currentTrick.length === 0 && Boolean(completed);
      const leadCard = shownTrick[0]?.card || null;
      const leadSuitObj = leadCard ? SUITS[leadCard.suit] || SUITS.S : null;
      const trumpObj = SUITS[this.gameEngine.trumpSuit] || SUITS.S;
      const winningPlay =
        shownTrick.length > 0 && typeof this.gameEngine.getTrickWinningPlay === 'function'
          ? this.gameEngine.getTrickWinningPlay(shownTrick)
          : null;

      let headlineHtml = '';
      if (isCompletedView && completed) {
        const wName = cleanName(completed.winnerIndex, completed.winnerName);
        headlineHtml = `🏆 <strong>${escapeHtml(wName)}</strong> eli aldı ${cardPillHtml(completed.winningCard)}`;
      } else if (lastPlay?.card && currentTrick.length > 0) {
        const seatMeta = this.getMobileSeatLabel(lastPlay.playerIndex, 4);
        const pName = cleanName(lastPlay.playerIndex, lastPlay.playerName);
        const actorTxt = seatMeta.vSeat === 0 ? 'Siz' : `${escapeHtml(pName)} (${seatMeta.posLabel})`;
        const tagHtml = lastPlay.isTrump
          ? '<span class="m-stage-tag trump">KOZ</span>'
          : lastPlay.isLead
            ? '<span class="m-stage-tag lead">YER AÇTI</span>'
            : '';
        headlineHtml = `${seatAvatarHtml(lastPlay.playerIndex, seatMeta.dotCls)}<strong>${actorTxt}</strong> attı ${cardPillHtml(lastPlay.card)} ${tagHtml}`;
      } else {
        const turnSeat = this.gameEngine.currentTurn;
        const tName = cleanName(turnSeat);
        headlineHtml = `🎯 <strong>${escapeHtml(tName)}</strong> ilk kartı açıyor...`;
      }

      const trumpMeta = `<span class="m-stage-meta-pill ${trumpObj.isRed ? 'red' : 'blue'}">Koz: ${trumpObj.symbol} ${escapeHtml(trumpObj.name)}</span>`;
      const leadMeta = leadSuitObj
        ? `<span class="m-stage-meta-pill ${leadSuitObj.isRed ? 'red' : 'slate'}">Yer: ${leadSuitObj.symbol} ${escapeHtml(leadSuitObj.name)}</span>`
        : '';
      let teamMeta = '';
      if (isPaired) {
        const myTeam = this.gameEngine.getTeamIndex?.(mySeat) ?? (mySeat % 2);
        const oppTeam = 1 - myTeam;
        const ourTricks = this.gameEngine.getTeamTricks?.(myTeam) || 0;
        const oppTricks = this.gameEngine.getTeamTricks?.(oppTeam) || 0;
        const bidTxt =
          this.gameEngine.highestBidderIndex >= 0 &&
          this.gameEngine.getTeamIndex?.(this.gameEngine.highestBidderIndex) === myTeam
            ? `/${this.gameEngine.highestBid}`
            : '';
        teamMeta = `<span class="m-stage-meta-pill slate">🤝 Biz: ${ourTricks}${bidTxt} • ⚔️ ${oppTricks}</span>`;
      }

      const playBySeat = new Map();
      shownTrick.forEach((tc, idx) => {
        playBySeat.set(tc.playerIndex, { card: tc.card, order: idx + 1, playerIndex: tc.playerIndex });
      });

      const visualOrder = [3, 2, 1, 0];
      const slotsHtml = visualOrder
        .map((vSeatTarget) => {
          const engineSeat = players.findIndex((_, s) => this.toVisualSeat(s, 4) === vSeatTarget);
          if (engineSeat === -1) return '';
          const player = players[engineSeat];
          const seatMeta = this.getMobileSeatLabel(engineSeat, 4);
          const pName = cleanName(engineSeat, player?.name);
          const play = playBySeat.get(engineSeat);
          const isTurnNow = !isCompletedView && gs === 'PLAYING' && this.gameEngine.currentTurn === engineSeat;
          const isPartnerSlot = isPaired && engineSeat === partnerSeat;

          let bodyHtml = '';
          if (play) {
            const meta = getCardMeta(play.card);
            const isLatest = !isCompletedView && lastPlay && play.order === shownTrick.length && play.playerIndex === lastPlay.playerIndex;
            const isWinner = isCompletedView && completed?.winnerIndex === engineSeat;
            const isLeading = !isCompletedView && winningPlay?.playerIndex === engineSeat && shownTrick.length > 0;
            const isTrumpCard = play.card.suit === this.gameEngine.trumpSuit;
            const badgeHtml = isWinner
              ? '<span class="m-stage-badge win">🏆 ALDI</span>'
              : isLeading
                ? '<span class="m-stage-badge lead-win">👑 ÖNDE</span>'
                : isTrumpCard
                  ? '<span class="m-stage-badge trump">KOZ</span>'
                  : play.order === 1
                    ? '<span class="m-stage-badge yer">YER</span>'
                    : '';
            const cardClasses = [
              'm-stage-card',
              meta.isRed ? 'red' : 'black',
              isLatest ? 'latest' : '',
              isWinner || isLeading ? 'winning' : '',
              isTrumpCard ? 'trump-card' : '',
              isNewPlay && isLatest ? 'pop' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const shortCardName = `${meta.suitName} ${meta.court || meta.rank}`;
            bodyHtml = `
              <div class="${cardClasses}">
                <span class="m-stage-order">${play.order}.</span>
                ${badgeHtml}
                <div class="m-stage-card-top">
                  <span class="m-stage-card-rank">${escapeHtml(meta.rank)}</span>
                  ${getSuitSvg(meta.suitId, 'm-stage-card-suit')}
                </div>
                <div class="m-stage-card-mid">${getSuitSvg(meta.suitId, 'm-stage-card-big-suit')}</div>
                <div class="m-stage-card-name">${escapeHtml(shortCardName)}</div>
              </div>
            `;
          } else {
            bodyHtml = `
              <div class="m-stage-empty${isTurnNow ? ' active-turn' : ''}">
                <span>${isTurnNow ? '🎯 Oynuyor' : 'Bekliyor'}</span>
                <small>${player?.tricksTaken || 0} el</small>
              </div>
            `;
          }

          return `
            <div class="m-stage-slot${isTurnNow ? ' turn-seat' : ''}${isPartnerSlot ? ' partner-slot' : ''}">
              <div class="m-slot-head">
                ${seatAvatarHtml(engineSeat, seatMeta.dotCls)}
                <span class="m-slot-name" title="${escapeHtml(pName)}">${escapeHtml(pName)}</span>
                ${isPartnerSlot ? '<span class="m-slot-team-badge">EŞ</span>' : `<span class="m-slot-pos">${seatMeta.vSeat === 0 ? '' : seatMeta.posLabel}</span>`}
              </div>
              ${bodyHtml}
            </div>
          `;
        })
        .join('');

      stage.innerHTML = `
        <div class="m-stage-header">
          <div class="m-stage-headline">${headlineHtml}</div>
          <div class="m-stage-meta">
            ${trumpMeta}${leadMeta}${teamMeta}
            <button type="button" class="m-stage-toggle" data-stage-toggle="1">${toggleLabel}</button>
          </div>
        </div>
        ${this.mobileStageCollapsed ? '' : `<div class="m-stage-batak-grid">${slotsHtml}</div>`}
      `;
    } else {
      // PİŞTİ LIVE PLAYED STAGE
      const tableCards = Array.isArray(this.gameEngine.tableCards) ? this.gameEngine.tableCards : [];
      const topEntry = tableCards.length > 0 ? tableCards[tableCards.length - 1] : null;
      const topCard = topEntry ? topEntry.card || topEntry : null;
      const recentPlays = Array.isArray(this.gameEngine.recentPlays) ? this.gameEngine.recentPlays : [];

      let headlineHtml = '';
      if (lastPlay?.card) {
        if (lastPlay.type === 'table_open') {
          headlineHtml = `🃏 Masaya açılan ${cardPillHtml(lastPlay.card)}`;
        } else {
          const seatMeta = this.getMobileSeatLabel(lastPlay.playerIndex, total);
          const pName = cleanName(lastPlay.playerIndex, lastPlay.playerName);
          const actorTxt = seatMeta.vSeat === 0 ? 'Siz' : `${escapeHtml(pName)} (${seatMeta.posLabel})`;
          if (lastPlay.type === 'jack_pisti') {
            headlineHtml = `${seatAvatarHtml(lastPlay.playerIndex, seatMeta.dotCls)}🔥 <strong>${actorTxt}</strong> ÇİFT PİŞTİ! ${cardPillHtml(lastPlay.card)} <span class="m-stage-tag pisti">+20P</span>`;
          } else if (lastPlay.type === 'pisti') {
            headlineHtml = `${seatAvatarHtml(lastPlay.playerIndex, seatMeta.dotCls)}⚡ <strong>${actorTxt}</strong> PİŞTİ! ${cardPillHtml(lastPlay.card)} <span class="m-stage-tag pisti">+10P</span>`;
          } else if (lastPlay.type === 'capture') {
            headlineHtml = `${seatAvatarHtml(lastPlay.playerIndex, seatMeta.dotCls)}📥 <strong>${actorTxt}</strong> ${lastPlay.capturedCount || 0} kartı aldı ${cardPillHtml(lastPlay.card)}`;
          } else {
            headlineHtml = `${seatAvatarHtml(lastPlay.playerIndex, seatMeta.dotCls)}<strong>${actorTxt}</strong> attı ${cardPillHtml(lastPlay.card)}`;
          }
        }
      } else {
        headlineHtml = '🃏 Masa hazır — kart bekleniyor';
      }

      const tableMeta =
        tableCards.length > 0
          ? `<span class="m-stage-meta-pill slate">Masa: ${tableCards.length}</span>`
          : '<span class="m-stage-meta-pill slate">Masa Boş</span>';
      const deckMeta = `<span class="m-stage-meta-pill slate">Deste: ${deckLen}</span>`;

      let spotlightHtml = '';
      if (topCard) {
        const meta = getCardMeta(topCard);
        const scoreTag = this.getPistiCardScoreTag(topCard);
        const hasOwner = topEntry?.playerIndex !== undefined && topEntry.playerIndex >= 0;
        const ownerLabel = hasOwner
          ? `${cleanName(topEntry.playerIndex)} (${this.getMobileSeatLabel(topEntry.playerIndex, total).posLabel})`
          : 'Masada Açılan';
        const ownerVisual = hasOwner
          ? seatAvatarHtml(topEntry.playerIndex, this.getMobileSeatLabel(topEntry.playerIndex, total).dotCls)
          : '<span class="m-slot-dot seat-open"></span>';
        const popCls = isNewPlay && lastPlay?.type !== 'capture' && lastPlay?.type !== 'pisti' && lastPlay?.type !== 'jack_pisti' ? ' pop' : '';
        spotlightHtml = `
          <div class="m-pisti-spotlight">
            <div class="m-pisti-big-card ${meta.isRed ? 'red' : 'black'}${popCls}">
              <div class="m-pisti-big-corner top">
                <span>${escapeHtml(meta.rank)}</span>
                ${getSuitSvg(meta.suitId, 'm-pisti-big-suit-sm')}
              </div>
              <div class="m-pisti-big-center">
                ${getSuitSvg(meta.suitId, 'm-pisti-big-suit-lg')}
                ${meta.court ? `<small>${escapeHtml(meta.court.toUpperCase())}</small>` : ''}
              </div>
            </div>
            <div class="m-pisti-detail">
              <div class="m-pisti-owner">${ownerVisual}<span>${escapeHtml(ownerLabel)}</span></div>
              <div class="m-pisti-card-title ${meta.isRed ? 'red' : 'black'}">${escapeHtml(meta.suitName)} ${escapeHtml(meta.court || meta.rank)}</div>
              <div class="m-pisti-badges">
                <span class="m-stage-tag lead">Yerde ${tableCards.length} Kart</span>
                ${tableCards.length === 1 ? '<span class="m-stage-tag pisti">⚡ Pişti Şansı</span>' : ''}
                ${scoreTag ? `<span class="m-stage-tag trump">${escapeHtml(scoreTag)}</span>` : ''}
              </div>
            </div>
          </div>
        `;
      } else if (lastPlay?.card && (lastPlay.type === 'capture' || lastPlay.type === 'pisti' || lastPlay.type === 'jack_pisti')) {
        const meta = getCardMeta(lastPlay.card);
        const seatMeta = this.getMobileSeatLabel(lastPlay.playerIndex, total);
        const pName = cleanName(lastPlay.playerIndex, lastPlay.playerName);
        const isPistiHit = lastPlay.type === 'pisti' || lastPlay.type === 'jack_pisti';
        const evtText =
          lastPlay.type === 'jack_pisti'
            ? '🔥 ÇİFT PİŞTİ (+20)'
            : lastPlay.type === 'pisti'
              ? '⚡ PİŞTİ (+10)'
              : `📥 ${lastPlay.capturedCount || 0} Kartı Aldı`;
        const matchedMeta = lastPlay.matchedCard ? getCardMeta(lastPlay.matchedCard) : null;
        const nextTurnSub =
          gs === 'DEALING'
            ? "Yeni 4'er kart dağıtılıyor..."
            : gs === 'ROUND_OVER' || gs === 'GAME_OVER'
              ? 'El tamamlandı — skorlar güncellendi'
              : this.gameEngine.currentTurn === mySeat
                ? 'Masa boş — sıradaki kartı siz atın'
                : `Masa boş — sıra ${escapeHtml(cleanName(this.gameEngine.currentTurn))} oyuncusunda`;
        spotlightHtml = `
          <div class="m-pisti-spotlight captured${isPistiHit ? ' pisti-hit' : ''}">
            <div class="m-pisti-big-card ${meta.isRed ? 'red' : 'black'}${isNewPlay ? ' pop' : ''}">
              <div class="m-pisti-big-corner top">
                <span>${escapeHtml(meta.rank)}</span>
                ${getSuitSvg(meta.suitId, 'm-pisti-big-suit-sm')}
              </div>
              <div class="m-pisti-big-center">
                ${getSuitSvg(meta.suitId, 'm-pisti-big-suit-lg')}
                ${meta.court ? `<small>${escapeHtml(meta.court.toUpperCase())}</small>` : ''}
              </div>
            </div>
            <div class="m-pisti-detail">
              <div class="m-pisti-owner">${seatAvatarHtml(lastPlay.playerIndex, seatMeta.dotCls)}<span>${escapeHtml(pName)}</span></div>
              <div class="m-pisti-card-title ${meta.isRed ? 'red' : 'black'}">${escapeHtml(meta.suitName)} ${escapeHtml(meta.court || meta.rank)}</div>
              <div class="m-pisti-badges">
                <span class="m-stage-tag ${isPistiHit ? 'pisti' : 'capture'}">${evtText}</span>
                ${matchedMeta ? `<span class="m-stage-tag lead">Aldığı: ${escapeHtml(matchedMeta.suitName)} ${escapeHtml(matchedMeta.court || matchedMeta.rank)}</span>` : ''}
              </div>
              <div class="m-pisti-sub">${nextTurnSub}</div>
            </div>
          </div>
        `;
      } else {
        spotlightHtml = `
          <div class="m-pisti-spotlight empty">
            <div class="m-pisti-empty-msg">Masa boş — sıradaki kart bekleniyor</div>
          </div>
        `;
      }

      const historyItems = recentPlays.slice(-4).reverse();
      const historyHtml = historyItems
        .map((item, idx) => {
          const m = getCardMeta(item.card);
          const isOpen = item.type === 'table_open';
          const seatMeta = isOpen ? { dotCls: 'seat-open', vSeat: -1 } : this.getMobileSeatLabel(item.playerIndex, total);
          const who = isOpen ? 'Açılan' : cleanName(item.playerIndex, item.playerName);
          const visual = isOpen
            ? '<span class="m-slot-dot seat-open"></span>'
            : seatAvatarHtml(item.playerIndex, seatMeta.dotCls);
          const tag =
            item.type === 'jack_pisti'
              ? '<span class="m-hist-tag pisti">🔥+20</span>'
              : item.type === 'pisti'
                ? '<span class="m-hist-tag pisti">⚡+10</span>'
                : item.type === 'capture'
                  ? `<span class="m-hist-tag capture">📥${item.capturedCount || ''}</span>`
                  : isOpen
                    ? '<span class="m-hist-tag open">Açılan</span>'
                    : '';
          return `
            <div class="m-pisti-hist-item${idx === 0 ? ' latest' : ''}">
              <div class="m-hist-player">${visual}<span>${escapeHtml(who)}</span></div>
              <div class="m-hist-card ${m.isRed ? 'red' : 'black'}">
                ${getSuitSvg(m.suitId, 'm-hist-svg')}
                <span>${escapeHtml(m.rank)}</span>
              </div>
              <div class="m-hist-label">${escapeHtml(m.suitName)} ${escapeHtml(m.court || m.rank)}</div>
              ${tag}
            </div>
          `;
        })
        .join('');

      stage.innerHTML = `
        <div class="m-stage-header">
          <div class="m-stage-headline">${headlineHtml}</div>
          <div class="m-stage-meta">
            ${tableMeta}${deckMeta}
            <button type="button" class="m-stage-toggle" data-stage-toggle="1">${toggleLabel}</button>
          </div>
        </div>
        ${
          this.mobileStageCollapsed
            ? ''
            : `<div class="m-stage-pisti-body">${spotlightHtml}<div class="m-pisti-history">${historyHtml}</div></div>`
        }
      `;
    }

    const toggleBtn = stage.querySelector('[data-stage-toggle="1"]');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        soundFx.playButtonClick();
        this.mobileStageCollapsed = !this.mobileStageCollapsed;
        this.renderMobilePlayedStage();
      });
    }

    this._lastMobileStageKey = stageKey;
    if (lastPlay?.seq) {
      this.lastRenderedPlaySeq = lastPlay.seq;
    }
  }

  // --- LIVE PLAYED CARDS / TILES FEED (Web, Mobile & VR HUD) ---
  clearPlayedFeed() {
    this.playedFeed = [];
    this.renderPlayedCardsFeed();
  }

  recordPlayedMove(playerIndex, item, kind = 'card', overrideName = null) {
    if (!item) return;
    if (!Array.isArray(this.playedFeed)) this.playedFeed = [];
    if (this.isBatakGame() && this.playedFeed.length >= 4) {
      this.playedFeed = [];
    }
    const isMe = !overrideName && playerIndex === this.getMySeat();
    const rawName = this.gameEngine?.players?.[playerIndex]?.name || `Oyuncu ${Number(playerIndex) + 1}`;
    const name = overrideName || (isMe ? 'Siz' : String(rawName).replace(/\s*\(Bot\)/i, ''));

    let label = '';
    let colorCls = 'black';
    let suitId = null;
    if (kind === 'card') {
      const meta = getCardMeta(item);
      label = `${meta.suitName} ${meta.court || meta.rank}`;
      colorCls = meta.isRed ? 'red' : 'black';
      suitId = meta.suitId;
    } else {
      const key = String(item.colorKey || '').toUpperCase();
      colorCls = key === 'RED' ? 'red' : key === 'BLUE' ? 'blue' : key === 'BLACK' ? 'black' : 'gold';
      label = `${item.colorName || ''} ${item.isFakeOkey ? 'Sahte Okey' : item.number}`.trim();
    }

    this.playedFeed.push({ name, label, colorCls, suitId });
    const maxItems = this.currentGameType === 'PISTI' ? 3 : 4;
    while (this.playedFeed.length > maxItems) this.playedFeed.shift();
    this.renderPlayedCardsFeed();
  }

  renderPlayedCardsFeed() {
    const feed = this.dom.playedCardsFeed;
    const items = Array.isArray(this.playedFeed) ? this.playedFeed : [];
    const summary = items.map((m) => `${m.name}: ${m.label}`).join('  •  ');
    if (this.scene?.setPlayedSummary) this.scene.setPlayedSummary(summary);
    if (!feed) return;
    if (this.isMobileHandMode() && (this.isBatakGame() || this.currentGameType === 'PISTI')) {
      feed.style.display = 'none';
      return;
    }
    if (items.length === 0) {
      feed.style.display = 'none';
      feed.innerHTML = '';
      return;
    }
    const isOkey = this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101';
    const title = isOkey ? 'Son Atılan Taşlar' : 'Son Atılan Kartlar';
    feed.innerHTML =
      `<span class="played-feed-title">${title}:</span>` +
      items
        .map((m, idx) => {
          const svg = m.suitId ? getSuitSvg(m.suitId, 'played-chip-svg') : '';
          const latest = idx === items.length - 1 ? ' latest' : '';
          return `<span class="played-card-chip${latest}"><span class="played-chip-player">${escapeHtml(m.name)}</span><span class="played-chip-badge ${m.colorCls}">${svg}${escapeHtml(m.label)}</span></span>`;
        })
        .join('');
    feed.style.display = 'flex';
    feed.scrollLeft = feed.scrollWidth;
  }

  getOkeyTileHighlights() {
    const meldIds = new Set();
    const penaltyIds = new Set();
    const perIds = new Set();
    const winIds = new Set();
    const penaltyMap = new Map();

    if (!this.gameEngine || (this.currentGameType !== 'OKEY' && this.currentGameType !== 'OKEY101')) {
      return { meldIds, penaltyIds, perIds, winIds, penaltyMap };
    }

    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    if (!myPlayer || !Array.isArray(myPlayer.hand)) {
      return { meldIds, penaltyIds, perIds, winIds, penaltyMap };
    }

    if (typeof this.gameEngine.findPerTileIds === 'function') {
      const pSet = this.gameEngine.findPerTileIds(mySeat);
      if (pSet) pSet.forEach((id) => perIds.add(id));
    }

    if (this.currentGameType === 'OKEY101') {
      if (myPlayer.hasOpened && typeof this.gameEngine.findMeldableTiles === 'function') {
        this.gameEngine.findMeldableTiles(mySeat).forEach((m) => meldIds.add(m.tile.id));
      }
    } else if (this.currentGameType === 'OKEY' && typeof this.gameEngine.findWinningDiscardTiles === 'function') {
      this.gameEngine.findWinningDiscardTiles(mySeat).forEach((t) => {
        winIds.add(t.id);
        meldIds.add(t.id);
      });
    }

    if (typeof this.gameEngine.getDiscardPenaltyInfo === 'function') {
      for (const tile of myPlayer.hand) {
        const info = this.gameEngine.getDiscardPenaltyInfo(mySeat, tile);
        if (info?.willPenalize) {
          penaltyIds.add(tile.id);
          penaltyMap.set(tile.id, info);
        }
      }
    }

    return { meldIds, penaltyIds, perIds, winIds, penaltyMap };
  }

  getOkeyAvailableActions() {
    const actions = [];
    if (!this.gameEngine || (this.currentGameType !== 'OKEY' && this.currentGameType !== 'OKEY101')) {
      return actions;
    }

    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    if (!myPlayer) return actions;

    if (this.gameEngine.gameState === 'ROUND_OVER' || this.gameEngine.gameState === 'HAND_OVER') {
      if (!this.isMultiplayerGuest()) {
        actions.push({
          id: 'next_round',
          label: '▶️ Sonraki El',
          mobileCls: 'emerald',
          color: '#059669',
          onClick: () => {
            this.hideActionPanel();
            this.gameEngine?.startNewRound();
          }
        });
      }
      actions.push({
        id: 'leave_game',
        label: '🚪 Ayrıl',
        mobileCls: 'danger',
        color: '#dc2626',
        onClick: () => this.leaveCurrentGame(true)
      });
      return actions;
    }

    if (this.gameEngine.gameState !== 'PLAYING') return actions;

    const isMyTurn = this.gameEngine.currentTurn === mySeat;
    const turnPhase = this.gameEngine.turnPhase;
    const highlights = this.getOkeyTileHighlights();
    const selTile =
      this.selectedTileIndex >= 0 && Array.isArray(myPlayer.hand)
        ? myPlayer.hand[this.selectedTileIndex] || null
        : null;

    if (this.currentGameType === 'OKEY' && this.gameEngine.canDeclareGosterge?.(mySeat)) {
      actions.push({
        id: 'gosterge',
        label: '🎯 Gösterge (-1)',
        mobileCls: 'gold',
        color: '#d97706',
        onClick: () => this.dispatchOkeyDeclareGosterge()
      });
    }

    if (isMyTurn && turnPhase === 'DRAW') {
      actions.push({
        id: 'draw_stack',
        label: '🎲 Ortadan Çek',
        mobileCls: 'primary',
        color: '#2563eb',
        onClick: () => this.dispatchOkeyDrawStack()
      });
      const leftSeat = this.getLeftEngineSeat();
      const leftDiscard = this.gameEngine.discardPiles?.[leftSeat] || [];
      if (leftDiscard.length > 0) {
        const topTile = leftDiscard[leftDiscard.length - 1];
        actions.push({
          id: 'draw_discard',
          label: `📥 Yandan Al (${topTile.isFakeOkey ? 'Sahte' : topTile.number})`,
          mobileCls: 'emerald',
          color: '#15803d',
          onClick: () => this.dispatchOkeyDrawDiscard()
        });
      }
    } else if (isMyTurn && turnPhase === 'DISCARD') {
      if (this.currentGameType === 'OKEY101') {
        if (!myPlayer.hasOpened) {
          const opts = this.gameEngine.getOpeningOptions?.(mySeat);
          if (opts?.canOpenSeri) {
            actions.push({
              id: 'open_101',
              label: `🌟 El Aç (${opts.totalPoints}p)`,
              mobileCls: 'gold',
              color: '#d97706',
              onClick: () => this.dispatchOkey101Open('SERI')
            });
          }
          if (opts?.canOpenPairs) {
            actions.push({
              id: 'open_pairs',
              label: `👥 5 Çift Aç (${opts.pairCount})`,
              mobileCls: 'purple',
              color: '#9333ea',
              onClick: () => this.dispatchOkey101Open('CIFT')
            });
          }
        } else {
          const stealTargets = this.gameEngine.findReplaceableOkeyTargets?.(mySeat) || [];
          if (stealTargets.length > 0) {
            actions.push({
              id: 'steal_okey',
              label: `🃏 Okey Al (${stealTargets.length})`,
              mobileCls: 'gold',
              color: '#ca8a04',
              onClick: () => this.dispatchOkey101StealOkey()
            });
          }
          const newPers =
            myPlayer.openedType === 'CIFT'
              ? this.gameEngine.findPairsInHand?.(myPlayer.hand) || []
              : this.gameEngine.findBestPersInHand?.(myPlayer.hand) || [];
          if (newPers.length > 0) {
            actions.push({
              id: 'lay_pers',
              label: `⬇️ Per İndir (${newPers.length})`,
              mobileCls: 'primary',
              color: '#0284c7',
              onClick: () => this.dispatchOkey101LayPers()
            });
          }
          if (highlights.meldIds.size > 0) {
            const targetId = selTile && highlights.meldIds.has(selTile.id) ? selTile.id : null;
            actions.push({
              id: 'meld',
              label: targetId
                ? `✨ İşle (${selTile.isFakeOkey ? 'Sahte' : selTile.number})`
                : `✨ Taş İşle (${highlights.meldIds.size})`,
              mobileCls: 'emerald',
              color: '#059669',
              onClick: () => this.dispatchOkey101Meld(targetId)
            });
          }
        }
      } else if (this.currentGameType === 'OKEY' && highlights.winIds.size > 0) {
        const winId =
          selTile && highlights.winIds.has(selTile.id) ? selTile.id : Array.from(highlights.winIds)[0];
        const winTile = myPlayer.hand.find((t) => t.id === winId);
        actions.push({
          id: 'win_okey',
          label: winTile?.isRealOkey ? '🌟 Okeyle Bitir!' : '🏆 Eli Bitir!',
          mobileCls: 'emerald',
          color: '#059669',
          onClick: () => this.dispatchOkeyDiscard(winId)
        });
      }

      if (selTile) {
        const penInfo = highlights.penaltyMap.get(selTile.id) || { willPenalize: false };
        actions.push({
          id: 'discard_selected',
          label: penInfo.willPenalize
            ? `🚨 At (+${penInfo.penaltyPoints} CEZA)`
            : `🗑️ At (${selTile.isFakeOkey ? 'Sahte' : selTile.number})`,
          mobileCls: penInfo.willPenalize ? 'danger' : 'gold',
          color: penInfo.willPenalize ? '#dc2626' : '#b45309',
          onClick: () => this.dispatchOkeyDiscard(selTile.id)
        });
      }
    }

    return actions;
  }

  syncOkeyVRButtons() {
    if (!this.scene) return;
    if (this.currentGameType !== 'OKEY' && this.currentGameType !== 'OKEY101') return;
    const actions = this.getOkeyAvailableActions();
    if (actions.length > 0) {
      this.scene.showOkeyActionButtonsInVR(actions);
    } else {
      this.scene.clearVRButtons();
    }
  }

  render101OpenedPersWithHighlights() {
    if (!this.scene || this.currentGameType !== 'OKEY101' || !this.gameEngine) return;
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const highlightSet = new Set();

    if (this.gameEngine.gameState === 'PLAYING' && this.gameEngine.currentTurn === mySeat && this.gameEngine.turnPhase === 'DISCARD' && myPlayer?.hasOpened) {
      const selTile =
        this.selectedTileIndex >= 0 && Array.isArray(myPlayer.hand)
          ? myPlayer.hand[this.selectedTileIndex] || null
          : null;
      if (selTile) {
        (this.gameEngine.findMeldTargetsForTile?.(selTile) || []).forEach((t) => highlightSet.add(t.perIndex));
      } else {
        (this.gameEngine.findMeldableTiles?.(mySeat) || []).forEach((m) =>
          (m.targets || []).forEach((t) => highlightSet.add(t.perIndex))
        );
      }
      (this.gameEngine.findReplaceableOkeyTargets?.(mySeat) || []).forEach((r) => highlightSet.add(r.perIndex));
    }
    this.scene.render101OpenedPers(this.gameEngine.tableOpenedPers || [], Array.from(highlightSet));
  }

  handle101TablePerClick(perIndex) {
    if (this.currentGameType !== 'OKEY101' || !this.gameEngine) return;
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    if (this.gameEngine.gameState !== 'PLAYING' || this.gameEngine.currentTurn !== mySeat || this.gameEngine.turnPhase !== 'DISCARD') {
      return;
    }
    if (!myPlayer?.hasOpened) {
      this.appendLog('⚠️ Masadaki perlere taş işlemek için önce elinizi açmalısınız.');
      return;
    }

    const selTile = this.selectedTileIndex >= 0 ? myPlayer.hand[this.selectedTileIndex] : null;
    if (selTile) {
      // Check if clicking this per steals a real Okey with selTile OR melds selTile onto perIndex
      const stealTargets = this.gameEngine.findReplaceableOkeyTargets?.(mySeat) || [];
      const matchingSteal = stealTargets.find((s) => s.perIndex === perIndex && s.replacementTile.id === selTile.id);
      if (matchingSteal) {
        this.dispatchOkey101StealOkey(perIndex, selTile.id);
        return;
      }
      if (this.gameEngine.canMeldTileToPer?.(selTile, this.gameEngine.tableOpenedPers?.[perIndex])?.ok) {
        this.dispatchOkey101Meld(selTile.id, perIndex);
        return;
      }
    }

    // Fallback without needing selection: steal replaceable Okey on clicked per or meld any fitting tile onto clicked per
    const anySteal = (this.gameEngine.findReplaceableOkeyTargets?.(mySeat) || []).find((s) => s.perIndex === perIndex);
    if (anySteal) {
      this.dispatchOkey101StealOkey(perIndex, anySteal.replacementTile.id);
      return;
    }
    const meldables = this.gameEngine.findMeldableTiles?.(mySeat) || [];
    const matchMeld = meldables.find((m) => (m.targets || []).some((t) => t.perIndex === perIndex));
    if (matchMeld) {
      this.dispatchOkey101Meld(matchMeld.tile.id, perIndex);
    }
  }

  handleTileDropToPer(draggedTile, perIndex) {
    if (this.currentGameType !== 'OKEY101' || !this.gameEngine || !draggedTile) return;
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    if (!myPlayer?.hasOpened || this.gameEngine.currentTurn !== mySeat || this.gameEngine.turnPhase !== 'DISCARD') {
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      return;
    }
    const stealTargets = this.gameEngine.findReplaceableOkeyTargets?.(mySeat) || [];
    const steal = stealTargets.find((s) => s.perIndex === perIndex && s.replacementTile.id === draggedTile.id);
    if (steal) {
      this.dispatchOkey101StealOkey(perIndex, draggedTile.id);
      return;
    }
    if (this.gameEngine.canMeldTileToPer?.(draggedTile, this.gameEngine.tableOpenedPers?.[perIndex])?.ok) {
      this.dispatchOkey101Meld(draggedTile.id, perIndex);
    } else {
      this.appendLog('⚠️ Bu taş seçilen pere işlenemiyor.');
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
    }
  }

  renderMyOkeyIstaka(recIdx = -1, allowAutoSort = this.canAutoSort()) {
    const myPlayer = this.getMyPlayer();
    const highlights = this.getOkeyTileHighlights();
    if (this.scene && myPlayer) {
      this.scene.renderPlayerIstaka(myPlayer.hand || [], recIdx, allowAutoSort, highlights);
    }

    const mySeat = this.getMySeat();
    const isMyTurn =
      this.gameEngine?.gameState === 'PLAYING' &&
      this.gameEngine?.currentTurn === mySeat &&
      this.gameEngine?.turnPhase === 'DISCARD';

    if (this.currentGameType === 'OKEY101') {
      const opts =
        !myPlayer?.hasOpened && isMyTurn && this.gameEngine?.getOpeningOptions
          ? this.gameEngine.getOpeningOptions(mySeat)
          : null;
      const stealCount =
        myPlayer?.hasOpened && isMyTurn && this.gameEngine?.findReplaceableOkeyTargets
          ? this.gameEngine.findReplaceableOkeyTargets(mySeat).length
          : 0;
      const newPersCount =
        myPlayer?.hasOpened && isMyTurn
          ? (myPlayer.openedType === 'CIFT'
              ? this.gameEngine.findPairsInHand?.(myPlayer.hand)?.length || 0
              : this.gameEngine.findBestPersInHand?.(myPlayer.hand)?.length || 0)
          : 0;

      if (this.dom.btnOpen101) {
        this.dom.btnOpen101.style.display = opts?.canOpenSeri ? 'inline-flex' : 'none';
        if (opts?.canOpenSeri) this.dom.btnOpen101.innerHTML = `<span>🌟</span> El Aç (${opts.totalPoints})`;
      }
      if (this.dom.btnOpenPairs) {
        this.dom.btnOpenPairs.style.display = opts?.canOpenPairs ? 'inline-flex' : 'none';
        if (opts?.canOpenPairs) this.dom.btnOpenPairs.innerHTML = `<span>👥</span> 5 Çift Aç (${opts.pairCount})`;
      }
      if (this.dom.btnLayPers) {
        this.dom.btnLayPers.style.display = newPersCount > 0 ? 'inline-flex' : 'none';
        if (newPersCount > 0) this.dom.btnLayPers.innerHTML = `<span>⬇️</span> Per İndir (${newPersCount})`;
      }
      if (this.dom.btnStealOkey) {
        this.dom.btnStealOkey.style.display = stealCount > 0 ? 'inline-flex' : 'none';
        if (stealCount > 0) this.dom.btnStealOkey.innerHTML = `<span>🃏</span> Okey Al (${stealCount})`;
      }
      if (this.dom.btnGosterge) {
        this.dom.btnGosterge.style.display = 'none';
      }
    } else {
      if (this.dom.btnOpen101) this.dom.btnOpen101.style.display = 'none';
      if (this.dom.btnOpenPairs) this.dom.btnOpenPairs.style.display = 'none';
      if (this.dom.btnLayPers) this.dom.btnLayPers.style.display = 'none';
      if (this.dom.btnStealOkey) this.dom.btnStealOkey.style.display = 'none';
      if (this.dom.btnGosterge) {
        const canGost = this.currentGameType === 'OKEY' && Boolean(this.gameEngine?.canDeclareGosterge?.(mySeat));
        this.dom.btnGosterge.style.display = canGost ? 'inline-flex' : 'none';
      }
    }

    if (this.dom.btnMeldTiles) {
      if (this.currentGameType === 'OKEY101' && myPlayer?.hasOpened && isMyTurn && highlights.meldIds.size > 0) {
        this.dom.btnMeldTiles.style.display = 'inline-flex';
        this.dom.btnMeldTiles.innerHTML = `<span>✨</span> Taş İşle (${highlights.meldIds.size})`;
      } else if (this.currentGameType === 'OKEY' && isMyTurn && highlights.winIds.size > 0) {
        this.dom.btnMeldTiles.style.display = 'inline-flex';
        this.dom.btnMeldTiles.innerHTML = '<span>🏆</span> Eli Bitir';
      } else {
        this.dom.btnMeldTiles.style.display = 'none';
      }
    }

    this.render101OpenedPersWithHighlights();
    this.syncOkeyVRButtons();
    return highlights;
  }

  syncAiCoachVisibility() {
    const show = this.hasAIAccess() && this.aiEnabled && Boolean(this.gameEngine);
    const isMob = this.isMobileHandMode();
    if (!show) {
      if (this.dom.aiCoachPanel) this.dom.aiCoachPanel.style.display = 'none';
      if (this.dom.aiCoachMiniPill) this.dom.aiCoachMiniPill.style.display = 'none';
      return;
    }
    if (isMob && this.mobileAiCollapsed) {
      if (this.dom.aiCoachPanel) this.dom.aiCoachPanel.style.display = 'none';
      if (this.dom.aiCoachMiniPill) this.dom.aiCoachMiniPill.style.display = 'inline-flex';
    } else {
      if (this.dom.aiCoachPanel) this.dom.aiCoachPanel.style.display = 'block';
      if (this.dom.aiCoachMiniPill) this.dom.aiCoachMiniPill.style.display = 'none';
    }
  }

  // --- ADMIN / AUTHORIZED AI ADVISOR (Strictly mchtkrkmz@gmail.com or admin-granted member) ---
  updateAIAdvisor() {
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const isBatak = this.isBatakGame();
    const partnerControlActive = this.canControlPartnerNow();
    const advisedSeat = partnerControlActive ? this.getPartnerEngineSeat() : mySeat;

    if (!this.hasAIAccess() || !this.aiEnabled || !this.gameEngine) {
      this.currentAdvice = null;
      this.syncAiCoachVisibility();
      if (this.scene && myPlayer) {
        if (this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101') {
          this.renderMyOkeyIstaka(-1, this.canAutoSort());
        } else if (isBatak) {
          const isMyTurn = this.gameEngine.currentTurn === mySeat;
          const playableCards =
            isMyTurn && this.gameEngine.gameState === 'PLAYING'
              ? this.gameEngine.getLegalCards(mySeat).map((c) => c.id)
              : null;
          this.scene.renderPlayerHand(myPlayer.hand, playableCards, null);
        } else if (this.currentGameType === 'PISTI') {
          this.scene.renderPlayerHand(myPlayer.hand, null, null);
        }
      }
      this.renderMobileHandDock();
      return;
    }

    this.syncAiCoachVisibility();

    let advice = null;
    if (this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101') {
      advice = aiAdvisor.getOkeyAdvice(this.gameEngine, this.currentGameType === 'OKEY101', mySeat);
    } else if (this.currentGameType === 'PISTI') {
      advice = aiAdvisor.getPistiAdvice(this.gameEngine, mySeat);
    } else if (isBatak) {
      advice = aiAdvisor.getBatakAdvice(this.gameEngine, advisedSeat);
    }

    this.currentAdvice = advice;
    if (!advice) {
      if (this.dom.aiCoachContent) {
        this.dom.aiCoachContent.innerHTML = '<div class="ai-coach-tip">Oyun analiz ediliyor...</div>';
      }
      this.renderMobileHandDock();
      return;
    }

    if (this.dom.aiCoachContent) {
      let html = '';
      if (advice.gameType === 'OKEY' || advice.gameType === 'OKEY101') {
        const { completePers, nearPers, orphanTiles } = advice.analysis;
        html += `<div style="margin-bottom:6px;"><strong>🎯 Istaka Durumu:</strong> ${completePers.length} Hazır Per • ${nearPers.length} Bekleyen Grup • ${orphanTiles.length} Boşta Taş</div>`;
        if (advice.info101) {
          html += `<div style="margin-bottom:6px; color:#38bdf8;"><strong>📊 101 Puanı:</strong> ${advice.info101.perPoints} Puan ${advice.info101.canOpen ? '🌟 <em>(El Açabilirsiniz!)</em>' : `(Gereken: ${advice.info101.pointsLeft})`}</div>`;
        }
        if (advice.drawAdvice && this.gameEngine.turnPhase === 'DRAW' && this.gameEngine.currentTurn === mySeat) {
          html += `<div style="margin-bottom:6px; color:#22c55e;"><strong>${advice.drawAdvice.title}:</strong> ${advice.drawAdvice.text}</div>`;
        }
        if (advice.bestDiscard?.tile) {
          html += `<div style="color:#fde047;"><strong>💡 Tavsiye Atış:</strong> ${advice.bestDiscard.reason}</div>`;
        }
      } else {
        const prefix = partnerControlActive ? '<strong>🤝 Eş Eli Tavsiyesi:</strong> ' : '';
        html = `<div>${prefix}${advice.reason}</div>`;
      }
      this.dom.aiCoachContent.innerHTML = html;
    }

    if (myPlayer) {
      if (this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101') {
        const recIdx = advice.bestDiscard ? advice.bestDiscard.index : -1;
        this.renderMyOkeyIstaka(recIdx, this.canAutoSort());
      } else if (this.currentGameType === 'PISTI') {
        this.scene.renderPlayerHand(myPlayer.hand, null, advice.recommendedCard?.id || null);
      } else if (isBatak) {
        const isMyTurn = this.gameEngine.currentTurn === mySeat;
        const playableCards =
          isMyTurn && this.gameEngine.gameState === 'PLAYING'
            ? this.gameEngine.getLegalCards(mySeat).map((c) => c.id)
            : null;
        this.scene.renderPlayerHand(
          myPlayer.hand,
          playableCards,
          partnerControlActive ? null : advice.recommendedCard?.id || null
        );
      }
    }
    this.renderMobileHandDock();
  }

  applyAIRecommendation() {
    if (!this.hasAIAccess() || !this.currentAdvice || !this.gameEngine) return;
    const mySeat = this.getMySeat();

    if (this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101') {
      if (this.gameEngine.currentTurn !== mySeat) return;
      if (this.gameEngine.turnPhase === 'DRAW') {
        if (this.currentAdvice.drawAdvice?.recommendedSource === 'DISCARD') {
          this.dispatchOkeyDrawDiscard();
        } else {
          this.dispatchOkeyDrawStack();
        }
      } else if (this.gameEngine.turnPhase === 'DISCARD' && this.currentAdvice.bestDiscard?.tile) {
        this.dispatchOkeyDiscard(this.currentAdvice.bestDiscard.tile.id);
      }
    } else if (this.currentGameType === 'PISTI') {
      if (this.gameEngine.currentTurn === mySeat && this.currentAdvice.recommendedCard) {
        this.dispatchPlayCard(this.currentAdvice.recommendedCard.id);
      }
    } else if (this.isBatakGame()) {
      if (this.gameEngine.gameState === 'BIDDING' && this.gameEngine.bidTurn === mySeat) {
        this.dispatchBatakBid(this.currentAdvice.recommendedBid || 0);
        this.hideActionPanel();
      } else if (this.gameEngine.gameState === 'PLAYING') {
        if (this.canControlPartnerNow() && this.currentAdvice.recommendedCard) {
          this.dispatchPlayCardForSeat(this.getPartnerEngineSeat(), this.currentAdvice.recommendedCard.id);
        } else if (this.gameEngine.currentTurn === mySeat && this.currentAdvice.recommendedCard) {
          this.dispatchPlayCard(this.currentAdvice.recommendedCard.id);
        }
      }
    }
  }

  // --- OKEY DISCARDS HELPER (PERSPECTIVE ROTATED) ---
  renderOkeyDiscardsHelper() {
    if (!this.gameEngine || !this.gameEngine.discardPiles) return;
    const mySeat = this.getMySeat();
    const leftEngineSeat = this.getLeftEngineSeat();
    const canDrawLeft =
      this.gameEngine.currentTurn === mySeat &&
      this.gameEngine.turnPhase === 'DRAW' &&
      this.gameEngine.discardPiles[leftEngineSeat]?.length > 0;
    const visualDiscards = this.toVisualArray(this.gameEngine.discardPiles).map((p) => p || []);
    this.scene.renderOkeyDiscards(visualDiscards, canDrawLeft);
  }

  // --- 101 OKEY ---
  startOkey101Game() {
    this.resetActiveEngine();
    this.currentGameType = 'OKEY101';
    this.dom.hudGameName.textContent = '101 Okey (Yüzbir)';
    this.dom.trumpContainer.style.display = 'flex';
    this.dom.trumpInfoLabel.textContent = 'Okey';
    this.updateGameControls('OKEY101');

    this.scene.setGameModeView('OKEY101');
    soundFx.playOkeyTilesShuffle();

    const seatedPlayers = this.getActiveSeatedPlayers(4);
    this.scene.updateTableAvatars(this.toVisualArray(seatedPlayers));

    this.gameEngine = new Okey101GameEngine(3);
    this.gameEngine.initPlayers(seatedPlayers);
    this.gameEngine.onEvent((event, data) => this.handleOkey101Event(event, data));
    this.gameEngine.startNewMatch();
  }

  handleOkey101Event(event, data) {
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();

    if (event === 'log') {
      this.appendLog(data.message);
    } else if (event === 'deal_complete') {
      this.clearPlayedFeed();
      this.autoSortOkeyOnDraw = true;
      this.okeySortMode = 'RUNS';
      if (myPlayer?.hand) arrangeHandTilesOnIstaka(myPlayer.hand, true);
      const okey = data.okeyInfo;
      this.dom.hudTrump.innerHTML = `<span style="color:${okey.colorHex}">★ ${okey.colorName} ${okey.number}</span>`;
      this.renderMyOkeyIstaka(-1, true);
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.scene.renderCenterOkeyStack(data.drawStackCount, data.gosterge);
      this.renderOkeyDiscardsHelper();
      this.scene.render101OpenedPers(this.gameEngine.tableOpenedPers);
      this.updateOkey101HUD('Taşlar Dağıtıldı (21 Taş)');
      soundFx.playOkeyTileClick(1.0);
      if (this.gameEngine.currentTurn === mySeat) {
        this.updateOkey101HUD('🌟 SIRA SİZDE! İstiyorsanız el açın veya taş atın.');
        this.showOkey101DrawUI(false);
      }
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'deal_complete' });
    } else if (event === 'tile_drawn') {
      soundFx.playOkeyTileSlide();
      if (data.playerIndex === mySeat && this.autoSortOkeyOnDraw) {
        this.applyActiveOkeySort(false);
      } else {
        this.renderMyOkeyIstaka(-1, false);
      }
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.scene.renderCenterOkeyStack(this.gameEngine.drawStack.length, this.gameEngine.gostergeTile);
      this.renderOkeyDiscardsHelper();

      if (data.playerIndex === mySeat && myPlayer) {
        const opts = this.gameEngine.getOpeningOptions?.(mySeat) || { totalPoints: 0, canOpenSeri: false, canOpenPairs: false, pairCount: 0 };
        const canOpen = Boolean(opts.canOpenSeri || opts.canOpenPairs);
        const hintParts = [];
        if (opts.canOpenSeri) hintParts.push(`101 Aç (${opts.totalPoints}p)`);
        if (opts.canOpenPairs) hintParts.push(`5 Çift (${opts.pairCount})`);
        this.updateOkey101HUD(
          `🌟 Taş çektiniz. Per: ${opts.totalPoints}p / Çift: ${opts.pairCount}${hintParts.length ? ` • ${hintParts.join(' veya ')}` : ''}`
        );
        this.showOkey101DiscardUI(canOpen);
      } else {
        this.updateOkey101HUD(`${this.gameEngine.players[data.playerIndex]?.name} taş çekti.`);
      }
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'tile_drawn', playerIndex: data.playerIndex });
    } else if (event === 'hand_opened') {
      soundFx.playTrumpFanfare();
      this.triggerVictoryCelebration(0.5);
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.updateOkey101HUD(
        data.mode === 'CIFT'
          ? `${this.gameEngine.players[data.playerIndex]?.name} 5 ÇİFT İLE ELİNİ AÇTI!`
          : `${this.gameEngine.players[data.playerIndex]?.name} ELİNİ AÇTI (${data.totalPoints} Puan)!`
      );
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'hand_opened', playerIndex: data.playerIndex, mode: data.mode });
    } else if (event === 'pers_laid_down') {
      soundFx.playOkeyTileSlide();
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.updateOkey101HUD(`${this.gameEngine.players[data.playerIndex]?.name} masaya yeni per indirdi!`);
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'pers_laid_down', playerIndex: data.playerIndex });
    } else if (event === 'okey_stolen') {
      soundFx.playPistiChime();
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.updateOkey101HUD(`🌟 ${this.gameEngine.players[data.playerIndex]?.name} yerdeki OKEY'i aldı!`);
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'okey_stolen', playerIndex: data.playerIndex });
    } else if (event === 'tile_melded') {
      soundFx.playOkeyTileSlide();
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.updateOkey101HUD(`${this.gameEngine.players[data.playerIndex]?.name} pere taş işledi!`);
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'tile_melded', playerIndex: data.playerIndex, tile: data.tile });
    } else if (event === 'penalty_incurred') {
      soundFx.playButtonClick();
      this.updateOkey101HUD(`🚨 ${this.gameEngine.players[data.playerIndex]?.name}: +${data.points} Ceza!`);
      if (data.playerIndex === mySeat && !this.scene?.isVRActive) {
        this.appendLog(`🚨 CEZA (+${data.points} Puan): ${data.reason}`);
      }
      this.updateOkey101HUD();
      this.syncHostStateToGuests({
        type: 'penalty_incurred',
        playerIndex: data.playerIndex,
        points: data.points,
        reason: data.reason,
      });
    } else if (event === 'tile_discarded') {
      this.recordPlayedMove(data.playerIndex, data.tile, 'tile');
      const vSeat = this.toVisualSeat(data.playerIndex, 4);
      this.scene.animateTileDiscard(data.tile, vSeat, () => this.renderOkeyDiscardsHelper());
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'tile_discarded', playerIndex: data.playerIndex, tile: data.tile });
    } else if (event === 'turn_changed') {
      this.renderOkeyDiscardsHelper();
      const isMyTurn = data.currentTurn === mySeat;
      if (isMyTurn) {
        this.updateOkey101HUD('🌟 SIRA SİZDE! Ortadan veya yandan taş çekin.');
        this.showOkey101DrawUI(true);
      } else {
        this.updateOkey101HUD(`${this.gameEngine.players[data.currentTurn]?.name} düşünüyor...`);
        this.hideActionPanel();
      }
      this.syncOkeyVRButtons();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'turn_changed', currentTurn: data.currentTurn });
    } else if (event === 'round_ended') {
      this.updateOkey101HUD('101 Eli Tamamlandı! Cezalar hesaplandı.');
      this.renderMyOkeyIstaka(-1, false);
      this.showRoundEndUI('101 Okey Eli Tamamlandı — Cezalar Yazboza İşlendi');
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'round_ended' });
    } else if (event === 'match_winner') {
      this.updateOkey101HUD(`👑 101 ŞAMPİYONU: ${data.winner.name}`);
      soundFx.playOkeyWinSlam();
      this.triggerVictoryCelebration(1.0);
      this.showGameOverModal({
        winnerName: data.winner.name,
        details: `101 Okey Karşılaşması Tamamlandı! Şampiyon: ${data.winner.name} (Ceza Puanı: ${data.winner.totalPenalty ?? 0})`,
        gameType: 'OKEY101',
      });
      this.syncHostStateToGuests({ type: 'match_winner', winner: data.winner });
    }
  }

  showOkey101DrawUI(canDraw) {
    const myPlayer = this.getMyPlayer();
    const leftSeat = this.getLeftEngineSeat();
    const leftDiscard = this.gameEngine.discardPiles[leftSeat] || [];
    const canDrawDiscard = canDraw && leftDiscard.length > 0;
    const topTile = canDrawDiscard ? leftDiscard[leftDiscard.length - 1] : null;
    const topTileName = topTile ? `${topTile.colorName} ${topTile.number || 'Sahte'}` : '';

    this.dom.actionTitle.textContent = '101 Okey Hamle Seçin:';
    this.dom.actionButtonsContainer.innerHTML = '';

    if (canDraw) {
      const drawStackBtn = document.createElement('button');
      drawStackBtn.className = 'action-chip';
      drawStackBtn.textContent = '🎲 Ortadan Taş Çek';
      drawStackBtn.onclick = () => this.dispatchOkeyDrawStack();
      this.dom.actionButtonsContainer.appendChild(drawStackBtn);

      if (canDrawDiscard && topTile) {
        const drawDiscardBtn = document.createElement('button');
        drawDiscardBtn.className = 'action-chip';
        drawDiscardBtn.style.background = '#15803d';
        drawDiscardBtn.textContent = `📥 Yandan Al (${topTileName})`;
        drawDiscardBtn.onclick = () => this.dispatchOkeyDrawDiscard();
        this.dom.actionButtonsContainer.appendChild(drawDiscardBtn);
      }
    }

    const opts = myPlayer && this.gameEngine.getOpeningOptions
      ? this.gameEngine.getOpeningOptions(this.getMySeat())
      : { totalPoints: 0, canOpenSeri: false, canOpenPairs: false, pairCount: 0 };

    if (opts.canOpenSeri) {
      const openHandBtn = document.createElement('button');
      openHandBtn.className = 'action-chip';
      openHandBtn.style.background = '#d97706';
      openHandBtn.textContent = `🌟 Elini Aç (${opts.totalPoints} Puan)`;
      openHandBtn.onclick = () => this.dispatchOkey101Open('SERI');
      this.dom.actionButtonsContainer.appendChild(openHandBtn);
    }

    if (opts.canOpenPairs) {
      const openPairsBtn = document.createElement('button');
      openPairsBtn.className = 'action-chip';
      openPairsBtn.style.background = '#7e22ce';
      openPairsBtn.textContent = `👥 5 Çift İle Aç (${opts.pairCount})`;
      openPairsBtn.onclick = () => this.dispatchOkey101Open('CIFT');
      this.dom.actionButtonsContainer.appendChild(openPairsBtn);
    }

    if (this.isMobileHandMode()) {
      this.hideActionPanel();
    } else if (this.dom.actionButtonsContainer.children.length > 0) {
      this.dom.actionPanel.classList.add('show');
    }

    this.syncOkeyVRButtons();
  }

  showOkey101DiscardUI(canOpen) {
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const opts =
      !myPlayer?.hasOpened && this.gameEngine?.getOpeningOptions
        ? this.gameEngine.getOpeningOptions(mySeat)
        : { canOpenSeri: false, canOpenPairs: false, totalPoints: 0, pairCount: 0 };
    const stealTargets =
      myPlayer?.hasOpened && this.gameEngine?.findReplaceableOkeyTargets
        ? this.gameEngine.findReplaceableOkeyTargets(mySeat)
        : [];
    const newPersCount =
      myPlayer?.hasOpened
        ? (myPlayer.openedType === 'CIFT'
            ? this.gameEngine.findPairsInHand?.(myPlayer.hand)?.length || 0
            : this.gameEngine.findBestPersInHand?.(myPlayer.hand)?.length || 0)
        : 0;
    const meldables =
      myPlayer?.hasOpened && this.gameEngine?.findMeldableTiles
        ? this.gameEngine.findMeldableTiles(mySeat)
        : [];
    this.dom.actionTitle.textContent =
      meldables.length > 0
        ? `Istakadan ${meldables.length} taş işlenebilir veya atılacak taşı seçin:`
        : 'Istakadan Atılacak Taşı Seçin (veya sağdaki tepsiye sürükleyin):';
    this.dom.actionButtonsContainer.innerHTML = '';

    if (opts.canOpenSeri || (canOpen && !opts.canOpenPairs)) {
      const openHandBtn = document.createElement('button');
      openHandBtn.className = 'action-chip';
      openHandBtn.style.background = '#d97706';
      openHandBtn.textContent = `🌟 Elini Aç (${opts.totalPoints || 101} Puan)`;
      openHandBtn.onclick = () => this.dispatchOkey101Open('SERI');
      this.dom.actionButtonsContainer.appendChild(openHandBtn);
    }

    if (opts.canOpenPairs) {
      const openPairsBtn = document.createElement('button');
      openPairsBtn.className = 'action-chip';
      openPairsBtn.style.background = '#7e22ce';
      openPairsBtn.textContent = `👥 5 Çift Aç (${opts.pairCount})`;
      openPairsBtn.onclick = () => this.dispatchOkey101Open('CIFT');
      this.dom.actionButtonsContainer.appendChild(openPairsBtn);
    }

    if (stealTargets.length > 0) {
      const stealBtn = document.createElement('button');
      stealBtn.className = 'action-chip';
      stealBtn.style.background = '#ca8a04';
      stealBtn.textContent = `🃏 Yerdeki Okeyi Al (${stealTargets.length})`;
      stealBtn.onclick = () => this.dispatchOkey101StealOkey();
      this.dom.actionButtonsContainer.appendChild(stealBtn);
    }

    if (newPersCount > 0) {
      const layBtn = document.createElement('button');
      layBtn.className = 'action-chip';
      layBtn.style.background = '#0284c7';
      layBtn.textContent = `⬇️ Yeni Per İndir (${newPersCount})`;
      layBtn.onclick = () => this.dispatchOkey101LayPers();
      this.dom.actionButtonsContainer.appendChild(layBtn);
    }

    if (meldables.length > 0) {
      const meldBtn = document.createElement('button');
      meldBtn.className = 'action-chip';
      meldBtn.style.background = '#059669';
      meldBtn.textContent = `✨ İşlenecek Taşları İşle (${meldables.length})`;
      meldBtn.onclick = () => this.dispatchOkey101Meld(null);
      this.dom.actionButtonsContainer.appendChild(meldBtn);
    }

    if (this.hasAIAccess()) {
      const sortAiBtn = document.createElement('button');
      sortAiBtn.className = 'action-chip ai-btn';
      sortAiBtn.textContent = '🧠 AI Akıllı Diz';
      sortAiBtn.onclick = () => this.sortHandAI();
      this.dom.actionButtonsContainer.appendChild(sortAiBtn);
    }

    if (this.canAutoSort()) {
      const sortRunsBtn = document.createElement('button');
      sortRunsBtn.className = 'action-chip';
      sortRunsBtn.textContent = '📐 Seri Diz';
      sortRunsBtn.onclick = () => this.sortHandRuns();
      this.dom.actionButtonsContainer.appendChild(sortRunsBtn);
    }

    if (this.isMobileHandMode()) {
      this.hideActionPanel();
    } else if (this.dom.actionButtonsContainer.children.length > 0) {
      this.dom.actionPanel.classList.add('show');
    } else {
      this.dom.actionPanel.classList.remove('show');
    }

    this.syncOkeyVRButtons();
  }

  updateOkey101HUD(customStatus = null) {
    const p = this.gameEngine.players;
    const mySeat = this.getMySeat();
    const scores = p.map((player) => ({
      name: player.name,
      opened: player.hasOpened,
      score: player.totalPenalty,
    }));

    const status =
      customStatus || (this.gameEngine.currentTurn === mySeat ? 'Sıra Sizde!' : `${p[this.gameEngine.currentTurn]?.name} Oynuyor`);
    this.dom.hudStatus.textContent = status;

    const advice = this.hasAIAccess() && this.aiEnabled ? this.currentAdvice : null;
    this.scene.updateHUD({
      title: `101 OKEY (${this.gameEngine.currentHand}/${this.gameEngine.totalHands}. El)`,
      status,
      trump: null,
      okeyTile: this.gameEngine.okeyTileInfo,
      currentTurn: this.toVisualSeat(this.gameEngine.currentTurn, 4),
      scores,
      aiAdvice: advice?.bestDiscard
        ? `Tavsiye: ${advice.bestDiscard.tile.colorName} ${advice.bestDiscard.tile.number} Atın`
        : advice?.info101?.tip || null,
      aiDetail: advice?.bestDiscard?.reason || null,
    });
    this.renderScoreboard();
  }

  // --- KLASİK OKEY ---
  startOkeyGame() {
    this.resetActiveEngine();
    this.currentGameType = 'OKEY';
    this.dom.hudGameName.textContent = 'Klasik Okey';
    this.dom.trumpContainer.style.display = 'flex';
    this.dom.trumpInfoLabel.textContent = 'Okey';
    this.updateGameControls('OKEY');

    this.scene.setGameModeView('OKEY');
    soundFx.playOkeyTilesShuffle();

    const seatedPlayers = this.getActiveSeatedPlayers(4);
    this.scene.updateTableAvatars(this.toVisualArray(seatedPlayers));

    this.gameEngine = new OkeyGameEngine('KLASIK', 20);
    this.gameEngine.initPlayers(seatedPlayers);
    this.gameEngine.onEvent((event, data) => this.handleOkeyEvent(event, data));
    this.gameEngine.startNewMatch();
  }

  handleOkeyEvent(event, data) {
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();

    if (event === 'log') {
      this.appendLog(data.message);
    } else if (event === 'deal_complete') {
      this.clearPlayedFeed();
      this.autoSortOkeyOnDraw = true;
      this.okeySortMode = 'RUNS';
      if (myPlayer?.hand) arrangeHandTilesOnIstaka(myPlayer.hand, true);
      const okey = data.okeyInfo;
      this.dom.hudTrump.innerHTML = `<span style="color:${okey.colorHex}">★ ${okey.colorName} ${okey.number}</span>`;
      this.renderMyOkeyIstaka(-1, true);
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.scene.renderCenterOkeyStack(data.drawStackCount, data.gosterge);
      this.renderOkeyDiscardsHelper();
      this.updateOkeyHUD('Taşlar Dağıtıldı');
      soundFx.playOkeyTileClick(1.0);
      if (this.gameEngine.currentTurn === mySeat) {
        this.updateOkeyHUD('🌟 SIRA SİZDE! Istakanızdan atılacak taşı seçin veya sağa sürükleyin.');
      }
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'deal_complete' });
    } else if (event === 'tile_drawn') {
      soundFx.playOkeyTileSlide();
      if (data.playerIndex === mySeat && this.autoSortOkeyOnDraw) {
        this.applyActiveOkeySort(false);
      } else {
        this.renderMyOkeyIstaka(-1, false);
      }
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.scene.renderCenterOkeyStack(this.gameEngine.drawStack.length, this.gameEngine.gostergeTile);
      this.renderOkeyDiscardsHelper();

      if (data.playerIndex === mySeat) {
        this.updateOkeyHUD('🌟 Taş çektiniz. Istakadan atılacak taşı seçin veya sağa sürükleyin.');
        this.hideActionPanel();
      } else {
        this.updateOkeyHUD(`${this.gameEngine.players[data.playerIndex]?.name} taş çekti.`);
      }
      this.syncOkeyVRButtons();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'tile_drawn', playerIndex: data.playerIndex });
    } else if (event === 'gosterge_declared') {
      soundFx.playTrumpFanfare();
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.updateOkeyHUD(`🎯 ${this.gameEngine.players[data.playerIndex]?.name} GÖSTERGE YAPTI (-1)!`);
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'gosterge_declared', playerIndex: data.playerIndex });
    } else if (event === 'penalty_incurred') {
      soundFx.playButtonClick();
      this.updateOkeyHUD(`🚨 ${this.gameEngine.players[data.playerIndex]?.name}: +${data.points} Ceza!`);
      if (data.playerIndex === mySeat && !this.scene?.isVRActive) {
        this.appendLog(`🚨 CEZA (+${data.points} Puan): ${data.reason}`);
      }
      this.syncHostStateToGuests({
        type: 'penalty_incurred',
        playerIndex: data.playerIndex,
        points: data.points,
        reason: data.reason,
      });
    } else if (event === 'tile_discarded') {
      this.recordPlayedMove(data.playerIndex, data.tile, 'tile');
      const vSeat = this.toVisualSeat(data.playerIndex, 4);
      this.scene.animateTileDiscard(data.tile, vSeat, () => this.renderOkeyDiscardsHelper());
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.scene.renderOpponentIstakas(this.toVisualArray(this.gameEngine.players));
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'tile_discarded', playerIndex: data.playerIndex, tile: data.tile });
    } else if (event === 'turn_changed') {
      this.renderOkeyDiscardsHelper();
      const isMyTurn = data.currentTurn === mySeat;
      if (isMyTurn) {
        this.updateOkeyHUD('🌟 SIRA SİZDE! Ortadan veya yandan taş çekin.');
        this.showOkeyDrawUI();
      } else {
        this.updateOkeyHUD(`${this.gameEngine.players[data.currentTurn]?.name} düşünüyor...`);
        this.hideActionPanel();
        this.syncOkeyVRButtons();
      }
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'turn_changed', currentTurn: data.currentTurn });
    } else if (event === 'round_ended') {
      this.updateOkeyHUD('El Tamamlandı!');
      this.renderMyOkeyIstaka(-1, false);
      this.showRoundEndUI('Okey Eli Tamamlandı — Skorlar Yazboza İşlendi');
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'round_ended' });
    } else if (event === 'match_winner') {
      this.updateOkeyHUD(`👑 ŞAMPİYON: ${data.winner.name}`);
      soundFx.playOkeyWinSlam();
      this.triggerVictoryCelebration(1.0);
      this.showGameOverModal({
        winnerName: data.winner.name,
        details: `Klasik Okey Karşılaşması Tamamlandı! Şampiyon: ${data.winner.name}`,
        gameType: 'OKEY',
      });
      this.syncHostStateToGuests({ type: 'match_winner', winner: data.winner });
    }
  }

  showOkeyDrawUI() {
    const leftSeat = this.getLeftEngineSeat();
    const leftDiscard = this.gameEngine.discardPiles[leftSeat] || [];
    const canDrawDiscard = leftDiscard.length > 0;
    const topTile = canDrawDiscard ? leftDiscard[leftDiscard.length - 1] : null;

    this.dom.actionTitle.textContent = 'Hamle Seçin:';
    this.dom.actionButtonsContainer.innerHTML = '';

    const drawStackBtn = document.createElement('button');
    drawStackBtn.className = 'action-chip';
    drawStackBtn.textContent = '🎲 Ortadan Taş Çek';
    drawStackBtn.onclick = () => this.dispatchOkeyDrawStack();
    this.dom.actionButtonsContainer.appendChild(drawStackBtn);

    if (canDrawDiscard && topTile) {
      const drawDiscardBtn = document.createElement('button');
      drawDiscardBtn.className = 'action-chip';
      drawDiscardBtn.style.background = '#15803d';
      drawDiscardBtn.textContent = `📥 Yandan Al (${topTile.colorName} ${topTile.number || 'Sahte'})`;
      drawDiscardBtn.onclick = () => this.dispatchOkeyDrawDiscard();
      this.dom.actionButtonsContainer.appendChild(drawDiscardBtn);
    }

    if (this.gameEngine.canDeclareGosterge?.(this.getMySeat())) {
      const gostBtn = document.createElement('button');
      gostBtn.className = 'action-chip';
      gostBtn.style.background = '#d97706';
      gostBtn.textContent = '🎯 Gösterge Yap (-1)';
      gostBtn.onclick = () => this.dispatchOkeyDeclareGosterge();
      this.dom.actionButtonsContainer.appendChild(gostBtn);
    }

    if (this.isMobileHandMode()) {
      this.hideActionPanel();
    } else {
      this.dom.actionPanel.classList.add('show');
    }

    this.syncOkeyVRButtons();
  }

  // --- ISTAKA ARRANGEMENT & REAL-LIFE DRAG-DROP ---
  sortHandAI() {
    if (!this.hasAIAccess()) return;
    const player = this.getMyPlayer();
    if (!player) return;
    const is101 = this.currentGameType === 'OKEY101';
    const advice = aiAdvisor.getOkeyAdvice(this.gameEngine, is101, this.getMySeat());
    if (!advice?.analysis) return;

    const { completePers, nearPers, orphanTiles, okeys } = advice.analysis;
    const newHand = [];
    okeys.forEach((t) => newHand.push(t));
    completePers.forEach((per) =>
      per.tiles.forEach((t) => {
        if (!newHand.some((h) => h.id === t.id)) newHand.push(t);
      })
    );
    nearPers.forEach((np) =>
      np.tiles.forEach((t) => {
        if (!newHand.some((h) => h.id === t.id)) newHand.push(t);
      })
    );
    orphanTiles.forEach((t) => {
      if (!newHand.some((h) => h.id === t.id)) newHand.push(t);
    });
    player.hand.forEach((t) => {
      if (!newHand.some((h) => h.id === t.id)) newHand.push(t);
    });

    player.hand = newHand;
    arrangeHandTilesOnIstaka(player.hand, true);
    this.setSelectedTile(-1);
    this.renderMyOkeyIstaka(-1, true);
    soundFx.playOkeyTileSlide();
    soundFx.playOkeyStoneClack(0.8);
    this.updateAIAdvisor();
    this.appendLog('🧠 Yapay Zeka taşları hazır perler ve bekleyen gruplara göre akıllıca dizdi.');
  }

  loadPhotoDemoIstaka() {
    if (!this.hasAIAccess()) return;
    const player = this.getMyPlayer();
    if (!player) return;
    const demoHand = createPhotoDemoHand();
    player.hand = demoHand;
    this.setSelectedTile(-1);
    this.renderMyOkeyIstaka(-1, true);
    soundFx.playOkeyTilesShuffle();
    this.appendLog('📸 Örnek ıstaka dizilimi yüklendi!');
    this.updateAIAdvisor();
  }

  applyActiveOkeySort(withLog = false) {
    if (this.okeySortMode === 'PAIRS') this.sortHandPairs(withLog);
    else if (this.okeySortMode === 'COLOR') this.sortHandByColor(withLog);
    else if (this.okeySortMode === 'NUMBER') this.sortHandByNumber(withLog);
    else this.sortHandRuns(withLog);
  }

  sortHandRuns(withLog = true) {
    if (!this.canAutoSort()) return;
    const player = this.getMyPlayer();
    if (!player) return;
    this.okeySortMode = 'RUNS';
    arrangeHandTilesOnIstaka(player.hand, true);
    this.setSelectedTile(-1);
    this.renderMyOkeyIstaka(-1, true);
    this.renderMobileHandDock();
    soundFx.playOkeyTileSlide();
    soundFx.playOkeyStoneClack(0.8);
    if (withLog) this.appendLog('📐 Taşlar serilere ve perlere göre düzenli olarak dizildi.');
    if (withLog) this.updateAIAdvisor();
  }

  sortHandByColor(withLog = true) {
    if (!this.canAutoSort()) return;
    const player = this.getMyPlayer();
    if (!player || !Array.isArray(player.hand) || player.hand.length === 0) return;
    this.okeySortMode = 'COLOR';

    const colorOrder = { RED: 0, BLACK: 1, BLUE: 2, YELLOW: 3, FAKE: 4 };
    player.hand.sort((a, b) => {
      if (a.isRealOkey && !b.isRealOkey) return -1;
      if (b.isRealOkey && !a.isRealOkey) return 1;
      const cA = colorOrder[a.colorKey] ?? 4;
      const cB = colorOrder[b.colorKey] ?? 4;
      if (cA !== cB) return cA - cB;
      return (a.number || 0) - (b.number || 0);
    });

    // Place by color blocks across top and bottom tiers cleanly (keep 1-slot gaps when space permits)
    const groups = [];
    let currentKey = null;
    player.hand.forEach((tile) => {
      const k = tile.isRealOkey ? 'OKEY' : tile.colorKey || 'FAKE';
      if (k !== currentKey) {
        groups.push([]);
        currentKey = k;
      }
      groups[groups.length - 1].push(tile);
    });

    let tier = 0;
    let slot = 0;
    const totalWithGaps = player.hand.length + Math.max(0, groups.length - 1);
    const useGaps = totalWithGaps <= ISTAKA_SLOTS_PER_TIER * 2;
    groups.forEach((grp, gIdx) => {
      if (useGaps && gIdx > 0 && slot > 0 && slot + grp.length > ISTAKA_SLOTS_PER_TIER && tier === 0) {
        tier = 1;
        slot = 0;
      }
      grp.forEach((t) => {
        if (slot >= ISTAKA_SLOTS_PER_TIER && tier === 0) {
          tier = 1;
          slot = 0;
        }
        t._istakaTier = tier;
        t._istakaSlot = Math.min(ISTAKA_SLOTS_PER_TIER - 1, slot++);
      });
      if (useGaps && gIdx < groups.length - 1 && slot < ISTAKA_SLOTS_PER_TIER) {
        slot++;
      }
    });

    this.setSelectedTile(-1);
    this.renderMyOkeyIstaka(-1, false);
    soundFx.playOkeyTileSlide();
    soundFx.playOkeyStoneClack(0.8);
    this.renderMobileHandDock();
    if (withLog) this.appendLog('🎨 Taşlar renk ve sayı sırasına göre dizildi.');
  }

  sortHandByNumber(withLog = true) {
    if (!this.canAutoSort()) return;
    const player = this.getMyPlayer();
    if (!player || !Array.isArray(player.hand) || player.hand.length === 0) return;
    this.okeySortMode = 'NUMBER';
    sortHandTilesByNumber(player.hand);
    this.setSelectedTile(-1);
    this.renderMyOkeyIstaka(-1, false);
    soundFx.playOkeyTileSlide();
    soundFx.playOkeyStoneClack(0.8);
    this.renderMobileHandDock();
    if (withLog) this.appendLog('🔢 Taşlar 1-13 sayı sırasına göre dizildi.');
  }

  sortHandPairs(withLog = true) {
    if (!this.canAutoSort()) return;
    const player = this.getMyPlayer();
    if (!player) return;
    this.okeySortMode = 'PAIRS';
    player.hand.sort((a, b) => {
      if (a.isRealOkey) return -1;
      if (b.isRealOkey) return 1;
      if (a.number !== b.number) return a.number - b.number;
      return (a.colorKey || '').localeCompare(b.colorKey || '');
    });

    const pairs = [];
    const singles = [];
    const used = new Set();
    for (let i = 0; i < player.hand.length; i++) {
      if (used.has(i)) continue;
      if (i + 1 < player.hand.length && !used.has(i + 1) && player.hand[i].number === player.hand[i + 1].number) {
        pairs.push([player.hand[i], player.hand[i + 1]]);
        used.add(i);
        used.add(i + 1);
      } else {
        singles.push(player.hand[i]);
        used.add(i);
      }
    }

    let t0 = 0;
    let t1 = 0;
    pairs.forEach((pair, pIdx) => {
      const preferTop = pIdx % 2 === 0;
      if (preferTop && t0 + 2 <= ISTAKA_SLOTS_PER_TIER) {
        pair[0]._istakaTier = 0;
        pair[0]._istakaSlot = t0++;
        pair[1]._istakaTier = 0;
        pair[1]._istakaSlot = t0++;
        if (t0 < ISTAKA_SLOTS_PER_TIER) t0++;
      } else if (t1 + 2 <= ISTAKA_SLOTS_PER_TIER) {
        pair[0]._istakaTier = 1;
        pair[0]._istakaSlot = t1++;
        pair[1]._istakaTier = 1;
        pair[1]._istakaSlot = t1++;
        if (t1 < ISTAKA_SLOTS_PER_TIER) t1++;
      } else {
        singles.push(pair[0], pair[1]);
      }
    });

    singles.forEach((t) => {
      if (t0 < ISTAKA_SLOTS_PER_TIER) {
        t._istakaTier = 0;
        t._istakaSlot = t0++;
      } else {
        t._istakaTier = 1;
        t._istakaSlot = Math.min(ISTAKA_SLOTS_PER_TIER - 1, t1++);
      }
    });

    this.setSelectedTile(-1);
    this.renderMyOkeyIstaka(-1, true);
    this.renderMobileHandDock();
    soundFx.playOkeyTileSlide();
    if (withLog) this.updateAIAdvisor();
    if (withLog) this.appendLog('👥 Taşlar sayılara ve çiftlere göre aralıklı dizildi.');
  }

  handleTileDropToSlot(draggedTile, targetTier, targetSlot) {
    const player = this.getMyPlayer();
    if (!player) return;
    const tileObj = draggedTile || player.hand[this.selectedTileIndex];
    if (!tileObj) return;

    const moved = moveTileToIstakaSlot(player.hand, tileObj.id, targetTier, targetSlot);
    if (moved) {
      this.autoSortOkeyOnDraw = false;
      this.setSelectedTile(-1);
      this.renderMyOkeyIstaka(-1, false);
      soundFx.playOkeyTileSlide();
      soundFx.playOkeyStoneClack(0.7);
      this.hideActionPanel();
      this.updateAIAdvisor();
    }
  }

  handleTileDropToDiscard(draggedTile) {
    const player = this.getMyPlayer();
    if (!player) return;
    const tileObj = draggedTile || player.hand[this.selectedTileIndex];
    if (!tileObj) return;

    const mySeat = this.getMySeat();
    if (this.gameEngine.currentTurn === mySeat && this.gameEngine.turnPhase === 'DISCARD') {
      this.dispatchOkeyDiscard(tileObj.id);
    } else {
      soundFx.playButtonClick();
      this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.appendLog('ℹ️ Taş atmak için sıranızda ve taş atma aşamasında olmalısınız.');
    }
  }

  handleUserTileSelected(tile) {
    const player = this.getMyPlayer();
    if (!this.gameEngine || !player) return;
    const tileIndex = player.hand.findIndex((t) => t.id === tile.id);
    if (tileIndex === -1) return;

    const mySeat = this.getMySeat();

    if (this.selectedTileIndex === -1) {
      this.setSelectedTile(tileIndex);
      soundFx.playButtonClick();
      this.scene.highlightTileOnRack(tileIndex);
      this.render101OpenedPersWithHighlights();
      this.syncOkeyVRButtons();
      this.showTileSelectionActions(tile);
    } else if (this.selectedTileIndex === tileIndex) {
      if (this.gameEngine.turnPhase === 'DISCARD' && this.gameEngine.currentTurn === mySeat) {
        this.dispatchOkeyDiscard(tile.id);
      } else {
        this.setSelectedTile(-1);
        this.renderMyOkeyIstaka(-1, this.canAutoSort());
        this.hideActionPanel();
      }
    } else {
      const prevIdx = this.selectedTileIndex;
      const targetIdx = tileIndex;

      const temp = player.hand[prevIdx];
      player.hand[prevIdx] = player.hand[targetIdx];
      player.hand[targetIdx] = temp;

      const tSlot = player.hand[prevIdx]._istakaSlot;
      const tTier = player.hand[prevIdx]._istakaTier;
      player.hand[prevIdx]._istakaSlot = player.hand[targetIdx]._istakaSlot;
      player.hand[prevIdx]._istakaTier = player.hand[targetIdx]._istakaTier;
      player.hand[targetIdx]._istakaSlot = tSlot;
      player.hand[targetIdx]._istakaTier = tTier;

      this.autoSortOkeyOnDraw = false;
      this.setSelectedTile(-1);
      this.renderMyOkeyIstaka(-1, false);
      soundFx.playOkeyTileSlide();
      soundFx.playOkeyStoneClack(0.7);
      this.updateAIAdvisor();
      this.hideActionPanel();
    }
  }

  showTileSelectionActions(tile) {
    if (this.isMobileHandMode()) {
      this.hideActionPanel();
      return;
    }
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const isMyDiscardTurn =
      this.gameEngine.turnPhase === 'DISCARD' && this.gameEngine.currentTurn === mySeat;
    const is101 = this.currentGameType === 'OKEY101';
    const meldTargets =
      is101 && isMyDiscardTurn && myPlayer?.hasOpened && this.gameEngine.findMeldTargetsForTile
        ? this.gameEngine.findMeldTargetsForTile(tile)
        : [];
    const highlights = this.getOkeyTileHighlights();
    const isWinningKlasik = !is101 && isMyDiscardTurn && highlights.winIds.has(tile.id);
    const penaltyInfo =
      isMyDiscardTurn && this.gameEngine.getDiscardPenaltyInfo
        ? this.gameEngine.getDiscardPenaltyInfo(mySeat, tile)
        : highlights.penaltyMap.get(tile.id) || { willPenalize: false };

    const tileDesc = `${tile.colorName} ${tile.isFakeOkey ? 'Sahte Okey' : tile.number}`;
    this.dom.actionTitle.textContent = penaltyInfo.willPenalize
      ? `⚠️ ${tileDesc} — DİKKAT: ${penaltyInfo.reason}`
      : isWinningKlasik
        ? `🏆 ${tileDesc} — Bu taşı atarsanız ELİ BİTİRİRSİNİZ!`
        : `Seçilen Taş: ${tileDesc}`;
    this.dom.actionButtonsContainer.innerHTML = '';

    if (meldTargets.length > 0) {
      const meldBtn = document.createElement('button');
      meldBtn.className = 'action-chip';
      meldBtn.style.background = '#059669';
      meldBtn.textContent = '✨ Masadaki Pere İşle';
      meldBtn.onclick = () => this.dispatchOkey101Meld(tile.id, meldTargets[0].perIndex);
      this.dom.actionButtonsContainer.appendChild(meldBtn);
    }

    if (isMyDiscardTurn) {
      const discardBtn = document.createElement('button');
      discardBtn.className = isWinningKlasik ? 'action-chip' : 'action-chip pass';
      if (isWinningKlasik) discardBtn.style.background = '#059669';
      discardBtn.textContent = penaltyInfo.willPenalize
        ? `🚨 Yine de At (+${penaltyInfo.penaltyPoints} CEZA!)`
        : isWinningKlasik
          ? '🏆 Bu Taşı At & Eli Bitir!'
          : '🚀 Bu Taşı At';
      discardBtn.onclick = () => this.dispatchOkeyDiscard(tile.id);
      this.dom.actionButtonsContainer.appendChild(discardBtn);
    }

    if (this.hasAIAccess()) {
      const sortAiBtn = document.createElement('button');
      sortAiBtn.className = 'action-chip ai-btn';
      sortAiBtn.textContent = '🧠 AI Akıllı Diz';
      sortAiBtn.onclick = () => {
        this.sortHandAI();
        this.hideActionPanel();
      };
      this.dom.actionButtonsContainer.appendChild(sortAiBtn);
    }

    if (this.canAutoSort()) {
      const sortRunsBtn = document.createElement('button');
      sortRunsBtn.className = 'action-chip';
      sortRunsBtn.textContent = '📐 Seri Diz';
      sortRunsBtn.onclick = () => {
        this.sortHandRuns();
        this.hideActionPanel();
      };
      this.dom.actionButtonsContainer.appendChild(sortRunsBtn);

      const sortPairsBtn = document.createElement('button');
      sortPairsBtn.className = 'action-chip';
      sortPairsBtn.textContent = '👥 Çift Diz';
      sortPairsBtn.onclick = () => {
        this.sortHandPairs();
        this.hideActionPanel();
      };
      this.dom.actionButtonsContainer.appendChild(sortPairsBtn);
    }

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'action-chip';
    cancelBtn.style.background = '#475569';
    cancelBtn.textContent = 'Vazgeç';
    cancelBtn.onclick = () => {
      this.setSelectedTile(-1);
      const player = this.getMyPlayer();
      if (player) this.renderMyOkeyIstaka(-1, this.canAutoSort());
      this.hideActionPanel();
    };
    this.dom.actionButtonsContainer.appendChild(cancelBtn);

    this.dom.actionPanel.classList.add('show');
  }

  handleCenterStackClick() {
    if ((this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101') && this.gameEngine) {
      if (this.gameEngine.currentTurn === this.getMySeat() && this.gameEngine.turnPhase === 'DRAW') {
        this.dispatchOkeyDrawStack();
      }
    }
  }

  updateOkeyHUD(customStatus = null) {
    const p = this.gameEngine.players;
    const mySeat = this.getMySeat();
    const scores = p.map((player) => ({
      name: player.name,
      score: player.score,
    }));

    const status =
      customStatus || (this.gameEngine.currentTurn === mySeat ? 'Sıra Sizde!' : `${p[this.gameEngine.currentTurn]?.name} Oynuyor`);
    this.dom.hudStatus.textContent = status;

    const advice = this.hasAIAccess() && this.aiEnabled ? this.currentAdvice : null;
    this.scene.updateHUD({
      title: 'KLASİK OKEY (Kıraathane)',
      status,
      trump: null,
      okeyTile: this.gameEngine.okeyTileInfo,
      currentTurn: this.toVisualSeat(this.gameEngine.currentTurn, 4),
      scores,
      aiAdvice: advice?.bestDiscard ? `Tavsiye: ${advice.bestDiscard.tile.colorName} ${advice.bestDiscard.tile.number} Atın` : null,
      aiDetail: advice?.bestDiscard?.reason || null,
    });
    this.renderScoreboard();
  }

  // --- BATAK (İHALELİ & EŞLİ) ---
  startEsliBatakGame() {
    this.startBatakGame('ESLI');
  }

  startBatakGame(batakMode = 'IHALELI') {
    this.resetActiveEngine();
    const isPaired = batakMode === 'ESLI';
    this.currentGameType = isPaired ? 'ESLI_BATAK' : 'BATAK';
    this.partnerHandVisible = false;
    this.selectedPartnerCardId = null;
    this.dom.hudGameName.textContent = isPaired ? 'Eşli Batak (1/10)' : 'İhaleli Batak (1/10)';
    this.dom.trumpContainer.style.display = 'flex';
    this.dom.trumpInfoLabel.textContent = 'Koz';
    this.updateGameControls(this.currentGameType);

    this.scene.setGameModeView(this.currentGameType);
    soundFx.playCardShuffle();

    const seatedPlayers = this.getActiveSeatedPlayers(4);
    this.scene.updateTableAvatars(this.toVisualArray(seatedPlayers));

    this.gameEngine = new BatakGameEngine(batakMode, 10);
    this.gameEngine.initPlayers(seatedPlayers);
    this.gameEngine.onEvent((event, data) => this.handleBatakEvent(event, data));
    this.gameEngine.startNewMatch();

    if (this.dom.scoreboardPanel) {
      if (typeof window !== 'undefined' && window.innerWidth > 960) {
        this.dom.scoreboardPanel.classList.remove('hidden');
      } else {
        this.dom.scoreboardPanel.classList.add('hidden');
      }
      this.renderScoreboard();
    }
  }

  handleBatakEvent(event, data) {
    const mySeat = this.getMySeat();

    if (event === 'log') {
      this.appendLog(data.message);
    } else if (event === 'deal_complete') {
      this.partnerHandVisible = false;
      this.selectedPartnerCardId = null;
      this.clearPlayedFeed();
      this.updateBatakHUD('Kartlar Dağıtıldı');
      if (this.canAutoSort()) {
        this.sortBatakCards();
      } else {
        const myPlayer = this.getMyPlayer();
        const isMyTurn = this.gameEngine.currentTurn === mySeat && this.gameEngine.gameState === 'PLAYING';
        const playableCards = isMyTurn ? this.gameEngine.getLegalCards(mySeat).map((c) => c.id) : null;
        this.scene.renderPlayerHand(myPlayer?.hand || [], playableCards, null);
      }
      this.renderBatakOpponentHandsAndMarkers();
      soundFx.playCardDeal();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'deal_complete' });
    } else if (event === 'bidding_started' || event === 'bid_turn_changed') {
      const isMyTurn = data.bidTurn === mySeat;
      const bidderName = this.gameEngine.players[data.bidTurn]?.name || '';
      this.updateBatakHUD(`İhale Sırası: ${bidderName}`);

      if (isMyTurn) {
        if (!this.isMobileHandMode()) this.showBatakBiddingUI(data.highestBid);
        else this.hideActionPanel();
        this.scene.showBiddingButtonsInVR(data.highestBid, (bid) => {
          this.dispatchBatakBid(bid);
          this.hideActionPanel();
        });
      } else {
        this.hideActionPanel();
        this.scene.clearVRButtons();
      }
      this.renderMobileHandDock();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: event, bidTurn: data.bidTurn });
    } else if (event === 'choose_trump_phase') {
      if (data.playerIndex === mySeat) {
        this.updateBatakHUD('İhaleyi Aldınız! Lütfen Koz Seçin.');
        if (!this.isMobileHandMode()) this.showTrumpSelectionUI();
        else this.hideActionPanel();
        this.scene.showTrumpSelectionButtonsInVR((suit) => {
          this.dispatchBatakTrump(suit);
          this.hideActionPanel();
        });
      } else {
        this.hideActionPanel();
        this.updateBatakHUD(`${this.gameEngine.players[data.playerIndex]?.name} Koz Seçiyor...`);
      }
      this.renderMobileHandDock();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'choose_trump_phase', playerIndex: data.playerIndex });
    } else if (event === 'trump_chosen') {
      const suit = SUITS[data.trumpSuit];
      this.dom.hudTrump.innerHTML = `<span style="color:${suit.isRed ? '#ef4444' : '#60a5fa'}">${suit.symbol} ${suit.name}</span>`;
      soundFx.playTrumpFanfare();
      this.renderBatakOpponentHandsAndMarkers();
      this.renderMobileHandDock();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'trump_chosen', trumpSuit: data.trumpSuit });
    } else if (event === 'playing_started' || event === 'turn_changed') {
      if (event === 'playing_started' && this.isEsliBatak() && this.gameEngine.highestBidderIndex === mySeat) {
        this.partnerHandVisible = true;
      }
      const partnerControlActive = this.canControlPartnerNow();
      if (partnerControlActive) {
        this.partnerHandVisible = true;
      }
      const isMyTurn = data.currentTurn === mySeat;
      const turnPlayer = this.gameEngine.players[data.currentTurn];
      const statusMsg = partnerControlActive
        ? '🤝 SIRA EŞİNİZDE! Eşin elinden bir kart seçin.'
        : isMyTurn
          ? '🌟 SIRA SİZDE! Kart seçin veya yukarı sürükleyin.'
          : `${turnPlayer?.name} oynuyor...`;
      this.updateBatakHUD(statusMsg);
      this.renderBatakOpponentHandsAndMarkers();
      this.renderMobilePlayedStage();
      this.renderMobileHandDock();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: event, currentTurn: data.currentTurn });
    } else if (event === 'partner_control_changed') {
      this.refreshCurrentGameViews();
      this.syncHostStateToGuests({ type: 'partner_control_changed' });
    } else if (event === 'card_played') {
      this._batakTrickSweepUntil = 0;
      this.recordPlayedMove(data.playerIndex, data.card, 'card');
      if (data.isTrump) this.triggerHapticFeedback(20);
      this.renderBatakOpponentHandsAndMarkers();
      this.updateBatakHUD();
      this.renderMobilePlayedStage();
      const vSeat = this.toVisualSeat(data.playerIndex, 4);
      this.scene.animateCardPlay(data.card, vSeat, null, () => {
        const visualTrick = (this.gameEngine.currentTrick || []).map((tc) => ({
          ...tc,
          playerIndex: this.toVisualSeat(tc.playerIndex, 4),
        }));
        if (visualTrick.length > 0) {
          this.scene.renderTableCards(visualTrick);
        }
      });
      this.updateAIAdvisor();
      this.syncHostStateToGuests({
        type: 'card_played',
        playerIndex: data.playerIndex,
        card: data.card,
        trickCount: data.trickCount,
        isTrump: Boolean(data.isTrump),
        isLead: Boolean(data.isLead),
        playSeq: data.playSeq,
      });
    } else if (event === 'trick_completed') {
      const winner = this.gameEngine.players[data.winnerIndex];
      const vWinner = this.toVisualSeat(data.winnerIndex, 4);
      const isTeamWin =
        data.winnerIndex === mySeat ||
        (this.isEsliBatak() && data.winnerIndex === this.getPartnerEngineSeat());
      if (isTeamWin) this.triggerHapticFeedback([15, 25, 18]);
      this._batakTrickSweepUntil = performance.now() + 1050;
      this.updateBatakHUD(`Eli ${winner?.name} aldı!`);
      this.renderMobilePlayedStage();
      setTimeout(() => {
        this.scene.animateTrickCollection(vWinner, () => {
          this._batakTrickSweepUntil = 0;
          this.renderBatakOpponentHandsAndMarkers();
          this.updateBatakHUD();
          this.updateAIAdvisor();
          this.renderMobilePlayedStage();
        });
      }, 650);
      this.syncHostStateToGuests({
        type: 'trick_completed',
        winnerIndex: data.winnerIndex,
        winnerName: winner?.name || '',
        winningCard: data.winningCard || null,
      });
    } else if (event === 'round_ended') {
      this.updateBatakHUD(`${data.round}. Tur Tamamlandı! (${data.round}/${data.totalRounds})`);
      this.showBatakRoundEndUI();
      this.renderMobilePlayedStage();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'round_ended', round: data.round });
    } else if (event === 'match_winner') {
      const isPaired = Boolean(data.isPaired || this.isEsliBatak());
      this.updateBatakHUD(`🏆 OYUN BİTTİ! Kazanan: ${data.winner.name}`);
      this.triggerVictoryCelebration();
      this.showGameOverModal({
        winnerName: data.winner.name,
        details: isPaired
          ? `Eşli Batak Karşılaşması Tamamlandı! Şampiyon Takım: ${data.winner.name} (${data.winner.totalScore ?? 0} Puan)`
          : `Batak İhale Karşılaşması Tamamlandı! Şampiyon: ${data.winner.name} (Puan: ${data.winner.totalScore ?? 0})`,
        gameType: isPaired ? 'ESLI_BATAK' : 'BATAK',
      });
      this.syncHostStateToGuests({ type: 'match_winner', winner: data.winner });
    }
  }

  showBatakBiddingUI(highestBid) {
    this.dom.actionTitle.textContent = `İhale Teklifi Verin (En Yüksek: ${highestBid || 0}):`;
    this.dom.actionButtonsContainer.innerHTML = '';

    const passBtn = document.createElement('button');
    passBtn.className = 'action-chip pass';
    passBtn.textContent = 'Pas';
    passBtn.onclick = () => {
      this.dispatchBatakBid(0);
      this.hideActionPanel();
    };
    this.dom.actionButtonsContainer.appendChild(passBtn);

    const minBid = Math.max(5, highestBid + 1);
    for (let b = minBid; b <= 13; b++) {
      const bidBtn = document.createElement('button');
      bidBtn.className = 'action-chip';
      bidBtn.textContent = `${b} Batak`;
      bidBtn.onclick = () => {
        this.dispatchBatakBid(b);
        this.hideActionPanel();
      };
      this.dom.actionButtonsContainer.appendChild(bidBtn);
    }
    this.dom.actionPanel.classList.add('show');
  }

  showTrumpSelectionUI() {
    this.dom.actionTitle.textContent = 'Koz Rengini Seçin:';
    this.dom.actionButtonsContainer.innerHTML = '';
    const suits = [
      { key: 'S', name: 'Maça ♠', color: '#60a5fa' },
      { key: 'H', name: 'Kupa ♥', color: '#ef4444' },
      { key: 'D', name: 'Karo ♦', color: '#ef4444' },
      { key: 'C', name: 'Sinek ♣', color: '#60a5fa' },
    ];
    suits.forEach((s) => {
      const btn = document.createElement('button');
      btn.className = 'action-chip';
      btn.style.borderColor = s.color;
      btn.innerHTML = `<span style="color:${s.color}; font-size:1.2rem;">${s.name}</span>`;
      btn.onclick = () => {
        this.dispatchBatakTrump(s.key);
        this.hideActionPanel();
      };
      this.dom.actionButtonsContainer.appendChild(btn);
    });
    this.dom.actionPanel.classList.add('show');
  }

  updateBatakHUD(customStatus = null) {
    const p = this.gameEngine.players;
    const mySeat = this.getMySeat();
    const isPaired = this.isEsliBatak();
    const scores = p.map((player) => ({
      name: player.name,
      bid: player.bid,
      tricks: player.tricksTaken,
      score: player.totalScore,
    }));

    const status =
      customStatus ||
      (this.canControlPartnerNow()
        ? '🤝 SIRA EŞİNİZDE! Eşin elinden bir kart seçin.'
        : this.gameEngine.currentTurn === mySeat
          ? 'Sıra Sizde!'
          : `${p[this.gameEngine.currentTurn]?.name} Oynuyor`);
    this.dom.hudStatus.textContent = status;
    this.dom.hudGameName.textContent = isPaired
      ? `Eşli Batak (${this.gameEngine.currentRound}/${this.gameEngine.totalRounds})`
      : `İhaleli Batak (${this.gameEngine.currentRound}/${this.gameEngine.totalRounds})`;

    const advice = this.hasAIAccess() && this.aiEnabled ? this.currentAdvice : null;
    this.scene.updateHUD({
      title: isPaired
        ? `EŞLİ BATAK (${this.gameEngine.currentRound}/${this.gameEngine.totalRounds}. Tur)`
        : `İHALELİ BATAK (${this.gameEngine.currentRound}/${this.gameEngine.totalRounds}. Tur)`,
      status,
      trump: this.gameEngine.trumpSuit,
      currentTurn: this.toVisualSeat(this.gameEngine.currentTurn, 4),
      scores,
      aiAdvice: advice?.recommendedCard
        ? `Tavsiye: ${advice.recommendedCard.suitName} ${advice.recommendedCard.rank}`
        : advice?.summary || null,
      aiDetail: advice?.reason || null,
    });
    this.renderScoreboard();
  }

  showBatakRoundEndUI() {
    if (!this.gameEngine || !this.isBatakGame()) return;
    const round = this.gameEngine.currentRound;
    const total = this.gameEngine.totalRounds;
    const isPaired = this.isEsliBatak();
    const isOvertime =
      isPaired && round >= total && this.gameEngine.teamScores?.[0] === this.gameEngine.teamScores?.[1];
    const canStartNext = !this.isMultiplayerGuest() && (round < total || isOvertime);

    if (!this.isMobileHandMode()) {
      this.dom.actionTitle.textContent = isOvertime
        ? `⚖️ Skorlar Eşit (${this.gameEngine.teamScores?.[0] ?? 0} - ${this.gameEngine.teamScores?.[1] ?? 0}) — Uzatma Eli Oynanacak!`
        : isPaired
          ? `${round}. Tur Tamamlandı (${round}/${total}) — Biz ${this.gameEngine.teamScores?.[0] ?? 0} : ${this.gameEngine.teamScores?.[1] ?? 0} Rakip`
          : `${round}. Tur Tamamlandı (${round}/${total}) — Her Elin Skorları Güncellendi`;
      this.dom.actionButtonsContainer.innerHTML = '';

      if (canStartNext) {
        const nextBtn = document.createElement('button');
        nextBtn.className = 'action-chip';
        nextBtn.style.background = '#059669';
        nextBtn.textContent = isOvertime ? '⚖️ Uzatma Eli' : `▶️ ${round + 1}. Tura Başla`;
        nextBtn.onclick = () => {
          this.hideActionPanel();
          this.gameEngine?.startNewRound();
        };
        this.dom.actionButtonsContainer.appendChild(nextBtn);
      }

      const sbBtn = document.createElement('button');
      sbBtn.className = 'action-chip';
      sbBtn.textContent = '📋 Skor Tablosu';
      sbBtn.onclick = () => {
        this.dom.scoreboardPanel?.classList.remove('hidden');
        this.renderScoreboard();
      };
      this.dom.actionButtonsContainer.appendChild(sbBtn);

      const leaveBtn = document.createElement('button');
      leaveBtn.className = 'action-chip pass';
      leaveBtn.textContent = '🚪 Oyundan Ayrıl';
      leaveBtn.onclick = () => this.leaveCurrentGame();
      this.dom.actionButtonsContainer.appendChild(leaveBtn);

      this.dom.actionPanel.classList.add('show');
    } else {
      this.hideActionPanel();
      this.renderMobileHandDock();
    }

    this.scene.showBatakRoundEndButtonsInVR(
      round + 1,
      isOvertime ? round + 1 : total,
      canStartNext,
      () => {
        this.hideActionPanel();
        this.gameEngine?.startNewRound();
      },
      () => this.leaveCurrentGame(true)
    );
  }

  showRoundEndUI(titleText = 'El Tamamlandı — Skorlar Güncellendi') {
    if (!this.gameEngine) return;
    const canStartNext = !this.isMultiplayerGuest();

    if (!this.isMobileHandMode()) {
      this.dom.actionTitle.textContent = titleText;
      this.dom.actionButtonsContainer.innerHTML = '';

      if (canStartNext) {
        const nextBtn = document.createElement('button');
        nextBtn.className = 'action-chip';
        nextBtn.style.background = '#059669';
        nextBtn.textContent = '▶️ Yeni Ele Başla';
        nextBtn.onclick = () => {
          this.hideActionPanel();
          this.gameEngine?.startNewRound();
        };
        this.dom.actionButtonsContainer.appendChild(nextBtn);
      }

      const sbBtn = document.createElement('button');
      sbBtn.className = 'action-chip';
      sbBtn.textContent = '📋 Skor Tablosu';
      sbBtn.onclick = () => {
        this.dom.scoreboardPanel?.classList.remove('hidden');
        this.renderScoreboard();
      };
      this.dom.actionButtonsContainer.appendChild(sbBtn);

      const leaveBtn = document.createElement('button');
      leaveBtn.className = 'action-chip pass';
      leaveBtn.textContent = '🚪 Oyundan Ayrıl';
      leaveBtn.onclick = () => this.leaveCurrentGame(true);
      this.dom.actionButtonsContainer.appendChild(leaveBtn);

      this.dom.actionPanel.classList.add('show');
    } else {
      this.hideActionPanel();
    }

    this.scene?.showRoundEndButtonsInVR?.(
      '▶️ Sonraki El',
      canStartNext,
      () => {
        this.hideActionPanel();
        this.gameEngine?.startNewRound();
      },
      () => this.leaveCurrentGame(true)
    );
  }

  leaveCurrentGame(skipConfirm = false) {
    if (
      !skipConfirm &&
      this.gameEngine &&
      this.gameEngine.gameState !== 'GAME_OVER' &&
      this.gameEngine.gameState !== 'IDLE'
    ) {
      const ok = confirm('Oyun henüz tamamlanmadı. 10 tur dolmadan oyundan ayrılmak istediğinize emin misiniz?');
      if (!ok) return;
    }

    if (networkManager.isConnected) {
      networkManager.leaveRoom();
      spatialVoice.closeAllPeers();
    }

    this.resetActiveEngine();
    this.hideGameOverModal();
    this.dom.scoreboardPanel?.classList.add('hidden');
    this.dom.roomPlayersModal?.classList.add('hidden');
    this.syncHostControlsVisibility();
    if (this.dom.hudStatus) this.dom.hudStatus.textContent = 'Masadan ayrıldınız';
    this.appendLog('🚪 Oyundan ayrıldınız.');
    this.showWelcomeScreen(true);
  }

  renderScoreboard() {
    if (!this.dom.scoreboardPanel || !this.gameEngine) return;
    const players = this.gameEngine.players || [];
    if (players.length === 0) return;

    const shortName = (n = '') => {
      const clean = String(n).replace(/\s*\(Bot\)/i, '').trim();
      return clean.length > 8 ? clean.slice(0, 7) + '…' : clean;
    };

    if (this.isBatakGame()) {
      const isPaired = this.isEsliBatak();
      if (isPaired) {
        const mySeat = this.getMySeat();
        const myTeam = this.gameEngine.getTeamIndex(mySeat);
        const oppTeam = 1 - myTeam;
        const teamLabel = (tIdx) => {
          const n1 = escapeHtml(shortName(players[tIdx]?.name || ''));
          const n2 = escapeHtml(shortName(players[tIdx + 2]?.name || ''));
          return `${n1} & ${n2}`;
        };

        if (this.dom.scoreboardTitleText) this.dom.scoreboardTitleText.textContent = 'EŞLİ BATAK YAZBOZ';
        if (this.dom.scoreboardRoundBadge) {
          this.dom.scoreboardRoundBadge.textContent = `Tur ${this.gameEngine.currentRound}/${this.gameEngine.totalRounds}`;
        }

        if (this.dom.scoreboardLiveBar) {
          const bidderIdx = this.gameEngine.highestBidderIndex;
          const headerPill =
            bidderIdx >= 0
              ? `<span class="scoreboard-live-pill bidder">İhale: ${escapeHtml(shortName(players[bidderIdx]?.name))} (${this.gameEngine.highestBid})</span>`
              : '<span class="scoreboard-live-pill">İhale bekleniyor</span>';
          const myTricks = this.gameEngine.getTeamTricks(myTeam);
          const oppTricks = this.gameEngine.getTeamTricks(oppTeam);
          this.dom.scoreboardLiveBar.innerHTML =
            `${headerPill}` +
            `<span class="scoreboard-live-pill">🤝 Biz: ${myTricks} el</span>` +
            `<span class="scoreboard-live-pill">⚔️ Rakip: ${oppTricks} el</span>`;
        }

        if (this.dom.scoreboardThead) {
          this.dom.scoreboardThead.innerHTML =
            `<tr><th>Tur</th><th>🤝 Biz (${teamLabel(myTeam)})</th><th>⚔️ Rakipler (${teamLabel(oppTeam)})</th></tr>`;
        }

        const history = this.gameEngine.roundHistory || [];
        if (this.dom.scoreboardTbody) {
          if (history.length === 0) {
            this.dom.scoreboardTbody.innerHTML = `<tr><td colspan="3" style="color:#94a3b8; padding:10px;">Henüz tamamlanan el yok (${this.gameEngine.currentRound}. tur sürüyor)</td></tr>`;
          } else {
            this.dom.scoreboardTbody.innerHTML = history
              .map((entry) => {
                const cellForTeam = (tIdx) => {
                  const val = entry.teamRoundScores?.[tIdx] ?? 0;
                  const star = entry.bidTeam === tIdx ? '★' : '';
                  const cls = val > 0 ? 'score-pos' : val < 0 ? 'score-neg' : '';
                  const txt = val > 0 ? `+${val}` : `${val}`;
                  return `<td class="${cls}">${star}${txt}</td>`;
                };
                return `<tr><td><strong>${entry.round}</strong></td>${cellForTeam(myTeam)}${cellForTeam(oppTeam)}</tr>`;
              })
              .join('');
          }
        }

        if (this.dom.scoreboardTfoot) {
          const t0 = this.gameEngine.teamScores?.[myTeam] ?? 0;
          const t1 = this.gameEngine.teamScores?.[oppTeam] ?? 0;
          this.dom.scoreboardTfoot.innerHTML = `<tr><td>TOPLAM</td><td>${t0}</td><td>${t1}</td></tr>`;
        }
        return;
      }

      if (this.dom.scoreboardTitleText) this.dom.scoreboardTitleText.textContent = 'BATAK YAZBOZ';
      if (this.dom.scoreboardRoundBadge) {
        this.dom.scoreboardRoundBadge.textContent = `Tur ${this.gameEngine.currentRound}/${this.gameEngine.totalRounds}`;
      }

      if (this.dom.scoreboardLiveBar) {
        const bidderIdx = this.gameEngine.highestBidderIndex;
        const headerPill =
          bidderIdx >= 0
            ? `<span class="scoreboard-live-pill bidder">İhale: ${escapeHtml(shortName(players[bidderIdx]?.name))} (${this.gameEngine.highestBid})</span>`
            : '<span class="scoreboard-live-pill">İhale bekleniyor</span>';
        const trickPills = players
          .map((pl) => `<span class="scoreboard-live-pill">${escapeHtml(shortName(pl.name))}: ${pl.tricksTaken || 0} el</span>`)
          .join('');
        this.dom.scoreboardLiveBar.innerHTML = `${headerPill}${trickPills}`;
      }

      if (this.dom.scoreboardThead) {
        this.dom.scoreboardThead.innerHTML = `<tr><th>Tur</th>${players
          .map((pl) => `<th>${escapeHtml(shortName(pl.name))}</th>`)
          .join('')}</tr>`;
      }

      const history = this.gameEngine.roundHistory || [];
      if (this.dom.scoreboardTbody) {
        if (history.length === 0) {
          this.dom.scoreboardTbody.innerHTML = `<tr><td colspan="${players.length + 1}" style="color:#94a3b8; padding:10px;">Henüz tamamlanan el yok (${this.gameEngine.currentRound}. tur sürüyor)</td></tr>`;
        } else {
          this.dom.scoreboardTbody.innerHTML = history
            .map((entry) => {
              const cells = players
                .map((pl, idx) => {
                  const rec = entry.scores?.[idx];
                  const val = rec ? rec.roundScore : 0;
                  const star = entry.bidderIndex === idx ? '★' : '';
                  const cls = val > 0 ? 'score-pos' : val < 0 ? 'score-neg' : '';
                  const txt = val > 0 ? `+${val}` : `${val}`;
                  return `<td class="${cls}">${star}${txt}</td>`;
                })
                .join('');
              return `<tr><td><strong>${entry.round}</strong></td>${cells}</tr>`;
            })
            .join('');
        }
      }

      if (this.dom.scoreboardTfoot) {
        this.dom.scoreboardTfoot.innerHTML = `<tr><td>TOPLAM</td>${players
          .map((pl) => `<td>${pl.totalScore || 0}</td>`)
          .join('')}</tr>`;
      }
      return;
    }

    if (this.currentGameType === 'PISTI') {
      if (this.dom.scoreboardTitleText) this.dom.scoreboardTitleText.textContent = 'PİŞTİ YAZBOZ';
      if (this.dom.scoreboardRoundBadge) {
        this.dom.scoreboardRoundBadge.textContent = `El ${this.gameEngine.currentRound || 1} • Hedef ${this.gameEngine.targetScore || 101}`;
      }
      if (this.dom.scoreboardLiveBar) {
        this.dom.scoreboardLiveBar.innerHTML = players
          .map((pl) => {
            const pCount = pl.pistis?.length || 0;
            return `<span class="scoreboard-live-pill">${escapeHtml(shortName(pl.name))}: ${pl.captured?.length || 0} kart${pCount > 0 ? ` • ${pCount}⚡` : ''}</span>`;
          })
          .join('');
      }
      if (this.dom.scoreboardThead) {
        this.dom.scoreboardThead.innerHTML = `<tr><th>El</th>${players
          .map((pl) => `<th>${escapeHtml(shortName(pl.name))}</th>`)
          .join('')}</tr>`;
      }
      const history = this.gameEngine.roundHistory || [];
      if (this.dom.scoreboardTbody) {
        if (history.length === 0) {
          this.dom.scoreboardTbody.innerHTML = `<tr><td colspan="${players.length + 1}" style="color:#94a3b8; padding:10px;">Henüz tamamlanan el yok (${this.gameEngine.currentRound || 1}. el sürüyor)</td></tr>`;
        } else {
          this.dom.scoreboardTbody.innerHTML = history
            .map((entry) => {
              const cells = players
                .map((_, idx) => {
                  const rec = entry.scores?.[idx];
                  const val = rec ? rec.roundScore : 0;
                  const bolt = rec?.pistiCount > 0 ? '⚡' : '';
                  const cls = val > 0 ? 'score-pos' : '';
                  const txt = val > 0 ? `+${val}` : `${val}`;
                  return `<td class="${cls}">${bolt}${txt}</td>`;
                })
                .join('');
              return `<tr><td><strong>${entry.round}</strong></td>${cells}</tr>`;
            })
            .join('');
        }
      }
      if (this.dom.scoreboardTfoot) {
        this.dom.scoreboardTfoot.innerHTML = `<tr><td>TOPLAM</td>${players
          .map((pl) => `<td>${pl.totalScore || 0}</td>`)
          .join('')}</tr>`;
      }
      return;
    }

    // Okey / 101 Okey genel skor görünümü
    const titles = { PISTI: 'PİŞTİ SKOR', OKEY: 'KLASİK OKEY SKOR', OKEY101: '101 OKEY SKOR' };
    if (this.dom.scoreboardTitleText) this.dom.scoreboardTitleText.textContent = titles[this.currentGameType] || 'SKOR TABLOSU';
    if (this.dom.scoreboardRoundBadge) {
      this.dom.scoreboardRoundBadge.textContent =
        this.currentGameType === 'OKEY101'
          ? `El ${this.gameEngine.currentHand || 1}/${this.gameEngine.totalHands || 3}`
          : 'Canlı';
    }
    if (this.dom.scoreboardLiveBar) this.dom.scoreboardLiveBar.innerHTML = '';
    if (this.dom.scoreboardThead) {
      this.dom.scoreboardThead.innerHTML = `<tr><th>Oyuncu</th><th>Skor</th></tr>`;
    }
    if (this.dom.scoreboardTbody) {
      this.dom.scoreboardTbody.innerHTML = players
        .map((pl) => {
          const val = this.currentGameType === 'OKEY101' ? pl.totalPenalty || 0 : (pl.totalScore ?? pl.score ?? 0);
          return `<tr><td>${escapeHtml(pl.name)}</td><td><strong>${val}</strong></td></tr>`;
        })
        .join('');
    }
    if (this.dom.scoreboardTfoot) this.dom.scoreboardTfoot.innerHTML = '';
  }

  // --- PİŞTİ ---
  startPistiGame() {
    this.resetActiveEngine();
    this.currentGameType = 'PISTI';
    this.dom.hudGameName.textContent = 'Pişti';
    this.dom.trumpContainer.style.display = 'none';
    this.updateGameControls('PISTI');

    this.scene.setGameModeView('PISTI');
    soundFx.playCardShuffle();

    const maxP = networkManager.isConnected && networkManager.maxPlayers ? networkManager.maxPlayers : 2;
    const seatedPlayers = this.getActiveSeatedPlayers(maxP);
    this.scene.updateTableAvatars(this.toVisualArray(seatedPlayers));

    this.gameEngine = new PistiGameEngine(maxP, 101);
    this.gameEngine.initPlayers(seatedPlayers);
    this.gameEngine.onEvent((event, data) => this.handlePistiEvent(event, data));
    this.gameEngine.startNewMatch();
  }

  handlePistiEvent(event, data) {
    const mySeat = this.getMySeat();
    const myPlayer = this.getMyPlayer();
    const total = this.getTotalPlayersCount();

    if (event === 'log') {
      this.appendLog(data.message);
    } else if (event === 'table_deal') {
      this._pistiCaptureHoldUntil = 0;
      this._pistiCaptureHoldCards = null;
      this.clearPlayedFeed();
      if (data.tableCards?.length > 0) {
        const top = data.tableCards[data.tableCards.length - 1];
        this.recordPlayedMove(0, top.card || top, 'card', 'Ortada');
      }
      this.scene.renderTableCards(data.tableCards);
      this.renderMobilePlayedStage();
      soundFx.playCardDeal();
      this.syncHostStateToGuests({ type: 'table_deal' });
    } else if (event === 'deal_complete') {
      const isMyTurn = this.gameEngine.currentTurn === mySeat;
      const turnName = this.gameEngine.players[this.gameEngine.currentTurn]?.name || 'Rakip';
      this.updatePistiHUD(
        isMyTurn ? '🃏 Kartlar Dağıtıldı — 🌟 SIRA SİZDE!' : `🃏 Kartlar Dağıtıldı — ${turnName} oynuyor...`
      );
      this.scene.renderPlayerHand(myPlayer?.hand || []);
      this.scene.renderOpponentHands(this.toVisualArray(this.gameEngine.players));
      this.renderMobilePlayedStage();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({ type: 'deal_complete' });
    } else if (event === 'turn_changed') {
      const isMyTurn = data.currentTurn === mySeat;
      const turnName = this.gameEngine.players[data.currentTurn]?.name || 'Rakip';
      const pistiPrefix = data.fromPisti
        ? `⚡ ${data.isJackPisti ? 'ÇİFT PİŞTİ (+20)' : 'PİŞTİ (+10)'}! `
        : '';
      const isDealing = Boolean(data.dealing || this.gameEngine.gameState === 'DEALING');
      const statusMsg = isDealing
        ? `${pistiPrefix}🃏 Yeni kartlar dağıtılıyor... (Sıra: ${isMyTurn ? 'Sizde' : turnName})`
        : data.fromPisti
          ? `${pistiPrefix}— ${isMyTurn ? '🌟 SIRA SİZDE!' : `${turnName} oynuyor...`}`
          : isMyTurn
            ? '🌟 SIRA SİZDE! Kart atın.'
            : `${turnName} oynuyor...`;
      this.updatePistiHUD(statusMsg);
      this.renderMobilePlayedStage();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({
        type: 'turn_changed',
        currentTurn: data.currentTurn,
        dealing: isDealing,
        fromPisti: Boolean(data.fromPisti),
        isJackPisti: Boolean(data.isJackPisti),
      });
    } else if (event === 'card_played') {
      const visualTableWithPlay = (this.gameEngine.tableCards || []).map((tc) => ({
        ...tc,
        playerIndex: tc.playerIndex !== undefined ? this.toVisualSeat(tc.playerIndex, total) : undefined,
      }));
      if (data.isCaptured || data.isPisti) {
        this._pistiCaptureHoldCards = visualTableWithPlay;
        this._pistiCaptureHoldUntil = performance.now() + 720;
      } else {
        this._pistiCaptureHoldUntil = 0;
        this._pistiCaptureHoldCards = null;
      }
      this.recordPlayedMove(data.playerIndex, data.card, 'card');
      this.scene.renderOpponentHands(this.toVisualArray(this.gameEngine.players));
      this.updatePistiHUD();
      this.renderMobilePlayedStage();
      const vSeat = this.toVisualSeat(data.playerIndex, total);
      this.scene.animateCardPlay(data.card, vSeat, null, () => {
        if (performance.now() < (this._pistiCaptureHoldUntil || 0) && this._pistiCaptureHoldCards) {
          this.scene.renderTableCards(this._pistiCaptureHoldCards);
        } else {
          const visualTable = (this.gameEngine.tableCards || []).map((tc) => ({
            ...tc,
            playerIndex: tc.playerIndex !== undefined ? this.toVisualSeat(tc.playerIndex, total) : undefined,
          }));
          this.scene.renderTableCards(visualTable);
        }
      });
      this.updateAIAdvisor();
      this.syncHostStateToGuests({
        type: 'card_played',
        playerIndex: data.playerIndex,
        card: data.card,
        matchedCard: data.matchedCard || null,
        isPisti: Boolean(data.isPisti),
        isJackPisti: Boolean(data.isJackPisti),
        isCaptured: Boolean(data.isCaptured),
        capturedCount: data.capturedCount || 0,
        playSeq: data.playSeq,
      });
    } else if (event === 'pisti_event') {
      soundFx.playPistiChime();
      this.triggerVictoryCelebration(0.5);
      this.updatePistiHUD(`⚡ ${data.isJackPisti ? 'ÇİFT PİŞTİ (+20)' : 'PİŞTİ (+10)'}!`);
      this.renderMobilePlayedStage();
      this.syncHostStateToGuests({ type: 'pisti_event', isJackPisti: data.isJackPisti });
    } else if (event === 'pile_captured') {
      const vCapturer = this.toVisualSeat(data.playerIndex, total);
      const captureSeq = this.gameEngine?.playSeq;
      setTimeout(() => {
        if (!this.gameEngine || this.currentGameType !== 'PISTI') return;
        if (this.gameEngine.playSeq !== captureSeq || (this.gameEngine.tableCards?.length || 0) > 0) {
          this._pistiCaptureHoldUntil = 0;
          this._pistiCaptureHoldCards = null;
          const curTable = (this.gameEngine.tableCards || []).map((tc) => ({
            ...tc,
            playerIndex: tc.playerIndex !== undefined ? this.toVisualSeat(tc.playerIndex, this.getTotalPlayersCount()) : undefined,
          }));
          this.scene.renderTableCards(curTable);
          this.updatePistiHUD();
          this.renderMobilePlayedStage();
          this.updateAIAdvisor();
          return;
        }
        this.scene.animateTrickCollection(vCapturer, () => {
          this._pistiCaptureHoldUntil = 0;
          this._pistiCaptureHoldCards = null;
          if (this.gameEngine && this.currentGameType === 'PISTI' && (this.gameEngine.tableCards?.length || 0) > 0) {
            const curTable = (this.gameEngine.tableCards || []).map((tc) => ({
              ...tc,
              playerIndex: tc.playerIndex !== undefined ? this.toVisualSeat(tc.playerIndex, this.getTotalPlayersCount()) : undefined,
            }));
            this.scene.renderTableCards(curTable);
          }
          this.updatePistiHUD();
          this.renderMobilePlayedStage();
          this.updateAIAdvisor();
        });
      }, 550);
      this.syncHostStateToGuests({
        type: 'pile_captured',
        playerIndex: data.playerIndex,
        capturedCount: data.capturedCount || 0,
        isPisti: Boolean(data.isPisti),
      });
    } else if (event === 'round_ended') {
      this._pistiCaptureHoldUntil = 0;
      this._pistiCaptureHoldCards = null;
      if ((this.gameEngine.tableCards?.length || 0) === 0) this.scene.renderTableCards([]);
      this.updatePistiHUD(
        data.overtime
          ? `⚖️ ${data.tiedScore} puanda eşitlik! Uzatma eli oynanacak.`
          : 'El Bitti! Skorlar güncellendi.'
      );
      this.showRoundEndUI(
        data.overtime
          ? `Pişti Uzatma — ${data.tiedScore} Puanda Eşitlik!`
          : 'Pişti Eli Tamamlandı — Skorlar Güncellendi'
      );
      this.renderMobilePlayedStage();
      this.renderMobileHandDock();
      this.updateAIAdvisor();
      this.syncHostStateToGuests({
        type: 'round_ended',
        overtime: Boolean(data.overtime),
        tiedScore: data.tiedScore,
      });
    } else if (event === 'match_winner') {
      this._pistiCaptureHoldUntil = 0;
      this._pistiCaptureHoldCards = null;
      if ((this.gameEngine.tableCards?.length || 0) === 0) this.scene.renderTableCards([]);
      this.updatePistiHUD(`🏆 ŞAMPİYON: ${data.winner.name} (${data.winner.totalScore} Puan)`);
      this.triggerVictoryCelebration(1.0);
      this.showGameOverModal({
        winnerName: data.winner.name,
        details: `Pişti Karşılaşması Tamamlandı! Şampiyon: ${data.winner.name} (${data.winner.totalScore} Puan)`,
        gameType: 'PISTI',
      });
      this.renderMobileHandDock();
      this.syncHostStateToGuests({ type: 'match_winner', winner: data.winner });
    }
  }

  updatePistiHUD(customStatus = null) {
    const p = this.gameEngine.players;
    const mySeat = this.getMySeat();
    const total = this.getTotalPlayersCount();
    const scores = p.map((player) => ({
      name: player.name,
      pistis: player.pistis,
      tricks: player.captured.length,
      score: player.totalScore,
    }));

    const status =
      customStatus || (this.gameEngine.currentTurn === mySeat ? 'Sıra Sizde!' : `${p[this.gameEngine.currentTurn]?.name} Oynuyor`);
    this.dom.hudStatus.textContent = status;

    const advice = this.hasAIAccess() && this.aiEnabled ? this.currentAdvice : null;
    this.scene.updateHUD({
      title: 'PİŞTİ (Hedef 101 Puan)',
      status,
      trump: null,
      currentTurn: this.toVisualSeat(this.gameEngine.currentTurn, total),
      scores,
      aiAdvice: advice?.recommendedCard ? `Tavsiye: ${advice.recommendedCard.suitName} ${advice.recommendedCard.rank}` : advice?.summary || null,
      aiDetail: advice?.reason || null,
    });
    this.renderScoreboard();
  }

  handleUserCardReorder(card, targetIndex) {
    const player = this.getMyPlayer();
    if (!player || !player.hand || !card) return;
    const curIdx = player.hand.findIndex((c) => c.id === card.id);
    if (curIdx === -1 || targetIndex < 0 || targetIndex >= player.hand.length) {
      this.refreshCurrentGameViews();
      return;
    }
    if (curIdx !== targetIndex) {
      const [moved] = player.hand.splice(curIdx, 1);
      player.hand.splice(targetIndex, 0, moved);
      soundFx.playCardDeal(0, 0);
    }
    if (this.isBatakGame()) {
      const mySeat = this.getMySeat();
      const isMyTurn = this.gameEngine.currentTurn === mySeat && this.gameEngine.gameState === 'PLAYING';
      const playableCards = isMyTurn ? this.gameEngine.getLegalCards(mySeat).map((c) => c.id) : null;
      this.scene.renderPlayerHand(player.hand, playableCards, this.currentAdvice?.recommendedCard?.id || null);
    } else {
      this.scene.renderPlayerHand(player.hand, null, this.currentAdvice?.recommendedCard?.id || null);
    }
    this.renderMobileHandDock();
  }

  handleUserCardSelected(card) {
    const mySeat = this.getMySeat();
    if (!this.gameEngine || this.gameEngine.gameState !== 'PLAYING') return;
    if (this.gameEngine.currentTurn !== mySeat) return;

    if (this.isBatakGame()) {
      if (!this.gameEngine.isCardPlayable(mySeat, card.id)) {
        soundFx.playButtonClick();
        const reason = this.gameEngine.getIllegalCardReason?.(mySeat, card.id);
        this.appendLog(`⚠️ Kural ihlali: ${reason || 'Bu kartı oynayamazsınız!'}`);
        return;
      }
      this.dispatchPlayCard(card.id);
    } else if (this.currentGameType === 'PISTI') {
      this.dispatchPlayCard(card.id);
    }
  }

  appendLog(msg) {
    if (!this.dom.gameLogBox) return;
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.textContent = msg;
    this.dom.gameLogBox.prepend(entry);
    const entries = this.dom.gameLogBox.querySelectorAll('.log-entry');
    for (let i = 20; i < entries.length; i++) {
      entries[i].remove();
    }
  }

  hideActionPanel() {
    this.dom.actionPanel.classList.remove('show');
  }

  triggerVictoryCelebration(intensity = 1.0) {
    confetti({ particleCount: Math.floor(100 * intensity), spread: 80, origin: { y: 0.6 } });
  }

  showGameOverModal({ winnerName, details }) {
    if (this.dom.gameOverWinner) this.dom.gameOverWinner.textContent = `👑 Kazanan: ${winnerName || 'Oyuncu'}`;
    if (this.dom.gameOverSummary) this.dom.gameOverSummary.textContent = details || 'Karşılaşma tamamlandı.';
    if (this.dom.gameOverModal) this.dom.gameOverModal.classList.remove('hidden');

    if (this.scene?.showVRGameOverDialog) {
      this.scene.showVRGameOverDialog({
        winnerName: winnerName || 'Oyuncu',
        scoreText: details || 'Karşılaşma tamamlandı.',
        onPlayAgain: () => {
          this.hideGameOverModal();
          if (!this.isMultiplayerGuest()) {
            if (this.isMultiplayerHost()) networkManager.startGame(this.currentGameType, networkManager.maxPlayers);
            this.startActiveGameMode();
          }
        },
        onExitVR: () => {
          this.hideGameOverModal();
          this.scene.exitVR();
        },
        onMenu: () => {
          this.hideGameOverModal();
          this.dom.menuModal.classList.remove('hidden');
        },
      });
    }
  }

  hideGameOverModal() {
    this.dom.gameOverModal?.classList.add('hidden');
    this.scene?.hideVRGameOverDialog?.();
  }

  // --- ADMIN & MEMBER FEATURE PERMISSIONS ---
  isAdminUser() {
    return Boolean(
      this.currentUser?.email?.trim().toLowerCase() === ADMIN_EMAIL &&
        this.currentUser?.emailVerified !== false
    );
  }

  hasAIAccess() {
    return Boolean(this.currentUser && (this.isAdminUser() || this.currentUser?.aiAccess === true));
  }

  isVIPUser() {
    return this.hasAIAccess();
  }

  canAutoSort() {
    return true;
  }

  updateVIPState() {
    const isAdmin = this.isAdminUser();
    const hasAI = this.hasAIAccess();
    const canSort = this.canAutoSort();

    if (this.dom.btnProfile) {
      if (isAdmin) {
        if (this.dom.profileIcon) this.dom.profileIcon.textContent = '👑';
        if (this.dom.profileLabel) this.dom.profileLabel.textContent = 'Admin';
        this.dom.btnProfile.style.borderColor = 'var(--border-gold)';
        this.dom.btnProfile.style.color = 'var(--accent-gold)';
      } else if (hasAI) {
        if (this.dom.profileIcon) this.dom.profileIcon.textContent = '🤖';
        if (this.dom.profileLabel) this.dom.profileLabel.textContent = this.currentUser?.name || 'Oyuncu';
        this.dom.btnProfile.style.borderColor = '#10b981';
        this.dom.btnProfile.style.color = '#34d399';
      } else if (this.currentUser) {
        if (this.dom.profileIcon) this.dom.profileIcon.textContent = '👤';
        if (this.dom.profileLabel) this.dom.profileLabel.textContent = this.currentUser?.name || 'Oyuncu';
        this.dom.btnProfile.style.borderColor = '';
        this.dom.btnProfile.style.color = '';
      } else {
        if (this.dom.profileIcon) this.dom.profileIcon.textContent = '👤';
        if (this.dom.profileLabel) this.dom.profileLabel.textContent = 'Giriş Yap';
        this.dom.btnProfile.style.borderColor = '';
        this.dom.btnProfile.style.color = '';
      }
    }

    if (!hasAI) {
      this.aiEnabled = false;
      this.currentAdvice = null;
    }

    if (this.dom.btnToggleAI) {
      this.dom.btnToggleAI.style.display = hasAI ? 'inline-flex' : 'none';
      this.dom.btnToggleAI.classList.toggle('active', hasAI && this.aiEnabled);
    }
    this.syncAiCoachVisibility();
    if (this.dom.btnAISort) {
      const isOkeyType = this.currentGameType === 'OKEY' || this.currentGameType === 'OKEY101';
      this.dom.btnAISort.style.display = hasAI && isOkeyType ? 'inline-flex' : 'none';
    }

    this.scene?.setFeaturePermissions({ canAutoSort: canSort, canUseAI: hasAI });
    this.updateGameControls(this.currentGameType);
  }

  updateGameControls(gameType) {
    const isOkeyType = gameType === 'OKEY' || gameType === 'OKEY101';
    const isCardGame = this.isBatakGame(gameType) || gameType === 'PISTI';
    const hasAI = this.hasAIAccess();
    const canSort = this.canAutoSort();

    if (this.dom.okeyRackControls) this.dom.okeyRackControls.style.display = isOkeyType && canSort ? 'inline-flex' : 'none';
    if (this.dom.btnAISort) this.dom.btnAISort.style.display = isOkeyType && hasAI ? 'inline-flex' : 'none';
    if (this.dom.btnPhotoDemo) this.dom.btnPhotoDemo.style.display = isOkeyType && hasAI ? 'inline-flex' : 'none';
    if (this.dom.batakControls) this.dom.batakControls.style.display = isCardGame && canSort ? 'inline-flex' : 'none';
    this.renderPartnerHandDrawer();
    this.syncMobileHandMode();
  }

  sortBatakCards() {
    if (!this.canAutoSort()) return;
    const player = this.getMyPlayer();
    if (!this.gameEngine || !player?.hand) return;

    const suitOrder = { S: 0, H: 1, C: 2, D: 3 };
    if (this.currentGameType === 'PISTI') {
      const pistiRankOrder = {
        J: 15, A: 14, K: 13, Q: 12, '10': 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2,
      };
      player.hand.sort((a, b) => {
        const rDiff = (pistiRankOrder[b.rank] ?? 0) - (pistiRankOrder[a.rank] ?? 0);
        if (rDiff !== 0) return rDiff;
        return (suitOrder[a.suit] ?? 0) - (suitOrder[b.suit] ?? 0);
      });
    } else {
      const rankOrder = {
        A: 14, K: 13, Q: 12, J: 11, '10': 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2,
      };
      player.hand.sort((a, b) => {
        const sA = suitOrder[a.suit] ?? 0;
        const sB = suitOrder[b.suit] ?? 0;
        if (sA !== sB) return sA - sB;
        return (rankOrder[b.rank] ?? 0) - (rankOrder[a.rank] ?? 0);
      });
    }

    soundFx.playCardShuffle();
    const mySeat = this.getMySeat();
    const isMyTurn = this.gameEngine.currentTurn === mySeat && this.gameEngine.gameState === 'PLAYING';
    const playableCards =
      this.isBatakGame() && isMyTurn ? this.gameEngine.getLegalCards(mySeat).map((c) => c.id) : null;
    const recId =
      this.hasAIAccess() && this.aiEnabled && !this.canControlPartnerNow()
        ? this.currentAdvice?.recommendedCard?.id || null
        : null;
    this.scene.renderPlayerHand(player.hand, playableCards, recId);
    this.renderMobileHandDock();
    this.appendLog(
      this.currentGameType === 'PISTI'
        ? '🃏 Pişti kartları değer ve çiftlere göre sıralandı.'
        : '♠️ Kartlar renklere ve büyüklüklerine göre sıralandı.'
    );
  }

  stopAdminUsersListener() {
    if (this._adminUsersUnsub) {
      try {
        this._adminUsersUnsub();
      } catch {
        // ignore unsubscribe error
      }
      this._adminUsersUnsub = null;
    }
  }

  showOpenInBrowserFallback() {
    if (!this.dom.authOpenBrowserWrap || !this.dom.authOpenBrowserLink) return;
    const url = getStandaloneAuthUrl();
    if (!url) return;
    this.dom.authOpenBrowserLink.href = url;
    this.dom.authOpenBrowserWrap.classList.remove('hidden');
  }

  openAuthModal(customNotice = null, noticeType = 'info') {
    this.dom.authModal?.classList.remove('hidden');
    if (this.currentUser) {
      this.dom.authLoggedInView?.classList.remove('hidden');
      this.dom.authFormsContainer?.classList.add('hidden');
      this.dom.authOpenBrowserWrap?.classList.add('hidden');
      const isAdmin = this.isAdminUser();
      const hasAI = this.hasAIAccess();
      if (this.dom.authUserName) this.dom.authUserName.textContent = this.currentUser?.name || 'Oyuncu';
      if (this.dom.authUserEmailDisplay) this.dom.authUserEmailDisplay.textContent = this.currentUser?.email || '';
      if (this.dom.authAvatarIcon) {
        const photoUrl = this.currentUser?.photoURL || '';
        const avObj = this.getAvatarObj(this.currentUser?.avatarId || this.selectedCreateAvatar);
        if (photoUrl) {
          this.dom.authAvatarIcon.innerHTML = `<img src="${escapeHtml(photoUrl)}" class="auth-avatar-photo" referrerpolicy="no-referrer" alt="${escapeHtml(this.currentUser?.name || 'Oyuncu')}" />`;
        } else if (avObj?.image) {
          this.dom.authAvatarIcon.innerHTML = `<img src="${escapeHtml(avObj.image)}" class="auth-avatar-photo" alt="${escapeHtml(avObj.name)}" />`;
        } else {
          this.dom.authAvatarIcon.textContent = isAdmin ? '👑' : hasAI ? '🤖' : '👤';
        }
      }
      if (this.dom.authVipBadge) this.dom.authVipBadge.style.display = isAdmin ? 'inline-block' : 'none';
      if (this.dom.authAiGrantedBadge) this.dom.authAiGrantedBadge.style.display = !isAdmin && hasAI ? 'inline-block' : 'none';
      if (this.dom.authRegularBadge) this.dom.authRegularBadge.style.display = !isAdmin && !hasAI ? 'inline-block' : 'none';
      if (this.dom.adminAiPanel) {
        this.dom.adminAiPanel.classList.toggle('hidden', !isAdmin);
        if (isAdmin) {
          this.renderAdminUsersList(false);
        } else {
          this.stopAdminUsersListener();
        }
      }
      if (customNotice) this.showAuthMsg(customNotice, noticeType);
      else if (this.dom.authMsg) this.dom.authMsg.style.display = 'none';
    } else {
      this.stopAdminUsersListener();
      this.dom.authLoggedInView?.classList.add('hidden');
      this.dom.authFormsContainer?.classList.remove('hidden');
      this.dom.adminAiPanel?.classList.add('hidden');
      if (window.self !== window.top) {
        this.showOpenInBrowserFallback();
      } else {
        this.dom.authOpenBrowserWrap?.classList.add('hidden');
      }
      if (customNotice) this.showAuthMsg(customNotice, noticeType);
      else if (this.dom.authMsg) this.dom.authMsg.style.display = 'none';
    }
  }

  async renderAdminUsersList(forceFetch = false) {
    if (!this.isAdminUser() || !this.dom.adminUsersList) return;

    if (!this._adminUsersUnsub) {
      this.dom.adminUsersList.innerHTML = '<div style="color:#94a3b8; font-size:0.82rem; padding:6px;">Üyeler canlı olarak yükleniyor...</div>';
      if (this.dom.adminUsersStats) {
        this.dom.adminUsersStats.textContent = '👥 Üyeler yükleniyor...';
      }
      this._adminUsersUnsub = userDb.subscribeAllUsersForAdmin(
        (users) => {
          this._cachedAdminUsers = Array.isArray(users) ? users : [];
          this.renderAdminUsersFromCache();
        },
        (err) => {
          if (this.dom.adminUsersStats) {
            this.dom.adminUsersStats.textContent = '⚠️ Liste alınamadı';
          }
          if (this.dom.adminUsersList) {
            this.dom.adminUsersList.innerHTML = `<div style="color:#f87171; font-size:0.8rem; padding:6px;">${escapeHtml(err?.message || 'Üye listesi alınamadı.')}</div>`;
          }
        }
      );
      if (!forceFetch) return;
    }

    if (forceFetch) {
      if (this._adminUsersLoading) return;
      this._adminUsersLoading = true;
      try {
        const users = await userDb.listAllUsersForAdmin();
        this._cachedAdminUsers = Array.isArray(users) ? users : [];
        this.renderAdminUsersFromCache();
      } catch (err) {
        this.showAuthMsg(err?.message || 'Üye listesi yenilenemedi.', 'error');
      } finally {
        this._adminUsersLoading = false;
      }
    } else {
      this.renderAdminUsersFromCache();
    }
  }

  renderAdminUsersFromCache() {
    if (!this.dom.adminUsersList) return;
    const allMembers = (this._cachedAdminUsers || []).filter(
      (u) => u?.email?.toLowerCase() !== ADMIN_EMAIL
    );
    const aiActiveCount = allMembers.filter((u) => Boolean(u.aiAccess)).length;

    if (this.dom.adminUsersStats) {
      this.dom.adminUsersStats.textContent = `👥 Toplam Üye: ${allMembers.length}  •  🤖 AI Yetkili: ${aiActiveCount}`;
    }

    const term = (this.dom.inputAdminUserSearch?.value || '').trim().toLowerCase();
    const filtered = term
      ? allMembers.filter((u) => {
          const n = String(u.name || '').toLowerCase();
          const e = String(u.email || '').toLowerCase();
          return n.includes(term) || e.includes(term);
        })
      : allMembers;

    if (allMembers.length === 0) {
      this.dom.adminUsersList.innerHTML =
        '<div style="color:#94a3b8; font-size:0.82rem; padding:8px;">Henüz yönetici dışında Google ile giriş yapmış üye yok. Diğer kullanıcılar giriş yaptığında burada anında görünecektir.</div>';
      return;
    }

    if (filtered.length === 0) {
      this.dom.adminUsersList.innerHTML =
        '<div style="color:#94a3b8; font-size:0.82rem; padding:8px;">Arama kriterine uyan üye bulunamadı.</div>';
      return;
    }

    this.dom.adminUsersList.innerHTML = '';
    filtered.forEach((u) => {
      const row = document.createElement('div');
      row.className = 'admin-user-row';

      const active = Boolean(u.aiAccess);
      const meta = document.createElement('div');
      meta.className = 'admin-user-meta';
      meta.innerHTML =
        `<div class="admin-user-name-row">` +
        `<span class="admin-user-name">${escapeHtml(u.name || 'Üye')}</span>` +
        `<span class="admin-status-pill ${active ? 'granted' : 'standard'}">${active ? '🤖 AI Açık' : 'Standart'}</span>` +
        `</div>` +
        `<span class="admin-user-email">${escapeHtml(u.email || '-')}</span>`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `admin-toggle-btn ${active ? 'active' : ''}`;
      btn.textContent = active ? '🔒 Yetkiyi Kaldır' : '🤖 AI Yetkisi Ver';
      btn.onclick = async () => {
        btn.disabled = true;
        const prevText = btn.textContent;
        btn.textContent = 'Kaydediliyor...';
        try {
          await userDb.setUserAiAccess(u.uid, !active);
          soundFx.playButtonClick();
          this.showAuthMsg(
            !active
              ? `✅ ${u.email} için Yapay Zeka yetkisi açıldı.`
              : `🔒 ${u.email} için Yapay Zeka yetkisi kaldırıldı.`,
            'success'
          );
        } catch (err) {
          this.showAuthMsg(err?.message || 'Yetki güncellenemedi.', 'error');
          btn.disabled = false;
          btn.textContent = prevText;
        }
      };

      row.appendChild(meta);
      row.appendChild(btn);
      this.dom.adminUsersList.appendChild(row);
    });
  }

  showAuthMsg(msg, type = 'info') {
    if (!this.dom.authMsg) return;
    this.dom.authMsg.textContent = msg;
    this.dom.authMsg.style.display = 'block';
    if (type === 'error') {
      this.dom.authMsg.style.background = 'rgba(239, 68, 68, 0.2)';
      this.dom.authMsg.style.border = '1px solid rgba(239, 68, 68, 0.5)';
      this.dom.authMsg.style.color = '#f87171';
    } else if (type === 'success') {
      this.dom.authMsg.style.background = 'rgba(34, 197, 94, 0.2)';
      this.dom.authMsg.style.border = '1px solid rgba(34, 197, 94, 0.5)';
      this.dom.authMsg.style.color = '#4ade80';
    } else {
      this.dom.authMsg.style.background = 'rgba(56, 189, 248, 0.2)';
      this.dom.authMsg.style.border = '1px solid rgba(56, 189, 248, 0.5)';
      this.dom.authMsg.style.color = '#38bdf8';
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new AppManager();
});
