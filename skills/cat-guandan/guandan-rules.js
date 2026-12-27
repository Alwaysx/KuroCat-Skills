/**
 * 4-Cat Guandan (四猫掼蛋 · KCS-CAT-GUANDAN)
 * Authentic 108-card 2v2 Guandan rules engine, wildcard combo classifier,
 * vertical-column hand sorter, tribute/anti-tribute flow, and cooperative 2v2 AI.
 *
 * Pure deterministic UMD module (Node CommonJS + browser window.CatGuandanRules).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CatGuandanRules = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var SUITS = ['s', 'h', 'c', 'd'];
  var SUIT_ORDER = { s: 0, h: 1, c: 2, d: 3, j: 4 };
  var SUIT_SYMBOL = { s: '♠', h: '♥', c: '♣', d: '♦', j: '' };
  var RANK_TO_CHAR = {
    2: '2',
    3: '3',
    4: '4',
    5: '5',
    6: '6',
    7: '7',
    8: '8',
    9: '9',
    10: 't',
    11: 'j',
    12: 'q',
    13: 'k',
    14: 'a',
  };
  var CHAR_TO_RANK = {
    '2': 2,
    '3': 3,
    '4': 4,
    '5': 5,
    '6': 6,
    '7': 7,
    '8': 8,
    '9': 9,
    t: 10,
    j: 11,
    q: 12,
    k: 13,
    a: 14,
  };
  var RANK_LABEL = {
    2: '2',
    3: '3',
    4: '4',
    5: '5',
    6: '6',
    7: '7',
    8: '8',
    9: '9',
    10: '10',
    11: 'J',
    12: 'Q',
    13: 'K',
    14: 'A',
    16: '小王',
    17: '大王',
  };

  // All 10 valid 5-card straight sequences (natural ranks; A=14 can be low in A-2-3-4-5 or high in 10-J-Q-K-A)
  var STRAIGHT_SEQS = [
    { high: 14, ranks: [10, 11, 12, 13, 14] },
    { high: 13, ranks: [9, 10, 11, 12, 13] },
    { high: 12, ranks: [8, 9, 10, 11, 12] },
    { high: 11, ranks: [7, 8, 9, 10, 11] },
    { high: 10, ranks: [6, 7, 8, 9, 10] },
    { high: 9, ranks: [5, 6, 7, 8, 9] },
    { high: 8, ranks: [4, 5, 6, 7, 8] },
    { high: 7, ranks: [3, 4, 5, 6, 7] },
    { high: 6, ranks: [2, 3, 4, 5, 6] },
    { high: 5, ranks: [14, 2, 3, 4, 5] },
  ];

  // All 12 valid 3-consecutive-pair sequences (木板/三连对: AA-22-33 through QQ-KK-AA)
  var TUBE_SEQS = [
    { high: 14, ranks: [12, 13, 14] },
    { high: 13, ranks: [11, 12, 13] },
    { high: 12, ranks: [10, 11, 12] },
    { high: 11, ranks: [9, 10, 11] },
    { high: 10, ranks: [8, 9, 10] },
    { high: 9, ranks: [7, 8, 9] },
    { high: 8, ranks: [6, 7, 8] },
    { high: 7, ranks: [5, 6, 7] },
    { high: 6, ranks: [4, 5, 6] },
    { high: 5, ranks: [3, 4, 5] },
    { high: 4, ranks: [2, 3, 4] },
    { high: 3, ranks: [14, 2, 3] },
  ];

  // All 13 valid 2-consecutive-triple sequences (钢板/二连三: AAA-222 through KKK-AAA)
  var PLATE_SEQS = [
    { high: 14, ranks: [13, 14] },
    { high: 13, ranks: [12, 13] },
    { high: 12, ranks: [11, 12] },
    { high: 11, ranks: [10, 11] },
    { high: 10, ranks: [9, 10] },
    { high: 9, ranks: [8, 9] },
    { high: 8, ranks: [7, 8] },
    { high: 7, ranks: [6, 7] },
    { high: 6, ranks: [5, 6] },
    { high: 5, ranks: [4, 5] },
    { high: 4, ranks: [3, 4] },
    { high: 3, ranks: [2, 3] },
    { high: 2, ranks: [14, 2] },
  ];

  var NON_BOMB_TYPE_PRIORITY = {
    PLATE: 7,
    TUBE: 6,
    FULL_HOUSE: 5,
    STRAIGHT: 4,
    TRIPLE: 3,
    PAIR: 2,
    SINGLE: 1,
  };

  var CARD_CACHE = {};

  function createDeck() {
    var deck = [];
    var copies = ['a', 'b'];
    for (var ci = 0; ci < copies.length; ci++) {
      var copy = copies[ci];
      for (var si = 0; si < SUITS.length; si++) {
        var suit = SUITS[si];
        for (var r = 2; r <= 14; r++) {
          deck.push(suit + RANK_TO_CHAR[r] + copy);
        }
      }
      deck.push('jb' + copy);
      deck.push('jr' + copy);
    }
    return deck;
  }

  function parseCard(cardOrId) {
    if (cardOrId && typeof cardOrId === 'object' && typeof cardOrId.id === 'string') {
      return cardOrId;
    }
    if (typeof cardOrId !== 'string') return null;
    var id = cardOrId.trim().toLowerCase();
    if (CARD_CACHE[id]) return CARD_CACHE[id];
    if (id.length !== 3) return null;
    var copy = id[2];
    if (copy !== 'a' && copy !== 'b') return null;
    var obj = null;
    if (id[0] === 'j' && (id[1] === 'b' || id[1] === 'r')) {
      var isRed = id[1] === 'r';
      obj = {
        id: id,
        suit: 'j',
        rank: isRed ? 17 : 16,
        copy: copy,
        isJoker: true,
        jokerKind: id[1],
        isRed: isRed,
        label: isRed ? '大王' : '小王',
      };
    } else {
      var suit = id[0];
      var rank = CHAR_TO_RANK[id[1]];
      if (SUITS.indexOf(suit) < 0 || !rank) return null;
      obj = {
        id: id,
        suit: suit,
        rank: rank,
        copy: copy,
        isJoker: false,
        jokerKind: null,
        isRed: suit === 'h' || suit === 'd',
        label: SUIT_SYMBOL[suit] + RANK_LABEL[rank],
      };
    }
    CARD_CACHE[id] = obj;
    return obj;
  }

  function clampLevel(level) {
    var lv = Number(level);
    if (!Number.isFinite(lv)) return 2;
    lv = Math.floor(lv);
    if (lv < 2) return 2;
    if (lv > 14) return 14;
    return lv;
  }

  function isWildcard(cardOrId, level) {
    var c = parseCard(cardOrId);
    if (!c || c.isJoker) return false;
    return c.suit === 'h' && c.rank === clampLevel(level);
  }

  function getRankPower(rank, level) {
    if (rank === 17) return 17;
    if (rank === 16) return 16;
    var lv = clampLevel(level);
    if (rank === lv) return 15;
    return rank;
  }

  function getCardPower(cardOrId, level) {
    var c = parseCard(cardOrId);
    if (!c) return 0;
    return getRankPower(c.rank, level);
  }

  function formatRank(rank) {
    return RANK_LABEL[rank] || String(rank);
  }

  function teamOf(seat) {
    return ((seat % 2) + 2) % 2;
  }

  function teammateOf(seat) {
    return (seat + 2) % 4;
  }

  function shuffleDeck(rng) {
    var deck = createDeck();
    var rand = typeof rng === 'function' ? rng : Math.random;
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function dealHands(rng) {
    var deck = shuffleDeck(rng);
    return [
      deck.slice(0, 27),
      deck.slice(27, 54),
      deck.slice(54, 81),
      deck.slice(81, 108),
    ];
  }

  function compareComboStrength(a, b) {
    if (a.bombTier !== b.bombTier) return a.bombTier - b.bombTier;
    if (a.bombTier > 0) {
      return a.primary - b.primary;
    }
    var pa = NON_BOMB_TYPE_PRIORITY[a.type] || 0;
    var pb = NON_BOMB_TYPE_PRIORITY[b.type] || 0;
    if (pa !== pb) return pa - pb;
    if (a.primary !== b.primary) return a.primary - b.primary;
    return (a.secondary || 0) - (b.secondary || 0);
  }

  function comboDisplayName(combo) {
    if (!combo) return '';
    switch (combo.type) {
      case 'JOKER_BOMB':
        return '天王炸';
      case 'STRAIGHT_FLUSH':
        return '同花顺';
      case 'BOMB':
        return combo.count + '炸';
      case 'PLATE':
        return '钢板';
      case 'TUBE':
        return '木板';
      case 'FULL_HOUSE':
        return '三带二';
      case 'STRAIGHT':
        return '顺子';
      case 'TRIPLE':
        return '三张';
      case 'PAIR':
        return '对子';
      case 'SINGLE':
        return '单张';
      default:
        return combo.type;
    }
  }

  /**
   * Returns ALL valid official Guandan combo interpretations of `cardIds` under `level`,
   * sorted strongest-first. Handles 0, 1, or 2 Heart Wildcards (红桃逢人配).
   */
  function classifyAllCombos(cardIds, level) {
    if (!Array.isArray(cardIds) || cardIds.length === 0 || cardIds.length > 10) {
      return [];
    }
    var lv = clampLevel(level);
    var len = cardIds.length;
    var cards = [];
    var seenIds = {};
    var wilds = [];
    var jokers = [];
    var normals = [];

    for (var i = 0; i < len; i++) {
      var c = parseCard(cardIds[i]);
      if (!c || seenIds[c.id]) return [];
      seenIds[c.id] = true;
      cards.push(c);
      if (isWildcard(c, lv)) {
        wilds.push(c);
      } else if (c.isJoker) {
        jokers.push(c);
      } else {
        normals.push(c);
      }
    }

    var w = wilds.length;
    var ids = cards.map(function (c) { return c.id; });
    var results = [];
    var seenSig = {};

    function pushCombo(obj) {
      var sig = obj.type + ':' + obj.bombTier + ':' + obj.primary + ':' + (obj.secondary || 0) + ':' + (obj.suit || '');
      if (seenSig[sig]) return;
      seenSig[sig] = true;
      obj.count = len;
      obj.cards = ids.slice();
      obj.wildUsed = w;
      obj.label = comboDisplayName(obj);
      results.push(obj);
    }

    // 1. SINGLE (1 card)
    if (len === 1) {
      var singleCard = cards[0];
      pushCombo({
        type: 'SINGLE',
        bombTier: 0,
        primary: getCardPower(singleCard, lv),
        rank: singleCard.rank,
      });
      return results;
    }

    // 2. PAIR (2 cards)
    if (len === 2) {
      if (w === 0) {
        if (cards[0].rank === cards[1].rank) {
          pushCombo({
            type: 'PAIR',
            bombTier: 0,
            primary: getRankPower(cards[0].rank, lv),
            rank: cards[0].rank,
          });
        }
      } else if (w === 1) {
        // Wildcard CANNOT match a Joker
        if (jokers.length === 0 && normals.length === 1) {
          pushCombo({
            type: 'PAIR',
            bombTier: 0,
            primary: getRankPower(normals[0].rank, lv),
            rank: normals[0].rank,
          });
        }
      } else if (w === 2) {
        // Two Heart Wildcards = Pair of level cards
        pushCombo({
          type: 'PAIR',
          bombTier: 0,
          primary: 15,
          rank: lv,
        });
      }
      return results;
    }

    // 3. TRIPLE (3 cards)
    if (len === 3) {
      if (jokers.length === 0 && normals.length >= 1) {
        var trRank = normals[0].rank;
        var allSameTr = true;
        for (var t = 1; t < normals.length; t++) {
          if (normals[t].rank !== trRank) {
            allSameTr = false;
            break;
          }
        }
        if (allSameTr) {
          pushCombo({
            type: 'TRIPLE',
            bombTier: 0,
            primary: getRankPower(trRank, lv),
            rank: trRank,
          });
        }
      }
      return results;
    }

    // 4. JOKER_BOMB (天王炸: 4 Jokers = 2小王 + 2大王)
    if (len === 4 && jokers.length === 4 && w === 0 && normals.length === 0) {
      pushCombo({
        type: 'JOKER_BOMB',
        bombTier: 999,
        primary: 999,
      });
      return results;
    }

    // Build rank frequency map for non-wild normals
    var rankCounts = {};
    var distinctRanks = [];
    for (var ni = 0; ni < normals.length; ni++) {
      var nr = normals[ni].rank;
      if (!rankCounts[nr]) {
        rankCounts[nr] = 0;
        distinctRanks.push(nr);
      }
      rankCounts[nr]++;
    }

    // 5. BOMB (4..10 cards of same non-Joker rank)
    if (len >= 4 && len <= 10 && jokers.length === 0 && distinctRanks.length === 1) {
      var bRank = distinctRanks[0];
      pushCombo({
        type: 'BOMB',
        bombTier: len * 10,
        primary: getRankPower(bRank, lv),
        rank: bRank,
      });
    }

    // 6. 5-card combos: FULL_HOUSE, STRAIGHT, STRAIGHT_FLUSH
    if (len === 5) {
      // 6a. FULL_HOUSE (三带二: 3 of rank X + 2 of rank Y; official Guandan rules strictly forbid carrying a pair of Jokers)
      if (jokers.length === 0) {
        if (distinctRanks.length === 2) {
          var rA = distinctRanks[0];
          var rB = distinctRanks[1];
          var cA = rankCounts[rA];
          var cB = rankCounts[rB];
          if (cA <= 3 && cB <= 2) {
            pushCombo({
              type: 'FULL_HOUSE',
              bombTier: 0,
              primary: getRankPower(rA, lv),
              secondary: getRankPower(rB, lv),
              rank: rA,
            });
          }
          if (cB <= 3 && cA <= 2) {
            pushCombo({
              type: 'FULL_HOUSE',
              bombTier: 0,
              primary: getRankPower(rB, lv),
              secondary: getRankPower(rA, lv),
              rank: rB,
            });
          }
        } else if (distinctRanks.length === 1 && w === 2 && rankCounts[distinctRanks[0]] === 3 && distinctRanks[0] !== lv) {
          // 3 of X + 2 wildcards could also act as X-triple + level-pair (though 5-bomb outranks it)
          pushCombo({
            type: 'FULL_HOUSE',
            bombTier: 0,
            primary: getRankPower(distinctRanks[0], lv),
            secondary: 15,
            rank: distinctRanks[0],
          });
        }
      }

      // 6b. STRAIGHT & STRAIGHT_FLUSH (5 consecutive natural ranks, no Jokers, all normals distinct)
      if (jokers.length === 0 && distinctRanks.length === normals.length) {
        var allSameSuit = true;
        var commonSuit = normals.length > 0 ? normals[0].suit : 'h';
        for (var si = 1; si < normals.length; si++) {
          if (normals[si].suit !== commonSuit) {
            allSameSuit = false;
            break;
          }
        }
        for (var qi = 0; qi < STRAIGHT_SEQS.length; qi++) {
          var seqObj = STRAIGHT_SEQS[qi];
          var okSeq = true;
          for (var di = 0; di < distinctRanks.length; di++) {
            if (seqObj.ranks.indexOf(distinctRanks[di]) < 0) {
              okSeq = false;
              break;
            }
          }
          if (!okSeq) continue;
          if (allSameSuit) {
            pushCombo({
              type: 'STRAIGHT_FLUSH',
              bombTier: 55,
              primary: seqObj.high,
              suit: commonSuit,
              seq: seqObj.ranks.slice(),
            });
          } else {
            pushCombo({
              type: 'STRAIGHT',
              bombTier: 0,
              primary: seqObj.high,
              seq: seqObj.ranks.slice(),
            });
          }
        }
      }
    }

    // 7. 6-card combos: PLATE (钢板 二连三) & TUBE (木板 三连对)
    if (len === 6 && jokers.length === 0) {
      // 7a. PLATE (2 consecutive natural ranks × 3)
      if (distinctRanks.length <= 2) {
        for (var pi = 0; pi < PLATE_SEQS.length; pi++) {
          var pSeq = PLATE_SEQS[pi];
          var okPlate = true;
          for (var dk = 0; dk < distinctRanks.length; dk++) {
            var rk = distinctRanks[dk];
            if (pSeq.ranks.indexOf(rk) < 0 || rankCounts[rk] > 3) {
              okPlate = false;
              break;
            }
          }
          if (okPlate) {
            pushCombo({
              type: 'PLATE',
              bombTier: 0,
              primary: pSeq.high,
              seq: pSeq.ranks.slice(),
            });
          }
        }
      }

      // 7b. TUBE (3 consecutive natural ranks × 2)
      if (distinctRanks.length <= 3) {
        for (var ti = 0; ti < TUBE_SEQS.length; ti++) {
          var tSeq = TUBE_SEQS[ti];
          var okTube = true;
          for (var dm = 0; dm < distinctRanks.length; dm++) {
            var rm = distinctRanks[dm];
            if (tSeq.ranks.indexOf(rm) < 0 || rankCounts[rm] > 2) {
              okTube = false;
              break;
            }
          }
          if (okTube) {
            pushCombo({
              type: 'TUBE',
              bombTier: 0,
              primary: tSeq.high,
              seq: tSeq.ranks.slice(),
            });
          }
        }
      }
    }

    results.sort(function (a, b) {
      return compareComboStrength(b, a);
    });
    return results;
  }

  function classifyCombo(cardIds, level) {
    var all = classifyAllCombos(cardIds, level);
    return all.length > 0 ? all[0] : null;
  }

  function canBeat(playCombo, prevCombo) {
    if (!playCombo) return false;
    if (!prevCombo) return true;
    if (playCombo.bombTier > 0) {
      if (prevCombo.bombTier === 0) return true;
      if (playCombo.bombTier !== prevCombo.bombTier) {
        return playCombo.bombTier > prevCombo.bombTier;
      }
      return playCombo.primary > prevCombo.primary;
    }
    if (prevCombo.bombTier > 0) return false;
    if (playCombo.type !== prevCombo.type) return false;
    return playCombo.primary > prevCombo.primary;
  }

  function resolvePlayAgainst(cardIds, prevCombo, level) {
    var all = classifyAllCombos(cardIds, level);
    if (all.length === 0) return null;
    if (!prevCombo) return all[0];
    for (var i = 0; i < all.length; i++) {
      if (canBeat(all[i], prevCombo)) {
        return all[i];
      }
    }
    return null;
  }

  // =========================================================================
  // HAND STRUCTURE ANALYSIS & SMART BEAT FINDER
  // =========================================================================

  function sortCardIdsDesc(cardIds, level) {
    var lv = clampLevel(level);
    return cardIds.slice().sort(function (a, b) {
      var pa = getCardPower(a, lv);
      var pb = getCardPower(b, lv);
      if (pa !== pb) return pb - pa;
      var wa = isWildcard(a, lv) ? 1 : 0;
      var wb = isWildcard(b, lv) ? 1 : 0;
      if (wa !== wb) return wb - wa;
      var ca = parseCard(a);
      var cb = parseCard(b);
      if (SUIT_ORDER[ca.suit] !== SUIT_ORDER[cb.suit]) {
        return SUIT_ORDER[ca.suit] - SUIT_ORDER[cb.suit];
      }
      return ca.copy < cb.copy ? -1 : 1;
    });
  }

  function analyzeHandBuckets(hand, level) {
    var lv = clampLevel(level);
    var wilds = [];
    var byRank = {}; // natural non-wild non-joker ranks 2..14
    var blackJokers = [];
    var redJokers = [];
    var bySuitRank = { s: {}, h: {}, c: {}, d: {} };

    for (var i = 0; i < hand.length; i++) {
      var id = hand[i];
      var c = parseCard(id);
      if (!c) continue;
      if (isWildcard(c, lv)) {
        wilds.push(id);
      } else if (c.rank === 16) {
        blackJokers.push(id);
      } else if (c.rank === 17) {
        redJokers.push(id);
      } else {
        if (!byRank[c.rank]) byRank[c.rank] = [];
        byRank[c.rank].push(id);
        if (!bySuitRank[c.suit][c.rank]) bySuitRank[c.suit][c.rank] = [];
        bySuitRank[c.suit][c.rank].push(id);
      }
    }

    // Sort cards inside each rank bucket: prefer non-hearts / suits cleanly
    var ranksAsc = Object.keys(byRank)
      .map(Number)
      .sort(function (a, b) {
        return getRankPower(a, lv) - getRankPower(b, lv);
      });

    var bombRanks = {};
    for (var ri = 0; ri < ranksAsc.length; ri++) {
      var rk = ranksAsc[ri];
      if (byRank[rk].length >= 4) bombRanks[rk] = true;
    }

    return {
      level: lv,
      wilds: wilds,
      byRank: byRank,
      ranksAsc: ranksAsc,
      blackJokers: blackJokers,
      redJokers: redJokers,
      bySuitRank: bySuitRank,
      bombRanks: bombRanks,
      hasJokerBomb: blackJokers.length === 2 && redJokers.length === 2,
    };
  }

  function pickNonBombCost(cardIds, buckets) {
    var cost = 0;
    for (var i = 0; i < cardIds.length; i++) {
      var c = parseCard(cardIds[i]);
      if (!c) continue;
      if (isWildcard(c, buckets.level)) {
        cost += 40;
      } else if (c.isJoker) {
        if (buckets.hasJokerBomb) cost += 60;
        else if ((c.rank === 16 && buckets.blackJokers.length === 2) || (c.rank === 17 && buckets.redJokers.length === 2)) {
          cost += 8;
        }
      } else if (buckets.bombRanks[c.rank]) {
        cost += 35;
      } else if (c.rank === buckets.level) {
        cost += 6;
      }
    }
    return cost;
  }

  function generateAllBombCandidates(buckets, prevCombo) {
    var lv = buckets.level;
    var out = [];
    var seen = {};

    function tryAdd(cards) {
      var combo = resolvePlayAgainst(cards, prevCombo, lv);
      if (!combo || combo.bombTier === 0) return;
      var key = combo.type + ':' + combo.bombTier + ':' + combo.primary + ':' + combo.wildUsed;
      if (seen[key]) return;
      seen[key] = true;
      out.push({
        combo: combo,
        cards: cards.slice(),
        cost: combo.bombTier * 10 + combo.primary + combo.wildUsed * 18,
      });
    }

    // 1. Standard N-of-a-kind Bombs (4..10) using 0..wilds.length wildcards
    for (var ri = 0; ri < buckets.ranksAsc.length; ri++) {
      var r = buckets.ranksAsc[ri];
      var arr = buckets.byRank[r];
      var maxTotal = arr.length + buckets.wilds.length;
      if (maxTotal < 4) continue;
      for (var size = Math.max(4, arr.length); size <= Math.min(10, maxTotal); size++) {
        var needW = Math.max(0, size - arr.length);
        var takeN = size - needW;
        if (takeN < 2 || needW > buckets.wilds.length) continue;
        var cards = arr.slice(0, takeN).concat(buckets.wilds.slice(0, needW));
        tryAdd(cards);
      }
    }

    // 2. Straight Flushes (同花顺, tier 55) with 0, 1, or 2 wildcards
    for (var si = 0; si < SUITS.length; si++) {
      var suit = SUITS[si];
      var sMap = buckets.bySuitRank[suit];
      for (var qi = STRAIGHT_SEQS.length - 1; qi >= 0; qi--) {
        var seq = STRAIGHT_SEQS[qi];
        var chosen = [];
        var missing = 0;
        for (var k = 0; k < 5; k++) {
          var rk = seq.ranks[k];
          if (sMap[rk] && sMap[rk].length > 0) {
            chosen.push(sMap[rk][0]);
          } else {
            missing++;
          }
        }
        if (missing <= buckets.wilds.length) {
          var sfCards = chosen.concat(buckets.wilds.slice(0, missing));
          tryAdd(sfCards);
        }
      }
    }

    // 3. Joker Bomb (天王炸, tier 999)
    if (buckets.hasJokerBomb) {
      tryAdd(buckets.blackJokers.concat(buckets.redJokers));
    }

    out.sort(function (a, b) {
      if (a.combo.bombTier !== b.combo.bombTier) return a.combo.bombTier - b.combo.bombTier;
      if (a.combo.wildUsed !== b.combo.wildUsed) return a.combo.wildUsed - b.combo.wildUsed;
      return a.combo.primary - b.combo.primary;
    });
    return out;
  }

  function generateNonBombCandidatesForType(buckets, type, minPrimary) {
    var lv = buckets.level;
    var out = [];
    var seen = {};
    var wilds = buckets.wilds;

    function addMove(cards, expectedType) {
      var all = classifyAllCombos(cards, lv);
      var match = null;
      for (var i = 0; i < all.length; i++) {
        if (all[i].type === expectedType && all[i].bombTier === 0 && all[i].primary > minPrimary) {
          match = all[i];
          break;
        }
      }
      if (!match) return;
      var key = match.type + ':' + match.primary + ':' + match.wildUsed;
      var cost = pickNonBombCost(cards, buckets) + match.primary * 0.5;
      if (seen[key] && seen[key].cost <= cost) return;
      seen[key] = { combo: match, cards: cards.slice(), cost: cost };
    }

    if (type === 'SINGLE') {
      for (var ri = 0; ri < buckets.ranksAsc.length; ri++) {
        var r = buckets.ranksAsc[ri];
        if (getRankPower(r, lv) > minPrimary) {
          var arr = buckets.byRank[r];
          // Prefer exact single over breaking pair/triple/bomb
          var extraPen = arr.length === 1 ? 0 : arr.length === 2 ? 6 : arr.length === 3 ? 12 : 35;
          var card = [arr[0]];
          var cm = classifyCombo(card, lv);
          if (cm) {
            out.push({ combo: cm, cards: card, cost: extraPen + cm.primary * 0.5 });
          }
        }
      }
      if (wilds.length > 0 && 15 > minPrimary) {
        addMove([wilds[0]], 'SINGLE');
      }
      if (buckets.blackJokers.length > 0 && 16 > minPrimary) {
        addMove([buckets.blackJokers[0]], 'SINGLE');
      }
      if (buckets.redJokers.length > 0 && 17 > minPrimary) {
        addMove([buckets.redJokers[0]], 'SINGLE');
      }
    } else if (type === 'PAIR') {
      for (var pi = 0; pi < buckets.ranksAsc.length; pi++) {
        var pr = buckets.ranksAsc[pi];
        if (getRankPower(pr, lv) <= minPrimary) continue;
        var pArr = buckets.byRank[pr];
        if (pArr.length >= 2) {
          addMove(pArr.slice(0, 2), 'PAIR');
        } else if (pArr.length === 1 && wilds.length >= 1) {
          addMove([pArr[0], wilds[0]], 'PAIR');
        }
      }
      if (wilds.length >= 2 && 15 > minPrimary) {
        addMove(wilds.slice(0, 2), 'PAIR');
      }
      if (buckets.blackJokers.length === 2 && 16 > minPrimary) {
        addMove(buckets.blackJokers.slice(0, 2), 'PAIR');
      }
      if (buckets.redJokers.length === 2 && 17 > minPrimary) {
        addMove(buckets.redJokers.slice(0, 2), 'PAIR');
      }
    } else if (type === 'TRIPLE') {
      for (var ti = 0; ti < buckets.ranksAsc.length; ti++) {
        var tr = buckets.ranksAsc[ti];
        if (getRankPower(tr, lv) <= minPrimary) continue;
        var tArr = buckets.byRank[tr];
        if (tArr.length >= 3) {
          addMove(tArr.slice(0, 3), 'TRIPLE');
        } else if (tArr.length + wilds.length >= 3) {
          var need = 3 - tArr.length;
          addMove(tArr.concat(wilds.slice(0, need)), 'TRIPLE');
        }
      }
    } else if (type === 'FULL_HOUSE') {
      // Build pool of pairs (prefer natural pairs, non-bomb ranks)
      var pairPool = [];
      for (var fi = 0; fi < buckets.ranksAsc.length; fi++) {
        var fr = buckets.ranksAsc[fi];
        var fa = buckets.byRank[fr];
        if (fa.length >= 2) {
          pairPool.push({
            rank: fr,
            cards: fa.slice(0, 2),
            wildNeed: 0,
            score: (fa.length === 2 ? 0 : fa.length === 3 ? 10 : 35) + getRankPower(fr, lv),
          });
        } else if (fa.length === 1 && wilds.length >= 1) {
          pairPool.push({
            rank: fr,
            cards: [fa[0]],
            wildNeed: 1,
            score: 42 + getRankPower(fr, lv),
          });
        }
      }
      pairPool.sort(function (a, b) { return a.score - b.score; });

      for (var tri = 0; tri < buckets.ranksAsc.length; tri++) {
        var xr = buckets.ranksAsc[tri];
        if (getRankPower(xr, lv) <= minPrimary) continue;
        var xa = buckets.byRank[xr];
        var wForTriple = Math.max(0, 3 - xa.length);
        if (wForTriple > wilds.length || xa.length === 0) continue;
        var tripleCards = xa.slice(0, Math.min(3, xa.length));
        for (var pk = 0; pk < pairPool.length; pk++) {
          var pp = pairPool[pk];
          if (pp.rank === xr) continue;
          var totalW = wForTriple + pp.wildNeed;
          if (totalW > wilds.length) continue;
          var fullCards = tripleCards.concat(pp.cards).concat(wilds.slice(0, totalW));
          addMove(fullCards, 'FULL_HOUSE');
          break; // Cheapest valid pair for this triple rank
        }
      }
    } else if (type === 'STRAIGHT') {
      for (var sqi = STRAIGHT_SEQS.length - 1; sqi >= 0; sqi--) {
        var seq = STRAIGHT_SEQS[sqi];
        if (seq.high <= minPrimary) continue;
        var picked = [];
        var miss = 0;
        for (var sk = 0; sk < 5; sk++) {
          var sr = seq.ranks[sk];
          var sa = buckets.byRank[sr];
          if (sa && sa.length > 0) {
            picked.push(sa[0]);
          } else {
            miss++;
          }
        }
        if (miss > wilds.length) continue;
        // Avoid accidentally picking all-same-suit when another suit exists (would be a Straight Flush!)
        var candidate = picked.concat(wilds.slice(0, miss));
        var checkAll = classifyAllCombos(candidate, lv);
        var isStraight = false;
        for (var ci = 0; ci < checkAll.length; ci++) {
          if (checkAll[ci].type === 'STRAIGHT') {
            isStraight = true;
            break;
          }
        }
        if (!isStraight && miss === 0) {
          // Try swapping one card to a different suit so it's a plain straight (keep SF intact!)
          for (var swapIdx = 0; swapIdx < 5 && !isStraight; swapIdx++) {
            var altArr = buckets.byRank[seq.ranks[swapIdx]];
            if (altArr && altArr.length > 1) {
              for (var ai = 1; ai < altArr.length; ai++) {
                var altCand = picked.slice();
                altCand[swapIdx] = altArr[ai];
                var altCheck = classifyCombo(altCand, lv);
                if (altCheck && altCheck.type === 'STRAIGHT') {
                  candidate = altCand;
                  isStraight = true;
                  break;
                }
              }
            }
          }
        }
        if (isStraight) {
          addMove(candidate, 'STRAIGHT');
        }
      }
    } else if (type === 'TUBE') {
      for (var tbi = TUBE_SEQS.length - 1; tbi >= 0; tbi--) {
        var tSeq = TUBE_SEQS[tbi];
        if (tSeq.high <= minPrimary) continue;
        var tCards = [];
        var tNeedW = 0;
        for (var tk = 0; tk < 3; tk++) {
          var tArr = buckets.byRank[tSeq.ranks[tk]] || [];
          var take = Math.min(2, tArr.length);
          for (var u = 0; u < take; u++) tCards.push(tArr[u]);
          tNeedW += 2 - take;
        }
        if (tNeedW <= wilds.length) {
          addMove(tCards.concat(wilds.slice(0, tNeedW)), 'TUBE');
        }
      }
    } else if (type === 'PLATE') {
      for (var pli = PLATE_SEQS.length - 1; pli >= 0; pli--) {
        var pSeq = PLATE_SEQS[pli];
        if (pSeq.high <= minPrimary) continue;
        var pCards = [];
        var pNeedW = 0;
        for (var plk = 0; plk < 2; plk++) {
          var pArr = buckets.byRank[pSeq.ranks[plk]] || [];
          var pTake = Math.min(3, pArr.length);
          for (var v = 0; v < pTake; v++) pCards.push(pArr[v]);
          pNeedW += 3 - pTake;
        }
        if (pNeedW <= wilds.length) {
          addMove(pCards.concat(wilds.slice(0, pNeedW)), 'PLATE');
        }
      }
    }

    var keys = Object.keys(seen);
    for (var ki = 0; ki < keys.length; ki++) {
      out.push(seen[keys[ki]]);
    }

    out.sort(function (a, b) {
      if (a.combo.wildUsed !== b.combo.wildUsed) return a.combo.wildUsed - b.combo.wildUsed;
      if (Math.abs(a.cost - b.cost) > 4) return a.cost - b.cost;
      return a.combo.primary - b.combo.primary;
    });
    return out;
  }

  /**
   * Finds valid beating moves for `hand` against `prevCombo` under `level`.
   * Returns array of `{ cards, combo, cost }` ordered from cleanest/lowest-cost beat first.
   */
  function findBeatingMoves(hand, prevCombo, level) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    var lv = clampLevel(level);
    var buckets = analyzeHandBuckets(hand, lv);
    var results = [];

    if (!prevCombo) {
      // Free lead: check if entire hand is 1 valid combo first!
      if (hand.length <= 10) {
        var whole = classifyCombo(hand, lv);
        if (whole) {
          results.push({ combo: whole, cards: hand.slice(), cost: -100 });
        }
      }
      var leadOrder = ['PLATE', 'TUBE', 'STRAIGHT', 'FULL_HOUSE', 'TRIPLE', 'PAIR', 'SINGLE'];
      for (var li = 0; li < leadOrder.length; li++) {
        var cands = generateNonBombCandidatesForType(buckets, leadOrder[li], -1);
        // Keep clean non-bomb leads (prefer no wild waste, no bomb breaking)
        for (var ci = 0; ci < cands.length && ci < 4; ci++) {
          results.push(cands[ci]);
        }
      }
      var bombsLead = generateAllBombCandidates(buckets, null);
      for (var bi = 0; bi < bombsLead.length; bi++) {
        results.push(bombsLead[bi]);
      }
      return results;
    }

    if (prevCombo.bombTier === 0) {
      var matching = generateNonBombCandidatesForType(buckets, prevCombo.type, prevCombo.primary);
      for (var mi = 0; mi < matching.length; mi++) {
        // Double-check against official resolver
        var verified = resolvePlayAgainst(matching[mi].cards, prevCombo, lv);
        if (verified) {
          results.push({ combo: verified, cards: matching[mi].cards, cost: matching[mi].cost });
        }
      }
    }

    var bombs = generateAllBombCandidates(buckets, prevCombo);
    for (var bj = 0; bj < bombs.length; bj++) {
      results.push(bombs[bj]);
    }
    return results;
  }

  // =========================================================================
  // VERTICAL-COLUMN HAND GROUPING (RANK MODE & BOMB-LEFT MODE)
  // =========================================================================

  function groupHandForDisplay(hand, level, sortMode) {
    var lv = clampLevel(level);
    var mode = sortMode === 'bomb' ? 'bomb' : 'rank';
    var remaining = hand.slice();
    var columns = [];

    if (mode === 'bomb') {
      var used = {};
      function markUsed(ids) {
        for (var i = 0; i < ids.length; i++) used[ids[i]] = true;
      }
      function getUnused() {
        return remaining.filter(function (id) { return !used[id]; });
      }

      var b0 = analyzeHandBuckets(remaining, lv);

      // 1. Joker Bomb (天王炸)
      if (b0.hasJokerBomb) {
        var jbCards = b0.redJokers.concat(b0.blackJokers);
        markUsed(jbCards);
        columns.push({
          key: 'bomb-joker',
          label: '天王',
          comboBadge: '天王炸',
          power: 999,
          isBombCol: true,
          isLevel: false,
          isWildCol: false,
          cards: jbCards,
        });
      }

      // 2. Natural 6+ Bombs (higher than Straight Flush)
      var highBombRanks = b0.ranksAsc.slice().reverse();
      for (var hbi = 0; hbi < highBombRanks.length; hbi++) {
        var hbr = highBombRanks[hbi];
        var hba = b0.byRank[hbr];
        if (hba.length >= 6) {
          markUsed(hba);
          columns.push({
            key: 'bomb-' + hbr,
            label: formatRank(hbr),
            comboBadge: hba.length + '炸',
            power: hba.length * 10 + getRankPower(hbr, lv),
            isBombCol: true,
            isLevel: hbr === lv,
            isWildCol: false,
            cards: sortCardIdsDesc(hba, lv),
          });
        }
      }

      // 3. Natural Straight Flushes (同花顺) from remaining cards
      var sfLoop = true;
      var sfCount = 0;
      while (sfLoop) {
        sfLoop = false;
        var bCur = analyzeHandBuckets(getUnused(), lv);
        for (var si = 0; si < SUITS.length && !sfLoop; si++) {
          var suit = SUITS[si];
          var sMap = bCur.bySuitRank[suit];
          for (var qi = 0; qi < STRAIGHT_SEQS.length; qi++) {
            var seq = STRAIGHT_SEQS[qi];
            var sfCards = [];
            var ok = true;
            for (var k = 0; k < 5; k++) {
              var arr = sMap[seq.ranks[k]];
              if (arr && arr.length > 0) sfCards.push(arr[0]);
              else {
                ok = false;
                break;
              }
            }
            if (ok) {
              markUsed(sfCards);
              sfCount++;
              columns.push({
                key: 'sf-' + sfCount + '-' + suit + seq.high,
                label: SUIT_SYMBOL[suit] + formatRank(seq.high),
                comboBadge: '同花顺',
                power: 550 + seq.high,
                isBombCol: true,
                isLevel: false,
                isWildCol: false,
                cards: sfCards.reverse(), // high card on top
              });
              sfLoop = true;
              break;
            }
          }
        }
      }

      // 4. Natural 5-Bombs and 4-Bombs
      var bAfterSf = analyzeHandBuckets(getUnused(), lv);
      var remRanksDesc = bAfterSf.ranksAsc.slice().reverse();
      for (var sizeTarget = 5; sizeTarget >= 4; sizeTarget--) {
        for (var ri = 0; ri < remRanksDesc.length; ri++) {
          var br = remRanksDesc[ri];
          var ba = bAfterSf.byRank[br];
          if (ba && ba.length === sizeTarget) {
            markUsed(ba);
            columns.push({
              key: 'bomb-' + sizeTarget + '-' + br,
              label: formatRank(br),
              comboBadge: sizeTarget + '炸',
              power: sizeTarget * 10 + getRankPower(br, lv),
              isBombCol: true,
              isLevel: br === lv,
              isWildCol: false,
              cards: sortCardIdsDesc(ba, lv),
            });
          }
        }
      }

      // 5. Heart Wildcards (红桃逢人配) glowing right next to bombs
      var remAfterBombs = getUnused();
      var remWilds = remAfterBombs.filter(function (id) { return isWildcard(id, lv); });
      if (remWilds.length > 0) {
        markUsed(remWilds);
        columns.push({
          key: 'wilds',
          label: '♥' + formatRank(lv),
          comboBadge: '逢人配',
          power: 520,
          isBombCol: false,
          isLevel: true,
          isWildCol: true,
          cards: remWilds,
        });
      }

      remaining = getUnused();
    }

    // Group remaining cards into rank columns sorted by Guandan power descending
    var colMap = {};
    var colList = [];
    for (var i = 0; i < remaining.length; i++) {
      var id = remaining[i];
      var c = parseCard(id);
      if (!c) continue;
      var power = getCardPower(c, lv);
      var colKey = 'r-' + c.rank;
      if (!colMap[colKey]) {
        colMap[colKey] = {
          key: colKey,
          rank: c.rank,
          label: formatRank(c.rank),
          comboBadge: c.rank === lv ? '级牌' : '',
          power: power,
          isBombCol: false,
          isLevel: c.rank === lv,
          isWildCol: false,
          cards: [],
        };
        colList.push(colMap[colKey]);
      }
      colMap[colKey].cards.push(id);
    }

    colList.sort(function (a, b) {
      return b.power - a.power;
    });

    for (var ci = 0; ci < colList.length; ci++) {
      colList[ci].cards = sortCardIdsDesc(colList[ci].cards, lv);
      if (mode === 'rank' && colList[ci].cards.length >= 4 && !parseCard(colList[ci].cards[0]).isJoker) {
        colList[ci].comboBadge = colList[ci].cards.length + '炸';
        colList[ci].isBombCol = true;
      }
      columns.push(colList[ci]);
    }

    return columns;
  }

  // =========================================================================
  // ROUND OUTCOME, LEVEL UPGRADE, TRIBUTE / RETURN / ANTI-TRIBUTE
  // =========================================================================

  function computeRoundOutcome(finishOrder, teamLevels, prevDealerTeam, prevAceFails) {
    var first = finishOrder[0];
    var winnerTeam = teamOf(first);
    var partner = teammateOf(first);
    var partnerPos = finishOrder.indexOf(partner); // 1, 2, or 3
    var upgrade = partnerPos === 1 ? 3 : partnerPos === 2 ? 2 : 1;
    var winType = partnerPos === 1 ? 'double' : partnerPos === 2 ? 'single' : 'normal';
    var winTitle = partnerPos === 1 ? '双下 +3级' : partnerPos === 2 ? '单下 +2级' : '末游拖累 +1级';

    var dealerTeam = prevDealerTeam === 1 ? 1 : 0;
    var nextLevels = [clampLevel(teamLevels[0]), clampLevel(teamLevels[1])];
    var prevWinLevel = nextLevels[winnerTeam];
    var prevDealerLevel = nextLevels[dealerTeam];
    var nextAceFails = Array.isArray(prevAceFails)
      ? [
          Math.max(0, Math.floor(Number(prevAceFails[0]) || 0)),
          Math.max(0, Math.floor(Number(prevAceFails[1]) || 0)),
        ]
      : [0, 0];

    var matchWinnerTeam = -1;
    var passedAce = false;
    var aceStalled = false;
    var aceDemoted = false;
    var aceDemotedTeam = -1;

    if (prevDealerLevel >= 14) {
      // Case A: Dealer team was actively playing an A-level round
      if (winnerTeam === dealerTeam && partnerPos !== 3) {
        // PASSED A! (双下 1+2 or 单下 1+3 — teammate is NOT 4th)
        matchWinnerTeam = winnerTeam;
        passedAce = true;
        nextAceFails[winnerTeam] = 0;
        winTitle = partnerPos === 1 ? '双下过A夺冠！' : '单下过A夺冠！';
      } else if (winnerTeam === dealerTeam && partnerPos === 3) {
        // FAILED TO PASS A (头游+末游 1+4 — teammate finished LAST)
        matchWinnerTeam = -1;
        nextAceFails[winnerTeam] += 1;
        if (nextAceFails[winnerTeam] >= 3) {
          nextLevels[winnerTeam] = 2;
          nextAceFails[winnerTeam] = 0;
          aceDemoted = true;
          aceDemotedTeam = winnerTeam;
          winTitle = '3次打A不过 · 退回打2';
        } else {
          nextLevels[winnerTeam] = 14;
          aceStalled = true;
          winTitle = '打A未过（末游拖累）· 续打A (' + nextAceFails[winnerTeam] + '/3)';
        }
      } else {
        // Dealer team trying to pass A lost the round!
        nextAceFails[dealerTeam] += 1;
        if (nextAceFails[dealerTeam] >= 3) {
          nextLevels[dealerTeam] = 2;
          nextAceFails[dealerTeam] = 0;
          aceDemoted = true;
          aceDemotedTeam = dealerTeam;
        }
        // Winning opposing team upgrades normally (capped at 14 — 「A 必打」: must play A as dealer)
        if (prevWinLevel < 14) {
          nextLevels[winnerTeam] = Math.min(14, prevWinLevel + upgrade);
        } else {
          nextLevels[winnerTeam] = 14;
          winTitle = partnerPos === 1 ? '双下夺庄 · 下局打A' : partnerPos === 2 ? '单下夺庄 · 下局打A' : '头游夺庄 · 下局打A';
        }
      }
    } else {
      // Case B: Dealer team was NOT playing A (< 14)
      if (prevWinLevel < 14) {
        nextLevels[winnerTeam] = Math.min(14, prevWinLevel + upgrade);
      } else {
        // Non-dealer already on A takes back the deal -> must play an A-level round next!
        nextLevels[winnerTeam] = 14;
        winTitle = partnerPos === 1 ? '双下夺庄 · 下局打A' : partnerPos === 2 ? '单下夺庄 · 下局打A' : '头游夺庄 · 下局打A';
      }
    }

    return {
      winnerTeam: winnerTeam,
      prevDealerTeam: dealerTeam,
      nextDealerTeam: winnerTeam,
      upgrade: upgrade,
      winType: winType,
      winTitle: winTitle,
      prevWinLevel: prevWinLevel,
      nextWinLevel: nextLevels[winnerTeam],
      nextTeamLevels: nextLevels,
      nextRoundLevel: nextLevels[winnerTeam],
      nextAceFails: nextAceFails,
      tributeType: winType === 'double' ? 'double' : winType === 'single' ? 'single' : 'none',
      matchWinnerTeam: matchWinnerTeam,
      passedAce: passedAce,
      aceStalled: aceStalled,
      aceDemoted: aceDemoted,
      aceDemotedTeam: aceDemotedTeam,
    };
  }

  function countRedJokers(hand) {
    var cnt = 0;
    for (var i = 0; i < hand.length; i++) {
      var c = parseCard(hand[i]);
      if (c && c.rank === 17) cnt++;
    }
    return cnt;
  }

  function getValidTributeCards(hand, level) {
    var lv = clampLevel(level);
    var bestPower = -1;
    var candidates = [];
    for (var i = 0; i < hand.length; i++) {
      var id = hand[i];
      if (isWildcard(id, lv)) continue;
      var p = getCardPower(id, lv);
      if (p > bestPower) {
        bestPower = p;
        candidates = [id];
      } else if (p === bestPower) {
        candidates.push(id);
      }
    }
    if (candidates.length === 0) return hand.slice();
    return candidates;
  }

  function getValidReturnCards(hand, level) {
    var lv = clampLevel(level);
    var valid = [];
    for (var i = 0; i < hand.length; i++) {
      var id = hand[i];
      var c = parseCard(id);
      if (!c || c.isJoker) continue;
      if (c.rank === lv) continue;
      if (c.rank <= 10) {
        valid.push(id);
      }
    }
    if (valid.length > 0) return valid;
    // Fallback if hand has no non-level cards <= 10: allow lowest non-wildcard card
    var minP = 99;
    var fallback = [];
    for (var j = 0; j < hand.length; j++) {
      var fid = hand[j];
      if (isWildcard(fid, lv)) continue;
      var fp = getCardPower(fid, lv);
      if (fp < minP) {
        minP = fp;
        fallback = [fid];
      } else if (fp === minP) {
        fallback.push(fid);
      }
    }
    return fallback.length > 0 ? fallback : hand.slice();
  }

  function initTributePhase(hands, prevFinishOrder, level, tributeEnabled) {
    var lv = clampLevel(level);
    if (!tributeEnabled || !Array.isArray(prevFinishOrder) || prevFinishOrder.length !== 4) {
      return {
        phase: 'play',
        tributeType: 'none',
        antiTribute: false,
        leadSeat: prevFinishOrder && prevFinishOrder.length ? prevFinishOrder[0] : 0,
        pendingPay: [],
        pendingReturn: [],
        paidCards: {},
        pairings: [],
      };
    }

    var first = prevFinishOrder[0];
    var second = prevFinishOrder[1];
    var third = prevFinishOrder[2];
    var fourth = prevFinishOrder[3];
    var partnerPos = prevFinishOrder.indexOf(teammateOf(first));

    if (partnerPos === 3) {
      // 1st & 4th same team -> no tribute; 1st leads
      return {
        phase: 'play',
        tributeType: 'none',
        antiTribute: false,
        leadSeat: first,
        pendingPay: [],
        pendingReturn: [],
        paidCards: {},
        pairings: [],
      };
    }

    if (partnerPos === 1) {
      // 双下 (Double tribute): check 抗贡 (3rd + 4th hold both Red Jokers)
      var redTotal = countRedJokers(hands[third]) + countRedJokers(hands[fourth]);
      if (redTotal >= 2) {
        return {
          phase: 'play',
          tributeType: 'double',
          antiTribute: true,
          leadSeat: first,
          pendingPay: [],
          pendingReturn: [],
          paidCards: {},
          pairings: [],
        };
      }
      return {
        phase: 'tribute_pay',
        tributeType: 'double',
        antiTribute: false,
        leadSeat: first,
        firstSeat: first,
        secondSeat: second,
        pendingPay: [third, fourth],
        pendingReturn: [],
        paidCards: {},
        pairings: [],
        level: lv,
      };
    }

    // 单下 (Single tribute): 4th pays to 1st; check if 4th holds both Red Jokers
    if (countRedJokers(hands[fourth]) >= 2) {
      return {
        phase: 'play',
        tributeType: 'single',
        antiTribute: true,
        leadSeat: first,
        pendingPay: [],
        pendingReturn: [],
        paidCards: {},
        pairings: [],
      };
    }

    return {
      phase: 'tribute_pay',
      tributeType: 'single',
      antiTribute: false,
      leadSeat: fourth,
      firstSeat: first,
      secondSeat: second,
      pendingPay: [fourth],
      pendingReturn: [],
      paidCards: {},
      pairings: [],
      level: lv,
    };
  }

  function applyTributePay(tributeState, hands, seat, cardId) {
    if (!tributeState || tributeState.phase !== 'tribute_pay') {
      return { ok: false, reason: 'not_pay_phase' };
    }
    var idx = tributeState.pendingPay.indexOf(seat);
    if (idx < 0) return { ok: false, reason: 'not_payer' };
    var valid = getValidTributeCards(hands[seat], tributeState.level);
    if (valid.indexOf(cardId) < 0) return { ok: false, reason: 'invalid_tribute_card' };

    tributeState.paidCards[seat] = cardId;
    tributeState.pendingPay.splice(idx, 1);

    if (tributeState.pendingPay.length > 0) {
      return { ok: true, stageChanged: false };
    }

    // All payers submitted -> resolve transfers to receivers!
    var lv = tributeState.level;
    if (tributeState.tributeType === 'single') {
      var payer = Number(Object.keys(tributeState.paidCards)[0]);
      var card = tributeState.paidCards[payer];
      removeCardFromHand(hands[payer], card);
      hands[tributeState.firstSeat].push(card);
      tributeState.pairings = [
        { payer: payer, receiver: tributeState.firstSeat, tributeCard: card, returnCard: null },
      ];
      tributeState.pendingReturn = [tributeState.firstSeat];
      tributeState.leadSeat = payer;
    } else {
      var seats = Object.keys(tributeState.paidCards).map(Number);
      var sA = seats[0];
      var sB = seats[1];
      var cA = tributeState.paidCards[sA];
      var cB = tributeState.paidCards[sB];
      var pA = getCardPower(cA, lv);
      var pB = getCardPower(cB, lv);
      var highPayer;
      if (pA > pB) {
        highPayer = sA;
      } else if (pB > pA) {
        highPayer = sB;
      } else {
        // Equal double-tribute cards: official Guandan counter-clockwise order (头游下家 gives to 头游 and leads first!)
        var firstNext = (tributeState.firstSeat + 1) % 4;
        highPayer = sA === firstNext ? sA : sB === firstNext ? sB : sA;
      }
      var lowPayer = highPayer === sA ? sB : sA;
      var highCard = tributeState.paidCards[highPayer];
      var lowCard = tributeState.paidCards[lowPayer];

      removeCardFromHand(hands[highPayer], highCard);
      removeCardFromHand(hands[lowPayer], lowCard);
      hands[tributeState.firstSeat].push(highCard);
      hands[tributeState.secondSeat].push(lowCard);

      tributeState.pairings = [
        { payer: highPayer, receiver: tributeState.firstSeat, tributeCard: highCard, returnCard: null },
        { payer: lowPayer, receiver: tributeState.secondSeat, tributeCard: lowCard, returnCard: null },
      ];
      tributeState.pendingReturn = [tributeState.firstSeat, tributeState.secondSeat];
      tributeState.leadSeat = highPayer;
    }

    tributeState.phase = 'tribute_return';
    return { ok: true, stageChanged: true };
  }

  function applyTributeReturn(tributeState, hands, seat, cardId) {
    if (!tributeState || tributeState.phase !== 'tribute_return') {
      return { ok: false, reason: 'not_return_phase' };
    }
    var idx = tributeState.pendingReturn.indexOf(seat);
    if (idx < 0) return { ok: false, reason: 'not_receiver' };
    var valid = getValidReturnCards(hands[seat], tributeState.level);
    if (valid.indexOf(cardId) < 0) return { ok: false, reason: 'invalid_return_card' };

    var pairing = null;
    for (var i = 0; i < tributeState.pairings.length; i++) {
      if (tributeState.pairings[i].receiver === seat) {
        pairing = tributeState.pairings[i];
        break;
      }
    }
    if (!pairing) return { ok: false, reason: 'no_pairing' };

    removeCardFromHand(hands[seat], cardId);
    hands[pairing.payer].push(cardId);
    pairing.returnCard = cardId;
    tributeState.pendingReturn.splice(idx, 1);

    if (tributeState.pendingReturn.length === 0) {
      tributeState.phase = 'play';
      return { ok: true, completed: true, leadSeat: tributeState.leadSeat };
    }
    return { ok: true, completed: false };
  }

  function removeCardFromHand(hand, cardId) {
    var idx = hand.indexOf(cardId);
    if (idx >= 0) hand.splice(idx, 1);
  }

  // =========================================================================
  // PURE ROUND STATE MACHINE (WITH 接风 CATCH-THE-WIND)
  // =========================================================================

  function createRoundState(opts) {
    var o = opts || {};
    var level = clampLevel(o.level || 2);
    var hands = o.hands ? o.hands.map(function (h) { return h.slice(); }) : dealHands(o.rng);
    var leadSeat = typeof o.leadSeat === 'number' ? o.leadSeat : 0;
    return {
      level: level,
      hands: hands,
      turn: leadSeat,
      lastPlaySeat: -1,
      lastPlayCombo: null,
      lastPlayFinished: false,
      passCount: 0,
      finishOrder: [],
      roundOver: false,
      lastEvent: null,
      trickDisplays: [null, null, null, null], // { type: 'play'|'pass', cards, combo }
    };
  }

  function getNextActiveSeat(state, fromSeat) {
    for (var step = 1; step <= 4; step++) {
      var cand = (fromSeat + step) % 4;
      if (state.hands[cand].length > 0) return cand;
    }
    return -1;
  }

  function countActiveSeats(state) {
    var cnt = 0;
    for (var s = 0; s < 4; s++) {
      if (state.hands[s].length > 0) cnt++;
    }
    return cnt;
  }

  function applyPlayAction(state, seat, cardIds) {
    if (state.roundOver) return { ok: false, reason: 'round_over' };
    if (state.turn !== seat) return { ok: false, reason: 'not_turn' };
    if (!Array.isArray(cardIds) || cardIds.length === 0) return { ok: false, reason: 'empty_play' };

    var hand = state.hands[seat];
    var handSet = {};
    for (var hi = 0; hi < hand.length; hi++) handSet[hand[hi]] = true;
    for (var ci = 0; ci < cardIds.length; ci++) {
      if (!handSet[cardIds[ci]]) return { ok: false, reason: 'card_not_in_hand' };
    }

    var prevCombo = state.lastPlaySeat === seat ? null : state.lastPlayCombo;
    var combo = resolvePlayAgainst(cardIds, prevCombo, state.level);
    if (!combo) return { ok: false, reason: 'illegal_combo' };

    // Remove played cards
    var removeMap = {};
    for (var ri = 0; ri < cardIds.length; ri++) removeMap[cardIds[ri]] = true;
    state.hands[seat] = hand.filter(function (id) { return !removeMap[id]; });

    // If starting a fresh trick, clear prior table displays
    if (!prevCombo) {
      state.trickDisplays = [null, null, null, null];
    }
    state.trickDisplays[seat] = { kind: 'play', cards: cardIds.slice(), combo: combo };

    state.lastPlaySeat = seat;
    state.lastPlayCombo = combo;
    state.passCount = 0;
    state.lastEvent = null;

    var finishedNow = state.hands[seat].length === 0;
    state.lastPlayFinished = finishedNow;

    if (finishedNow) {
      state.finishOrder.push(seat);
      // Check Double-Down (双下): 1st and 2nd on the same team!
      if (state.finishOrder.length === 2 && teamOf(state.finishOrder[0]) === teamOf(state.finishOrder[1])) {
        var rem = [];
        for (var s = 0; s < 4; s++) {
          if (state.finishOrder.indexOf(s) < 0) rem.push(s);
        }
        rem.sort(function (a, b) { return state.hands[a].length - state.hands[b].length; });
        state.finishOrder.push(rem[0], rem[1]);
        state.roundOver = true;
        state.turn = -1;
        state.lastEvent = { kind: 'round_over', finishOrder: state.finishOrder.slice() };
        return { ok: true, combo: combo, finishedNow: true, roundOver: true };
      }
      // Check 3 players finished
      if (state.finishOrder.length >= 3) {
        for (var s2 = 0; s2 < 4; s2++) {
          if (state.finishOrder.indexOf(s2) < 0) {
            state.finishOrder.push(s2);
            break;
          }
        }
        state.roundOver = true;
        state.turn = -1;
        state.lastEvent = { kind: 'round_over', finishOrder: state.finishOrder.slice() };
        return { ok: true, combo: combo, finishedNow: true, roundOver: true };
      }
    }

    state.turn = getNextActiveSeat(state, seat);
    return { ok: true, combo: combo, finishedNow: finishedNow, roundOver: false };
  }

  function applyPassAction(state, seat) {
    if (state.roundOver) return { ok: false, reason: 'round_over' };
    if (state.turn !== seat) return { ok: false, reason: 'not_turn' };
    if (!state.lastPlayCombo || state.lastPlaySeat === seat) {
      return { ok: false, reason: 'cannot_pass_lead' };
    }

    state.trickDisplays[seat] = { kind: 'pass' };
    state.passCount += 1;
    state.lastEvent = null;

    var activeCount = countActiveSeats(state);

    // Case 1: The player who made the winning play already finished -> check 接风!
    if (state.lastPlayFinished) {
      if (state.passCount >= activeCount) {
        var fromSeat = state.lastPlaySeat;
        var windSeat = teammateOf(fromSeat);
        // Safety guard: windSeat must be active (otherwise round would have ended on 双下)
        if (state.hands[windSeat].length === 0) {
          windSeat = getNextActiveSeat(state, seat);
        }
        state.lastPlaySeat = -1;
        state.lastPlayCombo = null;
        state.lastPlayFinished = false;
        state.passCount = 0;
        state.trickDisplays = [null, null, null, null];
        state.turn = windSeat;
        state.lastEvent = { kind: 'jiefeng', seat: windSeat, fromSeat: fromSeat };
        return { ok: true, jiefeng: true, windSeat: windSeat, fromSeat: fromSeat };
      }
      state.turn = getNextActiveSeat(state, seat);
      return { ok: true, jiefeng: false };
    }

    // Case 2: Normal trick -> check if turn loops back to lastPlaySeat
    var nextSeat = getNextActiveSeat(state, seat);
    if (nextSeat === state.lastPlaySeat) {
      state.lastPlaySeat = -1;
      state.lastPlayCombo = null;
      state.lastPlayFinished = false;
      state.passCount = 0;
      state.trickDisplays = [null, null, null, null];
      state.turn = nextSeat;
      state.lastEvent = { kind: 'trick_won', seat: nextSeat };
      return { ok: true, trickWon: true, nextLead: nextSeat };
    }

    state.turn = nextSeat;
    return { ok: true, jiefeng: false };
  }

  // =========================================================================
  // COOPERATIVE 2v2 CAT AI
  // =========================================================================

  function chooseAiTribute(hand, level) {
    var valid = getValidTributeCards(hand, level);
    if (valid.length <= 1) return valid[0];
    var buckets = analyzeHandBuckets(hand, level);
    // Prefer a card whose rank is not part of a bomb or straight flush
    var best = valid[0];
    var bestPen = 999;
    for (var i = 0; i < valid.length; i++) {
      var c = parseCard(valid[i]);
      var pen = 0;
      if (c && !c.isJoker) {
        if (buckets.bombRanks[c.rank]) pen += 30;
        var arr = buckets.byRank[c.rank] || [];
        if (arr.length === 2 || arr.length === 3) pen += 10;
      }
      if (pen < bestPen) {
        bestPen = pen;
        best = valid[i];
      }
    }
    return best;
  }

  function chooseAiReturnTribute(hand, level) {
    var valid = getValidReturnCards(hand, level);
    if (valid.length <= 1) return valid[0];
    var buckets = analyzeHandBuckets(hand, level);
    var best = valid[0];
    var bestScore = 999;
    for (var i = 0; i < valid.length; i++) {
      var c = parseCard(valid[i]);
      if (!c) continue;
      var arr = buckets.byRank[c.rank] || [];
      var score = 0;
      // Strongly prefer shedding an isolated single (length 1) over breaking pairs/triples/bombs
      if (arr.length === 1) score += 0;
      else if (arr.length === 2) score += 25;
      else if (arr.length === 3) score += 45;
      else score += 90;
      // Slight preference for mid-low ranks (3..7) rather than 9..10
      score += Math.abs(c.rank - 5);
      if (score < bestScore) {
        bestScore = score;
        best = valid[i];
      }
    }
    return best;
  }

  function chooseAiPlay(ctx) {
    var seat = ctx.seat;
    var hand = ctx.hand;
    var level = clampLevel(ctx.level);
    var prevCombo = ctx.lastPlaySeat === seat ? null : ctx.lastPlayCombo;
    var lastPlaySeat = ctx.lastPlaySeat;
    var handCounts = ctx.handCounts || [27, 27, 27, 27];
    var teammate = teammateOf(seat);
    var opp1 = (seat + 1) % 4;
    var opp2 = (seat + 3) % 4;
    var mateCount = handCounts[teammate] || 0;
    var oppMin = 99;
    if (handCounts[opp1] > 0 && handCounts[opp1] < oppMin) oppMin = handCounts[opp1];
    if (handCounts[opp2] > 0 && handCounts[opp2] < oppMin) oppMin = handCounts[opp2];

    // 0. If entire remaining hand can be played legally right now -> WIN IMMEDIATELY!
    if (hand.length <= 10) {
      var finishCombo = resolvePlayAgainst(hand, prevCombo, level);
      if (finishCombo) {
        // Never bomb your teammate if teammate is about to win? Actually going out yourself is ALWAYS great!
        return hand.slice();
      }
    }

    var moves = findBeatingMoves(hand, prevCombo, level);
    if (moves.length === 0) return null;

    // 1. FREE LEAD (主动出牌)
    if (!prevCombo) {
      // Feed teammate if teammate is down to 1 or 2 cards (报单 / 报双)!
      if (mateCount === 1) {
        for (var s1 = 0; s1 < moves.length; s1++) {
          if (moves[s1].combo.type === 'SINGLE' && moves[s1].combo.wildUsed === 0 && moves[s1].cost < 25) {
            return moves[s1].cards;
          }
        }
      }
      if (mateCount === 2) {
        for (var s2 = 0; s2 < moves.length; s2++) {
          if (moves[s2].combo.type === 'PAIR' && moves[s2].combo.wildUsed === 0 && moves[s2].cost < 25) {
            return moves[s2].cards;
          }
        }
      }

      // Otherwise choose cleanest multi-card non-bomb shedding play (no wildcard waste, no bomb breaking!)
      var bestLead = null;
      var bestLeadScore = 9999;
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i];
        if (m.combo.bombTier > 0) {
          // Only lead a bomb if hand is nearly empty (<= 7 cards)
          if (hand.length > 7) continue;
          var bScore = 140 + m.combo.bombTier;
          if (bScore < bestLeadScore) {
            bestLeadScore = bScore;
            bestLead = m;
          }
          continue;
        }
        // Favor shedding multi-card combos (Plates, Tubes, Straights, Full Houses, Triples, Pairs)
        var multiBonus = m.cards.length >= 5 ? -24 : m.cards.length === 3 ? -14 : m.cards.length === 2 ? -8 : 0;
        var score = m.cost + m.combo.primary * 1.4 + multiBonus + m.combo.wildUsed * 45;
        // If an opponent has 1 card left, avoid leading a tiny single!
        if (oppMin === 1 && m.combo.type === 'SINGLE' && m.combo.primary < 12) {
          score += 32;
        }
        if (score < bestLeadScore) {
          bestLeadScore = score;
          bestLead = m;
        }
      }
      return (bestLead || moves[0]).cards;
    }

    // 2. TEAMMATE HOLDS CONTROL (队友牌权 -> 顺队友!)
    if (lastPlaySeat === teammate) {
      // Never bomb teammate
      var nonBombsMate = moves.filter(function (m) { return m.combo.bombTier === 0; });
      if (nonBombsMate.length === 0) return null;

      // Always let teammate keep lead if teammate is low (<= 6 cards), or played a bomb,
      // or played a strong card (Q+), or played a multi-card combo (3+ cards)
      if (
        mateCount <= 6 ||
        prevCombo.bombTier > 0 ||
        prevCombo.cards.length >= 3 ||
        prevCombo.primary >= 12
      ) {
        return null;
      }

      // If teammate played a small single/pair (< Q) and next opponent is dangerous (<= 5 cards),
      // overtake cleanly with a strong blocking card so opponent cannot pass through!
      if (handCounts[opp1] > 0 && handCounts[opp1] <= 5) {
        for (var k = nonBombsMate.length - 1; k >= 0; k--) {
          if (nonBombsMate[k].combo.primary >= 12 && nonBombsMate[k].cost < 30 && nonBombsMate[k].combo.wildUsed === 0) {
            return nonBombsMate[k].cards;
          }
        }
      }

      // Otherwise generally pass and let teammate drive!
      return null;
    }

    // 3. OPPONENT HOLDS CONTROL (对手牌权 -> 顶牌 / 炸他!)
    var nonBombs = [];
    var bombs = [];
    for (var j = 0; j < moves.length; j++) {
      if (moves[j].combo.bombTier === 0) nonBombs.push(moves[j]);
      else bombs.push(moves[j]);
    }

    var oppUrgent = (handCounts[lastPlaySeat] > 0 && handCounts[lastPlaySeat] <= 6) || oppMin <= 4;

    if (nonBombs.length > 0) {
      var pick = nonBombs[0];
      // If opponent is urgent on single/pair, block with a stronger non-bomb card if available
      if (oppUrgent && (prevCombo.type === 'SINGLE' || prevCombo.type === 'PAIR')) {
        for (var u = nonBombs.length - 1; u >= 0; u--) {
          if (nonBombs[u].cost < 30 && nonBombs[u].combo.wildUsed === 0) {
            pick = nonBombs[u];
            break;
          }
        }
      }
      // Avoid breaking a bomb or wasting a wildcard early if opponent is not urgent
      if (!oppUrgent && hand.length > 10 && pick.cost >= 35) {
        return null;
      }
      return pick.cards;
    }

    // Only bombs can beat! Decide strategically whether to bomb
    if (bombs.length > 0) {
      var bPick = bombs[0];
      var shouldBomb =
        oppUrgent ||
        hand.length <= 8 ||
        (prevCombo.bombTier > 0 && (oppMin <= 10 || bombs.length >= 2)) ||
        (prevCombo.cards.length >= 5 && prevCombo.primary >= 10 && hand.length <= 15) ||
        (prevCombo.primary >= 16 && bombs.length >= 2 && bPick.combo.bombTier <= 50);
      if (shouldBomb) {
        return bPick.cards;
      }
    }

    return null;
  }

  return {
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    RANK_LABEL: RANK_LABEL,
    createDeck: createDeck,
    parseCard: parseCard,
    clampLevel: clampLevel,
    isWildcard: isWildcard,
    getRankPower: getRankPower,
    getCardPower: getCardPower,
    formatRank: formatRank,
    teamOf: teamOf,
    teammateOf: teammateOf,
    shuffleDeck: shuffleDeck,
    dealHands: dealHands,
    comboDisplayName: comboDisplayName,
    classifyAllCombos: classifyAllCombos,
    classifyCombo: classifyCombo,
    canBeat: canBeat,
    resolvePlayAgainst: resolvePlayAgainst,
    findBeatingMoves: findBeatingMoves,
    sortCardIdsDesc: sortCardIdsDesc,
    groupHandForDisplay: groupHandForDisplay,
    computeRoundOutcome: computeRoundOutcome,
    countRedJokers: countRedJokers,
    getValidTributeCards: getValidTributeCards,
    getValidReturnCards: getValidReturnCards,
    initTributePhase: initTributePhase,
    applyTributePay: applyTributePay,
    applyTributeReturn: applyTributeReturn,
    createRoundState: createRoundState,
    applyPlayAction: applyPlayAction,
    applyPassAction: applyPassAction,
    chooseAiTribute: chooseAiTribute,
    chooseAiReturnTribute: chooseAiReturnTribute,
    chooseAiPlay: chooseAiPlay,
  };
});
