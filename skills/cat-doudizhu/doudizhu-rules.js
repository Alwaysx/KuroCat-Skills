/**
 * KuroCat 3-Cat Dou Dizhu Rules & Smart Cooperative AI Engine (Zero Dependencies)
 * Exposes `window.CatDoudizhuRules` in browser and `module.exports` in Node for unit testing.
 */
(function (root) {
  'use strict';

  var SUITS = [
    { code: 'S', symbol: '♠', color: 'black', order: 4 },
    { code: 'H', symbol: '♥', color: 'red', order: 3 },
    { code: 'C', symbol: '♣', color: 'black', order: 2 },
    { code: 'D', symbol: '♦', color: 'red', order: 1 },
  ];

  var SUIT_MAP = {
    S: SUITS[0],
    H: SUITS[1],
    C: SUITS[2],
    D: SUITS[3],
  };

  var RANK_LABELS = {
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
    15: '2',
    16: '小王',
    17: '大王',
  };

  var LABEL_TO_RANK = {
    '3': 3,
    '4': 4,
    '5': 5,
    '6': 6,
    '7': 7,
    '8': 8,
    '9': 9,
    '10': 10,
    J: 11,
    Q: 12,
    K: 13,
    A: 14,
    '2': 15,
  };

  var HAND_TYPE_LABELS = {
    SINGLE: '单张',
    PAIR: '对子',
    TRIPLE: '三不带',
    TRIPLE_ONE: '三带一',
    TRIPLE_PAIR: '三带二',
    STRAIGHT: '顺子',
    DOUBLE_STRAIGHT: '连对',
    AIRPLANE: '飞机',
    AIRPLANE_SINGLE: '飞机带单',
    AIRPLANE_PAIR: '飞机带对',
    FOUR_TWO_SINGLE: '四带二',
    FOUR_TWO_PAIR: '四带两对',
    BOMB: '炸弹',
    ROCKET: '王炸',
  };

  function parseCardId(id) {
    if (typeof id !== 'string') return null;
    if (id === 'SJ') {
      return { id: 'SJ', rank: 16, suit: 'J', suitSymbol: '🃏', color: 'black', label: '小王', suitOrder: 5 };
    }
    if (id === 'BJ') {
      return { id: 'BJ', rank: 17, suit: 'J', suitSymbol: '👑', color: 'red', label: '大王', suitOrder: 6 };
    }
    var suitCode = id.charAt(id.length - 1);
    var suitInfo = SUIT_MAP[suitCode];
    if (!suitInfo) return null;
    var rankStr = id.slice(0, id.length - 1);
    var rank = LABEL_TO_RANK[rankStr];
    if (!rank) return null;
    return {
      id: id,
      rank: rank,
      suit: suitInfo.code,
      suitSymbol: suitInfo.symbol,
      color: suitInfo.color,
      label: rankStr,
      suitOrder: suitInfo.order,
    };
  }

  function createDeckIds() {
    var deck = [];
    for (var rank = 3; rank <= 15; rank++) {
      for (var i = 0; i < SUITS.length; i++) {
        deck.push(RANK_LABELS[rank] + SUITS[i].code);
      }
    }
    deck.push('SJ', 'BJ');
    return deck;
  }

  function shuffleIds(ids) {
    var arr = ids.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function sortCardIds(ids, mode) {
    var parsed = [];
    var rankCounts = {};
    for (var i = 0; i < ids.length; i++) {
      var c = parseCardId(ids[i]);
      if (c) {
        parsed.push(c);
        rankCounts[c.rank] = (rankCounts[c.rank] || 0) + 1;
      }
    }
    var hasRocket = Boolean(rankCounts[16] && rankCounts[17]);
    parsed.sort(function (a, b) {
      if (mode === 'bomb') {
        var aRocket = hasRocket && (a.rank === 16 || a.rank === 17) ? 2 : rankCounts[a.rank] === 4 ? 1 : 0;
        var bRocket = hasRocket && (b.rank === 16 || b.rank === 17) ? 2 : rankCounts[b.rank] === 4 ? 1 : 0;
        if (bRocket !== aRocket) return bRocket - aRocket;
      }
      if (b.rank !== a.rank) return b.rank - a.rank;
      return b.suitOrder - a.suitOrder;
    });
    return parsed.map(function (c) {
      return c.id;
    });
  }

  function dealNewRound() {
    var deck = shuffleIds(createDeckIds());
    return {
      hands: [
        sortCardIds(deck.slice(0, 17)),
        sortCardIds(deck.slice(17, 34)),
        sortCardIds(deck.slice(34, 51)),
      ],
      kitty: sortCardIds(deck.slice(51, 54)),
    };
  }

  function toCardObjects(cardIds) {
    if (!Array.isArray(cardIds)) return null;
    var out = [];
    var seen = {};
    for (var i = 0; i < cardIds.length; i++) {
      var id = cardIds[i];
      if (typeof id !== 'string' || seen[id]) return null;
      var c = parseCardId(id);
      if (!c) return null;
      seen[id] = true;
      out.push(c);
    }
    return out;
  }

  function countByRank(cards) {
    var map = {};
    for (var i = 0; i < cards.length; i++) {
      var r = cards[i].rank;
      map[r] = (map[r] || 0) + 1;
    }
    return map;
  }

  function sortedNumericKeys(obj) {
    return Object.keys(obj)
      .map(function (k) {
        return Number(k);
      })
      .sort(function (a, b) {
        return a - b;
      });
  }

  function isConsecutive(arr) {
    for (var i = 1; i < arr.length; i++) {
      if (arr[i] !== arr[i - 1] + 1) return false;
    }
    return true;
  }

  function findConsecutiveRuns(ranksWith3Plus, seqLen) {
    var valid = ranksWith3Plus
      .filter(function (r) {
        return r <= 14;
      })
      .sort(function (a, b) {
        return a - b;
      });
    var runs = [];
    for (var i = 0; i <= valid.length - seqLen; i++) {
      var slice = valid.slice(i, i + seqLen);
      if (isConsecutive(slice)) runs.push(slice);
    }
    return runs;
  }

  function analyzeAllPlays(cardIds) {
    var cards = toCardObjects(cardIds);
    if (!cards || cards.length === 0) return [];
    var n = cards.length;
    var counts = countByRank(cards);
    var ranks = sortedNumericKeys(counts);
    var results = [];

    if (n === 1) {
      results.push({ type: 'SINGLE', mainRank: ranks[0], length: 1, seqLen: 1 });
      return results;
    }
    if (n === 2) {
      if (counts[16] && counts[17]) {
        results.push({ type: 'ROCKET', mainRank: 17, length: 2, seqLen: 1 });
        return results;
      }
      if (ranks.length === 1) {
        results.push({ type: 'PAIR', mainRank: ranks[0], length: 2, seqLen: 1 });
      }
      return results;
    }
    if (n === 3) {
      if (ranks.length === 1) {
        results.push({ type: 'TRIPLE', mainRank: ranks[0], length: 3, seqLen: 1 });
      }
      return results;
    }
    if (n === 4) {
      if (ranks.length === 1) {
        results.push({ type: 'BOMB', mainRank: ranks[0], length: 4, seqLen: 1 });
        return results;
      }
      for (var i4 = 0; i4 < ranks.length; i4++) {
        if (counts[ranks[i4]] === 3) {
          results.push({ type: 'TRIPLE_ONE', mainRank: ranks[i4], length: 4, seqLen: 1 });
          break;
        }
      }
      return results;
    }
    if (n === 5) {
      var t5 = -1;
      var p5 = -1;
      for (var i5 = 0; i5 < ranks.length; i5++) {
        if (counts[ranks[i5]] === 3) t5 = ranks[i5];
        else if (counts[ranks[i5]] === 2) p5 = ranks[i5];
      }
      if (t5 >= 0 && p5 >= 0) {
        results.push({ type: 'TRIPLE_PAIR', mainRank: t5, length: 5, seqLen: 1 });
      }
    }

    // Straight (>= 5 consecutive singles, max <= A)
    if (n >= 5 && ranks.length === n && ranks[ranks.length - 1] <= 14 && isConsecutive(ranks)) {
      results.push({ type: 'STRAIGHT', mainRank: ranks[0], length: n, seqLen: n });
    }

    // Double straight (>= 3 consecutive pairs, max <= A)
    if (
      n >= 6 &&
      n % 2 === 0 &&
      ranks.length === n / 2 &&
      ranks[ranks.length - 1] <= 14 &&
      ranks.every(function (r) {
        return counts[r] === 2;
      }) &&
      isConsecutive(ranks)
    ) {
      results.push({ type: 'DOUBLE_STRAIGHT', mainRank: ranks[0], length: n, seqLen: n / 2 });
    }

    // Pure airplane (>= 2 consecutive triples, max <= A)
    if (
      n >= 6 &&
      n % 3 === 0 &&
      ranks.length === n / 3 &&
      ranks[ranks.length - 1] <= 14 &&
      ranks.every(function (r) {
        return counts[r] === 3;
      }) &&
      isConsecutive(ranks)
    ) {
      results.push({ type: 'AIRPLANE', mainRank: ranks[0], length: n, seqLen: n / 3 });
    }

    var exactTriples = ranks.filter(function (r) {
      return counts[r] === 3 && r <= 14;
    });

    // Airplane + single wings (4 * k, k >= 2)
    // Official rules: every core rank must have count === 3 (no 4th card of a core rank as wing);
    // single wings must be kS distinct single cards (no pair/triple/bomb, and no SJ+BJ Rocket).
    if (n >= 8 && n % 4 === 0) {
      var kS = n / 4;
      var runsS = findConsecutiveRuns(exactTriples, kS);
      var bestS = null;
      for (var rsi = 0; rsi < runsS.length; rsi++) {
        var runS = runsS[rsi];
        var coreOkS = true;
        var remS = Object.assign({}, counts);
        for (var rsj = 0; rsj < runS.length; rsj++) {
          if (counts[runS[rsj]] !== 3) {
            coreOkS = false;
            break;
          }
          delete remS[runS[rsj]];
        }
        if (!coreOkS) continue;
        if (remS[16] && remS[17]) continue;
        var remSKeys = Object.keys(remS);
        if (remSKeys.length !== kS) continue;
        var allDistinctSingles = true;
        for (var rsk = 0; rsk < remSKeys.length; rsk++) {
          if (remS[remSKeys[rsk]] !== 1) {
            allDistinctSingles = false;
            break;
          }
        }
        if (allDistinctSingles) bestS = runS;
      }
      if (bestS) {
        results.push({ type: 'AIRPLANE_SINGLE', mainRank: bestS[0], length: n, seqLen: kS });
      }
    }

    // Airplane + pair wings (5 * k, k >= 2)
    // Official rules: every core rank must have count === 3; wings must be kP distinct pairs
    // (each remaining rank must have count === 2, never a 4-of-a-kind split into two pairs).
    if (n >= 10 && n % 5 === 0) {
      var kP = n / 5;
      var runsP = findConsecutiveRuns(exactTriples, kP);
      var bestP = null;
      for (var ri = 0; ri < runsP.length; ri++) {
        var run = runsP[ri];
        var coreOkP = true;
        var rem = Object.assign({}, counts);
        for (var rj = 0; rj < run.length; rj++) {
          if (counts[run[rj]] !== 3) {
            coreOkP = false;
            break;
          }
          delete rem[run[rj]];
        }
        if (!coreOkP) continue;
        var remKeys = Object.keys(rem);
        if (remKeys.length !== kP) continue;
        var allExactPairs = true;
        for (var rk = 0; rk < remKeys.length; rk++) {
          if (rem[remKeys[rk]] !== 2) {
            allExactPairs = false;
            break;
          }
        }
        if (allExactPairs) bestP = run;
      }
      if (bestP) {
        results.push({ type: 'AIRPLANE_PAIR', mainRank: bestP[0], length: n, seqLen: kP });
      }
    }

    // Four with two singles (6 cards)
    // Official rules: remaining 2 cards must be 2 distinct ranks (not a pair) and not Rocket (SJ+BJ).
    if (n === 6) {
      var quads6 = ranks.filter(function (r) {
        return counts[r] === 4;
      });
      if (quads6.length === 1) {
        var q6 = quads6[0];
        var rem6 = Object.assign({}, counts);
        delete rem6[q6];
        var rem6Keys = Object.keys(rem6);
        if (
          !(rem6[16] && rem6[17]) &&
          rem6Keys.length === 2 &&
          rem6[rem6Keys[0]] === 1 &&
          rem6[rem6Keys[1]] === 1
        ) {
          results.push({ type: 'FOUR_TWO_SINGLE', mainRank: q6, length: 6, seqLen: 1 });
        }
      }
    }

    // Four with two pairs (8 cards)
    // Official rules: remaining 4 cards must be 2 distinct pairs (each count === 2, not a 4-of-a-kind).
    if (n === 8) {
      var quads8 = ranks.filter(function (r) {
        return counts[r] === 4;
      });
      var bestQ = null;
      for (var qi = 0; qi < quads8.length; qi++) {
        var q = quads8[qi];
        var remQ = Object.assign({}, counts);
        delete remQ[q];
        var qKeys = Object.keys(remQ);
        if (qKeys.length === 2 && remQ[qKeys[0]] === 2 && remQ[qKeys[1]] === 2) {
          bestQ = q;
        }
      }
      if (bestQ !== null) {
        results.push({ type: 'FOUR_TWO_PAIR', mainRank: bestQ, length: 8, seqLen: 1 });
      }
    }

    return results;
  }

  function canBeatPlay(play, prevPlay) {
    if (!play) return false;
    if (!prevPlay) return true;
    if (play.type === 'ROCKET') return true;
    if (prevPlay.type === 'ROCKET') return false;
    if (play.type === 'BOMB') {
      if (prevPlay.type !== 'BOMB') return true;
      return play.mainRank > prevPlay.mainRank;
    }
    if (prevPlay.type === 'BOMB') return false;
    return play.type === prevPlay.type && play.length === prevPlay.length && play.mainRank > prevPlay.mainRank;
  }

  function analyzePlay(cardIds, prevPlay) {
    var all = analyzeAllPlays(cardIds);
    if (all.length === 0) return null;
    if (prevPlay) {
      for (var i = 0; i < all.length; i++) {
        if (canBeatPlay(all[i], prevPlay)) return all[i];
      }
    }
    return all[0];
  }

  function resolvePlayAgainst(cardIds, prevPlay) {
    var play = analyzePlay(cardIds, prevPlay);
    if (!play) return null;
    if (prevPlay && !canBeatPlay(play, prevPlay)) return null;
    return play;
  }

  function describePlay(play) {
    if (!play) return '不出';
    var r = RANK_LABELS[play.mainRank] || String(play.mainRank);
    var endR = RANK_LABELS[play.mainRank + (play.seqLen || 1) - 1] || r;
    switch (play.type) {
      case 'ROCKET':
        return '王炸';
      case 'BOMB':
        return r + ' 炸弹';
      case 'SINGLE':
        return '单 ' + r;
      case 'PAIR':
        return '对 ' + r;
      case 'TRIPLE':
        return '三张 ' + r;
      case 'TRIPLE_ONE':
        return '三' + r + '带一';
      case 'TRIPLE_PAIR':
        return '三' + r + '带二';
      case 'STRAIGHT':
        return '顺子 ' + r + '~' + endR;
      case 'DOUBLE_STRAIGHT':
        return '连对 ' + r + '~' + endR;
      case 'AIRPLANE':
        return '飞机 ' + r + '~' + endR;
      case 'AIRPLANE_SINGLE':
        return '飞机带单 ' + r + '~' + endR;
      case 'AIRPLANE_PAIR':
        return '飞机带对 ' + r + '~' + endR;
      case 'FOUR_TWO_SINGLE':
        return '四' + r + '带二';
      case 'FOUR_TWO_PAIR':
        return '四' + r + '带两对';
      default:
        return HAND_TYPE_LABELS[play.type] || play.type;
    }
  }

  function groupIdsByRank(handIds) {
    var sorted = sortCardIds(handIds);
    var map = {};
    for (var i = 0; i < sorted.length; i++) {
      var c = parseCardId(sorted[i]);
      if (!c) continue;
      if (!map[c.rank]) map[c.rank] = [];
      map[c.rank].push(c);
    }
    return map;
  }

  function pickSmallestKickers(handIds, excludedRankMap, count, asPairs) {
    var groups = groupIdsByRank(handIds);
    var exMap = excludedRankMap || {};
    var availRanks = sortedNumericKeys(groups).filter(function (r) {
      return !exMap[r];
    });
    if (!asPairs) {
      // Pick `count` DISTINCT ranks (at most 1 card per rank) and NEVER pick both SJ (16) and BJ (17).
      var singles = [];
      var softSplits = [];
      var twos = [];
      var jokers = [];
      var bombs = [];
      for (var i = 0; i < availRanks.length; i++) {
        var r = availRanks[i];
        var list = groups[r];
        var item = { rank: r, id: list[0].id };
        if (list.length === 4) {
          bombs.push(item);
        } else if (r === 16 || r === 17) {
          jokers.push(item);
        } else if (r === 15) {
          twos.push(item);
        } else if (list.length === 1) {
          singles.push(item);
        } else {
          softSplits.push(item);
        }
      }
      var pool = singles.concat(softSplits, twos, jokers, bombs);
      var picked = [];
      var hasSJ = false;
      var hasBJ = false;
      for (var p = 0; p < pool.length && picked.length < count; p++) {
        var cand = pool[p];
        if (cand.rank === 16 && hasBJ) continue;
        if (cand.rank === 17 && hasSJ) continue;
        if (cand.rank === 16) hasSJ = true;
        if (cand.rank === 17) hasBJ = true;
        picked.push(cand.id);
      }
      return picked.length === count ? picked : null;
    }
    var pairChunks = [];
    var biggerChunks = [];
    for (var pi = 0; pi < availRanks.length; pi++) {
      var pr = availRanks[pi];
      var plist = groups[pr];
      if (plist.length === 2) {
        pairChunks.push([plist[0].id, plist[1].id]);
      } else if (plist.length >= 3) {
        // A triple or 4-of-a-kind rank contributes AT MOST ONE pair (never split 4-of-a-kind into two pairs).
        biggerChunks.push([plist[0].id, plist[1].id]);
      }
    }
    var pPool = pairChunks.concat(biggerChunks);
    if (pPool.length < count) return null;
    var out = [];
    for (var k = 0; k < count; k++) {
      out.push(pPool[k][0], pPool[k][1]);
    }
    return out;
  }

  function pickKickersExcludingUsed(handIds, usedMap, count, asPairs) {
    var excludedRankMap = {};
    var usedIds = Object.keys(usedMap || {});
    for (var i = 0; i < usedIds.length; i++) {
      if (!usedMap[usedIds[i]]) continue;
      var c = parseCardId(usedIds[i]);
      if (c) excludedRankMap[c.rank] = true;
    }
    var rem = handIds.filter(function (id) {
      return !usedMap[id];
    });
    return pickSmallestKickers(rem, excludedRankMap, count, asPairs);
  }

  function generateLegalMoves(handIds, prevPlay) {
    if (!Array.isArray(handIds) || handIds.length === 0) return [];
    var groups = groupIdsByRank(handIds);
    var ascRanks = sortedNumericKeys(groups);
    var moves = [];
    var seen = {};

    function pushMove(ids, forcedPlay) {
      if (!ids || ids.length === 0) return;
      var sorted = sortCardIds(ids);
      var play = forcedPlay || analyzePlay(sorted, prevPlay);
      if (!play) return;
      if (prevPlay && !canBeatPlay(play, prevPlay)) return;
      var rankSig = sorted
        .map(function (id) {
          var c = parseCardId(id);
          return c ? c.rank : 0;
        })
        .join(',');
      var key = play.type + ':' + play.mainRank + ':' + play.length + ':' + rankSig;
      if (seen[key]) return;
      seen[key] = true;
      moves.push({
        cardIds: sorted,
        play: play,
        label: describePlay(play),
      });
    }

    function addBombsAndRocket() {
      for (var bi = 0; bi < ascRanks.length; bi++) {
        var r = ascRanks[bi];
        if (groups[r].length === 4) {
          pushMove(
            groups[r].map(function (c) {
              return c.id;
            }),
            { type: 'BOMB', mainRank: r, length: 4, seqLen: 1 },
          );
        }
      }
      if (groups[16] && groups[17]) {
        pushMove([groups[17][0].id, groups[16][0].id], {
          type: 'ROCKET',
          mainRank: 17,
          length: 2,
          seqLen: 1,
        });
      }
    }

    if (prevPlay) {
      if (prevPlay.type === 'ROCKET') return [];
      if (prevPlay.type === 'SINGLE') {
        for (var i = 0; i < ascRanks.length; i++) {
          if (ascRanks[i] > prevPlay.mainRank) pushMove([groups[ascRanks[i]][0].id]);
        }
      } else if (prevPlay.type === 'PAIR') {
        for (var i2 = 0; i2 < ascRanks.length; i2++) {
          var r2 = ascRanks[i2];
          if (r2 > prevPlay.mainRank && groups[r2].length >= 2) {
            pushMove([groups[r2][0].id, groups[r2][1].id]);
          }
        }
      } else if (prevPlay.type === 'TRIPLE') {
        for (var i3 = 0; i3 < ascRanks.length; i3++) {
          var r3 = ascRanks[i3];
          if (r3 > prevPlay.mainRank && groups[r3].length >= 3) {
            pushMove([groups[r3][0].id, groups[r3][1].id, groups[r3][2].id]);
          }
        }
      } else if (prevPlay.type === 'TRIPLE_ONE' || prevPlay.type === 'TRIPLE_PAIR') {
        var wantPair = prevPlay.type === 'TRIPLE_PAIR';
        for (var i3w = 0; i3w < ascRanks.length; i3w++) {
          var r3w = ascRanks[i3w];
          if (r3w > prevPlay.mainRank && groups[r3w].length >= 3) {
            var base3 = [groups[r3w][0].id, groups[r3w][1].id, groups[r3w][2].id];
            var ex3 = {};
            ex3[r3w] = true;
            var kick3 = pickSmallestKickers(handIds, ex3, 1, wantPair);
            if (kick3) pushMove(base3.concat(kick3));
          }
        }
      } else if (prevPlay.type === 'STRAIGHT') {
        var sLen = prevPlay.seqLen;
        for (var st = prevPlay.mainRank + 1; st + sLen - 1 <= 14; st++) {
          var okS = true;
          var idsS = [];
          for (var sr = st; sr < st + sLen; sr++) {
            if (!groups[sr]) {
              okS = false;
              break;
            }
            idsS.push(groups[sr][0].id);
          }
          if (okS) pushMove(idsS);
        }
      } else if (prevPlay.type === 'DOUBLE_STRAIGHT') {
        var dLen = prevPlay.seqLen;
        for (var dst = prevPlay.mainRank + 1; dst + dLen - 1 <= 14; dst++) {
          var okD = true;
          var idsD = [];
          for (var dr = dst; dr < dst + dLen; dr++) {
            if (!groups[dr] || groups[dr].length < 2) {
              okD = false;
              break;
            }
            idsD.push(groups[dr][0].id, groups[dr][1].id);
          }
          if (okD) pushMove(idsD);
        }
      } else if (
        prevPlay.type === 'AIRPLANE' ||
        prevPlay.type === 'AIRPLANE_SINGLE' ||
        prevPlay.type === 'AIRPLANE_PAIR'
      ) {
        var kA = prevPlay.seqLen;
        for (var ast = prevPlay.mainRank + 1; ast + kA - 1 <= 14; ast++) {
          var okA = true;
          var baseA = [];
          var coreRankMapA = {};
          for (var ar = ast; ar < ast + kA; ar++) {
            if (!groups[ar] || groups[ar].length < 3) {
              okA = false;
              break;
            }
            coreRankMapA[ar] = true;
            for (var ac = 0; ac < 3; ac++) {
              baseA.push(groups[ar][ac].id);
            }
          }
          if (!okA) continue;
          if (prevPlay.type === 'AIRPLANE') {
            pushMove(baseA);
          } else {
            var wings = pickSmallestKickers(handIds, coreRankMapA, kA, prevPlay.type === 'AIRPLANE_PAIR');
            if (wings) pushMove(baseA.concat(wings));
          }
        }
      } else if (prevPlay.type === 'FOUR_TWO_SINGLE' || prevPlay.type === 'FOUR_TWO_PAIR') {
        var asPairs4 = prevPlay.type === 'FOUR_TWO_PAIR';
        for (var i4w = 0; i4w < ascRanks.length; i4w++) {
          var r4 = ascRanks[i4w];
          if (r4 > prevPlay.mainRank && groups[r4].length === 4) {
            var base4 = groups[r4].map(function (c) {
              return c.id;
            });
            var ex4 = {};
            ex4[r4] = true;
            var k4 = pickSmallestKickers(handIds, ex4, 2, asPairs4);
            if (k4) pushMove(base4.concat(k4));
          }
        }
      }
      addBombsAndRocket();
      return moves;
    }

    // Free lead moves
    for (var fi = 0; fi < ascRanks.length; fi++) {
      var fr = ascRanks[fi];
      pushMove([groups[fr][0].id]);
      if (groups[fr].length >= 2) pushMove([groups[fr][0].id, groups[fr][1].id]);
      if (groups[fr].length >= 3) {
        var b3 = [groups[fr][0].id, groups[fr][1].id, groups[fr][2].id];
        pushMove(b3);
        var exF = {};
        exF[fr] = true;
        var ks1 = pickSmallestKickers(handIds, exF, 1, false);
        if (ks1) pushMove(b3.concat(ks1));
        var kp1 = pickSmallestKickers(handIds, exF, 1, true);
        if (kp1) pushMove(b3.concat(kp1));
      }
    }

    // Straights
    var sRanks = ascRanks.filter(function (r) {
      return r <= 14;
    });
    for (var si = 0; si < sRanks.length; si++) {
      var seq = [sRanks[si]];
      for (var sj = si + 1; sj < sRanks.length; sj++) {
        if (sRanks[sj] === seq[seq.length - 1] + 1) {
          seq.push(sRanks[sj]);
          if (seq.length >= 5) {
            pushMove(
              seq.map(function (r) {
                return groups[r][0].id;
              }),
            );
          }
        } else break;
      }
    }

    // Double straights
    var pRanks = ascRanks.filter(function (r) {
      return r <= 14 && groups[r].length >= 2;
    });
    for (var pi2 = 0; pi2 < pRanks.length; pi2++) {
      var pSeq = [pRanks[pi2]];
      for (var pj2 = pi2 + 1; pj2 < pRanks.length; pj2++) {
        if (pRanks[pj2] === pSeq[pSeq.length - 1] + 1) {
          pSeq.push(pRanks[pj2]);
          if (pSeq.length >= 3) {
            var pIds = [];
            for (var pk = 0; pk < pSeq.length; pk++) {
              pIds.push(groups[pSeq[pk]][0].id, groups[pSeq[pk]][1].id);
            }
            pushMove(pIds);
          }
        } else break;
      }
    }

    // Airplanes
    var tRanks = ascRanks.filter(function (r) {
      return r <= 14 && groups[r].length >= 3;
    });
    for (var ti = 0; ti < tRanks.length; ti++) {
      var tSeq = [tRanks[ti]];
      for (var tj = ti + 1; tj < tRanks.length; tj++) {
        if (tRanks[tj] === tSeq[tSeq.length - 1] + 1) {
          tSeq.push(tRanks[tj]);
          var kAir = tSeq.length;
          var airIds = [];
          var airCoreRankMap = {};
          for (var tk = 0; tk < tSeq.length; tk++) {
            var tr = tSeq[tk];
            airCoreRankMap[tr] = true;
            for (var tc = 0; tc < 3; tc++) {
              airIds.push(groups[tr][tc].id);
            }
          }
          pushMove(airIds);
          var wS = pickSmallestKickers(handIds, airCoreRankMap, kAir, false);
          if (wS) pushMove(airIds.concat(wS));
          var wP = pickSmallestKickers(handIds, airCoreRankMap, kAir, true);
          if (wP) pushMove(airIds.concat(wP));
        } else break;
      }
    }

    // Four + 2
    for (var qi2 = 0; qi2 < ascRanks.length; qi2++) {
      var qr = ascRanks[qi2];
      if (groups[qr].length === 4) {
        var qBase = groups[qr].map(function (c) {
          return c.id;
        });
        var exQ = {};
        exQ[qr] = true;
        var qS = pickSmallestKickers(handIds, exQ, 2, false);
        if (qS) pushMove(qBase.concat(qS));
        var qP = pickSmallestKickers(handIds, exQ, 2, true);
        if (qP) pushMove(qBase.concat(qP));
      }
    }

    addBombsAndRocket();
    return moves;
  }

  // =========================================================================
  // SMART COOPERATIVE AI (Bidding + Peasant Teamwork Play)
  // =========================================================================

  function evaluateHandStrength(handIds) {
    var cards = toCardObjects(handIds) || [];
    var counts = countByRank(cards);
    var score = 0;
    if (counts[17]) score += 18;
    if (counts[16]) score += 13;
    if (counts[17] && counts[16]) score += 14;
    score += (counts[15] || 0) * 9;
    score += (counts[14] || 0) * 4.5;
    score += (counts[13] || 0) * 2;
    var keys = sortedNumericKeys(counts);
    for (var i = 0; i < keys.length; i++) {
      var r = keys[i];
      var cnt = counts[r];
      if (cnt === 4) score += 20;
      else if (cnt === 3) score += 4;
      else if (cnt === 1 && r <= 10) score -= 1.8;
    }
    return score;
  }

  function estimateRemainingCost(remIds) {
    if (remIds.length === 0) return -1000;
    var cards = toCardObjects(remIds) || [];
    var counts = countByRank(cards);
    var keys = sortedNumericKeys(counts);
    var turns = 0;
    var control = 0;
    for (var i = 0; i < keys.length; i++) {
      var r = keys[i];
      var cnt = counts[r];
      if (cnt === 4) {
        turns += 0.35;
        control += 1.6;
      } else if (cnt === 3) {
        turns += 0.85;
      } else if (cnt === 2) {
        turns += 0.95;
        if (r >= 14) control += 0.5;
      } else {
        turns += 1.05;
        if (r === 15) control += 0.65;
        if (r === 16) control += 0.95;
        if (r === 17) control += 1.25;
        if (r <= 7) turns += 0.12;
      }
    }
    if (counts[16] && counts[17]) {
      turns -= 1.2;
      control += 2.2;
    }
    var run = 0;
    for (var sr = 3; sr <= 14; sr++) {
      if (counts[sr]) {
        run++;
        if (run >= 5) turns -= 0.45;
      } else run = 0;
    }
    return turns * 3.0 - control;
  }

  function decideAiBid(handIds, currentMaxBid) {
    var score = evaluateHandStrength(handIds);
    if (score >= 43 && currentMaxBid < 3) return 3;
    if (score >= 30 && currentMaxBid < 2) return 2;
    if (score >= 20 && currentMaxBid < 1) return 1;
    return 0;
  }

  function decideAiPlay(opts) {
    var seat = opts.seat;
    var handIds = opts.handIds || [];
    var prevPlay = opts.prevPlay || null;
    var lastPlaySeat = typeof opts.lastPlaySeat === 'number' ? opts.lastPlaySeat : -1;
    var landlordSeat = typeof opts.landlordSeat === 'number' ? opts.landlordSeat : 0;
    var handCounts = opts.handCounts || [17, 17, 17];

    var legal = generateLegalMoves(handIds, prevPlay);
    if (legal.length === 0) return { action: 'pass', cardIds: [] };

    // Immediate winning move!
    for (var wi = 0; wi < legal.length; wi++) {
      if (legal[wi].cardIds.length === handIds.length) {
        return { action: 'play', cardIds: legal[wi].cardIds, play: legal[wi].play };
      }
    }

    var isLandlord = seat === landlordSeat;
    var isTeammateLast = !isLandlord && lastPlaySeat >= 0 && lastPlaySeat !== seat && lastPlaySeat !== landlordSeat;
    var nextSeat = (seat + 1) % 3;
    var prevSeat = (seat + 2) % 3;
    var nextIsEnemy = isLandlord || nextSeat === landlordSeat;
    var nextCount = handCounts[nextSeat] || 17;
    var enemyLow = isLandlord
      ? Math.min(handCounts[nextSeat] || 17, handCounts[prevSeat] || 17) <= 2
      : (handCounts[landlordSeat] || 17) <= 2;

    var cards = toCardObjects(handIds) || [];
    var counts = countByRank(cards);
    var bombRanks = {};
    var cKeys = sortedNumericKeys(counts);
    for (var ci = 0; ci < cKeys.length; ci++) {
      if (counts[cKeys[ci]] === 4) bombRanks[cKeys[ci]] = true;
    }
    var hasRocket = Boolean(counts[16] && counts[17]);

    if (!prevPlay) {
      var bestLead = legal[0];
      var bestLeadScore = -Infinity;
      for (var li = 0; li < legal.length; li++) {
        var mv = legal[li];
        var used = {};
        for (var ui = 0; ui < mv.cardIds.length; ui++) used[mv.cardIds[ui]] = true;
        var rem = handIds.filter(function (id) {
          return !used[id];
        });
        var val = -estimateRemainingCost(rem);
        var tp = mv.play.type;
        if (tp === 'STRAIGHT' || tp === 'DOUBLE_STRAIGHT') val += 4.2;
        if (tp.indexOf('AIRPLANE') === 0) val += 5.0;
        if (tp === 'TRIPLE_ONE' || tp === 'TRIPLE_PAIR') val += 2.6;
        if (tp === 'PAIR') val += 1.2;
        if (tp === 'FOUR_TWO_SINGLE' || tp === 'FOUR_TWO_PAIR') val -= 1.8;
        if (tp === 'BOMB') val -= handIds.length > 6 ? 12 : 1;
        if (tp === 'ROCKET') val -= handIds.length > 5 ? 16 : 0;

        for (var mi = 0; mi < mv.cardIds.length; mi++) {
          var mc = parseCardId(mv.cardIds[mi]);
          if (!mc) continue;
          if (bombRanks[mc.rank] && tp !== 'BOMB') val -= 9;
          if (hasRocket && (mc.rank === 16 || mc.rank === 17) && tp !== 'ROCKET') val -= 10;
        }
        if (nextIsEnemy && nextCount === 1 && tp === 'SINGLE') {
          val -= (17 - mv.play.mainRank) * 0.9;
        } else if (!nextIsEnemy && nextCount === 1 && tp === 'SINGLE') {
          val += (18 - mv.play.mainRank) * 1.4;
        } else {
          val -= (mv.play.mainRank - 3) * 0.38;
        }
        if (tp !== 'BOMB' && tp !== 'ROCKET') val += mv.cardIds.length * 0.45;
        if (val > bestLeadScore) {
          bestLeadScore = val;
          bestLead = mv;
        }
      }
      return { action: 'play', cardIds: bestLead.cardIds, play: bestLead.play };
    }

    // Following: respect peasant teammate's strong play!
    if (isTeammateLast) {
      var mateCount = handCounts[lastPlaySeat] || 17;
      var mateStrong =
        prevPlay.type === 'BOMB' ||
        prevPlay.type === 'ROCKET' ||
        prevPlay.mainRank >= 13 ||
        prevPlay.length >= 4 ||
        mateCount <= 3;
      if (mateStrong && handIds.length > 2) {
        return { action: 'pass', cardIds: [] };
      }
    }

    var bestBeat = null;
    var bestBeatScore = -Infinity;
    for (var bi2 = 0; bi2 < legal.length; bi2++) {
      var bmv = legal[bi2];
      var bUsed = {};
      for (var bui = 0; bui < bmv.cardIds.length; bui++) bUsed[bmv.cardIds[bui]] = true;
      var bRem = handIds.filter(function (id) {
        return !bUsed[id];
      });
      var bVal = -estimateRemainingCost(bRem);
      var bTp = bmv.play.type;
      var isBomb = bTp === 'BOMB' || bTp === 'ROCKET';
      if (isBomb) {
        if (isTeammateLast) bVal -= 50;
        else if (enemyLow || handIds.length <= 6 || prevPlay.length >= 5) bVal += 3.5;
        else bVal -= bTp === 'ROCKET' ? 14 : 9.5;
      } else {
        bVal -= (bmv.play.mainRank - prevPlay.mainRank) * 0.48;
        for (var bmi = 0; bmi < bmv.cardIds.length; bmi++) {
          var bmc = parseCardId(bmv.cardIds[bmi]);
          if (!bmc) continue;
          if (bombRanks[bmc.rank]) bVal -= 10;
          if (hasRocket && (bmc.rank === 16 || bmc.rank === 17)) bVal -= 11;
        }
        if (bTp === 'SINGLE') {
          var origCnt = counts[bmv.play.mainRank] || 1;
          if (origCnt === 2) bVal -= 2.0;
          if (origCnt === 3) bVal -= 3.2;
        }
      }
      if (bVal > bestBeatScore) {
        bestBeatScore = bVal;
        bestBeat = bmv;
      }
    }

    var currentCost = -estimateRemainingCost(handIds);
    var onlyBigBomb =
      bestBeat &&
      (bestBeat.play.type === 'BOMB' || bestBeat.play.type === 'ROCKET') &&
      !enemyLow &&
      handIds.length > 7 &&
      prevPlay.length < 5;

    if (!bestBeat || onlyBigBomb || (isTeammateLast && bestBeatScore < currentCost - 2.2)) {
      return { action: 'pass', cardIds: [] };
    }
    return { action: 'play', cardIds: bestBeat.cardIds, play: bestBeat.play };
  }

  var api = {
    RANK_LABELS: RANK_LABELS,
    HAND_TYPE_LABELS: HAND_TYPE_LABELS,
    parseCardId: parseCardId,
    createDeckIds: createDeckIds,
    sortCardIds: sortCardIds,
    dealNewRound: dealNewRound,
    analyzeAllPlays: analyzeAllPlays,
    analyzePlay: analyzePlay,
    canBeatPlay: canBeatPlay,
    resolvePlayAgainst: resolvePlayAgainst,
    describePlay: describePlay,
    generateLegalMoves: generateLegalMoves,
    evaluateHandStrength: evaluateHandStrength,
    decideAiBid: decideAiBid,
    decideAiPlay: decideAiPlay,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.CatDoudizhuRules = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
