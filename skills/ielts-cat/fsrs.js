/* 烤鸭猫 · 雅思贴猫词屋 核心 FSRS v4.5 间隔重复引擎与状态模型
 * 纯离线零依赖；每词状态采用超紧凑 6 元素数组，支持全量 7,298 词仍远低于 512 KB 存储上限。
 * card = [state(0=new,1=learn,2=review,3=relearn), stabilityDays, difficulty(1..10), dueMinEpoch, reps, lapses]
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'ielts-cat-v1';
  var MINUTE_MS = 60 * 1000;
  var DAY_MINS = 1440;

  // FSRS v4.5 default weights (compact, calibrated for vocabulary recall)
  var W = [
    0.40255, 1.18385, 3.173, 15.69105,
    7.1949, 0.5345, 1.4604, 0.0046,
    1.54575, 0.1192, 1.01925, 1.9395,
    0.11, 0.29605, 2.2698, 0.2315,
    2.9898, 0.51655, 0.6621
  ];
  var DESIRED_RETENTION = 0.90;
  var FACTOR = 19 / 81;
  var DECAY = -0.5;

  function nowMin() {
    return Math.floor(Date.now() / MINUTE_MS);
  }

  function todayStr(ts) {
    var d = ts ? new Date(ts) : new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function initDifficulty(rating) {
    return clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1, 1, 10);
  }

  function initStability(rating) {
    return Math.max(0.1, W[clamp(rating, 1, 4) - 1]);
  }

  function nextDifficulty(d, rating) {
    var nextD = d - W[6] * (rating - 3);
    // Mean reversion toward initial difficulty of Good (3)
    var d0 = initDifficulty(3);
    return clamp(W[7] * d0 + (1 - W[7]) * nextD, 1, 10);
  }

  function retrievability(elapsedDays, stability) {
    if (stability <= 0) return 0;
    return Math.pow(1 + FACTOR * (elapsedDays / stability), DECAY);
  }

  function nextIntervalDays(stability) {
    var ivl = (stability / FACTOR) * (Math.pow(DESIRED_RETENTION, 1 / DECAY) - 1);
    return Math.max(1, Math.min(3650, Math.round(ivl)));
  }

  function nextRecallStability(d, s, r, rating) {
    var hardPenalty = rating === 2 ? W[15] : 1;
    var easyBonus = rating === 4 ? W[16] : 1;
    var mult =
      Math.exp(W[8]) *
      (11 - d) *
      Math.pow(s, -W[9]) *
      (Math.exp((1 - r) * W[10]) - 1) *
      hardPenalty *
      easyBonus;
    return Math.max(0.1, s * (1 + mult));
  }

  function nextForgetStability(d, s, r) {
    return Math.max(
      0.1,
      W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14])
    );
  }

  /**
   * Schedule next FSRS card state for rating 1(Again), 2(Hard), 3(Good), 4(Easy).
   * Returns { card: [...], intervalMins: number, label: string }
   */
  function schedule(prevCard, rating, curMin) {
    var now = typeof curMin === 'number' ? curMin : nowMin();
    var c = prevCard ? prevCard.slice() : [0, 0, 5, now, 0, 0];
    var st = c[0] || 0;
    var s = c[1] || 0;
    var d = c[2] || 5;
    var due = c[3] || now;
    var reps = c[4] || 0;
    var lapses = c[5] || 0;

    var nextState = st;
    var nextS = s;
    var nextD = d;
    var ivlMins = 10;

    if (st === 0) {
      // New word
      nextD = initDifficulty(rating);
      nextS = initStability(rating);
      if (rating === 1) {
        nextState = 1;
        ivlMins = 5;
        lapses += 1;
      } else if (rating === 2) {
        nextState = 1;
        ivlMins = 12 * 60; // 12h
      } else if (rating === 3) {
        nextState = 2;
        ivlMins = Math.max(1, nextIntervalDays(nextS)) * DAY_MINS;
      } else {
        nextState = 2;
        ivlMins = Math.max(3, nextIntervalDays(nextS)) * DAY_MINS;
      }
      reps += 1;
    } else {
      // Learning / Review / Relearning
      var elapsedDays = Math.max(0.01, (now - (due - Math.max(1, s) * DAY_MINS)) / DAY_MINS);
      var r = retrievability(Math.max(0.01, elapsedDays), Math.max(0.1, s));
      nextD = nextDifficulty(d, rating);
      if (rating === 1) {
        nextState = 3;
        nextS = Math.min(s || 0.5, nextForgetStability(nextD, Math.max(0.2, s), r));
        ivlMins = 5;
        lapses += 1;
      } else {
        nextState = 2;
        nextS = nextRecallStability(nextD, Math.max(0.2, s), r, rating);
        var days = nextIntervalDays(nextS);
        if (rating === 2) days = Math.max(1, Math.round(days * 0.75));
        if (rating === 4) days = Math.max(days + 1, Math.round(days * 1.3));
        ivlMins = days * DAY_MINS;
      }
      reps += 1;
    }

    return {
      card: [nextState, round2(nextS), round2(nextD), now + ivlMins, reps, lapses],
      intervalMins: ivlMins,
      label: formatInterval(ivlMins)
    };
  }

  function formatInterval(mins) {
    if (mins < 60) return Math.max(1, Math.round(mins)) + 'm';
    if (mins < DAY_MINS) return Math.round(mins / 60) + 'h';
    var days = Math.round(mins / DAY_MINS);
    if (days < 30) return days + 'd';
    if (days < 365) return (days / 30).toFixed(1).replace(/\.0$/, '') + 'mo';
    return (days / 365).toFixed(1).replace(/\.0$/, '') + 'y';
  }

  function previewAll(prevCard) {
    var now = nowMin();
    return {
      1: schedule(prevCard, 1, now).label,
      2: schedule(prevCard, 2, now).label,
      3: schedule(prevCard, 3, now).label,
      4: schedule(prevCard, 4, now).label
    };
  }

  function isMastered(card) {
    return Boolean(card && card[0] === 2 && card[1] >= 4 && card[4] >= 2);
  }

  function isDue(card, curMin) {
    if (!card) return false;
    var now = typeof curMin === 'number' ? curMin : nowMin();
    return card[3] <= now;
  }

  var BAND_TIERS = [
    { min: 0, band: 'Band 5.5', zh: '破壳小烤鸭', en: 'Hatchling Duck', color: '#94a3b8' },
    { min: 30, band: 'Band 6.0', zh: '进阶烤鸭', en: 'Rising Duck', color: '#38bdf8' },
    { min: 120, band: 'Band 6.5', zh: '冲刺烤鸭', en: 'Sprint Duck', color: '#34d399' },
    { min: 350, band: 'Band 7.0', zh: '学术烤鸭', en: 'Academic Duck', color: '#a3e635' },
    { min: 800, band: 'Band 7.5', zh: '高分烤鸭', en: 'Honors Duck', color: '#f5c451' },
    { min: 1800, band: 'Band 8.0', zh: '屠鸭先锋', en: 'IELTS Ace', color: '#fb923c' },
    { min: 3500, band: 'Band 8.5', zh: '屠鸭大师', en: 'IELTS Master', color: '#f472b6' }
  ];

  function getBandTier(learnedCount) {
    var tier = BAND_TIERS[0];
    var next = BAND_TIERS[1] || null;
    for (var i = 0; i < BAND_TIERS.length; i++) {
      if (learnedCount >= BAND_TIERS[i].min) {
        tier = BAND_TIERS[i];
        next = BAND_TIERS[i + 1] || null;
      }
    }
    var progress = 1;
    if (next) {
      progress = clamp((learnedCount - tier.min) / Math.max(1, next.min - tier.min), 0, 1);
    }
    return { tier: tier, next: next, progress: progress };
  }

  function defaultState() {
    return {
      v: 1,
      goal: 20,
      deck: 'band7',        // band6 | band7 | band8 | paraphrase | all | custom
      order: 'random',      // random | alpha (default random across full deck)
      topic: -1,            // -1 = all topics, 0..18 = specific topic index
      mode: 'smart',        // smart | type | dictate | paraphrase | cloze
      accent: 'uk',         // uk | us
      theme: 'dark',        // dark | paper
      voice: true,
      sfx: true,
      ambient: 'off',       // off | rain | cafe
      cursorProp: false,    // off by default so cursor stays clean; user can toggle duck quill
      reminderMins: 0,      // 0 = off, 25 / 45 = cat bubble mini-quiz interval
      tickerSec: 8,         // auto-rotate seconds in ticker mode
      cards: {},            // wordLower -> [state, S, D, dueMin, reps, lapses]
      days: {},             // YYYY-MM-DD -> [doneCount, correctCount, wrongCount]
      customWords: [],      // user imported custom words: [w, posZh, exEn, syn]
      bestStreak: 0
    };
  }

  function calcStreakDays(daysMap) {
    var streak = 0;
    var d = new Date();
    // If today has progress count from today; otherwise allow streak continuing from yesterday
    var todayKey = todayStr(d.getTime());
    if (!daysMap[todayKey] || (daysMap[todayKey][0] || 0) <= 0) {
      d.setDate(d.getDate() - 1);
    }
    for (var i = 0; i < 365; i++) {
      var k = todayStr(d.getTime());
      var rec = daysMap[k];
      if (rec && (rec[0] || 0) > 0) {
        streak += 1;
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function pruneStateForQuota(state) {
    // Keep last 180 days of daily logs
    var keys = Object.keys(state.days || {}).sort();
    while (keys.length > 180) {
      delete state.days[keys.shift()];
    }
    // Cap custom words to 500 entries
    if (Array.isArray(state.customWords) && state.customWords.length > 500) {
      state.customWords = state.customWords.slice(0, 500);
    }
    return state;
  }

  /**
   * Pick adaptive exercise mode for a word under 'smart' FSRS mode.
   */
  function pickExerciseMode(settingMode, wordRec, card) {
    if (settingMode !== 'smart') {
      if (settingMode === 'paraphrase' && !wordRec[7]) return 'type';
      if (settingMode === 'cloze' && (!wordRec[4] || wordRec[4].toLowerCase().indexOf(wordRec[0].toLowerCase()) < 0)) {
        return 'type';
      }
      return settingMode;
    }
    var reps = card ? (card[4] || 0) : 0;
    var hasSyn = Boolean(wordRec[7]);
    var hasCloze = Boolean(wordRec[4] && wordRec[4].toLowerCase().indexOf(wordRec[0].toLowerCase()) >= 0);
    if (reps === 0) return 'type';
    if (reps === 1) return 'dictate';
    if (reps % 3 === 2 && hasSyn) return 'paraphrase';
    if (hasCloze && reps % 2 === 1) return 'cloze';
    return hasSyn ? 'paraphrase' : 'dictate';
  }

  window.IELTS_FSRS = {
    STORAGE_KEY: STORAGE_KEY,
    BAND_TIERS: BAND_TIERS,
    nowMin: nowMin,
    todayStr: todayStr,
    schedule: schedule,
    previewAll: previewAll,
    formatInterval: formatInterval,
    isMastered: isMastered,
    isDue: isDue,
    getBandTier: getBandTier,
    defaultState: defaultState,
    calcStreakDays: calcStreakDays,
    pruneStateForQuota: pruneStateForQuota,
    pickExerciseMode: pickExerciseMode
  };
})();
