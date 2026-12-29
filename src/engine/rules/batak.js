import { createStandardDeck, SUITS } from '../cards.js';
import { antiCheat } from '../security/antiCheat.js';

export class BatakGameEngine {
  constructor(mode = 'IHALELI', totalRounds = 10) {
    this.mode = mode; // 'IHALELI', 'KOZ_MACA', or 'ESLI' (Paired 2v2 Batak)
    this.totalRounds = Math.max(10, Number(totalRounds) || 10);
    this.currentRound = 0;

    // 4 Players: [{ id, name, isBot, hand: [], tricksTaken: 0, bid: 0, roundScore: 0, totalScore: 0 }]
    this.players = [];
    this.roundHistory = []; // Round-by-round Yazboz score history
    this.deck = [];
    this.currentTurn = 0;
    this.leadPlayerIndex = 0; // Player who started current trick
    this.currentTrick = []; // [{ playerIndex, card }]
    this.trumpSuit = 'S'; // Default Spades (Maça)
    this.trumpBroken = false; // Cannot lead trump until trump is played or player has only trumps

    // Bidding phase state
    this.highestBid = 0;
    this.highestBidderIndex = -1;
    this.bidTurn = 0;
    this.consecutivePasses = 0;
    this.biddingActive = false;
    this.choosingTrump = false;

    // Paired (Eşli) Batak state: Team 0 = seats 0 & 2, Team 1 = seats 1 & 3
    this.teamScores = [0, 0];
    this.teamRoundScores = [0, 0];
    this.exposedPartnerSeat = -1;
    this.declarerControlsPartner = true;

    this.playSeq = 0;
    this.lastPlay = null;
    this.lastCompletedTrick = null;
    this.gameState = 'IDLE'; // 'IDLE', 'BIDDING', 'CHOOSE_TRUMP', 'PLAYING', 'ROUND_OVER', 'GAME_OVER'
    this.eventListeners = [];
    this.gameLog = [];
    this._timers = new Set();
  }

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      this._timers.delete(id);
      fn();
    }, ms);
    this._timers.add(id);
    return id;
  }

  clearTimers() {
    this._timers.forEach((id) => clearTimeout(id));
    this._timers.clear();
  }

  isPairedMode() {
    return this.mode === 'ESLI';
  }

  getPartnerIndex(seatIndex) {
    return (Number(seatIndex) + 2) % 4;
  }

  getTeamIndex(seatIndex) {
    return Math.abs(Number(seatIndex) || 0) % 2;
  }

  arePartners(a, b) {
    return this.isPairedMode() && a !== b && this.getTeamIndex(a) === this.getTeamIndex(b);
  }

  getTeamTricks(teamIdx) {
    const t = Math.abs(Number(teamIdx) || 0) % 2;
    return (this.players[t]?.tricksTaken || 0) + (this.players[t + 2]?.tricksTaken || 0);
  }

  getTeamLabel(teamIdx) {
    const t = Math.abs(Number(teamIdx) || 0) % 2;
    const short = (name = '') => {
      const clean = String(name || '').replace(/\s*\(Bot\)/i, '').trim();
      return clean.length > 10 ? clean.slice(0, 9) + '…' : clean;
    };
    const pA = short(this.players[t]?.name || `Oyuncu ${t + 1}`);
    const pB = short(this.players[t + 2]?.name || `Oyuncu ${t + 3}`);
    return `${pA} & ${pB}`;
  }

  isPartnerControlledBySeat(seatIndex, partnerSeat) {
    if (!this.isPairedMode() || this.gameState !== 'PLAYING' || !this.declarerControlsPartner) {
      return false;
    }
    const declarerSeat = this.highestBidderIndex;
    if (declarerSeat < 0 || seatIndex !== declarerSeat || partnerSeat !== this.exposedPartnerSeat) {
      return false;
    }
    return Boolean(this.players[partnerSeat]?.isBot && !this.players[seatIndex]?.isBot);
  }

  setDeclarerControlsPartner(enabled) {
    this.declarerControlsPartner = Boolean(enabled);
    this.emit('partner_control_changed', {
      declarerControlsPartner: this.declarerControlsPartner,
      exposedPartnerSeat: this.exposedPartnerSeat,
    });
    if (!this.declarerControlsPartner && this.gameState === 'PLAYING' && this.currentTurn === this.exposedPartnerSeat) {
      this.checkTurnAction();
    }
  }

  onEvent(callback) {
    this.eventListeners.push(callback);
  }

  emit(event, data) {
    this.eventListeners.forEach((cb) => cb(event, data));
  }

  log(message) {
    this.gameLog.unshift(message);
    if (this.gameLog.length > 25) this.gameLog.pop();
    this.emit('log', { message, log: this.gameLog });
  }

  initPlayers(customNames = []) {
    this.players = [];
    for (let i = 0; i < 4; i++) {
      const cfg = customNames[i];
      const isObj = cfg && typeof cfg === 'object';
      const isBot = isObj ? Boolean(cfg.isBot) : i !== 0;
      const defaultName = !isBot ? (i === 0 ? 'Oyuncu (Siz)' : `Oyuncu ${i + 1}`) : `Bot ${i}`;
      this.players.push({
        id: i,
        name: (isObj ? cfg.name : cfg) || defaultName,
        isBot,
        avatarId: isObj ? cfg.avatarId || null : null,
        clientId: isObj ? cfg.clientId || null : null,
        hand: [],
        tricksTaken: 0,
        bid: 0,
        hasPassed: false,
        roundScore: 0,
        totalScore: 0,
      });
    }
  }

  getSnapshot() {
    return {
      gameType: this.isPairedMode() ? 'ESLI_BATAK' : 'BATAK',
      mode: this.mode,
      totalRounds: this.totalRounds,
      currentRound: this.currentRound,
      currentTurn: this.currentTurn,
      leadPlayerIndex: this.leadPlayerIndex,
      currentTrick: this.currentTrick.map((t) => ({ playerIndex: t.playerIndex, card: t.card })),
      trumpSuit: this.trumpSuit,
      trumpBroken: this.trumpBroken,
      highestBid: this.highestBid,
      highestBidderIndex: this.highestBidderIndex,
      bidTurn: this.bidTurn,
      consecutivePasses: this.consecutivePasses,
      biddingActive: this.biddingActive,
      choosingTrump: this.choosingTrump,
      teamScores: [...this.teamScores],
      teamRoundScores: [...this.teamRoundScores],
      exposedPartnerSeat: this.exposedPartnerSeat,
      declarerControlsPartner: this.declarerControlsPartner,
      playSeq: this.playSeq || 0,
      lastPlay: this.lastPlay ? { ...this.lastPlay } : null,
      lastCompletedTrick: this.lastCompletedTrick
        ? {
            ...this.lastCompletedTrick,
            trick: (this.lastCompletedTrick.trick || []).map((t) => ({ playerIndex: t.playerIndex, card: t.card })),
          }
        : null,
      gameState: this.gameState,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        avatarId: p.avatarId || null,
        clientId: p.clientId || null,
        hand: p.hand,
        tricksTaken: p.tricksTaken,
        bid: p.bid,
        hasPassed: p.hasPassed,
        roundScore: p.roundScore,
        totalScore: p.totalScore,
      })),
      roundHistory: this.roundHistory,
      gameLog: this.gameLog.slice(0, 8),
    };
  }

  applySnapshot(snap) {
    if (!snap) return;
    this.mode = snap.mode ?? this.mode;
    this.totalRounds = Math.max(10, Number(snap.totalRounds ?? this.totalRounds) || 10);
    this.currentRound = snap.currentRound ?? this.currentRound;
    this.currentTurn = snap.currentTurn ?? this.currentTurn;
    this.leadPlayerIndex = snap.leadPlayerIndex ?? this.leadPlayerIndex;
    this.currentTrick = snap.currentTrick || [];
    this.trumpSuit = snap.trumpSuit ?? this.trumpSuit;
    this.trumpBroken = Boolean(snap.trumpBroken);
    this.highestBid = snap.highestBid ?? 0;
    this.highestBidderIndex = snap.highestBidderIndex ?? -1;
    this.bidTurn = snap.bidTurn ?? 0;
    this.consecutivePasses = snap.consecutivePasses ?? 0;
    this.biddingActive = Boolean(snap.biddingActive);
    this.choosingTrump = Boolean(snap.choosingTrump);
    if (Array.isArray(snap.teamScores) && snap.teamScores.length === 2) {
      this.teamScores = [...snap.teamScores];
    }
    if (Array.isArray(snap.teamRoundScores) && snap.teamRoundScores.length === 2) {
      this.teamRoundScores = [...snap.teamRoundScores];
    }
    this.exposedPartnerSeat = snap.exposedPartnerSeat ?? this.exposedPartnerSeat ?? -1;
    if (typeof snap.declarerControlsPartner === 'boolean') {
      this.declarerControlsPartner = snap.declarerControlsPartner;
    }
    this.playSeq = snap.playSeq ?? this.playSeq ?? 0;
    this.lastPlay = snap.lastPlay ? { ...snap.lastPlay } : null;
    this.lastCompletedTrick = snap.lastCompletedTrick
      ? {
          ...snap.lastCompletedTrick,
          trick: (snap.lastCompletedTrick.trick || []).map((t) => ({ playerIndex: t.playerIndex, card: t.card })),
        }
      : null;
    this.gameState = snap.gameState ?? this.gameState;
    this.players = (snap.players || []).map((p) => ({ ...p, hand: [...(p.hand || [])] }));
    if (Array.isArray(snap.roundHistory)) this.roundHistory = [...snap.roundHistory];
    if (Array.isArray(snap.gameLog)) this.gameLog = [...snap.gameLog];
  }

  startNewMatch() {
    this.clearTimers();
    this.currentRound = 0;
    this.roundHistory = [];
    this.teamScores = [0, 0];
    this.teamRoundScores = [0, 0];
    this.exposedPartnerSeat = -1;
    this.players.forEach((p) => {
      p.totalScore = 0;
      p.roundScore = 0;
    });
    this.startNewRound();
  }

  startNewRound() {
    this.clearTimers();
    this.currentRound++;
    this.deck = antiCheat.secureShuffle(createStandardDeck());
    this.currentTrick = [];
    this.lastPlay = null;
    this.lastCompletedTrick = null;
    this.trumpBroken = false;
    this.highestBid = 0;
    this.highestBidderIndex = -1;
    this.consecutivePasses = 0;
    this.biddingActive = false;
    this.choosingTrump = false;
    this.exposedPartnerSeat = -1;
    this.teamRoundScores = [0, 0];

    // Reset player round stats
    this.players.forEach((p) => {
      p.hand = [];
      p.tricksTaken = 0;
      p.bid = 0;
      p.hasPassed = false;
      p.roundScore = 0;
    });

    // Deal 13 cards to each player
    for (let i = 0; i < 52; i++) {
      const pIdx = i % 4;
      this.players[pIdx].hand.push(this.deck[i]);
    }

    // Only bots get pre-sorted hands at deal; human members sort via button/app rule, guests arrange manually
    const suitOrder = { S: 0, H: 1, D: 2, C: 3 };
    this.players.forEach((p) => {
      if (p.isBot) {
        p.hand.sort((a, b) => {
          if (suitOrder[a.suit] !== suitOrder[b.suit]) {
            return suitOrder[a.suit] - suitOrder[b.suit];
          }
          return b.value - a.value;
        });
      }
      antiCheat.generateHandChecksum(p.id, p.hand);
    });

    this.log(`--- ${this.currentRound}. El Başladı${this.isPairedMode() ? ' (Eşli Batak)' : ''} ---`);
    this.emit('deal_complete', {
      players: this.players,
      round: this.currentRound,
      totalRounds: this.totalRounds,
    });

    if (this.mode === 'KOZ_MACA') {
      this.trumpSuit = 'S';
      this.trumpBroken = false;
      this.highestBid = 0;
      this.highestBidderIndex = -1;
      this.startKozMacaBidding();
    } else {
      this.startIhaleBidding();
    }
  }

  // --- BIDDING PHASE ---
  startIhaleBidding() {
    this.gameState = 'BIDDING';
    this.biddingActive = true;
    this.bidTurn = (Math.max(1, this.currentRound) - 1) % 4; // Rotate starter every round
    this.highestBid = 4; // minimum bid is 5 (or pass)
    this.highestBidderIndex = -1;
    this.consecutivePasses = 0;

    this.log(
      `${this.isPairedMode() ? 'Eşli ihale' : 'İhale'} başladı (${this.players[this.bidTurn]?.name} başlıyor). Minimum teklif 5.`
    );
    this.emit('bidding_started', {
      bidTurn: this.bidTurn,
      highestBid: this.highestBid,
      highestBidderIndex: this.highestBidderIndex,
    });

    this.checkBidTurn();
  }

  startKozMacaBidding() {
    this.gameState = 'BIDDING';
    this.biddingActive = true;
    this.bidTurn = (Math.max(1, this.currentRound) - 1) % 4;
    this.trumpSuit = 'S';
    this.log(`Koz Maça ihale başladı (${this.players[this.bidTurn]?.name} başlıyor). Koz sabit MAÇA (♠).`);
    this.emit('bidding_started', {
      bidTurn: this.bidTurn,
      highestBid: this.highestBid,
      highestBidderIndex: this.highestBidderIndex,
    });
    this.checkBidTurn();
  }

  submitBid(playerIndex, bidValue) {
    // bidValue: 0 for Pass, 5..13 for amount
    if (this.gameState !== 'BIDDING' || this.bidTurn !== playerIndex) return false;
    const player = this.players[playerIndex];

    if (bidValue === 0) {
      player.hasPassed = true;
      this.log(`${player.name}: Pas`);
      this.consecutivePasses++;
    } else {
      if (bidValue <= this.highestBid && this.highestBidderIndex !== -1) {
        return false; // Invalid bid
      }
      if (bidValue < 5 || bidValue > 13) {
        return false;
      }
      player.bid = bidValue;
      this.highestBid = bidValue;
      this.highestBidderIndex = playerIndex;
      this.log(`${player.name} ihaleyi ${bidValue}'e yükseltti!`);
      this.consecutivePasses = 0;
    }

    this.emit('bid_placed', {
      playerIndex,
      bid: bidValue,
      highestBid: this.highestBid,
      highestBidderIndex: this.highestBidderIndex,
    });

    const activeBidders = this.players.filter((p) => !p.hasPassed);

    if (this.highestBidderIndex !== -1 && activeBidders.length === 1 && activeBidders[0].id === this.highestBidderIndex) {
      this.finishBidding();
      return true;
    } else if (activeBidders.length === 0) {
      // Everyone passed! Dealer gets forced minimum bid (5 in authentic Eşli Batak, 4 in Tekli İhaleli)
      const dealerIdx = (Math.max(1, this.currentRound) + 2) % 4;
      const forcedBid = this.isPairedMode() ? 5 : 4;
      this.highestBidderIndex = dealerIdx;
      this.highestBid = forcedBid;
      this.players[dealerIdx].bid = forcedBid;
      this.log(`Herkes pas dedi. İhale ${forcedBid} ile zorunlu olarak ${this.players[dealerIdx].name}'e kaldı.`);
      this.finishBidding();
      return true;
    }

    do {
      this.bidTurn = (this.bidTurn + 1) % 4;
    } while (this.players[this.bidTurn].hasPassed);

    this.emit('bid_turn_changed', {
      bidTurn: this.bidTurn,
      highestBid: this.highestBid,
      highestBidderIndex: this.highestBidderIndex,
    });

    this.checkBidTurn();
    return true;
  }

  finishBidding() {
    this.biddingActive = false;
    const winner = this.players[this.highestBidderIndex];
    winner.bid = this.highestBid;
    this.log(`İhale ${winner.bid} ile ${winner.name}'de kaldı!`);

    if (this.mode === 'KOZ_MACA') {
      this.trumpSuit = 'S';
      this.startPlayingPhase();
    } else {
      this.gameState = 'CHOOSE_TRUMP';
      this.choosingTrump = true;
      this.emit('choose_trump_phase', { playerIndex: this.highestBidderIndex });

      if (winner.isBot) {
        this._schedule(() => {
          if (this.gameState === 'CHOOSE_TRUMP' && this.highestBidderIndex === winner.id) {
            const chosenTrump = this.chooseBotTrump(winner);
            this.setTrump(winner.id, chosenTrump);
          }
        }, 1000);
      }
    }
  }

  setTrump(playerIndex, suit) {
    if (this.gameState !== 'CHOOSE_TRUMP' || playerIndex !== this.highestBidderIndex) return false;
    if (!SUITS[suit]) return false;
    this.trumpSuit = suit;
    this.choosingTrump = false;
    const suitName = SUITS[suit].name;
    const symbol = SUITS[suit].symbol;
    this.log(`Koz seçildi: ${suitName} (${symbol})`);
    this.emit('trump_chosen', { trumpSuit: suit, suitName, symbol });

    this.startPlayingPhase();
    return true;
  }

  startPlayingPhase() {
    this.gameState = 'PLAYING';
    this.leadPlayerIndex = this.highestBidderIndex;
    this.currentTurn = this.highestBidderIndex;
    this.currentTrick = [];

    if (this.isPairedMode()) {
      this.exposedPartnerSeat = this.getPartnerIndex(this.highestBidderIndex);
      this.log(`🤝 Eşli Batak: ${this.players[this.exposedPartnerSeat]?.name} elini masaya açtı!`);
    } else {
      this.exposedPartnerSeat = -1;
    }

    this.log(`${this.players[this.currentTurn].name} ilk kağıdı atıyor.`);
    this.emit('playing_started', {
      currentTurn: this.currentTurn,
      trumpSuit: this.trumpSuit,
      exposedPartnerSeat: this.exposedPartnerSeat,
    });

    this.checkTurnAction();
  }

  checkBidTurn() {
    if (this.gameState !== 'BIDDING') return;
    const activePlayer = this.players[this.bidTurn];
    if (activePlayer && activePlayer.isBot) {
      this._schedule(() => {
        if (this.gameState === 'BIDDING' && this.bidTurn === activePlayer.id) {
          const botBid = this.calculateBotBid(activePlayer);
          this.submitBid(activePlayer.id, botBid);
        }
      }, 900 + Math.random() * 500);
    }
  }

  calculateBotBid(botPlayer) {
    let estimatedTricks = 0;
    const suitCounts = { S: 0, H: 0, D: 0, C: 0 };

    botPlayer.hand.forEach((c) => {
      suitCounts[c.suit]++;
      if (c.rank === 'A') estimatedTricks += 1.0;
      else if (c.rank === 'K') estimatedTricks += 0.7;
      else if (c.rank === 'Q') estimatedTricks += 0.4;
      else if (c.rank === 'J') estimatedTricks += 0.2;
    });

    const maxSuitCount = Math.max(...Object.values(suitCounts));
    if (maxSuitCount >= 5) estimatedTricks += (maxSuitCount - 4) * 0.9;

    if (this.isPairedMode()) {
      // Account for partner's expected trick contribution in 2v2 Batak
      estimatedTricks = Math.min(11, estimatedTricks + 2.3);
      const roundedTricks = Math.floor(estimatedTricks);
      const minBidNeeded = this.highestBidderIndex === -1 ? 5 : this.highestBid + 1;

      if (this.highestBidderIndex !== -1 && this.arePartners(botPlayer.id, this.highestBidderIndex)) {
        // Don't needlessly overbid your own partner unless hand is much stronger
        if (roundedTricks >= this.highestBid + 2 && minBidNeeded <= 11) {
          return minBidNeeded;
        }
        return 0;
      }

      if (roundedTricks >= minBidNeeded && minBidNeeded >= 5 && minBidNeeded <= 11) {
        return minBidNeeded;
      }
      return 0;
    }

    const roundedTricks = Math.floor(estimatedTricks);
    const minBidNeeded = this.highestBid === 0 ? 5 : this.highestBid + 1;

    if (roundedTricks >= minBidNeeded && roundedTricks >= 5 && roundedTricks <= 10) {
      return minBidNeeded;
    }
    return 0;
  }

  chooseBotTrump(botPlayer) {
    const suitCounts = { S: 0, H: 0, D: 0, C: 0 };
    const suitHighPoints = { S: 0, H: 0, D: 0, C: 0 };

    botPlayer.hand.forEach((c) => {
      suitCounts[c.suit]++;
      if (c.rank === 'A') suitHighPoints[c.suit] += 4;
      if (c.rank === 'K') suitHighPoints[c.suit] += 3;
      if (c.rank === 'Q') suitHighPoints[c.suit] += 2;
    });

    let bestSuit = 'S';
    let bestScore = -1;

    for (const suit of ['S', 'H', 'D', 'C']) {
      const score = suitCounts[suit] * 3 + suitHighPoints[suit];
      if (score > bestScore) {
        bestScore = score;
        bestSuit = suit;
      }
    }
    return bestSuit;
  }

  // --- TRICK PLAY RULES ENFORCEMENT ---
  getLegalCards(playerIndex) {
    const player = this.players[playerIndex];
    if (!player) return [];
    const hand = player.hand;
    if (hand.length === 0) return [];

    // If starting a trick (Lead Player)
    if (this.currentTrick.length === 0) {
      const nonTrumpCards = hand.filter((c) => c.suit !== this.trumpSuit);
      if (!this.trumpBroken && nonTrumpCards.length > 0) {
        return nonTrumpCards;
      }
      return hand;
    }

    const leadCard = this.currentTrick[0].card;
    const leadSuit = leadCard.suit;

    // 1. Must follow lead suit if held
    const cardsOfLeadSuit = hand.filter((c) => c.suit === leadSuit);
    if (cardsOfLeadSuit.length > 0) {
      const trumpAlreadyPlayed =
        leadSuit !== this.trumpSuit && this.currentTrick.some((t) => t.card.suit === this.trumpSuit);
      if (!trumpAlreadyPlayed) {
        // Must raise (play higher card of lead suit) if able
        const currentHighestLeadVal = Math.max(
          ...this.currentTrick.filter((t) => t.card.suit === leadSuit).map((t) => t.card.value)
        );
        const higherCards = cardsOfLeadSuit.filter((c) => c.value > currentHighestLeadVal);
        if (higherCards.length > 0) {
          return higherCards;
        }
      }
      return cardsOfLeadSuit;
    }

    // 2. Player has NO cards of lead suit -> MUST play Koz (Trump / Çakmak) if no higher trump blocks it
    const trumpCardsInHand = hand.filter((c) => c.suit === this.trumpSuit);
    if (trumpCardsInHand.length > 0) {
      const trumpsInTrick = this.currentTrick.filter((t) => t.card.suit === this.trumpSuit);
      if (trumpsInTrick.length > 0) {
        const highestTrumpInTrick = Math.max(...trumpsInTrick.map((t) => t.card.value));
        const higherTrumps = trumpCardsInHand.filter((c) => c.value > highestTrumpInTrick);
        if (higherTrumps.length > 0) {
          // Authentic over-trump rule: must beat existing trump if able
          return higherTrumps;
        }
        // Authentic no-forced-under-trump rule (alta çakma zorunlu değil): may discard any card or play smaller trump
        return hand;
      }
      return trumpCardsInHand;
    }

    // 3. Player has no lead suit and no trump -> Can discard any card (Yan kaçma)
    return hand;
  }

  isCardPlayable(playerIndex, cardId) {
    const legalCards = this.getLegalCards(playerIndex);
    return legalCards.some((c) => c.id === cardId);
  }

  getIllegalCardReason(playerIndex, cardId) {
    const player = this.players[playerIndex];
    if (!player) return 'Geçersiz oyuncu.';
    const card = player.hand.find((c) => c.id === cardId);
    if (!card) return 'Kart elinizde değil.';
    if (this.isCardPlayable(playerIndex, cardId)) return null;

    const suitNames = { S: 'Maça (♠)', H: 'Kupa (♥)', D: 'Karo (♦)', C: 'Sinek (♣)' };
    const trumpName = suitNames[this.trumpSuit] || this.trumpSuit;

    if (this.currentTrick.length === 0) {
      return `Koz (${trumpName}) henüz kırılmadığı için önce koz dışı bir kart açmalısınız.`;
    }
    const leadSuit = this.currentTrick[0].card.suit;
    const leadName = suitNames[leadSuit] || leadSuit;
    const hasLead = player.hand.some((c) => c.suit === leadSuit);
    if (hasLead) {
      if (card.suit !== leadSuit) {
        return `Yerdeki renge (${leadName}) uymak zorundasınız.`;
      }
      return `Masadaki en büyük ${leadName} kartını yükseltmek zorundasınız.`;
    }
    const trumpsInHand = player.hand.filter((c) => c.suit === this.trumpSuit);
    if (trumpsInHand.length > 0) {
      const trumpsInTrick = this.currentTrick.filter((t) => t.card.suit === this.trumpSuit);
      if (trumpsInTrick.length === 0) {
        return `Yer rengi yok; elinizdeki koz (${trumpName}) ile çakmak zorundasınız.`;
      }
      const highestTrumpInTrick = Math.max(...trumpsInTrick.map((t) => t.card.value));
      if (trumpsInHand.some((c) => c.value > highestTrumpInTrick)) {
        return `Masadaki mevcut kozu (${trumpName}) daha büyük kozla yükseltmelisiniz.`;
      }
    }
    return 'Bu kart şu anda oynanamaz.';
  }

  getTrickWinningPlay(trick = this.currentTrick) {
    if (!Array.isArray(trick) || trick.length === 0) return null;
    const leadSuit = trick[0].card.suit;
    let winningPlay = trick[0];

    for (let i = 1; i < trick.length; i++) {
      const play = trick[i];
      if (winningPlay.card.suit === this.trumpSuit) {
        if (play.card.suit === this.trumpSuit && play.card.value > winningPlay.card.value) {
          winningPlay = play;
        }
      } else {
        if (play.card.suit === this.trumpSuit) {
          winningPlay = play;
        } else if (play.card.suit === leadSuit && play.card.value > winningPlay.card.value) {
          winningPlay = play;
        }
      }
    }
    return winningPlay;
  }

  playCard(playerIndex, cardId) {
    if (this.gameState !== 'PLAYING' || this.currentTurn !== playerIndex) return false;
    if (this.currentTrick.length >= 4) return false;
    if (!this.isCardPlayable(playerIndex, cardId)) {
      const reason = this.getIllegalCardReason(playerIndex, cardId);
      this.log(`⚠️ Kural ihlali: ${reason || 'Bu kartı oynayamazsınız!'}`);
      return false;
    }

    const player = this.players[playerIndex];
    const cardIdx = player.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) return false;
    const playedCard = player.hand.splice(cardIdx, 1)[0];

    if (this.currentTrick.length === 0) {
      this.lastCompletedTrick = null;
    }

    if (playedCard.suit === this.trumpSuit && !this.trumpBroken) {
      this.trumpBroken = true;
      this.log(`💥 Koz açıldı! (${SUITS[this.trumpSuit].name})`);
    }

    this.currentTrick.push({
      playerIndex,
      card: playedCard,
    });

    this.playSeq++;
    this.lastPlay = {
      seq: this.playSeq,
      playerIndex,
      playerName: player.name,
      card: playedCard,
      trickCount: this.currentTrick.length,
      isTrump: playedCard.suit === this.trumpSuit,
      isLead: this.currentTrick.length === 1,
    };

    this.log(`${player.name}: ${playedCard.rank} ${playedCard.suitName}`);
    this.emit('card_played', {
      playerIndex,
      card: playedCard,
      trickCount: this.currentTrick.length,
      isTrump: this.lastPlay.isTrump,
      isLead: this.lastPlay.isLead,
      playSeq: this.playSeq,
      lastPlay: this.lastPlay,
    });

    if (this.currentTrick.length === 4) {
      this._schedule(() => {
        this.evaluateTrick();
      }, 1250);
    } else {
      this.currentTurn = (this.currentTurn + 1) % 4;
      this.emit('turn_changed', { currentTurn: this.currentTurn });
      this.checkTurnAction();
    }

    return true;
  }

  evaluateTrick() {
    if (this.gameState !== 'PLAYING' || this.currentTrick.length === 0) return;
    const winningPlay = this.getTrickWinningPlay(this.currentTrick);
    if (!winningPlay) return;

    const winner = this.players[winningPlay.playerIndex];
    const trickCopy = this.currentTrick.map((t) => ({ playerIndex: t.playerIndex, card: t.card }));
    winner.tricksTaken++;
    this.lastCompletedTrick = {
      seq: this.playSeq,
      winnerIndex: winner.id,
      winnerName: winner.name,
      winningCard: winningPlay.card,
      trick: trickCopy,
    };
    const teamSuffix = this.isPairedMode()
      ? ` • Takım: ${this.getTeamTricks(this.getTeamIndex(winner.id))} el`
      : ` Toplam: ${winner.tricksTaken}`;
    this.log(`🏆 Eli ${winner.name} aldı (${winningPlay.card.rank} ${winningPlay.card.suitName})!${teamSuffix}`);

    this.emit('trick_completed', {
      winnerIndex: winner.id,
      winnerName: winner.name,
      winningCard: winningPlay.card,
      trick: trickCopy,
    });

    this.currentTrick = [];

    const allCardsPlayed = this.players.every((p) => p.hand.length === 0);
    if (allCardsPlayed) {
      this._schedule(() => {
        if (this.gameState !== 'PLAYING') return;
        this.endRound();
      }, 1200);
    } else {
      this.leadPlayerIndex = winner.id;
      this.currentTurn = winner.id;
      this.emit('turn_changed', { currentTurn: this.currentTurn });
      this.checkTurnAction();
    }
  }

  checkTurnAction() {
    if (this.gameState !== 'PLAYING') return;
    const activePlayer = this.players[this.currentTurn];
    if (!activePlayer || !activePlayer.isBot) return;

    // In Eşli Batak, wait for the human declarer to play the exposed bot partner's hand when enabled
    if (
      this.isPairedMode() &&
      this.declarerControlsPartner &&
      activePlayer.id === this.exposedPartnerSeat &&
      this.highestBidderIndex >= 0 &&
      !this.players[this.highestBidderIndex]?.isBot
    ) {
      return;
    }

    this._schedule(() => {
      if (this.gameState !== 'PLAYING' || this.currentTurn !== activePlayer.id) return;
      if (
        this.isPairedMode() &&
        this.declarerControlsPartner &&
        activePlayer.id === this.exposedPartnerSeat &&
        this.highestBidderIndex >= 0 &&
        !this.players[this.highestBidderIndex]?.isBot
      ) {
        return;
      }
      const chosenCard = this.chooseBotPlayCard(activePlayer);
      if (chosenCard) {
        this.playCard(activePlayer.id, chosenCard.id);
      }
    }, 800 + Math.random() * 500);
  }

  chooseBotPlayCard(botPlayer) {
    const legalCards = this.getLegalCards(botPlayer.id);
    if (legalCards.length === 0) return null;

    // Leading a trick
    if (this.currentTrick.length === 0) {
      if (this.isPairedMode()) {
        const partner = this.players[this.getPartnerIndex(botPlayer.id)];
        if (partner?.hand?.length > 0 && partner.hand.some((c) => c.suit === this.trumpSuit)) {
          // Give partner a ruffing lead if partner is void in a non-trump suit
          const ruffLeads = legalCards.filter(
            (c) => c.suit !== this.trumpSuit && !partner.hand.some((pc) => pc.suit === c.suit)
          );
          if (ruffLeads.length > 0) {
            ruffLeads.sort((a, b) => a.value - b.value);
            return ruffLeads[0];
          }
        }
      }
      const aces = legalCards.filter((c) => c.rank === 'A' && c.suit !== this.trumpSuit);
      if (aces.length > 0) return aces[0];

      legalCards.sort((a, b) => a.value - b.value);
      return legalCards[0];
    }

    // Following a trick — sort legal cards descending
    legalCards.sort((a, b) => b.value - a.value);

    const currentWinner = this.getTrickWinningPlay(this.currentTrick);
    if (this.isPairedMode() && currentWinner && this.arePartners(botPlayer.id, currentWinner.playerIndex)) {
      const partnerCard = currentWinner.card;
      const partnerHoldingStrong =
        partnerCard.suit === this.trumpSuit || partnerCard.value >= 13 || this.currentTrick.length === 3;
      if (partnerHoldingStrong) {
        // Partner already holds the trick safely — play lowest legal card to conserve trumps & honors
        return legalCards[legalCards.length - 1];
      }
    }

    const leadSuit = this.currentTrick[0].card.suit;
    const highestTrickCard = currentWinner?.card || this.currentTrick[0].card;

    const winningCards = legalCards.filter((c) => {
      if (highestTrickCard.suit === this.trumpSuit) {
        return c.suit === this.trumpSuit && c.value > highestTrickCard.value;
      }
      if (c.suit === this.trumpSuit) return true;
      return c.suit === leadSuit && c.value > highestTrickCard.value;
    });

    if (winningCards.length > 0) {
      // Pick lowest winning card
      return winningCards[winningCards.length - 1];
    }

    // Cannot win trick, discard lowest legal card
    return legalCards[legalCards.length - 1];
  }

  endRound() {
    this.clearTimers();
    this.gameState = 'ROUND_OVER';

    if (this.isPairedMode()) {
      const bidTeam = this.getTeamIndex(this.highestBidderIndex >= 0 ? this.highestBidderIndex : 0);
      const defTeam = 1 - bidTeam;
      const bidTricks = this.getTeamTricks(bidTeam);
      const defTricks = this.getTeamTricks(defTeam);
      const bidMade = bidTricks >= this.highestBid;

      const bidScore = bidMade ? bidTricks * 10 : -(this.highestBid * 10);
      const defScore = defTricks === 0 ? -10 : defTricks * 10;

      this.teamRoundScores = [0, 0];
      this.teamRoundScores[bidTeam] = bidScore;
      this.teamRoundScores[defTeam] = defScore;

      this.teamScores[0] = (this.teamScores[0] || 0) + this.teamRoundScores[0];
      this.teamScores[1] = (this.teamScores[1] || 0) + this.teamRoundScores[1];

      this.players.forEach((p) => {
        const t = this.getTeamIndex(p.id);
        p.roundScore = this.teamRoundScores[t];
        p.totalScore = this.teamScores[t];
      });

      const bidLabel = this.getTeamLabel(bidTeam);
      const defLabel = this.getTeamLabel(defTeam);
      if (bidMade) {
        this.log(`🎉 ${bidLabel} ihaleyi tutturdu (${bidTricks}/${this.highestBid})! +${bidScore} Puan.`);
      } else {
        this.log(`💥 ${bidLabel} BATTI (${bidTricks}/${this.highestBid})! ${bidScore} Puan.`);
      }
      if (defTricks === 0) {
        this.log(`⚠️ ${defLabel} hiç el alamadı (çıkmaz cezası)! -10 Puan.`);
      } else {
        this.log(`🤝 ${defLabel}: ${defTricks} el (+${defScore} Puan).`);
      }

      this.roundHistory.push({
        round: this.currentRound,
        isPaired: true,
        trumpSuit: this.trumpSuit,
        bidderIndex: this.highestBidderIndex,
        bidTeam,
        bid: this.highestBid,
        teamTricks: [this.getTeamTricks(0), this.getTeamTricks(1)],
        teamRoundScores: [...this.teamRoundScores],
        teamTotals: [...this.teamScores],
        scores: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          teamIndex: this.getTeamIndex(p.id),
          bid: p.id === this.highestBidderIndex ? p.bid : 0,
          tricksTaken: p.tricksTaken,
          roundScore: p.roundScore,
          totalScore: p.totalScore,
          batti: this.getTeamIndex(p.id) === bidTeam && !bidMade,
        })),
      });

      if (this.currentRound >= this.totalRounds) {
        if (this.teamScores[0] === this.teamScores[1]) {
          this.gameState = 'ROUND_OVER';
          this.log(`⚖️ Skorlar eşit (${this.teamScores[0]} - ${this.teamScores[1]})! Uzatma eli oynanacak.`);
          this.emit('round_ended', {
            round: this.currentRound,
            totalRounds: this.totalRounds,
            overtime: true,
            isPaired: true,
            teamScores: [...this.teamScores],
            players: this.players,
            roundHistory: this.roundHistory,
          });
        } else {
          this.gameState = 'GAME_OVER';
          const winTeam = this.teamScores[0] > this.teamScores[1] ? 0 : 1;
          const winner = {
            id: `team_${winTeam}`,
            teamIndex: winTeam,
            name: this.getTeamLabel(winTeam),
            teammateNames: [this.players[winTeam]?.name, this.players[winTeam + 2]?.name].filter(Boolean),
            totalScore: this.teamScores[winTeam],
            teamScores: [...this.teamScores],
          };
          this.log(`🏆 EŞLİ BATAK TAMAMLANDI! Şampiyon Takım: ${winner.name} (${winner.totalScore} Puan)`);
          this.emit('match_winner', {
            winner,
            isPaired: true,
            teamScores: [...this.teamScores],
            players: this.players,
            roundHistory: this.roundHistory,
          });
        }
      } else {
        this.emit('round_ended', {
          round: this.currentRound,
          totalRounds: this.totalRounds,
          isPaired: true,
          teamScores: [...this.teamScores],
          players: this.players,
          roundHistory: this.roundHistory,
        });
      }
      return;
    }

    // Individual Batak Scoring (IHALELI / KOZ_MACA)
    this.players.forEach((p) => {
      if (p.id === this.highestBidderIndex) {
        if (p.tricksTaken >= p.bid) {
          const extra = p.tricksTaken - p.bid;
          p.roundScore = p.bid * 10 + extra;
          this.log(`🎉 ${p.name} ihaleyi tutturdu (${p.tricksTaken}/${p.bid})! +${p.roundScore} Puan.`);
        } else {
          p.roundScore = -(p.bid * 10);
          this.log(`💥 ${p.name} BATTI (${p.tricksTaken}/${p.bid})! ${p.roundScore} Puan.`);
        }
      } else {
        p.roundScore = p.tricksTaken * 10;
        this.log(`${p.name}: ${p.tricksTaken} el aldı (+${p.roundScore} Puan).`);
      }
      p.totalScore += p.roundScore;
    });

    this.roundHistory.push({
      round: this.currentRound,
      trumpSuit: this.trumpSuit,
      bidderIndex: this.highestBidderIndex,
      bid: this.highestBid,
      scores: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        bid: p.id === this.highestBidderIndex ? p.bid : 0,
        tricksTaken: p.tricksTaken,
        roundScore: p.roundScore,
        totalScore: p.totalScore,
        batti: p.id === this.highestBidderIndex && p.tricksTaken < p.bid,
      })),
    });

    if (this.currentRound >= this.totalRounds) {
      this.gameState = 'GAME_OVER';
      const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore);
      const winner = sorted[0];
      this.log(`🏆 BATAK OYUNU TAMAMLANDI! Şampiyon: ${winner.name} (${winner.totalScore} Puan)`);
      this.emit('match_winner', { winner, players: this.players, roundHistory: this.roundHistory });
    } else {
      this.emit('round_ended', {
        round: this.currentRound,
        totalRounds: this.totalRounds,
        players: this.players,
        roundHistory: this.roundHistory,
      });
    }
  }
}
