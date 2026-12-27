/*!
 * 四猫飞车 · Cat Box GP — AAA Procedural Motorsport WebAudio Engine
 * KuroCat Official Skill (KCS-CAT-BOX-GP) · MIT License
 *
 * Pure UMD WebAudio synthesizer (`window.CatBoxGpAudio` + CommonJS).
 * Zero external network calls, zero browser storage, zero audio files needed.
 *
 * Subsystems:
 *  1. Master DynamicsCompressor bus + shimmer echo send + micro-ducking
 *  2. Multi-harmonic Boxer/Turbo engine loop with simulated 6-speed gearbox,
 *     turbocharger spool whine, and boost jet afterburner bed
 *  3. Authentic dual-resonant high-Q rubber tire drift squeal with chatter LFO
 *     and grounded asphalt scrub across Drift Tiers 1 -> 2 -> 3
 *  4. Explosive multi-layer one-shot arcade & item SFX (25+ cues)
 *  5. Map-adaptive 64-step QQ Speed / Initial-D Eurobeat / Autumn / China BGM
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CatBoxGpAudio = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var EPS = 0.0001;
  var BGM_BASE_VOL = 0.16;

  var ctx = null;
  var enabled = true;
  var bgmEnabled = true;

  // Master graph nodes
  var masterGain = null;
  var compressor = null;
  var engineBus = null;
  var sfxBus = null;
  var bgmBus = null;
  var bgmDuckGain = null;
  var shimmerIn = null;

  // Reusable stereo noise, physical rubber screech & turbulent jet-afterburner buffers
  var whiteNoiseBuf = null;
  var pinkNoiseBuf = null;
  var rubberScreechBuf = null;
  var jetRoarBuf = null;
  // N2O is now 100% procedural (QQ-reference-matched rising air whistle); no embedded sample
  var N2O_CC0_MP3_B64 = '';
  var n2oSampleBuf = null;
  var n2oSampleDecoding = false;
  var activeN2oVoices = [];
  var warmDriveCurve = null;
  var crunchDriveCurve = null;

  // Continuous engine, turbo, afterburner & drift nodes
  var contReady = false;
  var engOsc1 = null;
  var engOsc2 = null;
  var engSubOsc = null;
  var engHarmOsc = null;
  var engHarmGain = null;
  var engFilter = null;
  var engGain = null;

  var turboOsc = null;
  var turboOsc2 = null;
  var turboFilter = null;
  var turboGain = null;

  var jetSrc = null;
  var jetAirSrc = null;
  var jetSubLp = null;
  var jetCoreBp = null;
  var jetAirHp = null;
  var jetSubGain = null;
  var jetCoreGain = null;
  var jetAirGain = null;
  var jetMasterGain = null;

  var driftSrc = null;
  var driftScrubSrc = null;
  var driftSparkSrc = null;
  var driftBp1 = null;
  var driftBp2 = null;
  var driftScrubBp = null;
  var driftSparkBp = null;
  var driftCh1Gain = null;
  var driftCh2Gain = null;
  var driftScrubGain = null;
  var driftSparkGain = null;
  var driftLfo = null;
  var driftLfoDepth1 = null;
  var driftLfoDepth2 = null;
  var driftMasterGain = null;

  // Gearbox, drift transition & boost transition state
  var currentGear = 1;
  var lastShiftTime = -10;
  var lastScrapeTime = -10;
  var lastActive = false;
  var prevDriftActive = false;
  var prevDriftTier = 0;
  var driftStartTime = 0;
  var prevBoostKind = 'none';
  var lastDriftEntrySfxTime = -10;
  var lastTierChimeTime = -10;
  var lastSpoolDownTime = -10;

  // BGM sequencer state
  var bgmAccum = 0;
  var bgmStep = 0;
  var bgmActivePrev = false;
  var bgmThemePrev = '';

  // ------------------------------------------------------------------ Helpers

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function midiToHz(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function safeFreq(f) {
    if (!isFinite(f)) return 440;
    return clamp(f, 24, 18500);
  }

  function makeDriveCurve(drive) {
    var n = 1024;
    var curve = new Float32Array(n);
    var norm = Math.tanh(drive);
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  function createNoiseBuffers(a) {
    var sr = a.sampleRate || 44100;

    // 2.0s seamless STEREO white noise (decorrelated L/R for wide arcade soundstage!)
    var wLen = Math.floor(sr * 2.0);
    whiteNoiseBuf = a.createBuffer(2, wLen, sr);
    for (var wc = 0; wc < 2; wc++) {
      var wCh = whiteNoiseBuf.getChannelData(wc);
      for (var i = 0; i < wLen; i++) {
        wCh[i] = Math.random() * 2 - 1;
      }
    }

    // 2.5s seamless STEREO Paul Kellet pink noise with equal-power loop crossfade
    var pLen = Math.floor(sr * 2.5);
    var fade = Math.min(2048, Math.floor(pLen * 0.04));
    pinkNoiseBuf = a.createBuffer(2, pLen, sr);
    for (var pc = 0; pc < 2; pc++) {
      var raw = new Float32Array(pLen + fade);
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      var peak = 0.001;
      for (var j = 0; j < raw.length; j++) {
        var w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        var val = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
        raw[j] = val;
        var av = Math.abs(val);
        if (av > peak) peak = av;
      }
      var pCh = pinkNoiseBuf.getChannelData(pc);
      var scale = 0.86 / peak;
      // Clean 1-pole DC blocker (~55 Hz highpass) so short pink-noise bursts NEVER produce speaker "dong" thumps!
      var pHpIn = 0, pHpOut = 0;
      var pHpR = 0.992;
      for (var k = 0; k < pLen; k++) {
        var s = raw[k];
        if (k < fade) {
          var t = k / fade;
          s = raw[k] * t + raw[pLen + k] * (1 - t);
        }
        var sc = s * scale;
        pHpOut = sc - pHpIn + pHpR * pHpOut;
        pHpIn = sc;
        pCh[k] = clamp(pHpOut, -0.95, 0.95);
      }
    }

    // 2.6s STEREO QQ-Speed Matched Pure Glassy Rubber Tire Skid Buffer (v6)
    // Pure high-Q resonant filtered noise formants (1015 Hz + 1215 Hz + 2240 Hz + 3480 Hz)
    // + ultra-subtle silk-smooth 14% carcass vibrato (NO buzzy large-FM sidebands!)
    // Matches real QQ Speed drift: Cent 1380-1520 Hz, 350-1.6k ~66%, >1.6k ~24%, <350 <9%!
    var rLen = Math.floor(sr * 2.6);
    var rFade = Math.min(2400, Math.floor(rLen * 0.045));
    rubberScreechBuf = a.createBuffer(2, rLen, sr);
    var twoPi = Math.PI * 2;
    for (var rc = 0; rc < 2; rc++) {
      var rRaw = new Float32Array(rLen + rFade);
      var ph1 = rc * 1.41;
      var ph2 = rc * 2.93;
      var ph3 = rc * 0.77;
      var driftMod = 0.0;
      var breath = 0.0;

      // 4 cascaded 2-pole singing rubber resonators driven by decorrelated stereo white noise
      // Resonator 1: Primary iconic QQ Speed tire squeal peak (~1212 Hz, glassy Q ~18)
      var b1y1 = 0.0, b1y2 = 0.0;
      var b1w = twoPi * (rc === 0 ? 1206 : 1222) / sr;
      var b1r = 0.980;
      var b1a1 = -2.0 * b1r * Math.cos(b1w);
      var b1a2 = b1r * b1r;
      var b1g = (1.0 - b1r) * 3.1;

      // Resonator 2: Secondary twin rubber mode (~1015 Hz, Q ~15)
      var b2y1 = 0.0, b2y2 = 0.0;
      var b2w = twoPi * (rc === 0 ? 1010 : 1024) / sr;
      var b2r = 0.974;
      var b2a1 = -2.0 * b2r * Math.cos(b2w);
      var b2a2 = b2r * b2r;
      var b2g = (1.0 - b2r) * 2.6;

      // Resonator 3: Glassy HiMid tire overtone (~2240 Hz, Q ~11 — gives QQ Speed's sleek 22-26% >1.6k!)
      var b3y1 = 0.0, b3y2 = 0.0;
      var b3w = twoPi * (rc === 0 ? 2210 : 2285) / sr;
      var b3r = 0.958;
      var b3a1 = -2.0 * b3r * Math.cos(b3w);
      var b3a2 = b3r * b3r;
      var b3g = (1.0 - b3r) * 2.9;

      // Resonator 4: Crisp airy rubber-asphalt scrub sheen (~3520 Hz, Q ~7 — 4.5% Presence!)
      var b4y1 = 0.0, b4y2 = 0.0;
      var b4w = twoPi * (rc === 0 ? 3440 : 3610) / sr;
      var b4r = 0.920;
      var b4a1 = -2.0 * b4r * Math.cos(b4w);
      var b4a2 = b4r * b4r;
      var b4g = (1.0 - b4r) * 2.2;

      var rPeak = 0.001;
      var chSpread = rc === 0 ? 1.0 : 1.006;
      for (var n = 0; n < rRaw.length; n++) {
        var wn1 = Math.random() * 2 - 1;
        var wn2 = Math.random() * 2 - 1;
        // Very slow organic asphalt texture modulation (NO harsh buzz!)
        driftMod = driftMod * 0.9965 + wn1 * 0.0035;
        breath = breath * 0.9985 + wn2 * 0.015;
        breath = clamp(breath, -1, 1);

        var o1 = b1g * wn1 - b1a1 * b1y1 - b1a2 * b1y2; b1y2 = b1y1; b1y1 = o1;
        var o2 = b2g * wn2 - b2a1 * b2y1 - b2a2 * b2y2; b2y2 = b2y1; b2y1 = o2;
        var o3 = b3g * wn1 - b3a1 * b3y1 - b3a2 * b3y2; b3y2 = b3y1; b3y1 = o3;
        var o4 = b4g * wn2 - b4a1 * b4y1 - b4a2 * b4y2; b4y2 = b4y1; b4y1 = o4;

        // Subtle silky singing-tire shimmer (ONLY ±16 Hz micro-drift -> zero chainsaw buzz!)
        var f1 = (1016 + driftMod * 36 + breath * 10) * chSpread;
        var f2 = (1214 - driftMod * 42 + breath * 12) * (2.005 - chSpread);
        var f3 = (2428 + driftMod * 55 - breath * 16) * chSpread;
        ph1 = (ph1 + twoPi * f1 / sr) % twoPi;
        ph2 = (ph2 + twoPi * f2 / sr) % twoPi;
        ph3 = (ph3 + twoPi * f3 / sr) % twoPi;

        var silkTone = Math.sin(ph1) * 0.30 + Math.sin(ph2) * 0.48 + Math.sin(ph3) * 0.22;
        var breathEnv = 0.84 + 0.16 * breath;
        // 86% organic resonant rubber noise + 14% glassy harmonic shimmer
        var sample = Math.tanh(((o1 * 0.60 + o2 * 0.36 + o3 * 0.56 + o4 * 0.28) * 0.86 + silkTone * 0.14) * breathEnv * 1.12);
        rRaw[n] = sample;
        var ar = Math.abs(sample);
        if (ar > rPeak) rPeak = ar;
      }
      var rCh = rubberScreechBuf.getChannelData(rc);
      var rScale = 0.90 / rPeak;
      for (var m = 0; m < rLen; m++) {
        var rv = rRaw[m];
        if (m < rFade) {
          var rt = m / rFade;
          rv = rRaw[m] * rt + rRaw[rLen + m] * (1 - rt);
        }
        rCh[m] = clamp(rv * rScale, -0.95, 0.95);
      }
    }

    // 2.8s STEREO Deep Muscular Rocket-Afterburner Combustion Roar Buffer (v11)
    // Pure original procedural multi-chamber turbulent jet-flame synthesis:
    // - 3 decorrelated stereo RBJ combustion resonators (~86 Hz thunder, ~138 Hz chest roar, ~340 Hz open flame body)
    // - Organic slow turbulent afterburner swell + gentle combustion flutter (ZERO static hiss, ZERO crackle!)
    // - Gentle ~38 Hz 1-pole DC blocker (hpR = 0.9945) preserves full 45-120 Hz rocket thunder without DC pop!
    var jLen = Math.floor(sr * 2.8);
    var jFade = Math.min(2600, Math.floor(jLen * 0.045));
    jetRoarBuf = a.createBuffer(2, jLen, sr);
    function makeBpCoeffs(f0, qVal) {
      var w0 = twoPi * f0 / sr;
      var alpha = Math.sin(w0) / (2 * qVal);
      var a0 = 1 + alpha;
      return {
        b0: alpha / a0,
        b2: -alpha / a0,
        a1: (-2 * Math.cos(w0)) / a0,
        a2: (1 - alpha) / a0,
      };
    }
    for (var jc = 0; jc < 2; jc++) {
      var jRaw = new Float32Array(jLen + jFade);
      // Decorrelated L/R twin-nozzle combustion chamber resonators
      var c1 = makeBpCoeffs(jc === 0 ? 84 : 90, 1.25);   // Deep 55-125 Hz rocket-afterburner thunder
      var c2 = makeBpCoeffs(jc === 0 ? 134 : 144, 1.35); // Muscular 100-215 Hz primary chest flame roar
      var c3 = makeBpCoeffs(jc === 0 ? 330 : 365, 0.85); // Warm open 240-620 Hz pressurized nozzle body
      var c1x1 = 0, c1x2 = 0, c1y1 = 0, c1y2 = 0;
      var c2x1 = 0, c2x2 = 0, c2y1 = 0, c2y2 = 0;
      var c3x1 = 0, c3x2 = 0, c3y1 = 0, c3y2 = 0;

      // Low-pass smoothed turbulent gas pressure + combustion flutter
      var swellSlow = 0, swellFast = 0, brown = 0, warmLp = 0;
      var hpIn1 = 0, hpOut1 = 0;
      var hpR = 0.9945; // Gentle ~38 Hz 1-pole DC blocker -> keeps rich 45-110 Hz rocket thunder!
      var jPeak = 0.001;
      for (var ji = 0; ji < jRaw.length; ji++) {
        var jw1 = Math.random() * 2 - 1;
        var jw2 = Math.random() * 2 - 1;
        var jw3 = Math.random() * 2 - 1;

        // 3 independent RBJ 2-pole combustion bands driven by decorrelated noise
        var o1 = c1.b0 * jw1 + c1.b2 * c1x2 - c1.a1 * c1y1 - c1.a2 * c1y2;
        c1x2 = c1x1; c1x1 = jw1; c1y2 = c1y1; c1y1 = o1;

        var o2 = c2.b0 * jw2 + c2.b2 * c2x2 - c2.a1 * c2y1 - c2.a2 * c2y2;
        c2x2 = c2x1; c2x1 = jw2; c2y2 = c2y1; c2y1 = o2;

        var o3 = c3.b0 * jw3 + c3.b2 * c3x2 - c3.a1 * c3y1 - c3.a2 * c3y2;
        c3x2 = c3x1; c3x1 = jw3; c3y2 = c3y1; c3y1 = o3;

        // Smooth warm brown turbulent air mass (~60-220 Hz)
        brown = clamp(brown * 0.985 + jw1 * 0.088, -1.5, 1.5);

        // Organic combustion throbbing (slow ~4 Hz flame-chamber pressure roll + ~24 Hz subtle roar flutter)
        swellSlow = swellSlow * 0.99935 + jw3 * 0.00065;
        swellFast = swellFast * 0.9962 + jw2 * 0.0038;
        var throb = (0.80 + 0.30 * Math.tanh(swellSlow * 36.0)) * (0.93 + 0.11 * Math.tanh(swellFast * 18.0));

        // Combine chambers: deep 55-120 Hz thunder + massive 100-220 Hz flame roar + open 240-620 Hz nozzle body
        var rawJet = (o1 * 1.95 + o2 * 2.55 + o3 * 1.28 + brown * 0.30) * throb;

        // Velvet lowpass (~1500 Hz) inside buffer -> open-air flame warmth, strictly zero harsh >3k static
        warmLp = warmLp * 0.81 + rawJet * 0.19;
        // Soft analog flame saturation + ~38 Hz DC blocker
        var satJet = Math.tanh(warmLp * 2.05);
        hpOut1 = satJet - hpIn1 + hpR * hpOut1;
        hpIn1 = satJet;

        jRaw[ji] = hpOut1;
        var aj = Math.abs(hpOut1);
        if (aj > jPeak) jPeak = aj;
      }
      var jCh = jetRoarBuf.getChannelData(jc);
      var jScale = 0.90 / jPeak;
      for (var jk = 0; jk < jLen; jk++) {
        var jv = jRaw[jk];
        if (jk < jFade) {
          var jt = jk / jFade;
          jv = jRaw[jk] * jt + jRaw[jLen + jk] * (1 - jt);
        }
        jCh[jk] = clamp(jv * jScale, -0.95, 0.95);
      }
    }
  }

  function decodeEmbeddedN2oSample(a) {
    if (!a || n2oSampleBuf || n2oSampleDecoding || !N2O_CC0_MP3_B64) return;
    n2oSampleDecoding = true;
    try {
      var binStr = atob(N2O_CC0_MP3_B64);
      var bytes = new Uint8Array(binStr.length);
      for (var i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      var p = a.decodeAudioData(
        bytes.buffer,
        function (decoded) {
          if (decoded) n2oSampleBuf = decoded;
          n2oSampleDecoding = false;
        },
        function () {
          n2oSampleDecoding = false;
        }
      );
      if (p && typeof p.then === 'function') {
        p.then(
          function (decoded) {
            if (decoded) n2oSampleBuf = decoded;
            n2oSampleDecoding = false;
          },
          function () {
            n2oSampleDecoding = false;
          }
        );
      }
    } catch (e) {
      n2oSampleDecoding = false;
    }
  }

  function fadeOutN2oSamples(a, fadeSec) {
    if (!a || !activeN2oVoices.length) return;
    var now = a.currentTime;
    var fd = fadeSec || 0.16;
    for (var i = 0; i < activeN2oVoices.length; i++) {
      var v = activeN2oVoices[i];
      try {
        v.g.gain.cancelScheduledValues(now);
        v.g.gain.setTargetAtTime(EPS, now, fd * 0.35);
        v.src.stop(now + fd + 0.05);
      } catch (e) {}
    }
    activeN2oVoices = [];
  }

  function playN2oSampleVoice(a, delay, rate, vol, maxDur) {
    if (!a || !n2oSampleBuf || !sfxBus) return false;
    var t0 = a.currentTime + (delay || 0);
    var srcNode = a.createBufferSource();
    srcNode.buffer = n2oSampleBuf;
    srcNode.playbackRate.setValueAtTime(rate || 1.0, t0);
    var g = a.createGain();
    var targetVol = Math.max(EPS, vol || 0.88);
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(targetVol, t0 + 0.008);
    var playDur = maxDur || (n2oSampleBuf.duration / (rate || 1.0));
    if (playDur > 0.25) {
      g.gain.setValueAtTime(targetVol, t0 + playDur - 0.18);
      g.gain.exponentialRampToValueAtTime(EPS, t0 + playDur);
    }
    srcNode.connect(g);
    g.connect(sfxBus);
    srcNode.start(t0, 0, playDur + 0.04);
    var entry = { src: srcNode, g: g };
    activeN2oVoices.push(entry);
    srcNode.onended = function () {
      var idx = activeN2oVoices.indexOf(entry);
      if (idx >= 0) activeN2oVoices.splice(idx, 1);
    };
    return true;
  }

  function initGraph(a) {
    if (masterGain) return;
    warmDriveCurve = makeDriveCurve(1.85);
    crunchDriveCurve = makeDriveCurve(3.4);
    createNoiseBuffers(a);
    decodeEmbeddedN2oSample(a);

    compressor = a.createDynamicsCompressor();
    compressor.threshold.value = -8.5;
    compressor.knee.value = 14;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    var outTrim = a.createGain();
    outTrim.gain.value = 0.86;

    masterGain = a.createGain();
    masterGain.gain.value = enabled ? 1.0 : EPS;

    engineBus = a.createGain();
    engineBus.gain.value = 0.92;

    sfxBus = a.createGain();
    sfxBus.gain.value = 1.0;

    bgmDuckGain = a.createGain();
    bgmDuckGain.gain.value = 1.0;

    bgmBus = a.createGain();
    bgmBus.gain.value = bgmEnabled ? BGM_BASE_VOL : EPS;

    // Lightweight crystalline shimmer delay send for bells / CWW / shields / win
    shimmerIn = a.createGain();
    shimmerIn.gain.value = 0.28;
    var shimHp = a.createBiquadFilter();
    shimHp.type = 'highpass';
    shimHp.frequency.value = 720;
    var shimDelay = a.createDelay(0.4);
    shimDelay.delayTime.value = 0.105;
    var shimLp = a.createBiquadFilter();
    shimLp.type = 'lowpass';
    shimLp.frequency.value = 4200;
    var shimFb = a.createGain();
    shimFb.gain.value = 0.24;

    shimmerIn.connect(shimHp);
    shimHp.connect(shimDelay);
    shimDelay.connect(shimLp);
    shimLp.connect(shimFb);
    shimFb.connect(shimDelay);
    shimLp.connect(sfxBus);

    engineBus.connect(masterGain);
    sfxBus.connect(masterGain);
    bgmBus.connect(bgmDuckGain);
    bgmDuckGain.connect(masterGain);

    // Global 28 Hz DC-blocker: removes true DC/infrasonics while letting deep 45-100 Hz rocket-afterburner thunder shine!
    // (mini/double use >=260 Hz bandpass-only layers so they remain 100% free of any <120 Hz "dong" thump!)
    var masterHp = a.createBiquadFilter();
    masterHp.type = 'highpass';
    masterHp.frequency.value = 28;
    masterHp.Q.value = 0.707;

    masterGain.connect(masterHp);
    masterHp.connect(compressor);
    compressor.connect(outTrim);
    outTrim.connect(a.destination);
  }

  function ensure() {
    if (!enabled) return null;
    if (!ctx) {
      var Ctor = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
                 (typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext));
      if (!Ctor) return null;
      try {
        ctx = new Ctor();
      } catch (e) {
        return null;
      }
    }
    if (!masterGain && ctx) {
      try {
        initGraph(ctx);
      } catch (e) {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      try {
        ctx.resume();
      } catch (e) {}
    }
    return ctx;
  }

  function unlock() {
    var a = ensure();
    if (a) {
      try {
        if (a.state === 'suspended') {
          var rp = a.resume();
          if (rp && typeof rp.then === 'function') {
            rp.then(function () {
              if (isRadioSynthPreview()) emitRadioState('play');
            }, function () {});
          }
        } else if (isRadioSynthPreview()) {
          emitRadioState('play');
        }
        // 1-sample silent trigger for strict WebKit/iOS unlock
        var b = a.createBuffer(1, 1, a.sampleRate || 44100);
        var s = a.createBufferSource();
        s.buffer = b;
        s.connect(a.destination);
        s.start(0);
      } catch (e) {}
    }
    return Boolean(a);
  }

  function resumePendingRadio() {
    if (!enabled || !bgmEnabled) {
      radioPendingAutoResume = false;
      return false;
    }
    if (radioPendingAutoResume && radioEl && radioEl.src && radioEl.paused && !radioLoading) {
      radioPendingAutoResume = false;
      applyRadioVolume();
      var pp = radioEl.play();
      if (pp && typeof pp.then === 'function') {
        pp.then(function () {
          emitRadioState('track');
        }, function () {
          radioPendingAutoResume = true;
        });
      }
      return true;
    }
    if (radioSynthPreview && !radioPlaying) {
      unlock();
      return true;
    }
    return false;
  }

  function duckBgm(depth, holdSec) {
    var d = clamp(depth || 0.72, 0.35, 1.0);
    var hold = holdSec || 0.32;
    if (radioEl && radioPlaying) {
      radioDuckTarget = Math.min(radioDuckTarget, d);
      radioDuckHoldUntil = performance.now() + hold * 1000;
      applyRadioVolume();
    }
    if (!ctx || !bgmDuckGain || !bgmEnabled) return;
    var now = ctx.currentTime;
    bgmDuckGain.gain.cancelScheduledValues(now);
    bgmDuckGain.gain.setTargetAtTime(d, now, 0.015);
    bgmDuckGain.gain.setTargetAtTime(1.0, now + hold, 0.14);
  }

  // ------------------------------------------------- Continuous Loops Setup

  function ensureContinuousNodes(a) {
    if (contReady || !a || !engineBus || !pinkNoiseBuf) return;
    contReady = true;

    // ---- Layer A: Warm Compact QQ-Speed Kart Motor (anchored 105-190 Hz + 280-320 Hz canister purr, ZERO kazoo!) ----
    engOsc1 = a.createOscillator();
    engOsc1.type = 'sawtooth';
    engOsc1.frequency.value = 96;

    engOsc2 = a.createOscillator();
    engOsc2.type = 'triangle';
    engOsc2.frequency.value = 192;

    engSubOsc = a.createOscillator();
    engSubOsc.type = 'sine';
    engSubOsc.frequency.value = 96;

    engHarmOsc = a.createOscillator();
    engHarmOsc.type = 'sine';
    engHarmOsc.frequency.value = 288;

    var osc1Mix = a.createGain();
    osc1Mix.gain.value = 0.30;
    var osc2Mix = a.createGain();
    osc2Mix.gain.value = 0.42;
    var subMix = a.createGain();
    subMix.gain.value = 0.24;
    engHarmGain = a.createGain();
    engHarmGain.gain.value = 0.22;

    var engShaper = a.createWaveShaper();
    engShaper.curve = warmDriveCurve;
    engShaper.oversample = '2x';

    engFilter = a.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 540;
    engFilter.Q.value = 1.1;

    engGain = a.createGain();
    engGain.gain.value = EPS;

    engOsc1.connect(osc1Mix);
    engOsc2.connect(osc2Mix);
    engSubOsc.connect(subMix);
    engHarmOsc.connect(engHarmGain);

    osc1Mix.connect(engShaper);
    osc2Mix.connect(engShaper);
    subMix.connect(engShaper);
    engHarmGain.connect(engShaper);

    engShaper.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(engineBus);

    engOsc1.start();
    engOsc2.start();
    engSubOsc.start();
    engHarmOsc.start();

    // ---- Layer B: Dual-Harmonic Silky Jet Turbine Spool Whine ----
    turboOsc = a.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 820;

    turboOsc2 = a.createOscillator();
    turboOsc2.type = 'triangle';
    turboOsc2.frequency.value = 1230;

    var turbo2Mix = a.createGain();
    turbo2Mix.gain.value = 0.26;

    turboFilter = a.createBiquadFilter();
    turboFilter.type = 'bandpass';
    turboFilter.frequency.value = 1100;
    turboFilter.Q.value = 1.9;

    turboGain = a.createGain();
    turboGain.gain.value = EPS;

    turboOsc.connect(turboFilter);
    turboOsc2.connect(turbo2Mix);
    turbo2Mix.connect(turboFilter);
    turboFilter.connect(turboGain);
    turboGain.connect(engineBus);
    turboOsc.start();
    turboOsc2.start();

    // ---- Layer C: Deep Muscular QQ-Speed Rocket-Afterburner Sustain Bed (v11) ----
    jetSrc = a.createBufferSource();
    jetSrc.buffer = jetRoarBuf || pinkNoiseBuf;
    jetSrc.loop = true;

    // Band 3: Silky sculpted aerodynamic wind rush (white noise -> warm bandpass 1250-1650 Hz -> 3400 Hz velvet lowpass!)
    // Gives open-air speed rush (4-6% >2k) with ZERO harsh >4.5 kHz shower/radio static!
    jetAirSrc = a.createBufferSource();
    jetAirSrc.buffer = whiteNoiseBuf;
    jetAirSrc.loop = true;

    // Band 1: Deep muscular rocket-afterburner rumble (45-210 Hz primary body!)
    jetSubLp = a.createBiquadFilter();
    jetSubLp.type = 'lowpass';
    jetSubLp.frequency.value = 195;
    jetSubLp.Q.value = 0.85;

    // Band 2: Warm pressurized open flame nozzle core (280-680 Hz)
    jetCoreBp = a.createBiquadFilter();
    jetCoreBp.type = 'bandpass';
    jetCoreBp.frequency.value = 410;
    jetCoreBp.Q.value = 0.78;

    // Band 3: Tamed silky aerodynamic slipstream shimmer (1750-2150 Hz BP + 4500 Hz velvet LP -> 4-6% >2k, ZERO >6k static!)
    jetAirHp = a.createBiquadFilter();
    jetAirHp.type = 'bandpass';
    jetAirHp.frequency.value = 1850;
    jetAirHp.Q.value = 0.85;

    var jetAirLp = a.createBiquadFilter();
    jetAirLp.type = 'lowpass';
    jetAirLp.frequency.value = 4500;
    jetAirLp.Q.value = 0.707;

    jetSubGain = a.createGain();
    jetSubGain.gain.value = 1.18;
    jetCoreGain = a.createGain();
    jetCoreGain.gain.value = 0.96;
    jetAirGain = a.createGain();
    jetAirGain.gain.value = 0.20;

    jetMasterGain = a.createGain();
    jetMasterGain.gain.value = EPS;

    jetSrc.connect(jetSubLp);
    jetSrc.connect(jetCoreBp);
    jetAirSrc.connect(jetAirHp);
    jetAirHp.connect(jetAirLp);

    jetSubLp.connect(jetSubGain);
    jetCoreBp.connect(jetCoreGain);
    jetAirLp.connect(jetAirGain);

    jetSubGain.connect(jetMasterGain);
    jetCoreGain.connect(jetMasterGain);
    jetAirGain.connect(jetMasterGain);
    jetMasterGain.connect(engineBus);

    jetSrc.start();
    jetAirSrc.start();

    // ---- QQ-Speed Matched Clean Breathy-Screeching Rubber Tire Drift Loop ----
    driftSrc = a.createBufferSource();
    driftSrc.buffer = rubberScreechBuf || pinkNoiseBuf;
    driftSrc.loop = true;

    driftScrubSrc = a.createBufferSource();
    driftScrubSrc.buffer = pinkNoiseBuf;
    driftScrubSrc.loop = true;

    driftSparkSrc = a.createBufferSource();
    driftSparkSrc.buffer = whiteNoiseBuf;
    driftSparkSrc.loop = true;

    // Channel 1: Iconic QQ Speed primary tire squeal peak (1080-1280 Hz, clean musical Q 4.5-6.0)
    driftBp1 = a.createBiquadFilter();
    driftBp1.type = 'bandpass';
    driftBp1.frequency.value = 1206;
    driftBp1.Q.value = 5.0;

    // Channel 2: Secondary hollow rubber overtone (1950-2450 Hz, smooth Q 4.2-5.4)
    driftBp2 = a.createBiquadFilter();
    driftBp2.type = 'bandpass';
    driftBp2.frequency.value = 2240;
    driftBp2.Q.value = 4.6;

    // Channel 3: Minimal clean road contact (<8% low-end, zero muddy rumble!)
    driftScrubBp = a.createBiquadFilter();
    driftScrubBp.type = 'bandpass';
    driftScrubBp.frequency.value = 780;
    driftScrubBp.Q.value = 1.8;

    // Channel 4: Ultra-refined Tier 2/3 subtle asphalt spark shimmer (3200-4400 Hz)
    driftSparkBp = a.createBiquadFilter();
    driftSparkBp.type = 'bandpass';
    driftSparkBp.frequency.value = 3600;
    driftSparkBp.Q.value = 2.0;

    driftLfo = a.createOscillator();
    driftLfo.type = 'sine';
    driftLfo.frequency.value = 2.6;

    driftLfoDepth1 = a.createGain();
    driftLfoDepth1.gain.value = 9;
    driftLfoDepth2 = a.createGain();
    driftLfoDepth2.gain.value = 15;

    driftLfo.connect(driftLfoDepth1);
    driftLfo.connect(driftLfoDepth2);
    driftLfoDepth1.connect(driftBp1.frequency);
    driftLfoDepth2.connect(driftBp2.frequency);

    driftCh1Gain = a.createGain();
    driftCh1Gain.gain.value = 1.15;
    driftCh2Gain = a.createGain();
    driftCh2Gain.gain.value = 0.42;
    driftScrubGain = a.createGain();
    driftScrubGain.gain.value = 0.22;
    driftSparkGain = a.createGain();
    driftSparkGain.gain.value = EPS;

    // Clean high-cut above 5.2 kHz matching real QQ Speed (22-26% >1.6k + 4.5% Pres + <0.3% Air!)
    var driftTame = a.createBiquadFilter();
    driftTame.type = 'lowpass';
    driftTame.frequency.value = 5200;
    driftTame.Q.value = 0.7;

    driftMasterGain = a.createGain();
    driftMasterGain.gain.value = EPS;

    driftSrc.connect(driftBp1);
    driftSrc.connect(driftBp2);
    driftScrubSrc.connect(driftScrubBp);
    driftSparkSrc.connect(driftSparkBp);

    driftBp1.connect(driftCh1Gain);
    driftBp2.connect(driftCh2Gain);
    driftScrubBp.connect(driftScrubGain);

    driftCh1Gain.connect(driftTame);
    driftCh2Gain.connect(driftTame);
    driftScrubGain.connect(driftTame);
    driftTame.connect(driftMasterGain);

    driftSparkBp.connect(driftSparkGain);
    driftSparkGain.connect(driftMasterGain);

    driftMasterGain.connect(engineBus);

    driftSrc.start();
    driftScrubSrc.start();
    driftSparkSrc.start();
    driftLfo.start();
  }

  // ------------------------------------------------- 6-Speed Gearbox Engine

  var GEAR_UP = [0, 68, 122, 176, 228, 315, 9999];
  var GEAR_LOW = [0, 0, 58, 110, 162, 214, 298];

  function playShiftPop(a) {
    // No low-frequency thump ("咚") on upshifts after drift — keep shifts silky & silent!
    if (!a) return;
  }

  function computeGearAndRpm(kmh, boostKind, airborne, now, a) {
    var v = clamp(Number(kmh) || 0, 0, 520);
    var g = currentGear;

    // Shift up / down with hysteresis
    while (g < 6 && v >= GEAR_UP[g]) g++;
    while (g > 1 && v < GEAR_LOW[g]) g--;

    var justUpshifted = false;
    if (g > currentGear && !airborne && now - lastShiftTime > 0.24) {
      justUpshifted = true;
      lastShiftTime = now;
      playShiftPop(a);
    }
    currentGear = g;

    var rpmNorm;
    if (g === 1) {
      rpmNorm = 0.14 + clamp(v / 68, 0, 1) * 0.78;
    } else if (g < 6) {
      var lo = GEAR_UP[g - 1] - 4;
      var hi = GEAR_UP[g];
      var frac = clamp((v - lo) / Math.max(1, hi - lo), 0, 1);
      // Realistic subtle RPM pitch dip on upshift (0.44 -> 0.94 across each gear)
      rpmNorm = 0.44 + frac * 0.50;
    } else {
      // Gear 6: climbs cleanly to 1.0 at 360 km/h, then thrilling high-RPM scream above 360 km/h!
      if (v <= 360) {
        rpmNorm = 0.56 + clamp((v - 310) / 50, 0, 1) * 0.44;
      } else {
        rpmNorm = 1.0 + clamp((v - 360) / 115, 0, 1.15) * 0.36;
      }
    }

    // Slight gear progress offset so higher gears still convey rising speed energy
    var gearLift = (g - 1) * 0.065;
    var boostLift =
      boostKind === 'cww' || boostKind === 'wcw' ? 0.14 :
      boostKind === 'n2o' || boostKind === 'pad' ? 0.08 :
      boostKind === 'double' ? 0.05 :
      boostKind === 'mini' ? 0.03 : 0;
    var airLift = airborne ? 0.07 : 0;

    return {
      gear: g,
      rpm: clamp(rpmNorm + gearLift + boostLift + airLift, 0.12, 1.72),
      upshifted: justUpshifted,
    };
  }

  function normalizeBoostKind(val) {
    if (!val || val === 'none' || val === false) return 'none';
    if (val === true) return 'n2o';
    var s = String(val).toLowerCase();
    if (s === 'cww' || s === 'wcw') return s;
    if (s === 'n2o' || s === 'nitro') return 'n2o';
    if (s === 'pad' || s === 'boost_pad') return 'pad';
    if (s === 'double') return 'double';
    if (s === 'mini' || s === 'land_boost') return 'mini';
    return 'none';
  }

  function playDriftEntryBite(a, spFactor) {
    if (!a || !sfxBus || !rubberScreechBuf) return;
    // Crisp bright QQ Speed tire-skid entry bite (33.95s: Cent 1718 Hz -> settles cleanly into 1220 Hz!)
    var t0 = a.currentTime;
    var src = a.createBufferSource();
    src.buffer = rubberScreechBuf;
    var flt = a.createBiquadFilter();
    flt.type = 'bandpass';
    flt.Q.value = 3.2;
    flt.frequency.setValueAtTime(1750, t0);
    flt.frequency.exponentialRampToValueAtTime(1260, t0 + 0.14);
    var g = a.createGain();
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(0.24 * (0.76 + spFactor * 0.24), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + 0.16);
    src.connect(flt);
    flt.connect(g);
    g.connect(sfxBus);
    src.start(t0, Math.random() * 1.4, 0.18);

    // Subtle crisp asphalt traction-break hiss (2.6-4.4 kHz, 95ms)
    sfxNoise(a, {
      white: true,
      filterType: 'bandpass',
      f0: 3200,
      f1: 2100,
      q: 1.5,
      dur: 0.095,
      vol: 0.075 * (0.75 + spFactor * 0.25),
      attack: 0.008,
    });
  }

  function playDriftTierUp(a, tier) {
    if (!a || !sfxBus) return;
    // Subtle clean high-speed spark air shimmer (NO cheesy arcade beep!)
    sfxNoise(a, {
      white: false,
      filterType: 'bandpass',
      f0: tier >= 3 ? 2200 : 1850,
      f1: tier >= 3 ? 3400 : 2650,
      q: 2.4,
      dur: 0.085,
      vol: tier >= 3 ? 0.048 : 0.032,
      attack: 0.008,
    });
  }

  function playDriftReleaseSnap(a) {
    // Real QQ Speed tire skid simply fades cleanly out without an extra release thud!
    if (!a) return;
  }

  function playJetSpoolDown(a, wasHyper) {
    if (!a || !engineBus || !pinkNoiseBuf) return;
    // Smooth warm aerodynamic jet wind-down tail (matching real QQ Speed smooth fade!)
    sfxNoise(a, {
      white: false,
      filterType: 'lowpass',
      f0: wasHyper ? 680 : 520,
      f1: 110,
      q: 0.85,
      dur: wasHyper ? 0.36 : 0.26,
      vol: wasHyper ? 0.16 : 0.12,
      attack: 0.015,
      dest: engineBus,
    });
  }

  function silenceContinuous() {
    if (!ctx || !contReady) return;
    var now = ctx.currentTime;
    engGain.gain.setTargetAtTime(EPS, now, 0.06);
    turboGain.gain.setTargetAtTime(EPS, now, 0.05);
    jetMasterGain.gain.setTargetAtTime(EPS, now, 0.06);
    driftMasterGain.gain.setTargetAtTime(EPS, now, 0.04);
    fadeOutN2oSamples(ctx, 0.14);
    currentGear = 1;
    lastActive = false;
    prevDriftActive = false;
    prevDriftTier = 0;
    prevBoostKind = 'none';
  }

  function updateContinuous(active, kmh, drifting, driftTier, boostType, airborne) {
    // Graceful backward compatibility with old 4-arg call:
    // updateContinuous(active, kmh, drifting, boostingBool)
    var tier = 0;
    var bKind = 'none';
    var isAir = false;

    if (arguments.length <= 4 && typeof driftTier === 'boolean') {
      bKind = driftTier ? 'n2o' : 'none';
      tier = drifting ? 1 : 0;
      isAir = false;
    } else if (typeof driftTier === 'string') {
      bKind = normalizeBoostKind(driftTier);
      tier = drifting ? 1 : 0;
      isAir = Boolean(boostType);
    } else {
      tier = clamp(Math.round(Number(driftTier) || 0), 0, 3);
      if (drifting && tier === 0) tier = 1;
      bKind = normalizeBoostKind(boostType);
      isAir = Boolean(airborne);
    }

    if (!enabled || !ctx || ctx.state !== 'running') {
      silenceContinuous();
      return;
    }

    ensureContinuousNodes(ctx);
    if (!contReady) return;

    var now = ctx.currentTime;
    if (!active) {
      silenceContinuous();
      return;
    }

    if (!lastActive) {
      currentGear = 1;
      lastActive = true;
    }

    var speed = clamp(Number(kmh) || 0, 0, 520);
    var speedNorm = clamp(speed / 460, 0, 1.1);
    var gr = computeGearAndRpm(speed, bKind, isAir, now, ctx);
    var rpm = gr.rpm;

    // ---- Layer A: Warm Restrained QQ-Speed Kart Motor (anchored 95-190 Hz + 280-330 Hz canister purr!) ----
    // Never turns into a piercing sawtooth horn; ducks smoothly beneath Drift & N2O/CWW jet blasts!
    var isHyper = bKind === 'cww' || bKind === 'wcw';
    var isStrongBoost = bKind === 'n2o' || bKind === 'pad';
    var isAnyBoost = bKind !== 'none';
    var driftActiveNow = Boolean(drifting) && !isAir && speed >= 26;

    var baseFreq = safeFreq(84 + clamp(rpm, 0.12, 1.35) * 62 + speedNorm * 28);
    var tc = gr.upshifted ? 0.028 : 0.055;
    engOsc1.frequency.setTargetAtTime(baseFreq, now, tc);
    // 2x triangle gives the exact ~280-316 Hz warm kart exhaust-canister body seen in real QQ Speed!
    engOsc2.frequency.setTargetAtTime(safeFreq(baseFreq * 2.004), now, tc);
    engSubOsc.frequency.setTargetAtTime(safeFreq(baseFreq * 1.006), now, tc);
    engHarmOsc.frequency.setTargetAtTime(safeFreq(baseFreq * 3.0), now, tc);

    var harmMix = 0.14 + speedNorm * 0.12;
    engHarmGain.gain.setTargetAtTime(harmMix, now, 0.07);

    // Warm controlled lowpass (680 -> 1320 Hz sporty kart purr; rolls way back during N2O/CWW so pure jet dominates!)
    var lpCutoff = clamp(680 + rpm * 460 + speedNorm * 220, 680, 1340);
    if (isHyper || isStrongBoost) lpCutoff *= 0.46;
    else if (driftActiveNow) lpCutoff *= 0.68;
    engFilter.frequency.setTargetAtTime(lpCutoff, now, 0.06);

    // Restrained -27..-29 dB cruise level; ducks cleanly under Drift (0.58x) & N2O/CWW (0.36x)!
    var engTargetGain = 0.042 + speedNorm * 0.024;
    if (isHyper || isStrongBoost) engTargetGain *= 0.36;
    else if (isAnyBoost) engTargetGain *= 0.62;
    else if (driftActiveNow) engTargetGain *= 0.58;
    if (isAir) engTargetGain *= 0.75;
    engGain.gain.setTargetAtTime(engTargetGain, now, 0.065);

    // ---- Layer B: Ultra-Subtle Pressurized Air-Intake Hum (ZERO audible synth tone!) ----
    var wasStrong = prevBoostKind === 'cww' || prevBoostKind === 'wcw' || prevBoostKind === 'n2o' || prevBoostKind === 'pad';
    if (wasStrong && !isAnyBoost && now - lastSpoolDownTime > 0.35) {
      lastSpoolDownTime = now;
      fadeOutN2oSamples(ctx, 0.20);
      playJetSpoolDown(ctx, prevBoostKind === 'cww' || prevBoostKind === 'wcw');
    }
    prevBoostKind = bKind;

    var turboFreq = clamp(240 + speedNorm * 240 + (isHyper ? 120 : isStrongBoost ? 75 : 0), 240, 620);
    turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.075);
    if (turboOsc2) turboOsc2.frequency.setTargetAtTime(safeFreq(turboFreq * 1.5), now, 0.075);
    turboFilter.frequency.setTargetAtTime(safeFreq(turboFreq * 1.05), now, 0.075);
    turboGain.gain.setTargetAtTime(EPS, now, 0.08);

    // ---- Layer C: Deep Muscular QQ-Speed Rocket-Afterburner Sustain (v12) ----
    // Calibrated to QQ Speed 46.0-47.2s N2O sustain (-20 dB, <280 Hz ~72-80%, 280-700 ~12-16%, >2k ~4-6%, ZERO static hiss!)
    if (isAnyBoost) {
      var subCut = 190;
      var coreFreq = 410;
      var airFreq = 1800;
      var subMix = 1.15;
      var coreMix = 1.05;
      var airMix = 0.22;
      var jetVol = 0.26;
      var sampleScale = n2oSampleBuf ? 0.22 : 1.0;
      if (isHyper) {
        subCut = 215;
        coreFreq = clamp(420 + speedNorm * 140, 410, 560);
        airFreq = clamp(1850 + speedNorm * 380, 1780, 2250);
        subMix = 1.38;
        coreMix = 1.24;
        airMix = 0.27;
        jetVol = 0.29;
      } else if (bKind === 'n2o') {
        subCut = 195;
        coreFreq = clamp(390 + speedNorm * 120, 380, 510);
        airFreq = clamp(1720 + speedNorm * 320, 1650, 2050);
        subMix = 1.30;
        coreMix = 1.08;
        airMix = 0.23;
        jetVol = 0.24;
      } else if (bKind === 'pad') {
        subCut = 190;
        coreFreq = 440;
        airFreq = 1880;
        subMix = 0.98;
        coreMix = 1.10;
        airMix = 0.22;
        jetVol = 0.25;
      } else if (bKind === 'double') {
        // Smooth airy turbo sustain only (zero percussive snap/thump on drift exit!)
        subCut = 200;
        coreFreq = 500;
        airFreq = 1850;
        subMix = EPS;
        coreMix = 0.90;
        airMix = 0.25;
        jetVol = 0.14;
      } else {
        subCut = 200;
        coreFreq = 460;
        airFreq = 1750;
        subMix = EPS;
        coreMix = 0.78;
        airMix = 0.22;
        jetVol = 0.105;
      }
      jetSubLp.frequency.setTargetAtTime(subCut, now, 0.055);
      jetCoreBp.frequency.setTargetAtTime(coreFreq, now, 0.055);
      jetAirHp.frequency.setTargetAtTime(airFreq, now, 0.055);
      jetSubGain.gain.setTargetAtTime(subMix, now, 0.055);
      jetCoreGain.gain.setTargetAtTime(coreMix, now, 0.055);
      jetAirGain.gain.setTargetAtTime(airMix, now, 0.055);
      jetMasterGain.gain.setTargetAtTime(jetVol * ((isHyper || bKind === 'n2o') ? sampleScale : 1.0), now, 0.055);
    } else {
      jetMasterGain.gain.setTargetAtTime(EPS, now, 0.11);
    }

    // ---- QQ-Speed Matched Pure Glassy Singing Tire Drift Loop (v6) ----
    // Matches 34.1-34.8s & 48.3-48.8s: RMS -19.5..-21 dB, Cent ~1390 Hz, 350-1.6k ~66%, >1.6k ~24%!
    var driftActive = driftActiveNow;
    if (driftActive) {
      var tIdx = clamp(tier || 1, 1, 3);
      var spFactor = clamp((speed - 30) / 260, 0, 1);

      if (!prevDriftActive) {
        driftStartTime = now;
        if (now - lastDriftEntrySfxTime > 0.18) {
          lastDriftEntrySfxTime = now;
          playDriftEntryBite(ctx, spFactor);
        }
      } else if (tIdx > prevDriftTier && tIdx >= 2 && now - lastTierChimeTime > 0.22) {
        lastTierChimeTime = now;
        playDriftTierUp(ctx, tIdx);
      }
      prevDriftActive = true;
      prevDriftTier = tIdx;

      // Natural QQ Speed drift pitch contour: crisp 1255 Hz bite -> glides smoothly to ~1165 Hz as speed scrubs!
      var driftElapsed = clamp(now - driftStartTime, 0, 2.2);
      var bendDown = driftElapsed * 36;
      var f1 = clamp(1145 + spFactor * 145 - bendDown + (tIdx === 3 ? 28 : 0), 1070, 1285);
      var q1 = clamp(3.6 + (tIdx - 1) * 0.35, 3.5, 4.4);

      var f2 = clamp(2220 + spFactor * 260 - bendDown * 1.3 + (tIdx - 1) * 65, 2080, 2560);
      var q2 = clamp(2.8 + (tIdx - 1) * 0.25, 2.7, 3.4);

      var scrubF = clamp(820 + spFactor * 130, 780, 980);
      var sparkF = clamp(3550 + (tIdx - 1) * 380, 3400, 4450);

      driftBp1.frequency.setTargetAtTime(f1, now, 0.045);
      driftBp1.Q.setTargetAtTime(q1, now, 0.06);
      driftBp2.frequency.setTargetAtTime(f2, now, 0.045);
      driftBp2.Q.setTargetAtTime(q2, now, 0.06);
      driftScrubBp.frequency.setTargetAtTime(scrubF, now, 0.05);
      driftSparkBp.frequency.setTargetAtTime(sparkF, now, 0.05);

      driftLfo.frequency.setTargetAtTime(2.4 + spFactor * 0.8, now, 0.09);
      driftLfoDepth1.gain.setTargetAtTime(6 + (tIdx - 1) * 2, now, 0.09);
      driftLfoDepth2.gain.setTargetAtTime(10 + (tIdx - 1) * 3, now, 0.09);

      // Prominent glassy Mid + crisp HiMid + airy Pres -> -20 dBFS cleanly floating above the -29 dB engine!
      var ch1Vol = tIdx === 1 ? 1.18 : tIdx === 2 ? 1.28 : 1.36;
      var ch2Vol = tIdx === 1 ? 0.92 : tIdx === 2 ? 1.06 : 1.18;
      var scrubVol = tIdx === 1 ? 0.16 : tIdx === 2 ? 0.18 : 0.20;
      var sparkVol = tIdx === 1 ? 0.14 : tIdx === 2 ? 0.21 : 0.28;
      var driftGainTarget = (tIdx === 1 ? 0.29 : tIdx === 2 ? 0.33 : 0.36) * (0.76 + spFactor * 0.24);

      driftCh1Gain.gain.setTargetAtTime(ch1Vol, now, 0.045);
      driftCh2Gain.gain.setTargetAtTime(ch2Vol, now, 0.045);
      driftScrubGain.gain.setTargetAtTime(scrubVol, now, 0.045);
      driftSparkGain.gain.setTargetAtTime(sparkVol, now, 0.05);
      driftMasterGain.gain.setTargetAtTime(driftGainTarget, now, 0.042);
    } else {
      if (prevDriftActive && now - driftStartTime > 0.26) {
        playDriftReleaseSnap(ctx);
      }
      prevDriftActive = false;
      prevDriftTier = 0;
      driftSparkGain.gain.setTargetAtTime(EPS, now, 0.03);
      driftMasterGain.gain.setTargetAtTime(EPS, now, 0.065);
    }
  }

  // --------------------------------------------------- SFX Synth Primitives

  function sfxOsc(a, opts) {
    var t0 = a.currentTime + (opts.delay || 0);
    var dur = Math.max(0.015, opts.dur || 0.15);
    var osc = a.createOscillator();
    osc.type = opts.type || 'sine';

    var f0 = safeFreq(opts.f0 || 440);
    osc.frequency.setValueAtTime(f0, t0);
    if (opts.fMid && opts.tMid) {
      osc.frequency.exponentialRampToValueAtTime(safeFreq(opts.fMid), t0 + opts.tMid);
      if (opts.f1) osc.frequency.exponentialRampToValueAtTime(safeFreq(opts.f1), t0 + dur);
    } else if (opts.f1) {
      osc.frequency.exponentialRampToValueAtTime(safeFreq(opts.f1), t0 + dur);
    }

    var node = osc;
    if (opts.lpCut) {
      var lp = a.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(safeFreq(opts.lpCut), t0);
      lp.Q.value = 0.707;
      node.connect(lp);
      node = lp;
    }

    if (opts.drive) {
      var sh = a.createWaveShaper();
      sh.curve = opts.drive === 'crunch' ? crunchDriveCurve : warmDriveCurve;
      sh.oversample = '2x';
      node.connect(sh);
      node = sh;
    }

    if (opts.filterType) {
      var flt = a.createBiquadFilter();
      flt.type = opts.filterType;
      flt.Q.value = opts.q || 1.2;
      flt.frequency.setValueAtTime(safeFreq(opts.filterF0 || 1600), t0);
      if (opts.filterF1) {
        flt.frequency.exponentialRampToValueAtTime(safeFreq(opts.filterF1), t0 + dur);
      }
      node.connect(flt);
      node = flt;
    }

    var g = a.createGain();
    var atk = Math.min(opts.attack || 0.008, dur * 0.45);
    var vol = Math.max(EPS, opts.vol || 0.12);
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + atk);
    if (opts.hold && opts.hold > atk && opts.hold < dur) {
      g.gain.setValueAtTime(vol, t0 + opts.hold);
    }
    g.gain.exponentialRampToValueAtTime(EPS, t0 + dur);

    node.connect(g);
    g.connect(opts.dest || sfxBus);
    if (opts.shimmer && shimmerIn) {
      var send = a.createGain();
      send.gain.value = opts.shimmer;
      g.connect(send);
      send.connect(shimmerIn);
    }

    osc.start(t0);
    osc.stop(t0 + dur + 0.025);
  }

  function sfxNoise(a, opts) {
    var buf = opts.white ? whiteNoiseBuf : pinkNoiseBuf;
    if (!buf) return;
    var t0 = a.currentTime + (opts.delay || 0);
    var dur = Math.max(0.015, opts.dur || 0.2);
    var src = a.createBufferSource();
    src.buffer = buf;
    // Slight random offset so back-to-back SFX never sound phase-identical
    var maxOff = Math.max(0, buf.duration - dur - 0.05);
    var offset = maxOff > 0.05 ? Math.random() * maxOff : 0;

    var node = src;
    if (opts.filterType !== 'none') {
      var flt = a.createBiquadFilter();
      flt.type = opts.filterType || 'bandpass';
      flt.Q.value = opts.q || 1.2;
      flt.frequency.setValueAtTime(safeFreq(opts.f0 || 1600), t0);
      if (opts.fMid && opts.tMid) {
        flt.frequency.exponentialRampToValueAtTime(safeFreq(opts.fMid), t0 + opts.tMid);
        if (opts.f1) flt.frequency.exponentialRampToValueAtTime(safeFreq(opts.f1), t0 + dur);
      } else if (opts.f1) {
        flt.frequency.exponentialRampToValueAtTime(safeFreq(opts.f1), t0 + dur);
      }
      node.connect(flt);
      node = flt;
    }

    if (opts.lpCut) {
      var lp = a.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(safeFreq(opts.lpCut), t0);
      lp.Q.value = 0.707;
      node.connect(lp);
      node = lp;
    }

    if (opts.drive) {
      var sh = a.createWaveShaper();
      sh.curve = opts.drive === 'crunch' ? crunchDriveCurve : warmDriveCurve;
      node.connect(sh);
      node = sh;
    }

    var g = a.createGain();
    var atk = Math.min(opts.attack || 0.012, dur * 0.45);
    var vol = Math.max(EPS, opts.vol || 0.12);
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + atk);
    if (opts.hold && opts.hold > atk && opts.hold < dur) {
      g.gain.setValueAtTime(vol, t0 + opts.hold);
    }
    g.gain.exponentialRampToValueAtTime(EPS, t0 + dur);

    node.connect(g);
    g.connect(opts.dest || sfxBus);
    if (opts.shimmer && shimmerIn) {
      var send = a.createGain();
      send.gain.value = opts.shimmer;
      g.connect(send);
      send.connect(shimmerIn);
    }

    src.start(t0, offset, dur + 0.03);
  }

  function sfxBell(a, freq, dur, vol, delay, shimmer) {
    // Glassy crystalline bell = pure sine + fast-decaying 2x & 3x harmonic partials
    sfxOsc(a, { type: 'sine', f0: freq, dur: dur, vol: vol, delay: delay, attack: 0.004, shimmer: shimmer || 0.45 });
    sfxOsc(a, { type: 'triangle', f0: freq * 2.0, dur: dur * 0.55, vol: vol * 0.34, delay: delay, attack: 0.003, shimmer: shimmer || 0.35 });
    sfxOsc(a, { type: 'sine', f0: freq * 3.005, dur: dur * 0.28, vol: vol * 0.16, delay: delay, attack: 0.002 });
  }

  // ------------------------------------------------ Explosive One-Shot SFX

  function triggerJetFlameLayer(a, opts) {
    if (!jetRoarBuf) return;
    var jt0 = a.currentTime + (opts.delay || 0);
    var dur = opts.dur || 0.35;
    var jSrc = a.createBufferSource();
    jSrc.buffer = jetRoarBuf;
    var node = jSrc;

    var jFlt = a.createBiquadFilter();
    jFlt.type = opts.filterType || 'lowpass';
    jFlt.Q.value = opts.q || 0.75;
    jFlt.frequency.setValueAtTime(safeFreq(opts.f0 || 380), jt0);
    if (opts.fMid && opts.tMid) {
      jFlt.frequency.exponentialRampToValueAtTime(safeFreq(opts.fMid), jt0 + opts.tMid);
      if (opts.f1) jFlt.frequency.exponentialRampToValueAtTime(safeFreq(opts.f1), jt0 + dur);
    } else if (opts.f1) {
      jFlt.frequency.exponentialRampToValueAtTime(safeFreq(opts.f1), jt0 + dur);
    }
    node.connect(jFlt);
    node = jFlt;

    if (opts.drive && warmDriveCurve) {
      var sh = a.createWaveShaper();
      sh.curve = opts.drive === 'crunch' ? crunchDriveCurve : warmDriveCurve;
      sh.oversample = '2x';
      node.connect(sh);
      node = sh;
    }

    var jg = a.createGain();
    var atk = Math.min(opts.attack || 0.016, dur * 0.45);
    var vol = Math.max(EPS, opts.vol || 0.45);
    jg.gain.setValueAtTime(EPS, jt0);
    jg.gain.linearRampToValueAtTime(vol, jt0 + atk);
    if (opts.hold && opts.hold > atk && opts.hold < dur) {
      jg.gain.setValueAtTime(vol, jt0 + opts.hold);
    }
    jg.gain.exponentialRampToValueAtTime(EPS, jt0 + dur);
    node.connect(jg);
    jg.connect(sfxBus);
    jSrc.start(jt0, Math.random() * 1.4, dur + 0.05);
  }

  function triggerN2oCore(a, isHyper) {
    // 100% Pure Original Procedural Rocket-Afterburner Ignition & Flame Bloom (v12)
    // Stage 1 (0-320ms): Massive smooth warm 100-260 Hz resonant flame-ignition chest roar (>2k ~2-4%, peak <0.95, ZERO drum "dong"!)
    // Stage 2 (240-780ms): Open warm 280-680 Hz pressurized flame bloom (~35-46%) + silky sculpted aerodynamic slipstream (>2k ~10-14%)
    // Stage 3 (480-1050ms): Seamless deep rocket-thunder handoff into Layer C sustain!

    // 1a. Primary Massive Smooth 100-240 Hz Rocket-Nozzle Ignition Roar
    triggerJetFlameLayer(a, {
      filterType: 'bandpass',
      f0: isHyper ? 168 : 158,
      f1: 126,
      q: 1.10,
      dur: isHyper ? 0.37 : 0.34,
      vol: isHyper ? 0.92 : 0.90,
      delay: 0.0,
      attack: 0.022,
      hold: 0.16,
      drive: 'warm',
    });

    // 1b. Secondary Full-Bodied Pressurized Ignition Expansion (organic double-swell combustion body)
    triggerJetFlameLayer(a, {
      filterType: 'bandpass',
      f0: isHyper ? 188 : 176,
      f1: 122,
      q: 0.94,
      dur: isHyper ? 0.35 : 0.32,
      vol: isHyper ? 0.72 : 0.68,
      delay: 0.045,
      attack: 0.028,
      hold: 0.12,
    });

    // 1c. Warm Low-End Ignition Sub-Roar (subtle 70-180 Hz flame chamber weight, strictly non-pitched)
    triggerJetFlameLayer(a, {
      filterType: 'lowpass',
      f0: isHyper ? 260 : 235,
      f1: 150,
      q: 0.78,
      dur: isHyper ? 0.40 : 0.36,
      vol: isHyper ? 0.38 : 0.35,
      delay: 0.008,
      attack: 0.024,
      hold: 0.13,
    });

    // 1d. Warm Open Nozzle Ignition Flare (280-750 Hz flame presence so ignition sounds OPEN-AIR, never underwater!)
    sfxNoise(a, {
      white: false,
      filterType: 'bandpass',
      f0: 360,
      f1: isHyper ? 680 : 580,
      q: 0.92,
      dur: 0.24,
      vol: isHyper ? 0.56 : 0.48,
      delay: 0.008,
      attack: 0.022,
    });

    // 1e. Velvet Open-Air Ignition Sheen (1.8-3.6 kHz sculpted by 4.4 kHz LP -> exact 2.0-4.0% >2k open-air realism!)
    sfxNoise(a, {
      white: true,
      filterType: 'bandpass',
      f0: 1850,
      f1: isHyper ? 2900 : 2600,
      q: 0.95,
      lpCut: 4400,
      dur: 0.24,
      vol: isHyper ? 0.32 : 0.28,
      delay: 0.014,
      attack: 0.026,
    });

    // 2a. Warm 280-680 Hz Pressurized Afterburner Flame Bloom (blossoms cleanly at 260-800ms as ignition hands off!)
    sfxNoise(a, {
      white: false,
      filterType: 'bandpass',
      f0: 320,
      fMid: isHyper ? 490 : 440,
      tMid: 0.20,
      f1: 330,
      q: 0.85,
      lpCut: 2800,
      dur: isHyper ? 0.62 : 0.58,
      vol: isHyper ? 1.48 : 1.38,
      delay: 0.24,
      attack: 0.075,
      hold: 0.24,
    });

    // 2b. Silky Aerodynamic Slipstream Bloom (1.8-3.2 kHz with 4.5 kHz velvet LP -> 10-14% >2k open-air rush, ZERO static hiss!)
    sfxNoise(a, {
      white: true,
      filterType: 'bandpass',
      f0: 1820,
      fMid: isHyper ? 2850 : 2580,
      tMid: 0.18,
      f1: 1650,
      q: 0.90,
      lpCut: 4500,
      dur: isHyper ? 0.54 : 0.50,
      vol: isHyper ? 0.40 : 0.36,
      delay: 0.26,
      attack: 0.075,
      hold: 0.18,
    });

    // 3. Smooth Deep Rocket-Thunder Bridge into Continuous Layer C (waits until bloom peaks, then swells thunder back in!)
    triggerJetFlameLayer(a, {
      filterType: 'lowpass',
      f0: isHyper ? 240 : 210,
      f1: 155,
      q: 0.85,
      dur: isHyper ? 0.60 : 0.56,
      vol: isHyper ? 0.24 : 0.20,
      delay: 0.46,
      attack: 0.12,
    });
  }

  // ---------------------------------------------------------------------------
  // QQ-Speed-reference-matched N2O (100% procedural WebAudio, no samples)
  // Measured on the reference clip (3 N2O events, consistent):
  //  * 0.00-0.22s : huge low ignition roar (60-300 Hz, harmonic ~62 Hz buzz)
  //  * 0.00-0.90s : the iconic "咻——" = a narrowing resonant AIR WHISTLE that
  //                 RISES 7.3k -> 8.1k (0.15s) -> 9.1k (0.30s) -> 9.6k (0.45s) -> 10k (0.6s),
  //                 Q widens->narrows 1.8 -> 11, as loud as the 1-4 kHz band
  //  * 4-8 kHz burst at ignition decaying over 0.6s
  // ---------------------------------------------------------------------------
  var N2O_MIX = { low: -2.0, buzz: -14.0, mid: -14.0, pres: -16.5, hi48: -34.5, whistle: -19.5, whistle2: -28.0 };

  function n2oDb(d) {
    return Math.pow(10, d / 20);
  }

  function n2oCurve(param, pts, t0, expo) {
    param.cancelScheduledValues(t0);
    param.setValueAtTime(Math.max(EPS, pts[0][1]), t0 + pts[0][0]);
    for (var i = 1; i < pts.length; i++) {
      var v = Math.max(EPS, pts[i][1]);
      if (expo) param.exponentialRampToValueAtTime(v, t0 + pts[i][0]);
      else param.linearRampToValueAtTime(v, t0 + pts[i][0]);
    }
  }

  // env: [[t, dB], ...] relative to layerDb
  function n2oNoiseLayer(a, t0, white, filters, env, layerDb) {
    var buf = white ? whiteNoiseBuf : pinkNoiseBuf;
    if (!buf || !sfxBus) return;
    var src = a.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    var node = src;
    for (var i = 0; i < filters.length; i++) {
      var fd = filters[i];
      var bq = a.createBiquadFilter();
      bq.type = fd.type;
      if (typeof fd.f === 'number') bq.frequency.setValueAtTime(fd.f, t0);
      else n2oCurve(bq.frequency, fd.f, t0, true);
      if (fd.q !== undefined) {
        if (typeof fd.q === 'number') bq.Q.setValueAtTime(fd.q, t0);
        else n2oCurve(bq.Q, fd.q, t0, false);
      }
      node.connect(bq);
      node = bq;
    }
    var g = a.createGain();
    g.gain.setValueAtTime(EPS, t0);
    var pts = [];
    for (var k = 0; k < env.length; k++) pts.push([env[k][0], n2oDb(env[k][1] + layerDb)]);
    n2oCurve(g.gain, pts, t0, false);
    node.connect(g);
    g.connect(sfxBus);
    var end = env[env.length - 1][0];
    src.start(t0, Math.random() * 1.2);
    src.stop(t0 + end + 0.05);
  }

  function triggerQqN2o(a, isHyper, delay, scaleDb) {
    var t0 = a.currentTime + (delay || 0);
    var s = (scaleDb || 0) + (isHyper ? 0.0 : 0) + 4.5;
    var fUp = isHyper ? 1.015 : 1.0;

    // A. Low ignition roar (60-300 Hz), peak 0.03-0.16s, -12 dB by 0.28s
    n2oNoiseLayer(a, t0, false,
      [{ type: 'lowpass', f: 320, q: 0.7 }, { type: 'highpass', f: 55, q: 0.7 }],
      [[0, -40], [0.025, 0], [0.12, -1], [0.16, -5], [0.21, -2.5], [0.26, -8], [0.32, -13], [0.45, -18], [0.8, -24], [1.3, -27], [1.7, -40]],
      N2O_MIX.low + s);

    // A2. Harmonic ~62 Hz combustion buzz (two detuned saws -> lowpass) = engine roar, NOT a drum
    if (sfxBus) {
      var bz = a.createGain();
      bz.gain.setValueAtTime(EPS, t0);
      n2oCurve(bz.gain, [[0, EPS], [0.03, n2oDb(N2O_MIX.buzz + s)], [0.15, n2oDb(N2O_MIX.buzz + s - 2)], [0.26, n2oDb(N2O_MIX.buzz + s - 12)], [0.5, EPS]], t0, false);
      var blp = a.createBiquadFilter();
      blp.type = 'lowpass';
      blp.frequency.setValueAtTime(420, t0);
      blp.Q.value = 0.6;
      var o1 = a.createOscillator();
      var o2 = a.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(62, t0);
      o2.frequency.setValueAtTime(63.3, t0);
      o1.connect(blp);
      o2.connect(blp);
      blp.connect(bz);
      bz.connect(sfxBus);
      o1.start(t0);
      o2.start(t0);
      o1.stop(t0 + 0.55);
      o2.stop(t0 + 0.55);
    }

    // B. Mid roar 300-1k
    n2oNoiseLayer(a, t0, false,
      [{ type: 'bandpass', f: 560, q: 0.65 }],
      [[0, -40], [0.03, 0], [0.15, 0], [0.21, -0.5], [0.28, -5], [0.36, -6], [0.6, -5], [0.9, -8], [1.4, -12], [1.8, -40]],
      N2O_MIX.mid + s);

    // C. Presence 1-4 kHz
    n2oNoiseLayer(a, t0, true,
      [{ type: 'bandpass', f: 2000, q: 0.55 }],
      [[0, -40], [0.03, -1], [0.15, 0], [0.26, -4], [0.4, -5], [0.9, -4], [1.4, -6], [2.0, -10], [2.3, -40]],
      N2O_MIX.pres + s);

    // D. 4-8 kHz ignition air burst
    n2oNoiseLayer(a, t0, true,
      [{ type: 'highpass', f: 4300, q: 0.7 }, { type: 'lowpass', f: 8300, q: 0.7 }],
      [[0, -40], [0.02, 0], [0.12, 0], [0.22, -3], [0.32, -7], [0.45, -12], [0.6, -16], [0.9, -20], [1.3, -24], [1.6, -40]],
      N2O_MIX.hi48 + s);

    // E. THE "咻——": rising, narrowing resonant air whistle (two cascaded bandpasses for steep skirts)
    var wf = [[0, 7300 * fUp], [0.05, 7500 * fUp], [0.15, 7950 * fUp], [0.30, 8950 * fUp], [0.45, 9600 * fUp], [0.60, 10000 * fUp], [0.80, 10100 * fUp], [1.10, 9800 * fUp], [2.10, 9600 * fUp]];
    var wq = [[0, 1.6], [0.05, 1.8], [0.15, 2.8], [0.30, 7.0], [0.45, 8.0], [0.60, 10.0], [0.80, 6.0], [1.10, 4.0], [2.10, 4.0]];
    n2oNoiseLayer(a, t0, true,
      [{ type: 'bandpass', f: wf, q: wq }, { type: 'bandpass', f: wf, q: wq }],
      [[0, -40], [0.03, -9], [0.15, -4], [0.25, 0], [0.55, 0], [0.62, -3], [0.70, -6], [0.80, -9], [0.90, -12], [1.05, -16], [1.30, -19], [1.90, -22], [2.10, -40]],
      N2O_MIX.whistle + s);
    // E2. broad body under the whistle so it sounds like rushing air, not a pure tone
    n2oNoiseLayer(a, t0, true,
      [{ type: 'bandpass', f: wf, q: 0.9 }],
      [[0, -40], [0.03, -2], [0.2, 0], [0.55, -1], [0.75, -6], [0.95, -12], [1.2, -40]],
      N2O_MIX.whistle2 + s);
  }

  var lastMiniN2oAt = -1;

  // Brief QQ-Speed mini-nitro jet whoosh for 小喷 (mini), 空喷 (air), 双喷 (double).
  // Uses smooth 28-36ms attack envelopes so it sounds like a short clean nitro jet ("咻~")
  // with ZERO sharp percussive "pa!" slap.
  function triggerQqMiniN2o(a, variant) {
    var t0 = a.currentTime;
    if (t0 - lastMiniN2oAt < 0.065) return;
    lastMiniN2oAt = t0;

    var isAir = variant === 'air';
    var isDouble = variant === 'double';
    var s = isDouble ? 1.5 : isAir ? 0.3 : -0.5;
    var durScale = isDouble ? 1.20 : isAir ? 1.08 : 1.0;
    var fMul = isAir ? 1.09 : isDouble ? 1.03 : 1.0;

    // A. Warm brief low-end jet thrust (70-340 Hz, smooth 32ms ramp — no thump/slap)
    var lowTrim = isAir ? -3.0 : 0.0;
    n2oNoiseLayer(a, t0, false,
      [{ type: 'lowpass', f: 340, q: 0.7 }, { type: 'highpass', f: 65, q: 0.7 }],
      [
        [0, -40],
        [0.032, 0],
        [0.10 * durScale, -2],
        [0.20 * durScale, -10],
        [0.34 * durScale, -22],
        [0.46 * durScale, -40],
      ],
      N2O_MIX.low + s + lowTrim);

    // B. Mid pressurized nozzle body (350-1100 Hz)
    n2oNoiseLayer(a, t0, false,
      [{ type: 'bandpass', f: 620 * fMul, q: 0.7 }],
      [
        [0, -40],
        [0.034, 0],
        [0.13 * durScale, -1],
        [0.25 * durScale, -9],
        [0.40 * durScale, -20],
        [0.52 * durScale, -40],
      ],
      N2O_MIX.mid + s);

    // C. Presence rushing airflow (1.2-4 kHz)
    n2oNoiseLayer(a, t0, true,
      [{ type: 'bandpass', f: 2150 * fMul, q: 0.6 }],
      [
        [0, -40],
        [0.035, -1],
        [0.14 * durScale, 0],
        [0.28 * durScale, -7],
        [0.44 * durScale, -18],
        [0.58 * durScale, -40],
      ],
      N2O_MIX.pres + s);

    // D. Soft high-pressure air vent (4.5-8 kHz, soft 30ms attack — strictly zero slap)
    n2oNoiseLayer(a, t0, true,
      [{ type: 'highpass', f: 4500, q: 0.7 }, { type: 'lowpass', f: 8400, q: 0.7 }],
      [
        [0, -40],
        [0.030, -2],
        [0.11 * durScale, -3],
        [0.24 * durScale, -12],
        [0.42 * durScale, -40],
      ],
      N2O_MIX.hi48 + s);

    // E. Brief signature rising resonant air whistle ("咻~")
    var wf = [
      [0, 7400 * fMul],
      [0.06 * durScale, 7950 * fMul],
      [0.16 * durScale, 8950 * fMul],
      [0.28 * durScale, 9550 * fMul],
      [0.44 * durScale, 9350 * fMul],
      [0.60 * durScale, 9100 * fMul],
    ];
    var wq = [
      [0, 1.8],
      [0.08 * durScale, 3.6],
      [0.18 * durScale, isAir ? 8.2 : 7.2],
      [0.32 * durScale, 5.5],
      [0.60 * durScale, 3.6],
    ];
    n2oNoiseLayer(a, t0, true,
      [{ type: 'bandpass', f: wf, q: wq }, { type: 'bandpass', f: wf, q: wq }],
      [
        [0, -40],
        [0.036, -6],
        [0.13 * durScale, 0],
        [0.24 * durScale, -1],
        [0.36 * durScale, -9],
        [0.48 * durScale, -20],
        [0.60 * durScale, -40],
      ],
      N2O_MIX.whistle + s + (isAir ? 1.5 : 0.5));

    // E2. Soft rushing air cushion under the whistle
    n2oNoiseLayer(a, t0, true,
      [{ type: 'bandpass', f: wf, q: 0.95 }],
      [
        [0, -40],
        [0.034, -2],
        [0.16 * durScale, 0],
        [0.32 * durScale, -9],
        [0.52 * durScale, -40],
      ],
      N2O_MIX.whistle2 + s + 1.0);
  }

  function play(sfx) {
    if (!enabled || !sfx) return;
    var a = ensure();
    if (!a) return;

    var key = String(sfx).toLowerCase();

    if (key === 'n2o') {
      duckBgm(0.58, 0.65);
      fadeOutN2oSamples(a, 0.05);
      triggerQqN2o(a, false, 0, 0);
      return;
    }

    if (key === 'cww' || key === 'wcw') {
      duckBgm(0.46, 0.85);
      fadeOutN2oSamples(a, 0.05);
      triggerQqN2o(a, true, 0, 0);
      // second rising whistle wave stacked on top (CWW = extra boost)
      triggerQqN2o(a, true, 0.34, -9);
      return;
    }

    if (key === 'mini') {
      // Brief smooth mini-nitro jet whoosh (~0.58s, soft 32ms attack — zero percussive "pa!" slap)
      duckBgm(0.84, 0.24);
      triggerQqMiniN2o(a, 'mini');
      return;
    }

    if (key === 'air_boost' || key === 'air') {
      // Airy high-pitched brief mini-nitro jet whoosh for mid-air boost (空喷)
      duckBgm(0.82, 0.28);
      triggerQqMiniN2o(a, 'air');
      return;
    }

    if (key === 'double') {
      // Punchier brief twin mini-nitro jet whoosh for 双喷 / 断位漂移 / 超级起步 (zero "pa!" slap)
      duckBgm(0.78, 0.32);
      triggerQqMiniN2o(a, 'double');
      return;
    }

    if (key === 'boost_pad' || key === 'pad') {
      // Classic QQ Speed futuristic strip zoom (320 -> 1680 Hz dual resonant sweep)
      sfxOsc(a, { type: 'sawtooth', f0: 320, f1: 1680, dur: 0.32, vol: 0.12, filterType: 'bandpass', filterF0: 640, filterF1: 3200, q: 2.2, shimmer: 0.35 });
      sfxOsc(a, { type: 'triangle', f0: 480, f1: 2520, dur: 0.28, vol: 0.09, delay: 0.015, shimmer: 0.4 });
      // Airy whoosh
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 880, f1: 4200, q: 1.3, dur: 0.30, vol: 0.22, attack: 0.01 });
      // Sparkle ping
      sfxBell(a, 1567.98, 0.26, 0.095, 0.03, 0.55);
      sfxBell(a, 2093.0, 0.24, 0.075, 0.075, 0.55);
      return;
    }

    if (key === 'jump') {
      // Suspension pop + airy ramp launch swoosh + rising whistle (240 -> 920 Hz)
      sfxOsc(a, { type: 'sine', f0: 115, f1: 185, dur: 0.075, vol: 0.14, attack: 0.004 });
      sfxOsc(a, { type: 'triangle', f0: 240, f1: 920, dur: 0.30, vol: 0.12, delay: 0.01, shimmer: 0.25 });
      sfxOsc(a, { type: 'sine', f0: 480, f1: 1380, dur: 0.24, vol: 0.065, delay: 0.035 });
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 560, f1: 2700, q: 1.0, dur: 0.32, vol: 0.20, attack: 0.015 });
      return;
    }

    if (key === 'land_boost') {
      // Solid suspension thump (95 -> 45 Hz)
      sfxOsc(a, { type: 'sine', f0: 95, f1: 45, dur: 0.16, vol: 0.28, drive: 'warm', attack: 0.003 });
      sfxNoise(a, { white: false, filterType: 'lowpass', f0: 380, f1: 120, q: 0.9, dur: 0.11, vol: 0.18, attack: 0.003 });
      // Sparkling chime (880 + 1320 Hz)
      sfxBell(a, 880, 0.24, 0.10, 0.015, 0.5);
      sfxBell(a, 1320, 0.28, 0.11, 0.055, 0.55);
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 3600, f1: 5200, q: 1.5, dur: 0.13, vol: 0.09, delay: 0.02 });
      return;
    }

    if (key === 'tank') {
      // Silent tank-full notification (HUD glows cleanly with zero high-freq drift-exit snap)
      return;
    }

    if (key === 'item_pickup') {
      // Cheerful bright mystery box chime
      sfxBell(a, 659.25, 0.14, 0.095, 0.0, 0.4);
      sfxBell(a, 830.61, 0.14, 0.095, 0.045, 0.4);
      sfxBell(a, 987.77, 0.16, 0.10, 0.09, 0.45);
      sfxBell(a, 1318.51, 0.24, 0.11, 0.135, 0.55);
      // Quick 3-tick roulette sparkle
      sfxOsc(a, { type: 'triangle', f0: 1480, f1: 1620, dur: 0.045, vol: 0.075, delay: 0.19, attack: 0.002 });
      sfxOsc(a, { type: 'triangle', f0: 1760, f1: 1920, dur: 0.045, vol: 0.08, delay: 0.245, attack: 0.002 });
      sfxOsc(a, { type: 'sine', f0: 2093, f1: 2349, dur: 0.075, vol: 0.09, delay: 0.30, attack: 0.002, shimmer: 0.5 });
      return;
    }

    if (key === 'banana_drop') {
      // Cartoon rubbery "bloop-plop" pitch drop (520 -> 180 Hz)
      sfxOsc(a, { type: 'sine', f0: 520, fMid: 610, tMid: 0.035, f1: 180, dur: 0.17, vol: 0.19, attack: 0.004 });
      sfxOsc(a, { type: 'triangle', f0: 340, f1: 135, dur: 0.10, vol: 0.11, delay: 0.105, attack: 0.004 });
      return;
    }

    if (key === 'banana_hit') {
      // Comic bonk at impact
      sfxOsc(a, { type: 'triangle', f0: 340, f1: 125, dur: 0.09, vol: 0.22, drive: 'warm', attack: 0.003 });
      // Classic hilarious spin-out slide whistle (1100 -> 260 -> 780 -> 210 Hz)
      var t0 = a.currentTime;
      var wOsc = a.createOscillator();
      wOsc.type = 'sine';
      wOsc.frequency.setValueAtTime(1100, t0);
      wOsc.frequency.exponentialRampToValueAtTime(260, t0 + 0.16);
      wOsc.frequency.exponentialRampToValueAtTime(780, t0 + 0.29);
      wOsc.frequency.exponentialRampToValueAtTime(210, t0 + 0.50);
      var wGain = a.createGain();
      wGain.gain.setValueAtTime(EPS, t0);
      wGain.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      wGain.gain.setValueAtTime(0.15, t0 + 0.36);
      wGain.gain.exponentialRampToValueAtTime(EPS, t0 + 0.52);
      wOsc.connect(wGain);
      wGain.connect(sfxBus);
      wOsc.start(t0);
      wOsc.stop(t0 + 0.54);

      // Rubber spin-out skid
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 1580, f1: 1180, q: 7.5, dur: 0.36, vol: 0.24, delay: 0.03 });
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 2900, f1: 2200, q: 8.5, dur: 0.30, vol: 0.14, delay: 0.05 });
      return;
    }

    if (key === 'missile_fire') {
      // Fast rocket ignition thump + flare swoosh
      sfxOsc(a, { type: 'sine', f0: 145, f1: 48, dur: 0.18, vol: 0.22, drive: 'warm', attack: 0.003 });
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 760, f1: 3800, q: 1.2, dur: 0.28, vol: 0.26, attack: 0.008 });
      // High-speed whistling flyby (900 -> 2200 -> 600 Hz)
      sfxOsc(a, {
        type: 'sawtooth',
        f0: 900,
        fMid: 2200,
        tMid: 0.12,
        f1: 600,
        dur: 0.42,
        vol: 0.11,
        delay: 0.02,
        filterType: 'bandpass',
        filterF0: 1400,
        filterF1: 900,
        q: 2.0,
      });
      return;
    }

    if (key === 'missile_lock') {
      // Crisp urgent radar double-beep (1760 Hz)
      sfxOsc(a, { type: 'square', f0: 1760, dur: 0.055, vol: 0.11, delay: 0, filterType: 'bandpass', filterF0: 1760, q: 2.4, attack: 0.003 });
      sfxOsc(a, { type: 'sine', f0: 1760, dur: 0.055, vol: 0.09, delay: 0, attack: 0.003 });
      sfxOsc(a, { type: 'square', f0: 1760, dur: 0.06, vol: 0.12, delay: 0.095, filterType: 'bandpass', filterF0: 1760, q: 2.4, attack: 0.003 });
      sfxOsc(a, { type: 'sine', f0: 1760, dur: 0.06, vol: 0.10, delay: 0.095, attack: 0.003 });
      return;
    }

    if (key === 'missile_hit') {
      duckBgm(0.62, 0.36);
      // Deep cartoon blast thump
      sfxOsc(a, { type: 'sine', f0: 155, f1: 32, dur: 0.34, vol: 0.34, drive: 'crunch', attack: 0.003 });
      sfxNoise(a, { white: false, filterType: 'lowpass', f0: 1100, f1: 140, q: 1.0, dur: 0.42, vol: 0.32, drive: 'warm', attack: 0.004 });
      // Sparkling debris crunch
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 3600, f1: 1800, q: 2.2, dur: 0.18, vol: 0.18, delay: 0.03, drive: 'crunch' });
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 5200, f1: 2600, q: 3.0, dur: 0.12, vol: 0.14, delay: 0.11 });
      sfxBell(a, 1480, 0.14, 0.065, 0.06, 0.3);
      sfxBell(a, 2217, 0.12, 0.055, 0.13, 0.35);
      return;
    }

    if (key === 'lightning') {
      duckBgm(0.58, 0.42);
      // Sharp crackling thunderbolt snap
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 5200, f1: 1800, q: 1.8, dur: 0.09, vol: 0.30, drive: 'crunch', attack: 0.001 });
      // Rolling thunder body
      sfxNoise(a, { white: false, filterType: 'lowpass', f0: 420, f1: 95, q: 0.9, dur: 0.56, vol: 0.30, delay: 0.02, drive: 'warm' });
      // Descending electric zap (1800 -> 140 Hz)
      sfxOsc(a, { type: 'sawtooth', f0: 1800, fMid: 520, tMid: 0.14, f1: 140, dur: 0.38, vol: 0.16, drive: 'crunch', filterType: 'bandpass', filterF0: 2400, filterF1: 380, q: 1.8 });
      // Electric crackles
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 4400, f1: 6800, q: 4.5, dur: 0.045, vol: 0.16, delay: 0.07, drive: 'crunch', attack: 0.001 });
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 3900, f1: 2200, q: 4.0, dur: 0.055, vol: 0.14, delay: 0.16, drive: 'crunch', attack: 0.001 });
      return;
    }

    if (key === 'shield_on') {
      // Lush sci-fi shimmering forcefield hum (440 -> 880 Hz detuned chorus chime)
      sfxOsc(a, { type: 'triangle', f0: 438, f1: 876, dur: 0.42, vol: 0.11, attack: 0.02, shimmer: 0.6 });
      sfxOsc(a, { type: 'sine', f0: 442, f1: 884, dur: 0.44, vol: 0.11, attack: 0.02, shimmer: 0.6 });
      sfxOsc(a, { type: 'sine', f0: 660, f1: 1320, dur: 0.38, vol: 0.075, delay: 0.04, attack: 0.02, shimmer: 0.65 });
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 720, f1: 2600, q: 3.5, dur: 0.38, vol: 0.13, attack: 0.03, shimmer: 0.4 });
      return;
    }

    if (key === 'shield_block') {
      // Crisp crystalline barrier deflection ding + glass shimmer + elastic bounce thud
      sfxOsc(a, { type: 'sine', f0: 240, f1: 110, dur: 0.09, vol: 0.18, attack: 0.002 });
      sfxBell(a, 1174.66, 0.30, 0.12, 0.0, 0.65);
      sfxBell(a, 1760.0, 0.28, 0.10, 0.025, 0.65);
      sfxBell(a, 2637.02, 0.22, 0.08, 0.05, 0.6);
      sfxNoise(a, { white: true, filterType: 'highpass', f0: 4600, q: 1.0, dur: 0.18, vol: 0.11, delay: 0.01, shimmer: 0.4 });
      return;
    }

    if (key === 'magnet') {
      // Pulsing electromagnetic lock-on hum (220 <-> 330 Hz resonant sweep)
      var mt = a.currentTime;
      var mOsc1 = a.createOscillator();
      var mOsc2 = a.createOscillator();
      mOsc1.type = 'sawtooth';
      mOsc2.type = 'triangle';
      mOsc1.frequency.setValueAtTime(220, mt);
      mOsc1.frequency.exponentialRampToValueAtTime(330, mt + 0.11);
      mOsc1.frequency.exponentialRampToValueAtTime(220, mt + 0.22);
      mOsc1.frequency.exponentialRampToValueAtTime(330, mt + 0.34);
      mOsc1.frequency.exponentialRampToValueAtTime(248, mt + 0.48);

      mOsc2.frequency.setValueAtTime(221.8, mt);
      mOsc2.frequency.exponentialRampToValueAtTime(332.5, mt + 0.11);
      mOsc2.frequency.exponentialRampToValueAtTime(221.8, mt + 0.22);
      mOsc2.frequency.exponentialRampToValueAtTime(332.5, mt + 0.34);
      mOsc2.frequency.exponentialRampToValueAtTime(250, mt + 0.48);

      var mFlt = a.createBiquadFilter();
      mFlt.type = 'bandpass';
      mFlt.frequency.setValueAtTime(520, mt);
      mFlt.frequency.exponentialRampToValueAtTime(1180, mt + 0.34);
      mFlt.frequency.exponentialRampToValueAtTime(680, mt + 0.48);
      mFlt.Q.value = 3.6;

      var mGain = a.createGain();
      mGain.gain.setValueAtTime(EPS, mt);
      mGain.gain.linearRampToValueAtTime(0.18, mt + 0.025);
      mGain.gain.setValueAtTime(0.16, mt + 0.34);
      mGain.gain.exponentialRampToValueAtTime(EPS, mt + 0.50);

      mOsc1.connect(mFlt);
      mOsc2.connect(mFlt);
      mFlt.connect(mGain);
      mGain.connect(sfxBus);
      mOsc1.start(mt);
      mOsc2.start(mt);
      mOsc1.stop(mt + 0.52);
      mOsc2.stop(mt + 0.52);

      // Subtle magnetic lock ping
      sfxBell(a, 1320, 0.22, 0.075, 0.11, 0.45);
      return;
    }

    if (key === 'beep') {
      sfxOsc(a, { type: 'triangle', f0: 587.33, dur: 0.13, vol: 0.16, attack: 0.004 });
      sfxOsc(a, { type: 'sine', f0: 1174.66, dur: 0.075, vol: 0.075, attack: 0.003 });
      return;
    }

    if (key === 'go') {
      sfxOsc(a, { type: 'triangle', f0: 880, f1: 1174.66, dur: 0.20, vol: 0.16, attack: 0.004, shimmer: 0.4 });
      sfxOsc(a, { type: 'sawtooth', f0: 1108.73, f1: 1318.51, dur: 0.28, vol: 0.10, delay: 0.04, filterType: 'lowpass', filterF0: 3200, filterF1: 1800, shimmer: 0.45 });
      sfxBell(a, 1760, 0.32, 0.11, 0.05, 0.55);
      sfxNoise(a, { white: false, filterType: 'bandpass', f0: 1400, f1: 3800, q: 1.2, dur: 0.22, vol: 0.14, delay: 0.02 });
      return;
    }

    if (key === 'lap') {
      sfxBell(a, 587.33, 0.16, 0.11, 0.0, 0.4);
      sfxBell(a, 783.99, 0.18, 0.115, 0.075, 0.45);
      sfxBell(a, 1174.66, 0.30, 0.13, 0.15, 0.55);
      return;
    }

    if (key === 'win') {
      duckBgm(0.48, 0.9);
      var fanfare = [523.25, 659.25, 783.99, 1046.50];
      for (var wi = 0; wi < fanfare.length; wi++) {
        var wd = wi * 0.105;
        var wDur = wi === 3 ? 0.52 : 0.17;
        sfxOsc(a, { type: 'sawtooth', f0: fanfare[wi], dur: wDur, vol: 0.10, delay: wd, filterType: 'lowpass', filterF0: 2800, filterF1: 1400, shimmer: 0.45 });
        sfxBell(a, fanfare[wi], wDur + 0.08, 0.11, wd, 0.55);
      }
      // Sparkling final chord bloom
      sfxBell(a, 1318.51, 0.48, 0.085, 0.36, 0.65);
      sfxBell(a, 1567.98, 0.52, 0.085, 0.41, 0.65);
      return;
    }

    if (key === 'scrape') {
      var now = a.currentTime;
      if (now - lastScrapeTime < 0.075) return;
      lastScrapeTime = now;
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 2700, f1: 4300, q: 3.2, dur: 0.11, vol: 0.14, attack: 0.004 });
      sfxOsc(a, { type: 'triangle', f0: 1620, f1: 1180, dur: 0.075, vol: 0.045, attack: 0.003 });
      return;
    }

    if (key === 'click') {
      sfxOsc(a, { type: 'triangle', f0: 1420, f1: 860, dur: 0.032, vol: 0.11, attack: 0.002 });
      sfxNoise(a, { white: true, filterType: 'bandpass', f0: 4400, q: 2.2, dur: 0.018, vol: 0.06, attack: 0.001 });
      return;
    }
  }

  // ----------------------------------------- Map-Adaptive 64-Step Arcade BGM

  // 64-step (4-bar x 16-step) MIDI arrangements
  var THEMES = {
    // Default / old-pipe / city-11: Upbeat sunny QQ Speed Euro-pop anthem (D Major: G -> A -> Bm -> D)
    pop: {
      bpm: 138,
      finalBpm: 152,
      leadStyle: 'pop',
      bass: [
        // Bar 1: G2 / G3
        43, 55, 43, 55, 43, 55, 43, 55, 43, 55, 43, 55, 43, 55, 45, 57,
        // Bar 2: A2 / A3
        45, 57, 45, 57, 45, 57, 45, 57, 45, 57, 45, 57, 45, 57, 47, 59,
        // Bar 3: B2 / B3
        47, 59, 47, 59, 47, 59, 47, 59, 47, 59, 47, 59, 45, 57, 43, 55,
        // Bar 4: D2 / D3 -> A2 pickup
        38, 50, 38, 50, 38, 50, 38, 50, 42, 54, 42, 54, 45, 57, 45, 57,
      ],
      lead: [
        // Bar 1: bright sunny hook
        74, 0, 76, 78, 81, 0, 78, 76, 74, 0, 71, 74, 76, 0, 74, 0,
        // Bar 2: lifting answer
        76, 0, 78, 81, 83, 0, 81, 78, 76, 0, 74, 76, 78, 0, 0, 0,
        // Bar 3: energetic syncopated climb
        83, 0, 81, 78, 81, 0, 78, 74, 76, 0, 78, 81, 83, 0, 86, 0,
        // Bar 4: triumphant arcade turnaround
        86, 0, 83, 81, 78, 0, 81, 83, 81, 0, 78, 76, 74, 0, 76, 78,
      ],
      chords: [
        [67, 71, 74], // G
        [69, 73, 76], // A
        [71, 74, 78], // Bm
        [62, 66, 69], // D
      ],
      chordSteps: [0, 6, 10, 14],
    },

    // akina-meow: Thrilling Initial-D Super Eurobeat (D Minor: Dm -> Bb -> C -> A7)
    eurobeat: {
      bpm: 154,
      finalBpm: 166,
      leadStyle: 'eurobeat',
      bass: [
        // Bar 1: Dm octave gallop
        38, 50, 38, 50, 38, 50, 38, 50, 38, 50, 38, 50, 38, 50, 41, 53,
        // Bar 2: Bb octave
        46, 58, 46, 58, 46, 58, 46, 58, 46, 58, 46, 58, 46, 58, 45, 57,
        // Bar 3: C octave
        48, 60, 48, 60, 48, 60, 48, 60, 48, 60, 48, 60, 48, 60, 46, 58,
        // Bar 4: A7 -> C# leading turnaround
        45, 57, 45, 57, 45, 57, 45, 57, 45, 57, 49, 61, 45, 57, 49, 61,
      ],
      lead: [
        // Bar 1: blazing brassy Initial-D Eurobeat riff
        81, 0, 81, 79, 77, 0, 76, 74, 77, 0, 81, 0, 86, 0, 84, 81,
        // Bar 2: soaring Touge response
        82, 0, 81, 79, 77, 0, 79, 81, 82, 0, 86, 0, 84, 0, 82, 81,
        // Bar 3: high-speed drift cascade
        79, 0, 81, 82, 84, 0, 82, 81, 79, 0, 77, 79, 81, 0, 84, 0,
        // Bar 4: harmonic minor tension climax (A7 -> C#6!)
        81, 0, 79, 76, 79, 0, 81, 85, 88, 0, 85, 81, 85, 0, 81, 79,
      ],
      chords: [
        [62, 65, 69], // Dm
        [58, 62, 65], // Bb
        [60, 64, 67], // C
        [61, 64, 69], // A7 (C#-E-A)
      ],
      chordSteps: [0, 3, 6, 10, 12, 14],
    },

    // autumn-meow: Warm uplifting melodic acoustic-bell + synth chord groove (F Major: BbMaj7 -> C6 -> Am7 -> Dm7)
    autumn: {
      bpm: 132,
      finalBpm: 145,
      leadStyle: 'bell',
      bass: [
        // Bar 1: Bb
        46, 0, 58, 46, 0, 58, 46, 58, 46, 0, 58, 46, 53, 0, 55, 58,
        // Bar 2: C
        48, 0, 60, 48, 0, 60, 48, 60, 48, 0, 60, 48, 55, 0, 57, 60,
        // Bar 3: Am
        45, 0, 57, 45, 0, 57, 45, 57, 45, 0, 57, 45, 52, 0, 55, 57,
        // Bar 4: Dm -> C turnaround
        50, 0, 62, 50, 0, 62, 50, 57, 48, 0, 60, 48, 53, 0, 55, 57,
      ],
      lead: [
        // Bar 1: warm golden acoustic-bell melody
        77, 0, 81, 0, 84, 0, 82, 81, 77, 0, 74, 0, 77, 0, 81, 0,
        // Bar 2: uplifting sunset arc
        79, 0, 81, 82, 84, 0, 81, 0, 79, 0, 76, 0, 79, 0, 0, 0,
        // Bar 3: dreamy nostalgic chime
        81, 0, 84, 0, 88, 0, 86, 84, 81, 0, 79, 0, 81, 0, 84, 0,
        // Bar 4: gentle bright resolution
        86, 0, 84, 81, 77, 0, 79, 81, 79, 0, 77, 0, 74, 0, 76, 0,
      ],
      chords: [
        [62, 65, 69], // BbMaj7 upper (D-F-A)
        [64, 67, 69], // C6 upper (E-G-A)
        [60, 64, 67], // Am7 upper (C-E-G)
        [62, 65, 69], // Dm7 (D-F-A)
      ],
      chordSteps: [0, 6, 12],
    },

    // meow-china: Festive pentatonic guzheng/erhu-inspired bright electronic dance (G Major / E Minor Pentatonic)
    china: {
      bpm: 140,
      finalBpm: 153,
      leadStyle: 'guzheng',
      bass: [
        // Bar 1: Em
        40, 52, 40, 52, 40, 52, 40, 52, 40, 52, 43, 55, 45, 57, 47, 59,
        // Bar 2: C
        48, 60, 48, 60, 48, 60, 48, 60, 48, 60, 47, 59, 45, 57, 43, 55,
        // Bar 3: D
        50, 62, 50, 62, 50, 62, 50, 62, 50, 62, 48, 60, 47, 59, 45, 57,
        // Bar 4: G -> D festive bounce
        43, 55, 43, 55, 43, 55, 45, 57, 47, 59, 47, 59, 50, 62, 47, 59,
      ],
      lead: [
        // Bar 1: bright pentatonic guzheng dance motif (E-G-A-B-D)
        76, 0, 79, 81, 83, 0, 81, 79, 76, 79, 81, 0, 83, 0, 86, 0,
        // Bar 2: cascading guzheng flourish
        88, 0, 86, 83, 81, 0, 79, 76, 79, 0, 81, 83, 81, 0, 79, 0,
        // Bar 3: festive upward pentatonic leap
        74, 0, 76, 79, 81, 0, 83, 86, 88, 0, 86, 83, 86, 0, 88, 91,
        // Bar 4: celebratory lantern turnaround
        91, 0, 88, 86, 83, 0, 86, 83, 81, 0, 79, 76, 79, 0, 81, 83,
      ],
      chords: [
        [64, 67, 71], // Em
        [60, 64, 67], // C
        [62, 67, 69], // Dsus4/D pentatonic feel
        [67, 71, 74], // G
      ],
      chordSteps: [0, 6, 10, 14],
      woodblockSteps: [2, 7, 11, 15],
    },
  };

  function resolveThemeKey(mapId) {
    var id = String(mapId || 'old-pipe').toLowerCase();
    if (id.indexOf('akina') !== -1) return 'eurobeat';
    if (id.indexOf('autumn') !== -1) return 'autumn';
    if (id.indexOf('china') !== -1) return 'china';
    return 'pop';
  }

  function playBgmKick(a, t0) {
    var osc = a.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, t0);
    osc.frequency.exponentialRampToValueAtTime(44, t0 + 0.055);

    var g = a.createGain();
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(0.62, t0 + 0.003);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + 0.13);

    osc.connect(g);
    g.connect(bgmBus);
    osc.start(t0);
    osc.stop(t0 + 0.145);
  }

  function playBgmSnare(a, t0, accent) {
    if (!pinkNoiseBuf) return;
    var vol = accent ? 0.34 : 0.28;
    // Crisp filtered noise burst
    var src = a.createBufferSource();
    src.buffer = pinkNoiseBuf;
    var flt = a.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 1950;
    flt.Q.value = 1.05;
    var g = a.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + 0.105);
    src.connect(flt);
    flt.connect(g);
    g.connect(bgmBus);
    src.start(t0, Math.random() * 1.2, 0.12);

    // Snappy drum body
    var osc = a.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, t0);
    osc.frequency.exponentialRampToValueAtTime(125, t0 + 0.055);
    var og = a.createGain();
    og.gain.setValueAtTime(0.22, t0);
    og.gain.exponentialRampToValueAtTime(EPS, t0 + 0.065);
    osc.connect(og);
    og.connect(bgmBus);
    osc.start(t0);
    osc.stop(t0 + 0.075);
  }

  function playBgmHat(a, t0, openAccent) {
    if (!whiteNoiseBuf) return;
    var src = a.createBufferSource();
    src.buffer = whiteNoiseBuf;
    var hp = a.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = openAccent ? 6600 : 7800;
    var dur = openAccent ? 0.062 : 0.028;
    var g = a.createGain();
    g.gain.setValueAtTime(openAccent ? 0.15 : 0.085, t0);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(bgmBus);
    src.start(t0, Math.random() * 1.0, dur + 0.015);
  }

  function playBgmWoodblock(a, t0) {
    var osc = a.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, t0);
    osc.frequency.exponentialRampToValueAtTime(760, t0 + 0.03);
    var g = a.createGain();
    g.gain.setValueAtTime(0.11, t0);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + 0.042);
    osc.connect(g);
    g.connect(bgmBus);
    osc.start(t0);
    osc.stop(t0 + 0.05);
  }

  function playBgmBass(a, t0, freq, dur, isEurobeat) {
    var osc = a.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(safeFreq(freq), t0);

    var flt = a.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.value = isEurobeat ? 3.2 : 2.1;
    flt.frequency.setValueAtTime(isEurobeat ? 1750 : 1250, t0);
    flt.frequency.exponentialRampToValueAtTime(isEurobeat ? 360 : 300, t0 + Math.min(dur * 0.85, 0.095));

    var g = a.createGain();
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(isEurobeat ? 0.30 : 0.26, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + dur);

    osc.connect(flt);
    flt.connect(g);
    g.connect(bgmBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function playBgmLead(a, t0, freq, dur, style) {
    var f = safeFreq(freq);
    if (style === 'eurobeat') {
      // Blazing brassy dual-detuned Super Eurobeat synth stab!
      var o1 = a.createOscillator();
      var o2 = a.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(f * 0.9945, t0);
      o2.frequency.setValueAtTime(f * 1.0055, t0);

      var flt = a.createBiquadFilter();
      flt.type = 'lowpass';
      flt.Q.value = 2.4;
      flt.frequency.setValueAtTime(920, t0);
      flt.frequency.exponentialRampToValueAtTime(3600, t0 + 0.024);
      flt.frequency.exponentialRampToValueAtTime(1650, t0 + dur);

      var g = a.createGain();
      g.gain.setValueAtTime(EPS, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.009);
      g.gain.exponentialRampToValueAtTime(EPS, t0 + dur);

      o1.connect(flt);
      o2.connect(flt);
      flt.connect(g);
      g.connect(bgmBus);
      o1.start(t0);
      o2.start(t0);
      o1.stop(t0 + dur + 0.02);
      o2.stop(t0 + dur + 0.02);
      return;
    }

    if (style === 'bell') {
      // Warm uplifting melodic acoustic-bell pluck
      var b1 = a.createOscillator();
      var b2 = a.createOscillator();
      b1.type = 'triangle';
      b2.type = 'sine';
      b1.frequency.setValueAtTime(f, t0);
      b2.frequency.setValueAtTime(safeFreq(f * 2.0), t0);

      var g1 = a.createGain();
      g1.gain.setValueAtTime(EPS, t0);
      g1.gain.linearRampToValueAtTime(0.24, t0 + 0.005);
      g1.gain.exponentialRampToValueAtTime(EPS, t0 + dur * 1.45);

      var g2 = a.createGain();
      g2.gain.setValueAtTime(EPS, t0);
      g2.gain.linearRampToValueAtTime(0.095, t0 + 0.003);
      g2.gain.exponentialRampToValueAtTime(EPS, t0 + dur * 0.65);

      b1.connect(g1);
      b2.connect(g2);
      g1.connect(bgmBus);
      g2.connect(bgmBus);
      b1.start(t0);
      b2.start(t0);
      b1.stop(t0 + dur * 1.5 + 0.02);
      b2.stop(t0 + dur * 0.7 + 0.02);
      return;
    }

    if (style === 'guzheng') {
      // Festive guzheng / erhu-inspired bright electronic pluck with subtle grace slide
      var z1 = a.createOscillator();
      var z2 = a.createOscillator();
      z1.type = 'sawtooth';
      z2.type = 'triangle';
      z1.frequency.setValueAtTime(safeFreq(f * 0.96), t0);
      z1.frequency.exponentialRampToValueAtTime(f, t0 + 0.018);
      z2.frequency.setValueAtTime(safeFreq(f * 2.0), t0);

      var zFlt = a.createBiquadFilter();
      zFlt.type = 'bandpass';
      zFlt.frequency.setValueAtTime(safeFreq(f * 2.6), t0);
      zFlt.frequency.exponentialRampToValueAtTime(safeFreq(f * 1.4), t0 + dur);
      zFlt.Q.value = 1.6;

      var zg1 = a.createGain();
      zg1.gain.setValueAtTime(EPS, t0);
      zg1.gain.linearRampToValueAtTime(0.24, t0 + 0.004);
      zg1.gain.exponentialRampToValueAtTime(EPS, t0 + dur * 1.25);

      var zg2 = a.createGain();
      zg2.gain.setValueAtTime(EPS, t0);
      zg2.gain.linearRampToValueAtTime(0.08, t0 + 0.003);
      zg2.gain.exponentialRampToValueAtTime(EPS, t0 + dur * 0.45);

      z1.connect(zFlt);
      zFlt.connect(zg1);
      z2.connect(zg2);
      zg1.connect(bgmBus);
      zg2.connect(bgmBus);
      z1.start(t0);
      z2.start(t0);
      z1.stop(t0 + dur * 1.3 + 0.02);
      z2.stop(t0 + dur * 0.5 + 0.02);
      return;
    }

    // Default 'pop': Sunny QQ Speed Euro-pop arcade synth lead
    var p1 = a.createOscillator();
    var p2 = a.createOscillator();
    p1.type = 'sawtooth';
    p2.type = 'triangle';
    p1.frequency.setValueAtTime(f, t0);
    p2.frequency.setValueAtTime(f * 1.004, t0);

    var pFlt = a.createBiquadFilter();
    pFlt.type = 'lowpass';
    pFlt.Q.value = 1.7;
    pFlt.frequency.setValueAtTime(3000, t0);
    pFlt.frequency.exponentialRampToValueAtTime(1200, t0 + dur);

    var pg = a.createGain();
    pg.gain.setValueAtTime(EPS, t0);
    pg.gain.linearRampToValueAtTime(0.18, t0 + 0.007);
    pg.gain.exponentialRampToValueAtTime(EPS, t0 + dur);

    p1.connect(pFlt);
    p2.connect(pFlt);
    pFlt.connect(pg);
    pg.connect(bgmBus);
    p1.start(t0);
    p2.start(t0);
    p1.stop(t0 + dur + 0.02);
    p2.stop(t0 + dur + 0.02);
  }

  function playBgmChord(a, t0, midiNotes, transpose, dur, style) {
    if (!midiNotes || !midiNotes.length) return;
    var flt = a.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(style === 'autumn' ? 1650 : 2150, t0);
    flt.frequency.exponentialRampToValueAtTime(720, t0 + dur);
    flt.Q.value = 1.0;

    var g = a.createGain();
    var vol = style === 'autumn' ? 0.095 : 0.075;
    g.gain.setValueAtTime(EPS, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(EPS, t0 + dur);

    flt.connect(g);
    g.connect(bgmBus);

    for (var i = 0; i < midiNotes.length; i++) {
      var o = a.createOscillator();
      o.type = style === 'autumn' ? 'triangle' : 'sawtooth';
      o.frequency.setValueAtTime(safeFreq(midiToHz(midiNotes[i] + transpose)), t0);
      o.connect(flt);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    }
  }

  // ----------------------------------------- QQ-Speed Vocal Car Radio Engine
  // Official 5 studio Lyria-4 tracks are cached on-demand by the KuroCat host
  // via window.KuroSkill.media.loadTrack(fileName) (strictly whitelisted CDN,
  // zero direct network inside sandbox). Users may also load local audio files.
  var OFFICIAL_RADIO_TRACKS = [
    { id: 'neon-insomnia', file: '01-neon-insomnia-drift.m4a', title: 'Neon Insomnia Drift', tag: 'Y2K 霓虹舞曲 · 128 BPM', mapHint: 'lobby', local: false },
    { id: 'midnight-overdrive', file: '02-midnight-overdrive.m4a', title: 'Midnight Overdrive', tag: '午夜电子摇滚 · 136 BPM', mapHint: 'city-11', local: false },
    { id: 'turbo-cat-dance', file: '03-turbo-cat-dance.m4a', title: 'Turbo Cat Dance', tag: '复古电音女声 · 124 BPM', mapHint: 'old-pipe', local: false },
    { id: 'akina-eurobeat', file: '04-akina-midnight-eurobeat.m4a', title: 'Akina Midnight Eurobeat', tag: '秋名山夜跑 · 156 BPM', mapHint: 'akina-meow', local: false },
    { id: 'sweet-meow-pop', file: '05-sweet-meow-pop-rush.m4a', title: 'Sweet Meow Pop Rush', tag: '甜酷女团 Pop · 132 BPM', mapHint: 'meow-china', local: false }
  ];

  var radioLocalTracks = [];
  var radioEl = null;
  var radioIndex = 0;
  var radioPlaying = false;
  var radioSynthPreview = false;
  var radioPendingAutoResume = false;
  var radioLoading = false;
  var radioLoadSeq = 0;
  var radioVolume = 0.56;
  var radioDuckTarget = 1.0;
  var radioDuckCur = 1.0;
  var radioDuckHoldUntil = 0;
  var radioUserPinned = false;
  var radioLastError = '';
  var radioListeners = [];

  function hasHostMediaBridge() {
    return Boolean(
      typeof window !== 'undefined' &&
      window.KuroSkill &&
      window.KuroSkill.media &&
      typeof window.KuroSkill.media.loadTrack === 'function'
    );
  }

  function getRadioTracks() {
    var out = [];
    for (var i = 0; i < radioLocalTracks.length; i++) out.push(radioLocalTracks[i]);
    for (var j = 0; j < OFFICIAL_RADIO_TRACKS.length; j++) out.push(OFFICIAL_RADIO_TRACKS[j]);
    return out;
  }

  function getRadioSynthMapId() {
    var list = getRadioTracks();
    var idx = list.length ? ((radioIndex % list.length) + list.length) % list.length : 0;
    var tr = list[idx];
    if (!tr || !tr.mapHint) return 'old-pipe';
    if (tr.mapHint === 'akina-meow') return 'akina-meow';
    if (tr.mapHint === 'meow-china') return 'meow-china';
    if (tr.mapHint === 'city-11') return 'city-11';
    if (tr.mapHint === 'old-pipe') return 'old-pipe';
    return 'old-pipe';
  }

  function isRadioSynthPreview() {
    return Boolean(radioSynthPreview && !radioPlaying && enabled && bgmEnabled);
  }

  function getRadioState() {
    var list = getRadioTracks();
    var idx = list.length ? ((radioIndex % list.length) + list.length) % list.length : 0;
    var synthOn = isRadioSynthPreview() && Boolean(ctx && ctx.state === 'running');
    return {
      index: idx,
      track: list[idx] || null,
      playing: radioPlaying || synthOn,
      synthFallback: synthOn,
      pendingAuto: radioPendingAutoResume,
      loading: radioLoading,
      volume: radioVolume,
      hasHostMedia: hasHostMediaBridge(),
      localCount: radioLocalTracks.length,
      error: radioLastError,
      tracks: list
    };
  }

  function emitRadioState(reason) {
    var st = getRadioState();
    st.reason = reason || 'update';
    for (var i = 0; i < radioListeners.length; i++) {
      try { radioListeners[i](st); } catch (e) {}
    }
  }

  function applyRadioVolume() {
    if (!radioEl) return;
    var activeVol = (enabled && bgmEnabled) ? clamp(radioVolume * radioDuckCur, 0, 1) : 0;
    try { radioEl.volume = activeVol; } catch (e) {}
  }

  function stepRadioDuck(dt) {
    if (!radioEl || !radioPlaying) return;
    var nowMs = performance.now();
    if (nowMs > radioDuckHoldUntil) {
      radioDuckTarget = 1.0;
    }
    var rate = radioDuckTarget < radioDuckCur ? 14.0 : 5.5;
    var alpha = 1.0 - Math.exp(-Math.max(0.001, dt || 0.016) * rate);
    radioDuckCur += (radioDuckTarget - radioDuckCur) * alpha;
    if (Math.abs(radioDuckTarget - radioDuckCur) < 0.004) radioDuckCur = radioDuckTarget;
    applyRadioVolume();
  }

  function ensureRadioEl() {
    if (radioEl || typeof document === 'undefined') return radioEl;
    var el = document.createElement('audio');
    el.preload = 'auto';
    el.loop = false;
    el.addEventListener('ended', function () {
      if (enabled && bgmEnabled) {
        nextRadioTrack(false);
      }
    });
    el.addEventListener('play', function () {
      radioPlaying = true;
      if (bgmBus && ctx) {
        bgmBus.gain.setTargetAtTime(EPS, ctx.currentTime, 0.05);
      }
      emitRadioState('play');
    });
    el.addEventListener('pause', function () {
      radioPlaying = false;
      emitRadioState('pause');
    });
    el.addEventListener('error', function () {
      radioPlaying = false;
      radioLoading = false;
      emitRadioState('error');
    });
    radioEl = el;
    applyRadioVolume();
    return radioEl;
  }

  function syncRadioPlaybackState() {
    if (!radioEl) return;
    if (!enabled || !bgmEnabled) {
      try { radioEl.pause(); } catch (e) {}
      radioPlaying = false;
      applyRadioVolume();
      return;
    }
    applyRadioVolume();
    if (radioEl.src && radioEl.paused) {
      var p = radioEl.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    }
  }

  function playRadioTrack(indexOrId, opts) {
    var list = getRadioTracks();
    if (!list.length) return Promise.resolve(false);
    var targetIdx = radioIndex;
    if (typeof indexOrId === 'number' && isFinite(indexOrId)) {
      targetIdx = ((Math.floor(indexOrId) % list.length) + list.length) % list.length;
    } else if (typeof indexOrId === 'string' && indexOrId) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === indexOrId || list[i].file === indexOrId) {
          targetIdx = i;
          break;
        }
      }
    }
    var track = list[targetIdx];
    if (!track) return Promise.resolve(false);
    if (opts && opts.userAction) radioUserPinned = true;

    radioIndex = targetIdx;
    radioLastError = '';
    if (!enabled || !bgmEnabled) {
      emitRadioState('selected');
      return Promise.resolve(false);
    }

    // Local blob track works everywhere (all clients + standalone browser)
    if (track.local && track.blobUrl) {
      var elLocal = ensureRadioEl();
      if (!elLocal) return Promise.resolve(false);
      radioSynthPreview = false;
      radioLoading = false;
      if (elLocal.src !== track.blobUrl) {
        elLocal.src = track.blobUrl;
        elLocal.currentTime = 0;
      }
      applyRadioVolume();
      var pLoc = elLocal.play();
      if (pLoc && typeof pLoc.then === 'function') {
        return pLoc.then(function () {
          emitRadioState('track');
          return true;
        }, function () {
          emitRadioState('blocked');
          return false;
        });
      }
      emitRadioState('track');
      return Promise.resolve(true);
    }

    // Official track via KuroCat host on-demand disk cache bridge
    if (!hasHostMediaBridge()) {
      // Graceful fallback on older clients: immediately play procedural arcade synth BGM
      // so clicking ▶ / ⏮ / ⏭ or auto-starting on game entry responds with sound & UI feedback!
      if (radioEl && !radioEl.paused) {
        try { radioEl.pause(); } catch (e) {}
      }
      radioLoading = false;
      radioPlaying = false;
      radioPendingAutoResume = false;
      var wantSynth = Boolean(opts && (opts.userAction || opts.autoStart));
      radioSynthPreview = wantSynth;
      var aFb = ensure();
      if (aFb && bgmBus) {
        bgmBus.gain.setTargetAtTime(BGM_BASE_VOL * clamp(radioVolume / 0.56, 0.25, 1.45), aFb.currentTime, 0.05);
      }
      emitRadioState(opts && opts.userAction ? 'synth' : (wantSynth ? 'auto' : 'fallback'));
      return Promise.resolve(wantSynth);
    }

    var seq = ++radioLoadSeq;
    radioSynthPreview = false;
    radioPendingAutoResume = false;
    radioLoading = true;
    emitRadioState('loading');

    return window.KuroSkill.media.loadTrack(track.file).then(function (res) {
      if (seq !== radioLoadSeq) return false;
      radioLoading = false;
      if (!res || !res.blobUrl) {
        radioLastError = '音频加载失败';
        emitRadioState('error');
        return false;
      }
      var el = ensureRadioEl();
      if (!el) return false;
      if (el.src !== res.blobUrl) {
        el.src = res.blobUrl;
        el.currentTime = 0;
      }
      if (!enabled || !bgmEnabled) {
        emitRadioState('ready');
        return false;
      }
      applyRadioVolume();
      var pp = el.play();
      if (pp && typeof pp.then === 'function') {
        return pp.then(function () {
          radioPendingAutoResume = false;
          emitRadioState('track');
          return true;
        }, function () {
          radioPendingAutoResume = true;
          emitRadioState('blocked');
          return false;
        });
      }
      radioPendingAutoResume = false;
      emitRadioState('track');
      return true;
    }, function (err) {
      if (seq !== radioLoadSeq) return false;
      radioLoading = false;
      radioPlaying = false;
      radioPendingAutoResume = false;
      var wantErrSynth = Boolean(opts && (opts.userAction || opts.autoStart));
      radioSynthPreview = wantErrSynth;
      radioLastError = err && err.message ? err.message : '网络缓存暂不可用，已切换内置电音';
      var aErr = ensure();
      if (bgmBus && aErr && enabled && bgmEnabled) {
        bgmBus.gain.setTargetAtTime(BGM_BASE_VOL * clamp(radioVolume / 0.56, 0.25, 1.45), aErr.currentTime, 0.06);
      }
      emitRadioState(opts && opts.userAction ? 'synth' : 'fallback');
      return false;
    });
  }

  function playRadioForMap(mapId, forceSwitch) {
    if (!enabled || !bgmEnabled) return Promise.resolve(false);
    var list = getRadioTracks();
    if (!list.length) return Promise.resolve(false);
    // If user imported custom songs or manually pinned a track, keep it playing smoothly!
    if (!forceSwitch && (radioUserPinned || radioLocalTracks.length > 0)) {
      if (radioPlaying) {
        emitRadioState('track');
        return Promise.resolve(true);
      }
      return playRadioTrack(radioIndex, { userAction: false });
    }
    var targetId = 'neon-insomnia';
    if (mapId === 'city-11') targetId = 'midnight-overdrive';
    else if (mapId === 'old-pipe') targetId = 'turbo-cat-dance';
    else if (mapId === 'akina-meow') targetId = 'akina-eurobeat';
    else if (mapId === 'meow-china' || mapId === 'autumn-meow') targetId = 'sweet-meow-pop';
    var cur = list[radioIndex];
    if (cur && cur.id === targetId && radioPlaying) {
      emitRadioState('track');
      return Promise.resolve(true);
    }
    return playRadioTrack(targetId, { userAction: false });
  }

  function nextRadioTrack(isUser) {
    return playRadioTrack(radioIndex + 1, { userAction: isUser !== false });
  }

  function prevRadioTrack(isUser) {
    return playRadioTrack(radioIndex - 1, { userAction: isUser !== false });
  }

  function setRadioVolume(v) {
    radioVolume = clamp(Number(v), 0, 1);
    applyRadioVolume();
    if (bgmBus && ctx && enabled && bgmEnabled && !radioPlaying) {
      bgmBus.gain.setTargetAtTime(BGM_BASE_VOL * clamp(radioVolume / 0.56, 0.0, 1.5), ctx.currentTime, 0.04);
    }
    emitRadioState('volume');
  }

  function addLocalTracks(fileList) {
    if (!fileList || !fileList.length) return 0;
    var added = 0;
    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (!f || !f.name) continue;
      if (!/\.(mp3|m4a|flac|wav|ogg|aac|webm)$/i.test(f.name) && !(f.type && f.type.indexOf('audio/') === 0)) {
        continue;
      }
      try {
        var url = URL.createObjectURL(f);
        var cleanTitle = f.name.replace(/\.[^.]+$/, '').slice(0, 48);
        radioLocalTracks.push({
          id: 'local-' + Date.now() + '-' + i,
          file: f.name,
          title: cleanTitle || f.name,
          tag: '本地歌单',
          mapHint: 'local',
          local: true,
          blobUrl: url
        });
        added++;
      } catch (e) {}
    }
    if (added > 0) {
      radioUserPinned = true;
      var firstNewIdx = radioLocalTracks.length - added;
      if (!bgmEnabled) setBgmEnabled(true);
      playRadioTrack(firstNewIdx, { userAction: true });
    }
    return added;
  }

  function onRadioChange(fn) {
    if (typeof fn !== 'function') return function () {};
    radioListeners.push(fn);
    return function () {
      var idx = radioListeners.indexOf(fn);
      if (idx >= 0) radioListeners.splice(idx, 1);
    };
  }

  function tickBgm(dt, active, finalLap, mapId) {
    stepRadioDuck(dt);

    // When a studio vocal track (official CDN cache or user local MP3) is actively
    // playing or loading, yield cleanly so synth BGM never overlaps the song!
    if (radioPlaying || radioLoading) {
      if (bgmActivePrev) {
        bgmActivePrev = false;
        bgmAccum = 0;
        bgmStep = 0;
      }
      return;
    }

    if (!active) {
      if (bgmActivePrev) {
        bgmActivePrev = false;
        bgmAccum = 0;
        bgmStep = 0;
      }
      return;
    }

    if (!enabled || !bgmEnabled || !ctx || ctx.state !== 'running' || !bgmBus) {
      return;
    }

    var themeKey = resolveThemeKey(mapId);
    if (!bgmActivePrev || themeKey !== bgmThemePrev) {
      bgmActivePrev = true;
      bgmThemePrev = themeKey;
      bgmAccum = 0;
      bgmStep = 0;
    }

    var theme = THEMES[themeKey] || THEMES.pop;
    var bpm = finalLap ? theme.finalBpm : theme.bpm;
    var stepDur = 60 / bpm / 4; // 16th-note step duration

    // Clamp dt so tab switching never fires a giant burst of stacked notes
    var safeDt = clamp(Number(dt) || 0, 0, 0.12);
    bgmAccum += safeDt;
    if (bgmAccum < stepDur) return;

    // Fire at most 2 steps per frame to stay rock-solid even during frame drops
    var fired = 0;
    while (bgmAccum >= stepDur && fired < 2) {
      bgmAccum -= stepDur;
      fired++;

      var step = bgmStep % 64;
      var bar = Math.floor(step / 16);
      var stepInBar = step % 16;
      bgmStep = (bgmStep + 1) % 64;

      var t0 = ctx.currentTime + 0.004;
      var transpose = finalLap ? 2 : 0; // +2 semitones adrenaline lift on Final Lap!

      // 1. Punchy 4-on-the-floor kick drum (steps 0, 4, 8, 12)
      if (stepInBar % 4 === 0) {
        playBgmKick(ctx, t0);
      }

      // 2. Crisp filtered noise snare on beats 2 & 4 (steps 4 & 12) + Bar 4 turnaround fill
      if (stepInBar === 4 || stepInBar === 12) {
        playBgmSnare(ctx, t0, true);
      } else if (bar === 3 && (stepInBar === 14 || stepInBar === 15)) {
        playBgmSnare(ctx, t0, false);
      }

      // 3. Driving offbeat hi-hat (accented on 2, 6, 10, 14; crisp tick on odd 16ths for Eurobeat)
      if (stepInBar % 4 === 2) {
        playBgmHat(ctx, t0, true);
      } else if (themeKey === 'eurobeat' || stepInBar % 2 === 1) {
        playBgmHat(ctx, t0, false);
      }

      // Optional festive woodblock accent for meow-china
      if (theme.woodblockSteps && theme.woodblockSteps.indexOf(stepInBar) !== -1) {
        playBgmWoodblock(ctx, t0);
      }

      // 4. Driving octave bassline
      var bassMidi = theme.bass[step];
      if (bassMidi > 0) {
        playBgmBass(ctx, t0, midiToHz(bassMidi + transpose), stepDur * 0.88, themeKey === 'eurobeat');
      }

      // 5. Bright arcade lead melody
      var leadMidi = theme.lead[step];
      if (leadMidi > 0) {
        // Extend note slightly when followed by a rest (0) so phrasing breathes naturally
        var nextRest = theme.lead[(step + 1) % 64] === 0;
        var leadDur = stepDur * (nextRest ? 1.55 : 0.86);
        playBgmLead(ctx, t0, midiToHz(leadMidi + transpose), leadDur, theme.leadStyle);
      }

      // 6. Syncopated chord stabs
      if (theme.chordSteps.indexOf(stepInBar) !== -1) {
        playBgmChord(ctx, t0, theme.chords[bar], transpose, stepDur * (themeKey === 'autumn' ? 2.2 : 1.35), theme.leadStyle);
      }
    }
  }

  // ----------------------------------------------------------- Public API

  function setEnabled(on) {
    enabled = Boolean(on);
    if (!enabled) {
      radioSynthPreview = false;
      radioPendingAutoResume = false;
      silenceContinuous();
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(EPS, ctx.currentTime, 0.03);
      }
    } else if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.03);
    }
    syncRadioPlaybackState();
    emitRadioState('toggle');
  }

  function isEnabled() {
    return enabled;
  }

  function setBgmEnabled(on) {
    bgmEnabled = Boolean(on);
    if (!bgmEnabled) {
      radioSynthPreview = false;
      radioPendingAutoResume = false;
      bgmAccum = 0;
    }
    if (bgmBus && ctx) {
      bgmBus.gain.setTargetAtTime(
        bgmEnabled && !radioPlaying ? BGM_BASE_VOL * clamp(radioVolume / 0.56, 0.0, 1.5) : EPS,
        ctx.currentTime,
        0.05
      );
    }
    syncRadioPlaybackState();
    emitRadioState('toggle');
  }

  function isBgmEnabled() {
    return bgmEnabled;
  }

  return {
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    setBgmEnabled: setBgmEnabled,
    isBgmEnabled: isBgmEnabled,
    play: play,
    updateContinuous: updateContinuous,
    tickBgm: tickBgm,
    unlock: unlock,
    resumePendingRadio: resumePendingRadio,
    getRadioTracks: getRadioTracks,
    getRadioState: getRadioState,
    isRadioSynthPreview: isRadioSynthPreview,
    getRadioSynthMapId: getRadioSynthMapId,
    playRadioTrack: playRadioTrack,
    playRadioForMap: playRadioForMap,
    nextRadioTrack: nextRadioTrack,
    prevRadioTrack: prevRadioTrack,
    setRadioVolume: setRadioVolume,
    addLocalTracks: addLocalTracks,
    onRadioChange: onRadioChange,
  };
});
