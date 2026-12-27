/*!
 * 四猫飞车 · AAA Three.js r188 Multi-Map World Architect
 * Official KuroCat Skill (KCS-CAT-BOX-GP) · MIT License
 *
 * Builds 4 signature Pixar/UE5-grade worlds matching the approved concept art:
 *   1. `city-11`     《喵十一城》 — Golden-hour Gothic arcade, coastal gargoyle balustrade,
 *                                   twin-tower castle viaduct gate & 44m cat-ear bell clocktower
 *   2. `akina-meow`  《秋喵山》   — Moonlit cedar touge, 藤原喵豆腐店, glowing cat-ear tunnel,
 *                                   inner drainage gutter, 5-hairpin chevrons & valley city lights
 *   3. `autumn-meow` 《秋之喵语》 — Crimson maple & golden ginkgo forest, wooden covered cat-ear
 *                                   bridge over amber lake, spinning cat-ear windmill & 72 3D leaves
 *   4. `meow-china`  《喵华城》   — Twin vermilion cat-ear paifangs, swaying red cat-face lanterns,
 *                                   white marble lotus bridge, stone lion-cats & 5-tier cat pagoda
 *
 * Pure offline UMD module (`window.CatBoxGpWorldMaps = { buildMap: buildMap }`).
 * Zero external network calls, zero browser storage, strict phase accumulation.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CatBoxGpWorldMaps = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var TAU = Math.PI * 2;

  /* --------------------------------------------------- Shared Math & Geometry Utilities */

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function normIndex(idx, N) {
    return ((Math.round(idx) % N) + N) % N;
  }

  function circDist(a, b, N) {
    var d = Math.abs(a - b) % N;
    return d > N * 0.5 ? N - d : d;
  }

  function slicePoint(fr, uNorm) {
    var u = uNorm * fr.hw;
    var pl = (fr.pipe || 0) * (u * u) * 0.045;
    return [fr.x + fr.rx * u + fr.ux * pl, fr.y + fr.uy * pl, fr.z + fr.rz * u + fr.uz * pl];
  }

  function isScOpen(track, idx, side) {
    if (!track || !Array.isArray(track.shortcutOpenings) || !track.shortcutOpenings.length) return false;
    var N = track.sampleCount || (track.samples ? track.samples.length : 1);
    for (var i = 0; i < track.shortcutOpenings.length; i++) {
      var op = track.shortcutOpenings[i];
      if (op.side !== side) continue;
      if (circDist(idx, op.centerIdx, N) <= op.radius) return true;
    }
    return false;
  }

  function isClearOfTrack(samples, x, z, margin, skipCenter, skipRadius) {
    var N = samples.length;
    var hasSkip = typeof skipCenter === 'number' && skipRadius > 0;
    for (var i = 0; i < N; i += 2) {
      if (hasSkip && circDist(i, skipCenter, N) <= skipRadius) continue;
      var s = samples[i];
      var dx = x - s.x;
      var dz = z - s.z;
      var minD = s.hw + margin;
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    var scArr = samples._shortcutSamples;
    if (scArr && scArr.length) {
      for (var k = 0; k < scArr.length; k++) {
        var sc = scArr[k];
        var sdx = x - sc.x;
        var sdz = z - sc.z;
        var sMin = sc.hw + margin;
        if (sdx * sdx + sdz * sdz < sMin * sMin) return false;
      }
    }
    return true;
  }

  function isClearOfTrackStrict(samples, x, z, radius) {
    var N = samples.length;
    for (var i = 0; i < N; i++) {
      var s = samples[i];
      var dx = x - s.x;
      var dz = z - s.z;
      var minD = s.hw + radius;
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    var scArr = samples._shortcutSamples;
    if (scArr && scArr.length) {
      for (var k = 0; k < scArr.length; k++) {
        var sc = scArr[k];
        var sdx = x - sc.x;
        var sdz = z - sc.z;
        var sMin = sc.hw + radius;
        if (sdx * sdx + sdz * sdz < sMin * sMin) return false;
      }
    }
    return true;
  }

  function placeSafeHorizonDome(samples, cx, cz, ang, baseRad, rx, rz, minClearance, extraObstacles) {
    var maxTrackR = 0;
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i];
      var d = Math.hypot(s.x - cx, s.z - cz) + s.hw;
      if (d > maxTrackR) maxTrackR = d;
    }
    var hR = Math.max(rx, rz);
    var clear = typeof minClearance === 'number' ? minClearance : 75;
    var rad = Math.max(baseRad || 0, maxTrackR + hR + clear);
    var ca = Math.cos(ang);
    var sa = Math.sin(ang);
    var obsList = Array.isArray(extraObstacles) ? extraObstacles : [];
    var x = cx + ca * rad;
    var z = cz + sa * rad;
    for (var attempt = 0; attempt < 20; attempt++) {
      x = cx + ca * rad;
      z = cz + sa * rad;
      var ok = isClearOfTrackStrict(samples, x, z, hR + 28);
      if (ok) {
        for (var oi = 0; oi < obsList.length; oi++) {
          var obs = obsList[oi];
          if (!obs) continue;
          var odx = x - obs.x;
          var odz = z - obs.z;
          var minObs = hR + (obs.r || 0) + 18;
          if (odx * odx + odz * odz < minObs * minObs) {
            ok = false;
            break;
          }
        }
      }
      if (ok) break;
      rad += 24;
      x = cx + ca * rad;
      z = cz + sa * rad;
    }
    return { x: x, z: z, rad: rad };
  }

  function pushSlopedStripBuilder(I, b, fr0, fr1, u0, u1, yOffBot, yOffTop, width, colSrgb, capStart, capEnd) {
    var hwB = width * 0.5;
    var cT = colSrgb || [1, 1, 1];
    var cB = [cT[0] * 0.84, cT[1] * 0.83, cT[2] * 0.86];

    var l0b = [fr0.x + fr0.rx * (u0 - hwB), fr0.y + yOffBot, fr0.z + fr0.rz * (u0 - hwB)];
    var r0b = [fr0.x + fr0.rx * (u0 + hwB), fr0.y + yOffBot, fr0.z + fr0.rz * (u0 + hwB)];
    var r0t = [fr0.x + fr0.rx * (u0 + hwB), fr0.y + yOffTop, fr0.z + fr0.rz * (u0 + hwB)];
    var l0t = [fr0.x + fr0.rx * (u0 - hwB), fr0.y + yOffTop, fr0.z + fr0.rz * (u0 - hwB)];

    var l1b = [fr1.x + fr1.rx * (u1 - hwB), fr1.y + yOffBot, fr1.z + fr1.rz * (u1 - hwB)];
    var r1b = [fr1.x + fr1.rx * (u1 + hwB), fr1.y + yOffBot, fr1.z + fr1.rz * (u1 + hwB)];
    var r1t = [fr1.x + fr1.rx * (u1 + hwB), fr1.y + yOffTop, fr1.z + fr1.rz * (u1 + hwB)];
    var l1t = [fr1.x + fr1.rx * (u1 - hwB), fr1.y + yOffTop, fr1.z + fr1.rz * (u1 - hwB)];

    // Outward CCW faces matching gl3d-renderer pushQuadBuilder ((p1-p0) x (p2-p0))
    I.pushQuadBuilder(b, l0t, r0t, r1t, l1t, [0, 0], [1, 0], [1, 1], [0, 1], cT, cT, cT, cT);
    I.pushQuadBuilder(b, r0b, l0b, l1b, r1b, [0, 0], [1, 0], [1, 1], [0, 1], cB, cB, cB, cB);
    I.pushQuadBuilder(b, l1b, l0b, l0t, l1t, [0, 0], [1, 0], [1, 1], [0, 1], cB, cB, cT, cT);
    I.pushQuadBuilder(b, r0b, r1b, r1t, r0t, [0, 0], [1, 0], [1, 1], [0, 1], cB, cB, cT, cT);
    if (capStart) {
      I.pushQuadBuilder(b, l0b, r0b, r0t, l0t, [0, 0], [1, 0], [1, 1], [0, 1], cB, cB, cT, cT);
    }
    if (capEnd) {
      I.pushQuadBuilder(b, r1b, l1b, l1t, r1t, [0, 0], [1, 0], [1, 1], [0, 1], cB, cB, cT, cT);
    }
  }

  function hash01(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function makeLocalScultaPool(scultaStatic) {
    // Share global Sculta geometries & materials directly (marked sharedGlb=true on placement) — zero cloning churn!
    return scultaStatic || {};
  }

  function placeSculta(THREE, worldGroup, localSculta, key, x, y, z, yaw, sx, sy, sz, castShad) {
    var asset = localSculta[key];
    if (!asset) return null;
    var mesh = new THREE.Mesh(asset.geo, asset.mats);
    mesh.position.set(x, y, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(0, -yaw, 0);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = castShad !== false;
    mesh.receiveShadow = true;
    mesh.userData.sharedGlb = true;
    worldGroup.add(mesh);
    return mesh;
  }

  function appendColoredGeo(THREE, I, target, geo, matrix, colSrgb) {
    var startLen = target.col.length;
    I.appendGeoToBuilder(THREE, target, geo, matrix);
    if (colSrgb) {
      var lr = I.srgbToLin(colSrgb[0]);
      var lg = I.srgbToLin(colSrgb[1]);
      var lb = I.srgbToLin(colSrgb[2]);
      for (var ci = startLen; ci < target.col.length; ci += 3) {
        target.col[ci] = lr;
        target.col[ci + 1] = lg;
        target.col[ci + 2] = lb;
      }
    }
  }

  function makeCatEarShape(THREE, baseHalfW, height) {
    var s = new THREE.Shape();
    s.moveTo(-baseHalfW, 0);
    s.quadraticCurveTo(-baseHalfW * 0.86, height * 0.58, 0, height);
    s.quadraticCurveTo(baseHalfW * 0.86, height * 0.58, baseHalfW, 0);
    s.closePath();
    return s;
  }

  /* --------------------------------------------------- Offline Nano Banana Texture Cache */

  var hdImgCache = {};
  var hdListeners = {};
  var hdLoadStarted = false;
  var mapTexSuiteCache = null;

  function ensureHdMapDecoding() {
    if (hdLoadStarted || typeof window === 'undefined' || typeof Image === 'undefined') return;
    hdLoadStarted = true;
    var lib = window.CAT_GP_TEXTURES_MAPS || {};
    var keys = Object.keys(lib);
    for (var i = 0; i < keys.length; i++) {
      (function (k, uri) {
        if (!uri || typeof uri !== 'string' || k.indexOf('sky') === 0) return;
        var img = new Image();
        img.onload = function () {
          hdImgCache[k] = img;
          var list = hdListeners[k];
          if (list) {
            for (var c = 0; c < list.length; c++) list[c](img);
            hdListeners[k] = null;
          }
        };
        img.src = uri;
      })(keys[i], lib[keys[i]]);
    }
  }

  function onMapHdReady(key, cb) {
    ensureHdMapDecoding();
    if (hdImgCache[key]) {
      cb(hdImgCache[key]);
      return;
    }
    if (!hdListeners[key]) hdListeners[key] = [];
    hdListeners[key].push(cb);
  }

  function buildWarmEmissiveMask(img, outCanvas, mode) {
    var w = outCanvas.width;
    var h = outCanvas.height;
    var ctx = outCanvas.getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    if (!img) return;
    ctx.drawImage(img, 0, 0, w, h);
    var id = ctx.getImageData(0, 0, w, h);
    var d = id.data;
    for (var y = 0; y < h; y++) {
      var yn = y / h;
      for (var x = 0; x < w; x++) {
        var idx = (y * w + x) * 4;
        var r = d[idx];
        var g = d[idx + 1];
        var b = d[idx + 2];
        var warm = r - b;
        var keep = 0;
        if (mode === 'gothic') {
          if (yn > 0.56 && yn < 0.96 && r > 148 && g > 96 && b < 95 && warm > 76) {
            keep = clamp((r - 135) / 100, 0.25, 1.0);
          } else if (yn > 0.22 && yn < 0.48 && r > 140 && g > 95 && b < 85 && warm > 70) {
            keep = 0.55;
          }
        } else if (mode === 'tofu') {
          if (yn > 0.22 && yn < 0.96 && r > 165 && g > 120 && warm > 38) {
            keep = clamp((r - 140) / 95, 0.35, 1.0);
          } else if (yn > 0.45 && yn < 0.60 && x > w * 0.24 && x < w * 0.76 && r > 130) {
            keep = 0.28;
          }
        } else if (mode === 'autumn') {
          var inUpper = yn > 0.22 && yn < 0.43;
          var inLower = yn > 0.60 && yn < 0.80 && (x < w * 0.32 || x > w * 0.68);
          if ((inUpper || inLower) && r > 168 && g > 125 && b < 130 && warm > 52) {
            keep = clamp((r - 150) / 95, 0.35, 1.0);
          }
        } else if (mode === 'china') {
          if (r > 195 && g > 162 && b > 95 && warm > 45 && yn > 0.08 && yn < 0.82) {
            keep = clamp((r - 175) / 75, 0.4, 1.0);
          }
        }
        if (keep > 0) {
          d[idx] = clamp(Math.round(r * keep), 0, 255);
          d[idx + 1] = clamp(Math.round(g * keep * 0.90), 0, 255);
          d[idx + 2] = clamp(Math.round(b * keep * 0.62), 0, 255);
        } else {
          d[idx] = 0;
          d[idx + 1] = 0;
          d[idx + 2] = 0;
        }
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
  }

  function getMapTextureSuite(THREE, maxAniso, I) {
    if (mapTexSuiteCache && mapTexSuiteCache._three === THREE) return mapTexSuiteCache;
    var suite = { _three: THREE };

    function makeFacadeBundle(key, fallbackHex, mode, normStrength) {
      var diffC = I.makeCanvas(384, 384);
      var ctx = diffC.getContext('2d');
      ctx.fillStyle = fallbackHex;
      ctx.fillRect(0, 0, 384, 384);
      ctx.fillStyle = 'rgba(40,30,22,0.18)';
      for (var gy = 48; gy < 384; gy += 48) ctx.fillRect(0, gy, 384, 2);
      var diffTex = I.configureColorTex(THREE, new THREE.CanvasTexture(diffC), false, maxAniso);
      var normTex = I.buildSobelNormalTexture(THREE, diffC, normStrength || 2.0, 192, 1, 1, maxAniso);

      var emissC = I.makeCanvas(256, 256);
      var ectx = emissC.getContext('2d');
      ectx.fillStyle = '#000000';
      ectx.fillRect(0, 0, 256, 256);
      var emissTex = I.configureColorTex(THREE, new THREE.CanvasTexture(emissC), false, 2);

      onMapHdReady(key, function (img) {
        ctx.drawImage(img, 0, 0, 384, 384);
        diffTex.needsUpdate = true;
        I.updateSobelNormalTexture(normTex, diffC, normStrength || 2.0);
        buildWarmEmissiveMask(img, emissC, mode);
        emissTex.needsUpdate = true;
      });
      return { map: diffTex, normalMap: normTex, emissiveMap: emissTex };
    }

    function makeBannerTex(key, w, h, fallbackDraw) {
      var c = I.makeCanvas(w, h);
      var ctx = c.getContext('2d');
      fallbackDraw(ctx, w, h);
      var t = I.configureColorTex(THREE, new THREE.CanvasTexture(c), false, maxAniso);
      onMapHdReady(key, function (img) {
        ctx.drawImage(img, 0, 0, w, h);
        t.needsUpdate = true;
      });
      return t;
    }

    // 4 Offline Nano Banana HD Facades + 2 Hero Banners
    suite.facadeGothic = makeFacadeBundle('facadeGothic', '#cdb796', 'gothic', 2.2);
    suite.facadeTofu = makeFacadeBundle('facadeTofu', '#594a3c', 'tofu', 2.1);
    suite.facadeAutumn = makeFacadeBundle('facadeAutumn', '#d6c6a8', 'autumn', 2.0);
    suite.facadeChina = makeFacadeBundle('facadeChina', '#9e2b20', 'china', 2.1);

    (function () {
      var bC = I.makeCanvas(512, 512);
      var bCtx = bC.getContext('2d');
      bCtx.fillStyle = '#6c1620';
      bCtx.fillRect(0, 0, 512, 512);
      bCtx.strokeStyle = '#d9a441';
      bCtx.lineWidth = 18;
      bCtx.strokeRect(20, 20, 472, 472);
      I.drawPawPrint2D(bCtx, 256, 256, 110, '#f2c652');
      var tStd = I.configureColorTex(THREE, new THREE.CanvasTexture(bC), false, maxAniso);
      var tGlb = I.configureColorTex(THREE, new THREE.CanvasTexture(bC), false, maxAniso);
      tGlb.flipY = false;
      tGlb.needsUpdate = true;
      onMapHdReady('bannerCity11', function (img) {
        bCtx.drawImage(img, 0, 0, 512, 512);
        tStd.needsUpdate = true;
        tGlb.needsUpdate = true;
      });
      suite.bannerCity11 = tStd;
      suite.bannerCity11Glb = tGlb;
    })();

    suite.bannerChina = makeBannerTex('bannerChina', 768, 432, function (ctx, w, h) {
      ctx.fillStyle = '#a81d18';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#e8b948';
      ctx.lineWidth = 16;
      ctx.strokeRect(18, 18, w - 36, h - 36);
      I.drawPawPrint2D(ctx, w * 0.5, h * 0.5, 92, '#f8d262');
    });

    // --- CITY-11 PROCEDURAL TEXTURES ---
    // 1. Sun-Drenched European Granite-Cobble Boulevard (512x512 Fine-Grained Cobbles + Normal + Worn Specular Roughness!)
    var c11RoadC = I.makeCanvas(512, 512);
    var c11RoughC = I.makeCanvas(512, 512);
    (function () {
      var ctx = c11RoadC.getContext('2d');
      var rctx = c11RoughC.getContext('2d');
      ctx.fillStyle = '#3d332b';
      ctx.fillRect(0, 0, 512, 512);
      // Mortar joints stay rough/matte (242); worn granite crowns have realistic sunlit stone sheen (118..178)
      rctx.fillStyle = 'rgb(242,242,242)';
      rctx.fillRect(0, 0, 512, 512);

      var rows = 28;
      var rh = 512 / rows;
      for (var r = 0; r < rows; r++) {
        var cols = 20;
        var cw = 512 / cols;
        var off = (r % 2) * (cw * 0.5);
        for (var col = -1; col <= cols; col++) {
          var h1 = hash01(r * 31 + col * 17 + 3);
          var h2 = hash01(r * 19 + col * 41 + 9);
          var h3 = hash01(r * 53 + col * 23 + 7);
          var x0 = col * cw + off + 1.5;
          var y0 = r * rh + 1.5;
          var bw = cw - 3.0;
          var bh = rh - 3.0;

          // Warm aged European granite tones (warm grey-ochre / dusty sandstone-slate)
          var R = Math.round(118 + h1 * 42 + h2 * 16);
          var G = Math.round(108 + h1 * 36 + h2 * 10);
          var B = Math.round(98 + h1 * 30 - h2 * 4);
          ctx.fillStyle = 'rgb(' + R + ',' + G + ',' + B + ')';
          I.roundRect2D(ctx, x0, y0, bw, bh, 2.5);
          ctx.fill();

          // Subtle weathered stone surface texture & soft chamfer (NO glossy plastic frame!)
          ctx.fillStyle = 'rgba(255,240,214,0.11)';
          ctx.fillRect(x0 + 1.5, y0 + 1, bw - 3, 2.2);
          ctx.fillStyle = 'rgba(34,24,18,0.18)';
          ctx.fillRect(x0 + 1, y0 + bh - 2.4, bw - 2, 2.2);
          if (h2 > 0.45) {
            ctx.fillStyle = 'rgba(48,38,30,0.10)';
            ctx.fillRect(x0 + bw * 0.25, y0 + bh * 0.3, bw * 0.48, bh * 0.38);
          }

          // Natural granite roughness variation across individual cobbles
          var rVal = Math.round(112 + h3 * 72);
          rctx.fillStyle = 'rgb(' + rVal + ',' + rVal + ',' + rVal + ')';
          I.roundRect2D(rctx, x0 + 1, y0 + 1, bw - 2, bh - 2, 2);
          rctx.fill();
        }
      }
      // Subtle road-edge gutter shading & worn center lanes
      var wg = ctx.createLinearGradient(0, 0, 512, 0);
      wg.addColorStop(0.0, 'rgba(32,24,18,0.36)');
      wg.addColorStop(0.06, 'rgba(32,24,18,0.06)');
      wg.addColorStop(0.28, 'rgba(255,238,210,0.05)');
      wg.addColorStop(0.50, 'rgba(255,238,210,0.02)');
      wg.addColorStop(0.72, 'rgba(255,238,210,0.05)');
      wg.addColorStop(0.94, 'rgba(32,24,18,0.06)');
      wg.addColorStop(1.0, 'rgba(32,24,18,0.36)');
      ctx.fillStyle = wg;
      ctx.fillRect(0, 0, 512, 512);

      // Carved limestone curb border stones
      ctx.fillStyle = '#baa68a';
      ctx.fillRect(0, 0, 11, 512);
      ctx.fillRect(501, 0, 11, 512);
      ctx.fillStyle = 'rgba(46,36,26,0.44)';
      ctx.fillRect(11, 0, 3, 512);
      ctx.fillRect(498, 0, 3, 512);
    })();
    suite.city11RoadTex = I.configureColorTex(THREE, new THREE.CanvasTexture(c11RoadC), true, maxAniso);
    suite.city11RoadNorm = I.buildSobelNormalTexture(THREE, c11RoadC, 2.2, 256, 1, 1, maxAniso);
    suite.city11RoadRough = new THREE.CanvasTexture(c11RoughC);
    suite.city11RoadRough.wrapS = THREE.RepeatWrapping;
    suite.city11RoadRough.wrapT = THREE.RepeatWrapping;
    suite.city11RoadRough.anisotropy = maxAniso;
    suite.city11RoadRough.needsUpdate = true;

    // 1C. Clean European Red-White Chevron Racing Barricade Texture (Concept Art Foreground Right!)
    var c11ChevC = I.makeCanvas(256, 96);
    (function () {
      var ctx = c11ChevC.getContext('2d');
      ctx.fillStyle = '#f2ede4';
      ctx.fillRect(0, 0, 256, 96);
      ctx.fillStyle = '#c82824';
      for (var sx = -64; sx < 320; sx += 56) {
        ctx.beginPath();
        ctx.moveTo(sx, 96);
        ctx.lineTo(sx + 28, 96);
        ctx.lineTo(sx + 56, 48);
        ctx.lineTo(sx + 28, 0);
        ctx.lineTo(sx, 0);
        ctx.lineTo(sx + 28, 48);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#d6cfc4';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, 248, 88);
    })();
    suite.city11ChevronTex = I.configureColorTex(THREE, new THREE.CanvasTexture(c11ChevC), false, maxAniso);

    // 1B. Carved European Gothic Ashlar Honey-Sandstone Masonry (for Blender City 11 GLB stone meshes!)
    var ashlarC = I.makeCanvas(512, 512);
    (function () {
      var ctx = ashlarC.getContext('2d');
      ctx.fillStyle = '#7e6c56';
      ctx.fillRect(0, 0, 512, 512);
      var rows = 8;
      var rh = 512 / rows;
      for (var r = 0; r < rows; r++) {
        var cols = 4;
        var cw = 512 / cols;
        var off = (r % 2) * (cw * 0.5);
        for (var col = -1; col <= cols; col++) {
          var h1 = hash01(r * 43 + col * 19 + 11);
          var h2 = hash01(r * 29 + col * 37 + 5);
          var R = Math.round(202 + h1 * 24);
          var G = Math.round(182 + h1 * 22);
          var B = Math.round(150 + h1 * 20);
          var x0 = col * cw + off + 2;
          var y0 = r * rh + 2;
          ctx.fillStyle = 'rgb(' + R + ',' + G + ',' + B + ')';
          ctx.fillRect(x0, y0, cw - 4, rh - 4);
          // Subtle chiselled stone grain & top highlight
          ctx.fillStyle = 'rgba(255,248,232,0.16)';
          ctx.fillRect(x0, y0, cw - 4, 4);
          ctx.fillStyle = 'rgba(72,56,38,0.16)';
          ctx.fillRect(x0, y0 + rh - 8, cw - 4, 4);
          if (h2 > 0.52) {
            ctx.fillStyle = 'rgba(105,86,62,0.11)';
            ctx.fillRect(x0 + 8, y0 + 10, (cw - 24) * h2, rh - 22);
          }
        }
      }
      // Subtle vertical weathering wash
      for (var st = 0; st < 18; st++) {
        ctx.fillStyle = 'rgba(84,68,48,0.06)';
        ctx.fillRect((st * 73 + 19) % 512, 0, 10 + (st % 4) * 5, 512);
      }
    })();
    suite.gothicAshlarTex = I.configureColorTex(THREE, new THREE.CanvasTexture(ashlarC), true, maxAniso);
    suite.gothicAshlarNorm = I.buildSobelNormalTexture(THREE, ashlarC, 2.5, 256, 1, 1, maxAniso);

    // 2. City-11 Start Checkered Granite Band
    var c11StartC = I.makeCanvas(512, 256);
    (function () {
      var ctx = c11StartC.getContext('2d');
      ctx.drawImage(c11RoadC, 0, 0, 512, 256);
      var sq = 32;
      for (var y = 64; y < 192; y += sq) {
        for (var x = 24; x < 488; x += sq) {
          var even = (((x - 24) / sq) + ((y - 64) / sq)) % 2 === 0;
          ctx.fillStyle = even ? 'rgba(245,240,230,0.92)' : 'rgba(26,24,24,0.88)';
          ctx.fillRect(x, y, sq, sq);
        }
      }
      ctx.fillStyle = '#e5b84b';
      ctx.fillRect(24, 56, 464, 8);
      ctx.fillRect(24, 192, 464, 8);
    })();
    suite.city11StartTex = I.configureColorTex(THREE, new THREE.CanvasTexture(c11StartC), false, maxAniso);

    // 3. City-11 Clocktower Luminous Roman Cat-Paw Clock Face (512x512)
    var clockC = I.makeCanvas(512, 512);
    (function () {
      var ctx = clockC.getContext('2d');
      var cx = 256, cy = 256;
      ctx.fillStyle = '#3a2b1d';
      ctx.fillRect(0, 0, 512, 512);
      var rg = ctx.createRadialGradient(cx, cy, 18, cx, cy, 232);
      rg.addColorStop(0.0, '#fff7d4');
      rg.addColorStop(0.62, '#ffd87e');
      rg.addColorStop(0.90, '#d99834');
      rg.addColorStop(1.0, '#6c491c');
      I.ell2D(ctx, cx, cy, 234, 234, rg, '#3e2912');
      ctx.lineWidth = 14;
      I.ell2D(ctx, cx, cy, 224, 224, null, '#5a3c1a');
      ctx.lineWidth = 5;
      I.ell2D(ctx, cx, cy, 176, 176, null, '#6e491c');
      var numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
      ctx.fillStyle = '#36210c';
      ctx.font = 'bold 34px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var n = 0; n < 12; n++) {
        var ang = (n / 12) * TAU - Math.PI * 0.5;
        ctx.fillText(numerals[n], cx + Math.cos(ang) * 198, cy + Math.sin(ang) * 198);
        ctx.strokeStyle = '#4a2e12';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 158, cy + Math.sin(ang) * 158);
        ctx.lineTo(cx + Math.cos(ang) * 174, cy + Math.sin(ang) * 174);
        ctx.stroke();
      }
      // Subtle golden-brown cat-paw crest in center
      I.drawPawPrint2D(ctx, cx, cy, 62, 'rgba(124,74,20,0.34)');
      // Ornate gothic clock hands (pointing ~10:10)
      ctx.strokeStyle = '#2a1808';
      ctx.lineCap = 'round';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - 86, cy - 52);
      ctx.stroke();
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 112, cy - 82);
      ctx.stroke();
      I.ell2D(ctx, cx, cy, 18, 18, '#3d240b', '#f8d26c');
    })();
    suite.clockFaceTex = I.configureColorTex(THREE, new THREE.CanvasTexture(clockC), false, maxAniso);

    // 4. Slate-Blue Gothic Roof Shingles (256x256 + Normal)
    var slateC = I.makeCanvas(256, 256);
    (function () {
      var ctx = slateC.getContext('2d');
      ctx.fillStyle = '#38465a';
      ctx.fillRect(0, 0, 256, 256);
      for (var y = 0; y < 256; y += 24) {
        var shift = ((y / 24) % 2) * 16;
        for (var x = -16; x < 272; x += 32) {
          var v = hash01(x * 7 + y * 13);
          var r = 56 + Math.round(v * 22);
          var g = 70 + Math.round(v * 24);
          var b = 92 + Math.round(v * 26);
          ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
          ctx.fillRect(x + shift + 1, y + 1, 30, 21);
          ctx.fillStyle = 'rgba(20,26,38,0.42)';
          ctx.fillRect(x + shift, y + 21, 32, 3);
        }
      }
    })();
    suite.slateRoofTex = I.configureColorTex(THREE, new THREE.CanvasTexture(slateC), true, maxAniso, 3, 2);
    suite.slateRoofNorm = I.buildSobelNormalTexture(THREE, slateC, 2.0, 128, 3, 2, maxAniso);

    // --- AKINA-MEOW PROCEDURAL TEXTURES ---
    // 5. Wet-Sheen Dark Touge Asphalt (512x512 + Sobel Normal)
    var akRoadC = I.makeCanvas(512, 512);
    (function () {
      var ctx = akRoadC.getContext('2d');
      ctx.fillStyle = '#383d46';
      ctx.fillRect(0, 0, 512, 512);
      for (var i = 0; i < 4200; i++) {
        var px = Math.floor(hash01(i * 3 + 1) * 512);
        var py = Math.floor(hash01(i * 3 + 2) * 512);
        var lum = 46 + Math.floor(hash01(i * 3 + 3) * 34);
        ctx.fillStyle = 'rgb(' + lum + ',' + (lum + 2) + ',' + (lum + 7) + ')';
        ctx.fillRect(px, py, 3, 3);
      }
      // Subtle wet moonlit reflection streaks along driving tracks
      var wetG = ctx.createLinearGradient(0, 0, 512, 0);
      wetG.addColorStop(0.0, 'rgba(18,22,30,0.34)');
      wetG.addColorStop(0.24, 'rgba(130,162,215,0.11)');
      wetG.addColorStop(0.50, 'rgba(26,30,38,0.18)');
      wetG.addColorStop(0.76, 'rgba(130,162,215,0.11)');
      wetG.addColorStop(1.0, 'rgba(18,22,30,0.34)');
      ctx.fillStyle = wetG;
      ctx.fillRect(0, 0, 512, 512);
      // Crisp bright white outer edge lines
      ctx.fillStyle = '#e6edf8';
      ctx.fillRect(20, 0, 12, 512);
      ctx.fillRect(480, 0, 12, 512);
      // Warm golden-amber dashed touge centerline
      ctx.fillStyle = '#f2b830';
      ctx.fillRect(250, 20, 12, 196);
      ctx.fillRect(250, 276, 12, 196);
    })();
    suite.akinaRoadTex = I.configureColorTex(THREE, new THREE.CanvasTexture(akRoadC), true, maxAniso);
    suite.akinaRoadNorm = I.buildSobelNormalTexture(THREE, akRoadC, 1.8, 256, 1, 1, maxAniso);

    // 6. Akina Start Checkered Asphalt
    var akStartC = I.makeCanvas(512, 256);
    (function () {
      var ctx = akStartC.getContext('2d');
      ctx.drawImage(akRoadC, 0, 0, 512, 256);
      var sq = 32;
      for (var y = 64; y < 192; y += sq) {
        for (var x = 32; x < 480; x += sq) {
          var even = (((x - 32) / sq) + ((y - 64) / sq)) % 2 === 0;
          ctx.fillStyle = even ? 'rgba(242,246,255,0.92)' : 'rgba(18,22,30,0.92)';
          ctx.fillRect(x, y, sq, sq);
        }
      }
      ctx.fillStyle = '#ffbe2e';
      ctx.fillRect(32, 56, 448, 8);
      ctx.fillRect(32, 192, 448, 8);
    })();
    suite.akinaStartTex = I.configureColorTex(THREE, new THREE.CanvasTexture(akStartC), false, maxAniso);

    // 7. Akina Concrete Drainage Gutter Texture (with iron grate bars!)
    var gutterC = I.makeCanvas(256, 256);
    (function () {
      var ctx = gutterC.getContext('2d');
      ctx.fillStyle = '#787e88';
      ctx.fillRect(0, 0, 256, 256);
      // Recessed dark drainage channel in center
      ctx.fillStyle = '#383d46';
      ctx.fillRect(46, 0, 164, 256);
      // Concrete curb bevels
      ctx.fillStyle = '#9aa1ac';
      ctx.fillRect(0, 0, 46, 256);
      ctx.fillRect(210, 0, 46, 256);
      // Periodic iron drainage grate bars
      ctx.fillStyle = '#20242c';
      for (var y = 16; y < 112; y += 16) {
        ctx.fillRect(54, y, 148, 8);
      }
      ctx.fillStyle = 'rgba(20,24,30,0.45)';
      ctx.fillRect(0, 126, 256, 4);
      ctx.fillRect(0, 252, 256, 4);
    })();
    suite.akinaGutterTex = I.configureColorTex(THREE, new THREE.CanvasTexture(gutterC), true, maxAniso);

    // 8. Akina Glowing Hairpin Chevron Sign (< and >)
    function makeChevronSignTex(dirSign) {
      var c = I.makeCanvas(256, 256);
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#181c24';
      ctx.fillRect(0, 0, 256, 256);
      I.roundRect2D(ctx, 14, 14, 228, 228, 28);
      ctx.fillStyle = '#ffcb28';
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#fff5b0';
      ctx.stroke();
      ctx.save();
      ctx.translate(128, 128);
      if (dirSign > 0) ctx.scale(-1, 1);
      // Bold black '<' chevron
      I.poly2D(ctx, [[38, -76], [-48, 0], [38, 76], [72, 48], [16, 0], [72, -48]], '#161a22');
      // Subtle cat-paw watermark tucked inside corner
      I.drawPawPrint2D(ctx, -64, 68, 16, 'rgba(22,26,34,0.34)');
      ctx.restore();
      return I.configureColorTex(THREE, new THREE.CanvasTexture(c), false, maxAniso);
    }
    suite.chevronLeftTex = makeChevronSignTex(-1);
    suite.chevronRightTex = makeChevronSignTex(1);

    // 9. Akina Valley Night City Lights (512x512 glowing town grid!)
    var valleyC = I.makeCanvas(512, 512);
    (function () {
      var ctx = valleyC.getContext('2d');
      ctx.fillStyle = '#070c18';
      ctx.fillRect(0, 0, 512, 512);
      // Soft amber city haze glow pockets
      for (var c = 0; c < 18; c++) {
        var gx = 60 + hash01(c * 11 + 1) * 392;
        var gy = 60 + hash01(c * 11 + 2) * 392;
        var rad = 36 + hash01(c * 11 + 3) * 68;
        var rg = ctx.createRadialGradient(gx, gy, 2, gx, gy, rad);
        rg.addColorStop(0, 'rgba(255,190,88,0.42)');
        rg.addColorStop(0.5, 'rgba(245,146,52,0.16)');
        rg.addColorStop(1, 'rgba(7,12,24,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
      }
      // Crisp lit avenue threads
      ctx.strokeStyle = 'rgba(255,212,126,0.44)';
      ctx.lineWidth = 2;
      for (var s = 0; s < 26; s++) {
        var x0 = hash01(s * 17 + 1) * 512;
        var y0 = hash01(s * 17 + 2) * 512;
        var ang = (s % 4) * (Math.PI * 0.25) + 0.12;
        var ln = 40 + hash01(s * 17 + 3) * 110;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + Math.cos(ang) * ln, y0 + Math.sin(ang) * ln);
        ctx.stroke();
      }
      // Sparkling city light pinpoints (warm gold, amber, soft white, occasional cyan/red neon)
      var cols = ['#fff6cc', '#ffd26a', '#ff9d3b', '#ffefc4', '#7ce0ff', '#ff6454'];
      for (var p = 0; p < 1600; p++) {
        var px = hash01(p * 23 + 5) * 512;
        var py = hash01(p * 23 + 9) * 512;
        // Cluster slightly toward center
        px = 256 + (px - 256) * (0.45 + hash01(p * 7) * 0.55);
        py = 256 + (py - 256) * (0.45 + hash01(p * 9) * 0.55);
        var sz = hash01(p * 13) > 0.85 ? 3 : 2;
        ctx.fillStyle = cols[p % 6 === 0 ? 4 : p % 11 === 0 ? 5 : p % 4];
        ctx.fillRect(px, py, sz, sz);
      }
    })();
    suite.akinaValleyTex = I.configureColorTex(THREE, new THREE.CanvasTexture(valleyC), true, maxAniso, 2, 2);

    // --- AUTUMN-MEOW PROCEDURAL TEXTURES ---
    // 10. Sunlit Autumn Stone-Paved Avenue + Crimson/Golden Maple Leaf Scatter!
    var auRoadC = I.makeCanvas(512, 512);
    (function () {
      var ctx = auRoadC.getContext('2d');
      ctx.fillStyle = '#75685a';
      ctx.fillRect(0, 0, 512, 512);
      var rows = 14;
      var rh = 512 / rows;
      for (var r = 0; r < rows; r++) {
        var cols = 8;
        var cw = 512 / cols;
        var off = (r % 2) * (cw * 0.48);
        for (var col = -1; col <= cols; col++) {
          var h = hash01(r * 29 + col * 13 + 7);
          var R = 144 + Math.round(h * 34);
          var G = 130 + Math.round(h * 30);
          var B = 114 + Math.round(h * 26);
          ctx.fillStyle = 'rgb(' + R + ',' + G + ',' + B + ')';
          ctx.fillRect(col * cw + off + 2.5, r * rh + 2.5, cw - 5, rh - 5);
        }
      }
      // Earthy leaf-dusted borders on left and right
      var edgeL = ctx.createLinearGradient(0, 0, 96, 0);
      edgeL.addColorStop(0, 'rgba(138,62,24,0.52)');
      edgeL.addColorStop(1, 'rgba(138,62,24,0)');
      ctx.fillStyle = edgeL;
      ctx.fillRect(0, 0, 96, 512);
      var edgeR = ctx.createLinearGradient(512, 0, 416, 0);
      edgeR.addColorStop(0, 'rgba(138,62,24,0.52)');
      edgeR.addColorStop(1, 'rgba(138,62,24,0)');
      ctx.fillStyle = edgeR;
      ctx.fillRect(416, 0, 96, 512);

      // Crisp scattered crimson, burnt-orange & golden maple leaves along outer margins!
      var leafCols = ['#c8261a', '#df4c18', '#eb8816', '#f2bd1e', '#b61e16'];
      for (var lf = 0; lf < 140; lf++) {
        var side = lf % 2 === 0 ? 0 : 1;
        var dist = Math.pow(hash01(lf * 19 + 1), 1.6) * 116;
        var lx = side === 0 ? (6 + dist) : (506 - dist);
        var ly = hash01(lf * 19 + 2) * 512;
        var lr = 5 + hash01(lf * 19 + 3) * 7;
        var lang = hash01(lf * 19 + 4) * TAU;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(lang);
        ctx.fillStyle = leafCols[lf % leafCols.length];
        I.poly2D(ctx, [
          [0, -lr], [lr * 0.36, -lr * 0.3], [lr * 0.92, -lr * 0.2],
          [lr * 0.42, lr * 0.25], [lr * 0.56, lr * 0.85], [0, lr * 0.48],
          [-lr * 0.56, lr * 0.85], [-lr * 0.42, lr * 0.25], [-lr * 0.92, -lr * 0.2],
          [-lr * 0.36, -lr * 0.3],
        ], leafCols[lf % leafCols.length]);
        ctx.restore();
      }
      // Soft golden edge guide stripe
      ctx.fillStyle = 'rgba(248,226,178,0.45)';
      ctx.fillRect(28, 0, 5, 512);
      ctx.fillRect(479, 0, 5, 512);
    })();
    suite.autumnRoadTex = I.configureColorTex(THREE, new THREE.CanvasTexture(auRoadC), true, maxAniso);
    suite.autumnRoadNorm = I.buildSobelNormalTexture(THREE, auRoadC, 2.2, 256, 1, 1, maxAniso);

    // 11. Autumn Checkered Start Line
    var auStartC = I.makeCanvas(512, 256);
    (function () {
      var ctx = auStartC.getContext('2d');
      ctx.drawImage(auRoadC, 0, 0, 512, 256);
      var sq = 32;
      for (var y = 64; y < 192; y += sq) {
        for (var x = 32; x < 480; x += sq) {
          var even = (((x - 32) / sq) + ((y - 64) / sq)) % 2 === 0;
          ctx.fillStyle = even ? 'rgba(250,242,226,0.92)' : 'rgba(54,32,18,0.88)';
          ctx.fillRect(x, y, sq, sq);
        }
      }
      ctx.fillStyle = '#e87a1c';
      ctx.fillRect(32, 56, 448, 8);
      ctx.fillRect(32, 192, 448, 8);
    })();
    suite.autumnStartTex = I.configureColorTex(THREE, new THREE.CanvasTexture(auStartC), false, maxAniso);

    // 12. Wooden Covered Bridge Plank Deck & Cedar Shingles
    var plankC = I.makeCanvas(256, 256);
    (function () {
      var ctx = plankC.getContext('2d');
      ctx.fillStyle = '#6d4c32';
      ctx.fillRect(0, 0, 256, 256);
      for (var y = 0; y < 256; y += 16) {
        var h = hash01(y * 13 + 5);
        ctx.fillStyle = 'rgb(' + (116 + Math.round(h * 28)) + ',' + (80 + Math.round(h * 22)) + ',' + (52 + Math.round(h * 16)) + ')';
        ctx.fillRect(0, y + 1, 256, 14);
        ctx.fillStyle = 'rgba(34,20,10,0.48)';
        ctx.fillRect(0, y + 14, 256, 2);
      }
      ctx.fillStyle = 'rgba(24,14,8,0.34)';
      ctx.fillRect(10, 0, 12, 256);
      ctx.fillRect(234, 0, 12, 256);
    })();
    suite.woodDeckTex = I.configureColorTex(THREE, new THREE.CanvasTexture(plankC), true, maxAniso);
    suite.woodDeckNorm = I.buildSobelNormalTexture(THREE, plankC, 2.2, 128, 1, 1, maxAniso);

    var shingleC = I.makeCanvas(256, 256);
    (function () {
      var ctx = shingleC.getContext('2d');
      ctx.fillStyle = '#6e472b';
      ctx.fillRect(0, 0, 256, 256);
      for (var y = 0; y < 256; y += 22) {
        var off = ((y / 22) % 2) * 14;
        for (var x = -16; x < 272; x += 28) {
          var h = hash01(x * 11 + y * 19);
          ctx.fillStyle = 'rgb(' + (112 + Math.round(h * 34)) + ',' + (72 + Math.round(h * 24)) + ',' + (44 + Math.round(h * 18)) + ')';
          ctx.fillRect(x + off + 1, y + 1, 26, 19);
          ctx.fillStyle = 'rgba(28,16,8,0.44)';
          ctx.fillRect(x + off, y + 19, 28, 3);
        }
      }
    })();
    suite.cedarShingleTex = I.configureColorTex(THREE, new THREE.CanvasTexture(shingleC), true, maxAniso, 4, 2);
    suite.cedarShingleNorm = I.buildSobelNormalTexture(THREE, shingleC, 2.1, 128, 4, 2, maxAniso);

    // --- MEOW-CHINA PROCEDURAL TEXTURES ---
    // 13. Imperial Carved Granite Stone Boulevard (vermilion-gold borders + cloud/paw medallions!)
    var chRoadC = I.makeCanvas(512, 512);
    (function () {
      var ctx = chRoadC.getContext('2d');
      ctx.fillStyle = '#8e867c';
      ctx.fillRect(0, 0, 512, 512);
      var rows = 8;
      var rh = 512 / rows;
      for (var r = 0; r < rows; r++) {
        var cols = 6;
        var cw = 512 / cols;
        var off = (r % 2) * (cw * 0.5);
        for (var col = -1; col <= cols; col++) {
          var h = hash01(r * 41 + col * 17 + 2);
          var R = 166 + Math.round(h * 26);
          var G = 160 + Math.round(h * 24);
          var B = 150 + Math.round(h * 22);
          ctx.fillStyle = 'rgb(' + R + ',' + G + ',' + B + ')';
          ctx.fillRect(col * cw + off + 3, r * rh + 3, cw - 6, rh - 6);
          ctx.fillStyle = 'rgba(255,250,240,0.16)';
          ctx.fillRect(col * cw + off + 3, r * rh + 3, cw - 6, 4);
        }
      }
      // Vermilion & imperial gold curb border bands
      ctx.fillStyle = '#a6241c';
      ctx.fillRect(0, 0, 22, 512);
      ctx.fillRect(490, 0, 22, 512);
      ctx.fillStyle = '#e5b842';
      ctx.fillRect(22, 0, 8, 512);
      ctx.fillRect(482, 0, 8, 512);
      // Carved auspicious cloud & cat-paw stone medallion down centerline
      ctx.strokeStyle = 'rgba(110,98,84,0.48)';
      ctx.lineWidth = 4;
      I.ell2D(ctx, 256, 256, 56, 56, 'rgba(196,188,176,0.34)', 'rgba(110,98,84,0.52)');
      I.ell2D(ctx, 256, 256, 44, 44, null, 'rgba(182,146,72,0.44)');
      I.drawPawPrint2D(ctx, 256, 256, 26, 'rgba(128,112,92,0.46)');
    })();
    suite.chinaRoadTex = I.configureColorTex(THREE, new THREE.CanvasTexture(chRoadC), true, maxAniso);
    suite.chinaRoadNorm = I.buildSobelNormalTexture(THREE, chRoadC, 2.3, 256, 1, 1, maxAniso);

    // 14. China Checkered Imperial Start Line
    var chStartC = I.makeCanvas(512, 256);
    (function () {
      var ctx = chStartC.getContext('2d');
      ctx.drawImage(chRoadC, 0, 0, 512, 256);
      var sq = 32;
      for (var y = 64; y < 192; y += sq) {
        for (var x = 32; x < 480; x += sq) {
          var even = (((x - 32) / sq) + ((y - 64) / sq)) % 2 === 0;
          ctx.fillStyle = even ? 'rgba(250,244,232,0.92)' : 'rgba(138,24,18,0.92)';
          ctx.fillRect(x, y, sq, sq);
        }
      }
      ctx.fillStyle = '#f2c444';
      ctx.fillRect(32, 54, 448, 10);
      ctx.fillRect(32, 192, 448, 10);
    })();
    suite.chinaStartTex = I.configureColorTex(THREE, new THREE.CanvasTexture(chStartC), false, maxAniso);

    // 15. Emerald-Jade Chinese Glazed Ceramic Roof Tiles (256x256 + Normal)
    var jadeC = I.makeCanvas(256, 256);
    (function () {
      var ctx = jadeC.getContext('2d');
      ctx.fillStyle = '#186a5c';
      ctx.fillRect(0, 0, 256, 256);
      // Cylindrical vertical glazed tile ribs
      for (var x = 0; x < 256; x += 24) {
        var tg = ctx.createLinearGradient(x, 0, x + 24, 0);
        tg.addColorStop(0.0, '#0f4c42');
        tg.addColorStop(0.35, '#2b9c88');
        tg.addColorStop(0.55, '#42b8a0');
        tg.addColorStop(0.85, '#196e60');
        tg.addColorStop(1.0, '#0d3e36');
        ctx.fillStyle = tg;
        ctx.fillRect(x, 0, 24, 256);
      }
      // Horizontal overlapping tile steps
      ctx.fillStyle = 'rgba(8,36,30,0.42)';
      for (var y = 0; y < 256; y += 32) ctx.fillRect(0, y, 256, 4);
      // Golden glazed eaves drip trim along bottom
      ctx.fillStyle = '#e8ba42';
      ctx.fillRect(0, 236, 256, 20);
      ctx.fillStyle = '#a82218';
      ctx.fillRect(0, 228, 256, 8);
    })();
    suite.jadeTileTex = I.configureColorTex(THREE, new THREE.CanvasTexture(jadeC), true, maxAniso, 3, 2);
    suite.jadeTileNorm = I.buildSobelNormalTexture(THREE, jadeC, 2.2, 128, 3, 2, maxAniso);

    // 16. Glowing Red Cat-Face Silk Paper Lantern Texture (256x256)
    var lantC = I.makeCanvas(256, 256);
    (function () {
      var ctx = lantC.getContext('2d');
      var lg = ctx.createLinearGradient(0, 0, 0, 256);
      lg.addColorStop(0.0, '#c81c14');
      lg.addColorStop(0.25, '#f2421e');
      lg.addColorStop(0.50, '#ff6e26');
      lg.addColorStop(0.75, '#f2421e');
      lg.addColorStop(1.0, '#b81812');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, 256, 256);
      // Ribbed lantern lines
      ctx.strokeStyle = 'rgba(130,18,12,0.34)';
      ctx.lineWidth = 3;
      for (var x = 16; x < 256; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 256);
        ctx.stroke();
      }
      // Golden top & bottom lantern collars
      ctx.fillStyle = '#f2c244';
      ctx.fillRect(0, 0, 256, 26);
      ctx.fillRect(0, 230, 256, 26);
      // Cute smiling cat faces on BOTH sides of the sphere wrap (x=64 and x=192)
      var faces = [64, 192];
      for (var fi = 0; fi < 2; fi++) {
        var fx = faces[fi];
        // Rosy cheeks
        I.ell2D(ctx, fx - 24, 140, 9, 6, 'rgba(255,220,120,0.55)');
        I.ell2D(ctx, fx + 24, 140, 9, 6, 'rgba(255,220,120,0.55)');
        // Happy arched eyes ^ ^
        ctx.strokeStyle = '#3c1208';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(fx - 16, 122, 8, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(fx + 16, 122, 8, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
        // Cute w mouth + whiskers
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(fx - 6, 138, 6, 0.1, Math.PI - 0.1);
        ctx.arc(fx + 6, 138, 6, 0.1, Math.PI - 0.1);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(fx - 34, 132); ctx.lineTo(fx - 48, 128);
        ctx.moveTo(fx - 34, 140); ctx.lineTo(fx - 48, 142);
        ctx.moveTo(fx + 34, 132); ctx.lineTo(fx + 48, 128);
        ctx.moveTo(fx + 34, 140); ctx.lineTo(fx + 48, 142);
        ctx.stroke();
      }
    })();
    suite.catLanternTex = I.configureColorTex(THREE, new THREE.CanvasTexture(lantC), true, maxAniso);

    mapTexSuiteCache = suite;
    return suite;
  }

  /* --------------------------------------------------- Shared Track Ribbon Helper */

  function extrudeRoadRibbon(I, samples, N, startIdx, bRoadMain, bStartRoad, vScale, filterFn) {
    var cEdge = [0.90, 0.89, 0.91];
    var cMid = [1.0, 1.0, 1.0];
    for (var i = 0; i < N; i++) {
      var fr0 = samples[i];
      var fr1 = samples[(i + 1) % N];
      var isStart = i === startIdx;
      var target = isStart ? bStartRoad : (filterFn ? filterFn(i, fr0) : bRoadMain);
      var v0 = isStart ? 0 : i * vScale;
      var v1 = isStart ? 1 : (i + 1) * vScale;
      var roadN = [(fr0.ux + fr1.ux) * 0.5, (fr0.uy + fr1.uy) * 0.5, (fr0.uz + fr1.uz) * 0.5];
      for (var cs = 0; cs < 8; cs++) {
        var uA = -1 + (cs * 2) / 8;
        var uB = -1 + ((cs + 1) * 2) / 8;
        I.pushQuadBuilder(
          target,
          slicePoint(fr0, uA), slicePoint(fr0, uB), slicePoint(fr1, uB), slicePoint(fr1, uA),
          [cs / 8, v0], [(cs + 1) / 8, v0], [(cs + 1) / 8, v1], [cs / 8, v1],
          cs === 0 ? cEdge : cMid,
          cs === 7 ? cEdge : cMid,
          cs === 7 ? cEdge : cMid,
          cs === 0 ? cEdge : cMid,
          roadN
        );
      }
    }
  }

  /* --------------------------------------------------- MAP 1: 《喵十一城》 (city-11) — Blender 5.3 High-Poly Route 1 */

  function createSunsetOceanMaterial(THREE, sunDirArr, fogHex, fogDensity) {
    var sDir = new THREE.Vector3(sunDirArr[0], sunDirArr[1], sunDirArr[2]).normalize();
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 },
        uSunDir: { value: sDir },
        uFogColor: { value: new THREE.Color(fogHex) },
        uFogDensity: { value: fogDensity },
      },
      vertexShader:
        'varying vec3 vWorldPos;\n' +
        'void main(){\n' +
        '  vec4 wp = modelMatrix * vec4(position, 1.0);\n' +
        '  vWorldPos = wp.xyz;\n' +
        '  gl_Position = projectionMatrix * viewMatrix * wp;\n' +
        '}\n',
      fragmentShader:
        'uniform float uTime;\n' +
        'uniform vec3 uSunDir;\n' +
        'uniform vec3 uFogColor;\n' +
        'uniform float uFogDensity;\n' +
        'varying vec3 vWorldPos;\n' +
        'void main(){\n' +
        '  vec2 p = vWorldPos.xz;\n' +
        '  float t = uTime;\n' +
        '  // Crisp multi-octave sunset ocean ripples with readable wave troughs\n' +
        '  float w1 = sin(p.x * 0.16 + p.y * 0.09 + t * 1.15) * 0.068;\n' +
        '  float w2 = cos(p.x * 0.34 - p.y * 0.24 + t * 1.65) * 0.048;\n' +
        '  float w3 = sin(p.x * 0.78 + p.y * 0.62 - t * 2.25) * 0.032;\n' +
        '  float w4 = cos(p.x * 1.55 - p.y * 1.25 + t * 2.90) * 0.022;\n' +
        '  float dx = w1 + w2 + w3 + w4;\n' +
        '  float dz = w1 * 0.65 - w2 * 1.15 + w3 * 0.88 - w4 * 0.92;\n' +
        '  vec3 N = normalize(vec3(dx, 1.0, dz));\n' +
        '  vec3 V = normalize(cameraPosition - vWorldPos);\n' +
        '  float NdotV = max(dot(N, V), 0.0);\n' +
        '  float fresnel = pow(1.0 - NdotV, 3.6);\n' +
        '  float rippleBand = smoothstep(-0.08, 0.09, dx + dz * 0.6);\n' +
        '  // True linear-space colors (OutputPass applies ACES + sRGB gamma)\n' +
        '  vec3 troughCol = vec3(0.016, 0.030, 0.052);\n' +
        '  vec3 midCol = vec3(0.058, 0.072, 0.094);\n' +
        '  vec3 skyCol = vec3(0.48, 0.23, 0.095);\n' +
        '  vec3 col = mix(troughCol, midCol, rippleBand * 0.72);\n' +
        '  col = mix(col, skyCol, clamp(0.14 + fresnel * 0.72, 0.0, 0.86));\n' +
        '  // Sparkling golden sunset glitter path pointing toward low left sun\n' +
        '  vec3 H = normalize(uSunDir + V);\n' +
        '  float NdotH = max(dot(N, H), 0.0);\n' +
        '  float broadGlow = pow(NdotH, 26.0) * 0.42;\n' +
        '  float sunGlint = pow(NdotH, 160.0) * 1.65;\n' +
        '  col += vec3(0.95, 0.48, 0.14) * broadGlow + vec3(1.45, 1.08, 0.56) * sunGlint;\n' +
        '  // Soft horizon sunset haze without washing out foreground waves\n' +
        '  float dist = length(cameraPosition - vWorldPos);\n' +
        '  float fogF = 1.0 - exp(-pow(dist * uFogDensity * 0.62, 2.0));\n' +
        '  col = mix(col, uFogColor * 0.88, clamp(fogF, 0.0, 0.76));\n' +
        '  gl_FragColor = vec4(col, 1.0);\n' +
        '}\n',
      fog: false,
    });
  }

  function buildCity11(THREE, scene, track, tex, localSculta, mTex, I) {
    var worldGroup = new THREE.Group();
    scene.add(worldGroup);

    var samples = track.samples;
    var N = track.sampleCount;
    var startIdx = normIndex(typeof track.startIndex === 'number' ? track.startIndex : 18, N);
    var castleGateIdx = normIndex(typeof track.castleGateIndex === 'number' ? track.castleGateIndex : Math.floor(N * 0.46), N);
    var clocktowerIdx = normIndex(typeof track.clocktowerIndex === 'number' ? track.clocktowerIndex : Math.floor(N * 0.84), N);

    // Find exact Boulevard Hero Castle Gate index (~z = -126 along city_start straight before right curve!)
    var heroGateIdx = normIndex(startIdx + 44, N);
    var bestHeroScore = 1e9;
    for (var hi = 0; hi < N; hi++) {
      var hs = samples[hi];
      if (hs.sec !== 'city_start') continue;
      var sc = Math.abs(hs.z - (-126)) + Math.abs(hs.x) * 2.5;
      if (sc < bestHeroScore) {
        bestHeroScore = sc;
        heroGateIdx = hi;
      }
    }

    var coastSet = {};
    if (Array.isArray(track.coastIndices)) {
      for (var ci = 0; ci < track.coastIndices.length; ci++) coastSet[normIndex(track.coastIndices[ci], N)] = true;
    }

    var glb = (typeof window !== 'undefined' && window.CatBoxGpGlb && window.CatBoxGpGlb.getCache)
      ? window.CatBoxGpGlb.getCache()
      : null;
    var hasGlbArch = Boolean(glb && glb.clocktower && glb.castleGate && glb.arcadeBay && glb.coastalKit);

    // Shared Upgraded PBR Material Palette for ALL Blender Gothic Architecture GLBs!
    var gothicGlbMats = null;
    if (hasGlbArch) {
      gothicGlbMats = {
        gothic_stone_main: new THREE.MeshStandardMaterial({
          color: 0xe6d4bc,
          map: mTex.gothicAshlarTex,
          normalMap: mTex.gothicAshlarNorm,
          normalScale: new THREE.Vector2(0.88, 0.88),
          roughness: 0.78,
          metalness: 0.04,
          envMapIntensity: 0.46,
        }),
        gothic_stone_trim: new THREE.MeshStandardMaterial({
          color: 0xf2e2cb,
          map: mTex.gothicAshlarTex,
          normalMap: mTex.gothicAshlarNorm,
          normalScale: new THREE.Vector2(0.64, 0.64),
          roughness: 0.70,
          metalness: 0.04,
          envMapIntensity: 0.50,
        }),
        gothic_stone_dark: new THREE.MeshStandardMaterial({
          color: 0x9c8b76,
          map: mTex.gothicAshlarTex,
          normalMap: mTex.gothicAshlarNorm,
          normalScale: new THREE.Vector2(0.92, 0.92),
          roughness: 0.84,
          metalness: 0.05,
          envMapIntensity: 0.36,
        }),
        gothic_roof_slate: new THREE.MeshStandardMaterial({
          color: 0x627494,
          map: mTex.slateRoofTex,
          normalMap: mTex.slateRoofNorm,
          normalScale: new THREE.Vector2(0.86, 0.86),
          roughness: 0.56,
          metalness: 0.14,
          envMapIntensity: 0.58,
        }),
        gothic_iron: new THREE.MeshStandardMaterial({
          color: 0x262b34,
          roughness: 0.34,
          metalness: 0.82,
          envMapIntensity: 0.92,
        }),
        gothic_gold: new THREE.MeshStandardMaterial({
          color: 0xf2c248,
          emissive: new THREE.Color(0x9a6214),
          emissiveIntensity: 0.24,
          roughness: 0.22,
          metalness: 0.86,
          envMapIntensity: 1.15,
        }),
        gothic_window_glow: new THREE.MeshStandardMaterial({
          color: 0xffd074,
          emissive: new THREE.Color(0xffae3c),
          emissiveIntensity: 1.55,
          roughness: 0.20,
          metalness: 0.04,
          toneMapped: false,
        }),
        gothic_clock_glow: new THREE.MeshStandardMaterial({
          color: 0xffe89e,
          emissive: new THREE.Color(0xffc64c),
          emissiveIntensity: 1.65,
          roughness: 0.18,
          metalness: 0.04,
          toneMapped: false,
        }),
        gothic_lamp_glow: new THREE.MeshStandardMaterial({
          color: 0xfff0b2,
          emissive: new THREE.Color(0xffcc52),
          emissiveIntensity: 2.05,
          roughness: 0.14,
          metalness: 0.02,
          toneMapped: false,
        }),
        gothic_banner_canvas: new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: mTex.bannerCity11Glb || mTex.bannerCity11,
          emissiveMap: mTex.bannerCity11Glb || mTex.bannerCity11,
          emissive: new THREE.Color(0xffe0a8),
          emissiveIntensity: 0.24,
          roughness: 0.44,
          metalness: 0.12,
          side: THREE.DoubleSide,
        }),
      };
    }

    function placeGlbInstance(srcNode, x, y, z, ry, sx, sy, sz, castShad) {
      if (!srcNode) return null;
      var inst = srcNode.clone(true);
      inst.position.set(x, y, z);
      inst.rotation.order = 'YXZ';
      inst.rotation.set(0, ry || 0, 0);
      inst.scale.set(sx || 1, sy || 1, sz || 1);
      inst.traverse(function (node) {
        if (node.isMesh) {
          var isGlowMesh = false;
          if (gothicGlbMats) {
            if (Array.isArray(node.material)) {
              node.material = node.material.map(function (m) {
                if (m && (m.name === 'gothic_clock_glow' || m.name === 'gothic_window_glow' || m.name === 'gothic_lamp_glow')) isGlowMesh = true;
                return (m && gothicGlbMats[m.name]) ? gothicGlbMats[m.name] : m;
              });
            } else if (node.material && gothicGlbMats[node.material.name]) {
              var nm = node.material.name;
              if (nm === 'gothic_clock_glow' || nm === 'gothic_window_glow' || nm === 'gothic_lamp_glow') isGlowMesh = true;
              node.material = gothicGlbMats[nm];
            }
          }
          // Disable shadow-receiving on self-illuminated clock/window/lamp glass to prevent shadow acne moire!
          node.castShadow = !isGlowMesh && castShad !== false;
          node.receiveShadow = !isGlowMesh;
          node.userData.sharedGlb = true;
        }
      });
      worldGroup.add(inst);
      return inst;
    }

    var bRoad = I.createGeoBuilder();
    var bStart = I.createGeoBuilder();
    var bSidewalk = I.createGeoBuilder();
    var bGothicFacade = I.createGeoBuilder();
    var bSlateRoof = I.createGeoBuilder();
    var bStone = I.createGeoBuilder();
    var bGold = I.createGeoBuilder();
    var bFoliage = I.createGeoBuilder();
    var bWater = I.createGeoBuilder();

    // 1. Extrude Fine-Grained Sunlit European Granite-Cobble Boulevard (vScale = 0.36 for crisp ~0.45m cobbles!)
    extrudeRoadRibbon(I, samples, N, startIdx, bRoad, bStart, 0.36, null);

    // 2. Massive Golden-Hour Coastal Ocean + Warm Stone City Terrace
    var wInfo = track.waterInfo || { x: 180, y: -1.2, z: -330, yaw: Math.PI * 0.5, width: 220, length: 420 };
    var waterY = typeof wInfo.y === 'number' ? wInfo.y : -1.2;
    // Ocean stretching generously West (-X) and North (-Z) to the golden horizon!
    I.pushQuadBuilder(
      bWater,
      [-760, waterY, -192], [860, waterY, -192], [860, waterY, -900], [-760, waterY, -900],
      [0, 0], [4, 0], [4, 3], [0, 3],
      [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1],
      [0, 1, 0]
    );
    I.pushQuadBuilder(
      bWater,
      [-760, waterY, 480], [-9.5, waterY, 480], [-9.5, waterY, -192], [-760, waterY, -192],
      [0, 0], [2, 0], [2, 3], [0, 3],
      [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1],
      [0, 1, 0]
    );
    // Warm sandstone city terrace floor beneath non-sea city areas
    I.pushQuadBuilder(
      bStone,
      [-10.5, -2.2, 540], [740, -2.2, 540], [740, -2.2, -205], [-10.5, -2.2, -205],
      [0, 0], [1, 0], [1, 1], [0, 1],
      [0.64, 0.56, 0.46], [0.64, 0.56, 0.46], [0.64, 0.56, 0.46], [0.64, 0.56, 0.46],
      [0, 1, 0]
    );

    // Extract Blender Coastal Kit named objects if ready
    var srcBalustrade = hasGlbArch ? glb.coastalKit.getObjectByName('BalustradeBay') : null;
    var srcGargoyle = hasGlbArch ? glb.coastalKit.getObjectByName('GargoyleCat') : null;
    var srcLamp = hasGlbArch ? glb.coastalKit.getObjectByName('VictorianLamp') : null;
    var srcLighthouse = hasGlbArch ? glb.coastalKit.getObjectByName('CoastalLighthouse') : null;

    var tmpM = new THREE.Matrix4();
    var tmpM2 = new THREE.Matrix4();
    var tmpS = new THREE.Matrix4();
    var tmpR = new THREE.Matrix4();
    var cSandT = [0.88, 0.80, 0.66];
    var cSandB = [0.66, 0.58, 0.48];
    var cViaDark = [0.58, 0.50, 0.42];

    // Clean European Red-White Chevron Racing Barricade (matches concept art right curb — zero yellow posts!)
    var chevPanelGeo = new THREE.BoxGeometry(2.65, 0.92, 0.14);
    var chevFrameGeo = new THREE.BoxGeometry(2.74, 0.10, 0.18);
    var chevLegGeo = new THREE.BoxGeometry(0.11, 1.06, 0.44);
    var chevPanelMat = new THREE.MeshStandardMaterial({
      map: mTex.city11ChevronTex,
      roughness: 0.42,
      metalness: 0.10,
      envMapIntensity: 0.65,
    });
    var chevIronMat = new THREE.MeshStandardMaterial({
      color: 0x3a3e46,
      roughness: 0.50,
      metalness: 0.65,
    });
    function placeCity11Chevron(x, y, z, ry) {
      var g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.order = 'YXZ';
      g.rotation.set(0, ry, 0);
      var p = new THREE.Mesh(chevPanelGeo, chevPanelMat);
      p.position.y = 0.68;
      p.castShadow = true;
      p.receiveShadow = true;
      g.add(p);
      var topRail = new THREE.Mesh(chevFrameGeo, chevIronMat);
      topRail.position.y = 1.15;
      g.add(topRail);
      for (var ls = -1; ls <= 1; ls += 2) {
        var leg = new THREE.Mesh(chevLegGeo, chevIronMat);
        leg.position.set(ls * 1.12, 0.53, 0);
        leg.castShadow = true;
        g.add(leg);
      }
      worldGroup.add(g);
    }

    // 3. Continuous Stone Curbs, Sidewalks, Seawall Skirt, Blender Balustrade + Gargoyle Cats + Victorian Lamps + Chevron Barriers!
    var balArcAccum = 0;
    var balBayCount = 0;
    var stepLen = track.stepLen || 3.0;

    for (var i = 0; i < N; i++) {
      var fr0 = samples[i];
      var fr1 = samples[(i + 1) % N];
      var sec0 = fr0.sec || 'city_start';
      var isCoastLeft = Boolean(coastSet[i]) || sec0 === 'city_coast' || sec0 === 'city_start';
      var v0 = i * 0.32;
      var v1 = (i + 1) * 0.32;

      for (var side = -1; side <= 1; side += 2) {
        var e0 = slicePoint(fr0, side);
        var e1 = slicePoint(fr1, side);
        var curbTop0 = [e0[0], e0[1] + 0.34, e0[2]];
        var curbTop1 = [e1[0], e1[1] + 0.34, e1[2]];
        var swW = (side === -1 && isCoastLeft) ? 2.45 : 3.2;
        var out0 = [e0[0] + fr0.rx * side * swW, e0[1] + 0.34, e0[2] + fr0.rz * side * swW];
        var out1 = [e1[0] + fr1.rx * side * swW, e1[1] + 0.34, e1[2] + fr1.rz * side * swW];

        if (side < 0) {
          I.pushQuadBuilder(bStone, e0, e1, curbTop1, curbTop0, [0, 0], [1, 0], [1, 1], [0, 1], cSandB, cSandB, cSandT, cSandT);
          I.pushQuadBuilder(bSidewalk, out0, curbTop0, curbTop1, out1, [0, v0], [1.4, v0], [1.4, v1], [0, v1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0, 1, 0]);
        } else {
          I.pushQuadBuilder(bStone, e1, e0, curbTop0, curbTop1, [0, 0], [1, 0], [1, 1], [0, 1], cSandB, cSandB, cSandT, cSandT);
          I.pushQuadBuilder(bSidewalk, curbTop0, out0, out1, curbTop1, [0, v0], [1.4, v0], [1.4, v1], [0, v1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0, 1, 0]);
        }

        // Solid Stone Seawall / Viaduct Skirt dropping cleanly into sea/ground
        var dropY = waterY - 1.6;
        if (fr0.y > 0.25 || fr1.y > 0.25 || (side === -1 && isCoastLeft)) {
          var bot0 = [out0[0], dropY, out0[2]];
          var bot1 = [out1[0], dropY, out1[2]];
          if (side < 0) {
            I.pushQuadBuilder(bStone, bot1, bot0, out0, out1, [0, 0], [1, 0], [1, 1], [0, 1], cViaDark, cViaDark, cSandB, cSandB);
          } else {
            I.pushQuadBuilder(bStone, bot0, bot1, out1, out0, [0, 0], [1, 0], [1, 1], [0, 1], cViaDark, cViaDark, cSandB, cSandB);
          }
        }
      }

      // Sculpted Blender Balustrade + Subdiv-2 Winged Gargoyle Cats on Left Coastal Seawall!
      if (isCoastLeft) {
        balArcAccum += stepLen;
        if (srcBalustrade) {
          if (balArcAccum >= 5.85) {
            balArcAccum -= 5.85;
            balBayCount++;
            var bOff = fr0.hw + 2.02;
            var bx = fr0.x - fr0.rx * bOff;
            var by = fr0.y + 0.34;
            var bz = fr0.z - fr0.rz * bOff;
            var balRy = -fr0.yaw + Math.PI * 0.5;
            placeGlbInstance(srcBalustrade, bx, by, bz, balRy, 1.0, 1.0, 1.0, true);
            // Perched Sculpted Limestone Winged Gargoyle Cat on every 2nd balustrade pier (~12m)!
            if (srcGargoyle && balBayCount % 2 === 1) {
              // Pier center sits at local X = -3.0 -> world offset along -tangent
              var px = bx - fr0.tx * 3.0;
              var pz = bz - fr0.tz * 3.0;
              // Face slightly inward toward the boulevard & camera (exact concept art pose!)
              placeGlbInstance(srcGargoyle, px, by + 1.48, pz, -fr0.yaw - Math.PI * 0.34, 1.06, 1.06, 1.06, true);
            }
          }
        } else {
          // Instant pre-GLB fallback stone rail
          var bOffF = fr0.hw + 2.02;
          I.pushOrientedBoxBuilder(
            bStone,
            fr0.x - fr0.rx * bOffF, fr0.y + 1.0, fr0.z - fr0.rz * bOffF,
            fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.52, 1.32, stepLen * 1.04, [0.84, 0.76, 0.64], 1
          );
        }
      } else if (sec0 === 'city_viaduct' || sec0 === 'city_uturn') {
        for (var pS = -1; pS <= 1; pS += 2) {
          if (circDist(i, castleGateIdx, N) <= 3 || isScOpen(track, i, pS)) continue;
          var pd0 = fr0.hw + 3.0;
          var pd1 = fr1.hw + 3.0;
          var px0 = fr0.x + fr0.rx * pS * pd0;
          var pz0 = fr0.z + fr0.rz * pS * pd0;
          var px1 = fr1.x + fr1.rx * pS * pd1;
          var pz1 = fr1.z + fr1.rz * pS * pd1;
          if (!isClearOfTrackStrict(samples, px0, pz0, 1.2) || !isClearOfTrackStrict(samples, px1, pz1, 1.2)) continue;
          pushSlopedStripBuilder(I, bStone, fr0, fr1, pS * pd0, pS * pd1, 0.34, 1.70, 0.68, [0.80, 0.72, 0.60], true, true);
        }
      }

      // Clean European Red-White Chevron Racing Barriers lining right coastal boulevard curb & outer turns!
      var onStartBoulevardRight = (sec0 === 'city_start' && fr0.z < 55 && fr0.z > -114 && i % 3 === 0);
      var onOuterTurn = (Math.abs(fr0.curvature) > 0.0085 && i % 2 === 0 && circDist(i, castleGateIdx, N) > 3 && circDist(i, heroGateIdx, N) > 3);
      if (onStartBoulevardRight) {
        var cbDistS = fr0.hw + 0.62;
        placeCity11Chevron(
          fr0.x + fr0.rx * cbDistS, fr0.y + 0.34, fr0.z + fr0.rz * cbDistS,
          -fr0.yaw - Math.PI * 0.5
        );
      } else if (onOuterTurn) {
        var outS = fr0.curvature > 0 ? -1 : 1;
        var cbDist = fr0.hw + 0.62;
        placeCity11Chevron(
          fr0.x + fr0.rx * outS * cbDist, fr0.y + 0.34, fr0.z + fr0.rz * outS * cbDist,
          -fr0.yaw + (outS < 0 ? Math.PI * 0.5 : -Math.PI * 0.5)
        );
      }

      // Blender 3-Globe Victorian Streetlamps lining promenade & boulevard!
      if (i % 10 === 2 && circDist(i, castleGateIdx, N) > 3 && circDist(i, heroGateIdx, N) > 3 && circDist(i, startIdx, N) > 1) {
        var lampSide = isCoastLeft ? -1 : (i % 20 === 2 ? -1 : 1);
        var lDist = fr0.hw + (lampSide === -1 && isCoastLeft ? 1.42 : 2.15);
        var lx = fr0.x + fr0.rx * lampSide * lDist;
        var ly = fr0.y + 0.34;
        var lz = fr0.z + fr0.rz * lampSide * lDist;
        if (srcLamp) {
          placeGlbInstance(srcLamp, lx, ly, lz, -fr0.yaw, 1.08, 1.08, 1.08, true);
        } else {
          placeSculta(THREE, worldGroup, localSculta, 'lamp', lx, ly, lz, fr0.yaw, 1.12, 1.12, 1.12, true);
        }
      }
    }

    // 4. Continuous True-3D Recessed Blender Gothic Stone Arcade Colonnades (`city11_arcade_bay.glb`)!
    if (hasGlbArch && glb.arcadeBay) {
      var arcadeSkip = {};
      var arcStep = 4; // 4 * ~3.0m = ~12.0m exact seamless tile width!
      for (var bi = 0; bi < N; bi += arcStep) {
        var bfr = samples[bi];
        var bsec = bfr.sec || 'city_start';
        if (circDist(bi, castleGateIdx, N) <= 5) continue;
        if (circDist(bi, heroGateIdx, N) <= 5) continue;
        if (circDist(bi, clocktowerIdx, N) <= 5) continue;

        // Right side continuously tiled along city_start & city_coast; both sides on inland city_plaza/city_uturn!
        var sides = (bsec === 'city_start' || bsec === 'city_coast') ? [1] : (bsec === 'city_plaza' ? [-1, 1] : [1]);
        for (var si = 0; si < sides.length; si++) {
          var bSide = sides[si];
          // Front colonnade sits at local Z = 0, building extends into local -Z = -9.5m!
          var frontDist = bfr.hw + 2.35;
          var cx = bfr.x + bfr.rx * bSide * frontDist;
          var cz = bfr.z + bfr.rz * bSide * frontDist;
          // Check building center (4.7m behind front face) clears all other road segments
          var midX = bfr.x + bfr.rx * bSide * (frontDist + 4.7);
          var midZ = bfr.z + bfr.rz * bSide * (frontDist + 4.7);
          if (!isClearOfTrack(samples, midX, midZ, 5.2, bi, 6)) continue;
          var bayRy = -bfr.yaw + (bSide > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
          // Slight graceful height rhythm along inland plaza, uniform grand colonnade along coastal boulevard
          var sy = (bsec === 'city_start') ? 1.02 : (0.96 + ((bi * 7 + si) % 3) * 0.06);
          placeGlbInstance(glb.arcadeBay, cx, bfr.y + 0.30, cz, bayRy, 1.02, sy, 1.0, true);
        }
      }
    }

    // 5. HERO LANDMARK 1A & 1B: Twin-Tower Gothic Castle Gate Viaducts (`city11_castle_gate.glb`)!
    //    1A: Right ahead on the Coastal Boulevard (`heroGateIdx`, framing the concept art vista!)
    //    1B: Classic Elevated Viaduct Gate (`castleGateIdx` on `city_viaduct`)
    if (hasGlbArch && glb.castleGate) {
      var gateIndices = [heroGateIdx, castleGateIdx];
      for (var gi = 0; gi < gateIndices.length; gi++) {
        var gFr = samples[gateIndices[gi]];
        placeGlbInstance(glb.castleGate, gFr.x, gFr.y - 0.15, gFr.z, -gFr.yaw, 1.02, 1.02, 1.02, true);
        // Add flanking Victorian 3-globe lamps just before the hero gate arch for warm depth!
        if (srcLamp && gi === 0) {
          var gL = gFr.hw + 1.8;
          placeGlbInstance(srcLamp, gFr.x - gFr.rx * gL + gFr.tx * 9.0, gFr.y + 0.34, gFr.z - gFr.rz * gL + gFr.tz * 9.0, -gFr.yaw, 1.02, 1.02, 1.02, true);
          placeGlbInstance(srcLamp, gFr.x + gFr.rx * gL + gFr.tx * 9.0, gFr.y + 0.34, gFr.z + gFr.rz * gL + gFr.tz * 9.0, -gFr.yaw, 1.02, 1.02, 1.02, true);
        }
      }
    }

    // 6. HERO LANDMARK 2: Monumental 48.5m Cat-Ear Gothic Bell Clocktower (`city11_clocktower.glb`)!
    //    Placed ahead-left of the Coastal Boulevard (exact concept art composition!) + warm coastal stone terrace & foliage!
    var heroCtX = -40.5;
    var heroCtY = -0.30;
    var heroCtZ = -106.0;
    if (hasGlbArch && glb.clocktower) {
      // Main Coastal Boulevard Hero Clocktower — eastern gothic nave face sits at X ~= -18.0m, well behind seawall & castleGate[0]!
      placeGlbInstance(glb.clocktower, heroCtX, heroCtY, heroCtZ, 0.16, 0.96, 0.96, 0.96, true);
      // Solid sandstone coastal bastion terrace supporting the Clocktower cleanly above the sunset sea (east edge = -15.0m <= -14.5m, top Y = +0.15m <= +0.20m)
      I.pushOrientedBoxBuilder(bStone, heroCtX + 5.5, waterY + 0.05, heroCtZ, 1, 0, 0, -1, 40.0, 2.6, 26.0, [0.78, 0.70, 0.58], 1);
      // Secondary Plaza Clocktower at `clocktowerIdx` so the south plaza lap return also has a grand silhouette
      var ctFr = samples[clocktowerIdx];
      var ctX2 = ctFr.x - ctFr.rx * (ctFr.hw + 20.0);
      var ctZ2 = ctFr.z - ctFr.rz * (ctFr.hw + 20.0);
      if (isClearOfTrackStrict(samples, ctX2, ctZ2, 14.0)) {
        placeGlbInstance(glb.clocktower, ctX2, ctFr.y - 0.3, ctZ2, -ctFr.yaw + Math.PI * 0.5, 0.85, 0.85, 0.85, true);
      }
    }

    // 7. Sculpted Craggy Sunset Cliff Headlands + Mediterranean Cypress Trees + Twin Blender Lighthouses!
    (function buildCoastalHeadlandsAndFoliage() {
      // Displace vertices on subdivided rock meshes for natural rugged coastal cliffs (ZERO smooth brown blobs!)
      function makeCraggyRockGeo(seed) {
        var g = new THREE.IcosahedronGeometry(1.0, 2);
        var pos = g.attributes.position;
        for (var vi = 0; vi < pos.count; vi++) {
          var vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
          var n1 = Math.sin(vx * 3.7 + seed) * Math.cos(vz * 3.1 - seed * 0.7);
          var n2 = Math.sin(vy * 5.2 + vx * 4.1 + seed * 1.9) * 0.14;
          var flatTop = vy > 0.35 ? 0.62 + (vy - 0.35) * 0.35 : (vy < -0.2 ? -0.35 : vy);
          var rScale = 0.88 + n1 * 0.16 + n2;
          pos.setXYZ(vi, vx * rScale, flatTop, vz * rScale);
        }
        g.computeVertexNormals();
        return g;
      }
      var rockA = makeCraggyRockGeo(1.3);
      var rockB = makeCraggyRockGeo(4.7);
      var cypressGeo = new THREE.ConeGeometry(1.0, 3.6, 8);
      var shrubGeo = new THREE.DodecahedronGeometry(1.0, 1);

      // Twin distant rocky coastal headlands + lighthouses framed cleanly in the open left sunset ocean!
      var headlands = [
        { x: -68,  z: -168, sx: 22, sy: 9.5, sz: 18, lh: true,  lhScale: 0.96, trees: true },
        { x: -124, z: -214, sx: 18, sy: 7.4, sz: 16, lh: true,  lhScale: 0.74, trees: true },
        { x: -92,  z: -190, sx: 12, sy: 4.5, sz: 11, lh: false, lhScale: 0.0,  trees: false },
        { x: -165, z: -260, sx: 28, sy: 8.5, sz: 22, lh: false, lhScale: 0.0,  trees: false },
        { x:  45,  z: -385, sx: 36, sy: 14.0, sz: 30, lh: false, lhScale: 0.0, trees: false },
      ];

      for (var h = 0; h < headlands.length; h++) {
        var hl = headlands[h];
        tmpM.makeTranslation(hl.x, waterY + hl.sy * 0.32, hl.z)
          .multiply(new THREE.Matrix4().makeScale(hl.sx, hl.sy, hl.sz));
        appendColoredGeo(THREE, I, bStone, h % 2 === 0 ? rockA : rockB, tmpM, [0.58, 0.52, 0.44]);

        var topY = waterY + hl.sy * 0.96;
        if (hl.trees) {
          for (var f = 0; f < 6; f++) {
            var fa = (f / 6) * TAU + h * 0.9;
            var frad = hl.sx * (0.28 + (f % 2) * 0.26);
            var tx = hl.x + Math.cos(fa) * frad;
            var tz = hl.z + Math.sin(fa) * frad;
            var th = 1.6 + (f % 3) * 0.65;
            tmpM.makeTranslation(tx, topY + th * 1.45, tz)
              .multiply(new THREE.Matrix4().makeScale(th * 0.85, th, th * 0.85));
            appendColoredGeo(THREE, I, bFoliage, cypressGeo, tmpM, f % 2 === 0 ? [0.24, 0.34, 0.20] : [0.30, 0.40, 0.22]);
          }
        }
        if (hl.lh && srcLighthouse) {
          placeGlbInstance(srcLighthouse, hl.x, topY - 0.5, hl.z, h * 0.9, hl.lhScale, hl.lhScale, hl.lhScale, true);
        }
      }

      // Slim, refined Mediterranean cypresses & low shrubs tucked cleanly beside the Clocktower base (ZERO ocean occlusion!)
      var ctTrees = [
        [-53.2, 0.1, -108, 1.35, 2.3],
        [-56.2, 0.1, -114, 1.15, 1.9],
        [-50.7, 0.1, -118, 1.25, 2.1],
        [-59.5, 0.0, -127, 1.40, 2.4],
      ];
      for (var tIdx = 0; tIdx < ctTrees.length; tIdx++) {
        var tr = ctTrees[tIdx];
        tmpM.makeTranslation(tr[0], tr[1] + tr[4] * 1.65, tr[2])
          .multiply(new THREE.Matrix4().makeScale(tr[3], tr[4], tr[3]));
        appendColoredGeo(THREE, I, bFoliage, cypressGeo, tmpM, tIdx % 2 === 0 ? [0.24, 0.35, 0.20] : [0.30, 0.40, 0.22]);
      }
      var lowShrubs = [
        [-41.5, 0.4, -108, 2.2, 1.1],
        [-45.0, 0.4, -112, 2.6, 1.3],
        [-22.0, 0.2, -104, 1.8, 0.95],
      ];
      for (var sIdx = 0; sIdx < lowShrubs.length; sIdx++) {
        var sb = lowShrubs[sIdx];
        tmpM.makeTranslation(sb[0], sb[1], sb[2]).multiply(new THREE.Matrix4().makeScale(sb[3], sb[4], sb[3]));
        appendColoredGeo(THREE, I, bFoliage, shrubGeo, tmpM, [0.28, 0.38, 0.21]);
      }

      rockA.dispose();
      rockB.dispose();
      cypressGeo.dispose();
      shrubGeo.dispose();
    })();

    // 8. Finalize PBR Sunlit Cobblestone Road, Stone Seawalls, Coastal Foliage & Animated Golden Sunset Ocean!
    var sunDirCity11 = [-0.76, 0.30, -0.58];
    var fogHexCity11 = 0xdca078;
    var fogDensCity11 = 0.00042;

    var roadMat = new THREE.MeshPhysicalMaterial({
      color: 0xdccab6,
      map: mTex.city11RoadTex,
      normalMap: mTex.city11RoadNorm,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughnessMap: mTex.city11RoadRough,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.06,
      clearcoat: 0.06,
      clearcoatRoughness: 0.38,
      envMapIntensity: 1.05,
    });
    var startMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0cfbc,
      map: mTex.city11StartTex,
      normalMap: mTex.city11RoadNorm,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: mTex.city11RoadRough,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.06,
      clearcoat: 0.06,
      clearcoatRoughness: 0.38,
      envMapIntensity: 1.00,
    });
    var sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xdccab4,
      map: tex.cobbleTex,
      normalMap: tex.cobbleNorm,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughness: 0.76,
      metalness: 0.04,
      envMapIntensity: 0.44,
    });
    var stoneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: mTex.gothicAshlarTex,
      normalMap: mTex.gothicAshlarNorm,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.36,
    });
    var foliageMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.32,
    });
    var oceanMat = createSunsetOceanMaterial(THREE, sunDirCity11, fogHexCity11, fogDensCity11);

    function addBuilt(b, mat, cs, rs) {
      var m = I.finalizeBuilderMesh(THREE, b, mat, cs, rs);
      if (m) worldGroup.add(m);
    }
    addBuilt(bRoad, roadMat, false, true);
    addBuilt(bStart, startMat, false, true);
    addBuilt(bSidewalk, sidewalkMat, false, true);
    addBuilt(bStone, stoneMat, true, true);
    addBuilt(bFoliage, foliageMat, true, true);
    addBuilt(bWater, oceanMat, false, false);

    var oceanTime = 0.0;
    return {
      group: worldGroup,
      theme: {
        skyKey: 'skySunset',
        bgHex: 0xe2a06e,
        bgIntensity: 1.04,
        envIntensity: 0.62,
        fogHex: fogHexCity11,
        fogDensity: fogDensCity11,
        hemiSky: 0x9aa8e8,
        hemiGround: 0x6e482e,
        hemiIntensity: 0.58,
        sunHex: 0xffc674,
        sunIntensity: 3.45,
        sunDir: sunDirCity11,
        exposure: 1.02,
        bloomStrength: 0.22,
        bloomRadius: 0.32,
        bloomThreshold: 1.18,
      },
      animate: function (dt) {
        oceanTime = (oceanTime + dt) % 1000.0;
        oceanMat.uniforms.uTime.value = oceanTime;
      },
      dispose: function () {
        if (gothicGlbMats) {
          var ks = Object.keys(gothicGlbMats);
          for (var ki = 0; ki < ks.length; ki++) {
            if (gothicGlbMats[ks[ki]] && gothicGlbMats[ks[ki]].dispose) gothicGlbMats[ks[ki]].dispose();
          }
        }
        chevPanelGeo.dispose();
        chevFrameGeo.dispose();
        chevLegGeo.dispose();
        chevPanelMat.dispose();
        chevIronMat.dispose();
      },
    };
  }

  /* --------------------------------------------------- MAP 2: 《秋喵山》 (akina-meow) */

  function buildAkinaMeow(THREE, scene, track, tex, localSculta, mTex, I) {
    var worldGroup = new THREE.Group();
    scene.add(worldGroup);

    var samples = track.samples;
    var N = track.sampleCount;
    var startIdx = normIndex(typeof track.startIndex === 'number' ? track.startIndex : 14, N);
    var tofuIdx = normIndex(typeof track.tofuShopIndex === 'number' ? track.tofuShopIndex : 25, N);
    var tunStart = normIndex(typeof track.tunnelStartIndex === 'number' ? track.tunnelStartIndex : Math.floor(N * 0.12), N);
    var tunEnd = normIndex(typeof track.tunnelEndIndex === 'number' ? track.tunnelEndIndex : Math.floor(N * 0.25), N);

    function inTunnelRange(idx) {
      if (tunStart <= tunEnd) return idx >= tunStart && idx <= tunEnd;
      return idx >= tunStart || idx <= tunEnd;
    }

    var hairpinSet = {};
    if (Array.isArray(track.hairpinIndices)) {
      for (var h = 0; h < track.hairpinIndices.length; h++) {
        var hp = normIndex(track.hairpinIndices[h], N);
        for (var off = -8; off <= 8; off++) hairpinSet[normIndex(hp + off, N)] = true;
      }
    }

    var bRoad = I.createGeoBuilder();
    var bStart = I.createGeoBuilder();
    var bGutter = I.createGeoBuilder();
    var bColor = I.createGeoBuilder();
    var bTunnelIn = I.createGeoBuilder();
    var bTunnelGlow = I.createGeoBuilder();
    var bCedarDark = I.createGeoBuilder();
    var bCedarMid = I.createGeoBuilder();
    var bTrunk = I.createGeoBuilder();
    var bChevL = I.createGeoBuilder();
    var bChevR = I.createGeoBuilder();
    var bValley = I.createGeoBuilder();

    // 1. Wet-Sheen Mountain Touge Asphalt
    extrudeRoadRibbon(I, samples, N, startIdx, bRoad, bStart, 0.18, null);

    // 2. Dramatic Glowing Moonlit Valley City Lights Plane (y = -18 far below cliffside!)
    I.pushQuadBuilder(
      bValley,
      [-760, -18.5, 760], [760, -18.5, 760], [760, -18.5, -760], [-760, -18.5, -760],
      [0, 0], [1, 0], [1, 1], [0, 1],
      [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1],
      [0, 1, 0]
    );

    // 3. Continuous Inner Concrete Drainage Gutter (`排水沟`), Mountain Cliff Skirts, Guardrails & Chevron Signs!
    var postGeo = new THREE.BoxGeometry(0.16, 1.18, 0.16);
    var signPoleGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.35, 6);
    var signBackGeo = new THREE.BoxGeometry(1.18, 1.18, 0.10);
    var signFaceGeo = new THREE.PlaneGeometry(1.14, 1.14);
    var rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
    var tmpM = new THREE.Matrix4();
    var tmpS = new THREE.Matrix4();
    var tmpR = new THREE.Matrix4();

    var cCliffTop = [0.22, 0.25, 0.28];
    var cCliffBot = [0.10, 0.13, 0.18];
    var cEmbTop = [0.20, 0.24, 0.26];
    var cEmbBot = [0.09, 0.12, 0.17];

    for (var i = 0; i < N; i++) {
      var fr0 = samples[i];
      var fr1 = samples[(i + 1) % N];
      var inTun = inTunnelRange(i);
      var sec0 = fr0.sec || 'akina_start';

      // Determine inner cliff/gutter side: left (-1) on summit & valley/climb, inner turn side in hairpins
      var gutterSide = sec0 === 'akina_hairpins' ? (fr0.curvature >= 0 ? 1 : -1) : -1;

      // Distinct Grey Concrete Inner Drainage Gutter (`排水沟`) right along the road edge!
      var ge0 = slicePoint(fr0, gutterSide);
      var ge1 = slicePoint(fr1, gutterSide);
      var go0 = [ge0[0] + fr0.rx * gutterSide * 1.25, ge0[1] - 0.06, ge0[2] + fr0.rz * gutterSide * 1.25];
      var go1 = [ge1[0] + fr1.rx * gutterSide * 1.25, ge1[1] - 0.06, ge1[2] + fr1.rz * gutterSide * 1.25];
      var gIn0 = [ge0[0], ge0[1] + 0.02, ge0[2]];
      var gIn1 = [ge1[0], ge1[1] + 0.02, ge1[2]];
      var gv0 = i * 0.65, gv1 = (i + 1) * 0.65;
      if (gutterSide < 0) {
        I.pushQuadBuilder(bGutter, go0, gIn0, gIn1, go1, [0, gv0], [1, gv0], [1, gv1], [0, gv1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0, 1, 0]);
      } else {
        I.pushQuadBuilder(bGutter, gIn0, go0, go1, gIn1, [0, gv0], [1, gv0], [1, gv1], [0, gv1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0, 1, 0]);
      }

      // Solid Mountain Embankment Retaining Skirt dropping deep beneath EVERY road segment (30m vertical drop!)
      for (var eSide = -1; eSide <= 1; eSide += 2) {
        var re0 = slicePoint(fr0, eSide);
        var re1 = slicePoint(fr1, eSide);
        var rim0 = [re0[0] + fr0.rx * eSide * 1.35, re0[1] - 0.08, re0[2] + fr0.rz * eSide * 1.35];
        var rim1 = [re1[0] + fr1.rx * eSide * 1.35, re1[1] - 0.08, re1[2] + fr1.rz * eSide * 1.35];
        var dropD = Math.max(12.0, fr0.y + 18.0);
        var flare = 5.5;
        var base0 = [rim0[0] + fr0.rx * eSide * flare, rim0[1] - dropD, rim0[2] + fr0.rz * eSide * flare];
        var base1 = [rim1[0] + fr1.rx * eSide * flare, rim1[1] - dropD, rim1[2] + fr1.rz * eSide * flare];
        if (eSide < 0) {
          I.pushQuadBuilder(bColor, base1, base0, rim0, rim1, [0, 0], [1, 0], [1, 1], [0, 1], cEmbBot, cEmbBot, cEmbTop, cEmbTop);
        } else {
          I.pushQuadBuilder(bColor, base0, base1, rim1, rim0, [0, 0], [1, 0], [1, 1], [0, 1], cEmbBot, cEmbBot, cEmbTop, cEmbTop);
        }

        // Weathered Red-and-White Steel Touge Guardrails outside tunnel!
        if (!inTun) {
          var isTofuGap = (eSide === -1 && circDist(i, tofuIdx, N) <= 3) || isScOpen(track, i, eSide);
          if (!isTofuGap) {
            var iNext = (i + 1) % N;
            var iPrev = (i + N - 1) % N;
            var sec1 = fr1.sec || 'akina_start';
            var gutterSide1 = sec1 === 'akina_hairpins' ? (fr1.curvature >= 0 ? 1 : -1) : -1;
            var grOff0 = fr0.hw + (eSide === gutterSide ? 1.32 : 0.42);
            var grOff1 = fr1.hw + (eSide === gutterSide1 ? 1.32 : 0.42);
            var gx0 = fr0.x + fr0.rx * eSide * grOff0, gz0 = fr0.z + fr0.rz * eSide * grOff0;
            var capS = inTunnelRange(iPrev) || (eSide === -1 && circDist(iPrev, tofuIdx, N) <= 3) || isScOpen(track, iPrev, eSide);
            var capE = inTunnelRange(iNext) || (eSide === -1 && circDist(iNext, tofuIdx, N) <= 3) || isScOpen(track, iNext, eSide);
            // Classic Japanese weathered red/white alternating sloped touge guardrail beams (zero stair-stepping!)
            var railCol = (i % 2 === 0) ? [0.84, 0.24, 0.18] : [0.88, 0.86, 0.80];
            pushSlopedStripBuilder(I, bColor, fr0, fr1, eSide * grOff0, eSide * grOff1, 0.69, 1.03, 0.18, railCol, capS, capE);
            pushSlopedStripBuilder(I, bColor, fr0, fr1, eSide * grOff0, eSide * grOff1, 0.40, 0.52, 0.14, [0.56, 0.60, 0.64], capS, capE);
            if (i % 2 === 0) {
              tmpM.makeRotationY(-fr0.yaw);
              tmpM.setPosition(gx0, fr0.y + 0.54, gz0);
              appendColoredGeo(THREE, I, bColor, postGeo, tmpM, [0.52, 0.56, 0.62]);
            }
          }
        }
      }

      // Inner rocky cliff bank rising cleanly beside `akina_start` & `akina_climb` (strict clearance outside guardrail!)
      if (!inTun && (sec0 === 'akina_start' || sec0 === 'akina_climb') && i % 3 === 0 && circDist(i, tofuIdx, N) > 4) {
        var rSc = 3.2 + hash01(i * 17) * 2.4;
        var rDist = fr0.hw + rSc * 1.35 + 2.6 + hash01(i * 11) * 2.2;
        var rx = fr0.x - fr0.rx * rDist;
        var rz = fr0.z - fr0.rz * rDist;
        if (isClearOfTrackStrict(samples, rx, rz, rSc * 1.35 + 1.8)) {
          tmpM.makeTranslation(rx, fr0.y + rSc * 0.45, rz)
            .multiply(new THREE.Matrix4().makeRotationY(hash01(i * 23) * TAU))
            .multiply(new THREE.Matrix4().makeScale(rSc * 1.1, rSc * 0.95, rSc * 1.25));
          appendColoredGeo(THREE, I, bColor, rockGeo, tmpM, cCliffTop);
        }
      }

      // Glowing Yellow/Black `<` Cat-Paw Chevron Turn Reflector Signs along Hairpins & Sharp Curves!
      if (!inTun && (hairpinSet[i] || Math.abs(fr0.curvature) > 0.0105) && i % 2 === 0) {
        var turnRight = fr0.curvature >= 0;
        var outSide = turnRight ? -1 : 1;
        var sgOff = fr0.hw + 1.05;
        var sx = fr0.x + fr0.rx * outSide * sgOff;
        var sz = fr0.z + fr0.rz * outSide * sgOff;
        // Face approaching racers (local +Z points backward along track!)
        var sgYaw = fr0.yaw + outSide * 0.24;
        var sgMat = new THREE.Matrix4().makeRotationY(-sgYaw);
        sgMat.setPosition(sx, fr0.y, sz);

        tmpM.copy(sgMat).multiply(tmpS.makeTranslation(0, 1.15, 0));
        appendColoredGeo(THREE, I, bColor, signPoleGeo, tmpM, [0.46, 0.50, 0.56]);
        tmpM.copy(sgMat).multiply(tmpS.makeTranslation(0, 2.35, -0.04));
        appendColoredGeo(THREE, I, bColor, signBackGeo, tmpM, [0.16, 0.18, 0.22]);
        tmpM.copy(sgMat).multiply(tmpS.makeTranslation(0, 2.35, 0.04));
        I.appendGeoToBuilder(THREE, turnRight ? bChevR : bChevL, signFaceGeo, tmpM);
      }

      // Occasional Warm Sodium Touge Streetlamps on straights & hairpin exits (odd index & wider offset -> zero chevron overlap!)
      if (!inTun && i % 10 === 5 && circDist(i, tofuIdx, N) > 3) {
        var lmS = sec0 === 'akina_hairpins' ? (fr0.curvature >= 0 ? -1 : 1) : 1;
        var lmD = fr0.hw + 2.15;
        var lmX = fr0.x + fr0.rx * lmS * lmD;
        var lmZ = fr0.z + fr0.rz * lmS * lmD;
        if (isClearOfTrackStrict(samples, lmX, lmZ, 1.2)) {
          placeSculta(
            THREE, worldGroup, localSculta, 'lamp',
            lmX, fr0.y, lmZ,
            fr0.yaw + (lmS < 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
            1.15, 1.18, 1.15, true
          );
        }
      }
    }

    postGeo.dispose(); signPoleGeo.dispose(); signBackGeo.dispose(); signFaceGeo.dispose();

    // 4. HERO LANDMARK 1: `藤原喵豆腐店` (`tofuShopIndex`) + Warm Sodium PointLight!
    (function buildTofuShop() {
      var tfFr = samples[tofuIdx];
      var tfSide = -1; // Left side of summit road just like concept_map3_akina!
      var tfW = 11.4, tfH = 8.4, tfD = 7.4;
      var distOut = tfFr.hw + 5.8;
      var tx = tfFr.x + tfFr.rx * tfSide * distOut;
      var tz = tfFr.z + tfFr.rz * tfSide * distOut;
      var ty = tfFr.y - 0.1;
      var tyaw = tfFr.yaw - Math.PI * 0.5; // local +Z faces +Right toward road!

      var shopGrp = new THREE.Group();
      shopGrp.position.set(tx, ty, tz);
      shopGrp.rotation.order = 'YXZ';
      shopGrp.rotation.set(0, -tyaw, 0);

      var woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.86, metalness: 0.04 });
      var kawaraMat = new THREE.MeshStandardMaterial({
        map: mTex.slateRoofTex,
        normalMap: mTex.slateRoofNorm,
        normalScale: new THREE.Vector2(0.92, 0.92),
        color: 0x546072,
        roughness: 0.64,
        metalness: 0.14,
      });
      var tofuFacMat = new THREE.MeshStandardMaterial({
        map: mTex.facadeTofu.map,
        normalMap: mTex.facadeTofu.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        emissiveMap: mTex.facadeTofu.emissiveMap,
        emissive: new THREE.Color(0xffc45a),
        emissiveIntensity: 1.25,
        roughness: 0.72,
        metalness: 0.04,
      });

      // Main 2-story timber building body
      var bodyM = new THREE.Mesh(new THREE.BoxGeometry(tfW, tfH, tfD), woodDarkMat);
      bodyM.position.set(0, tfH * 0.5, 0);
      bodyM.castShadow = true;
      bodyM.receiveShadow = true;
      shopGrp.add(bodyM);

      // 1:1 Front Nano Banana `facadeTofu` (`藤原喵豆腐店` + glowing golden shoji + cat lanterns!)
      var facM = new THREE.Mesh(new THREE.PlaneGeometry(tfW, tfH), tofuFacMat);
      facM.position.set(0, tfH * 0.5, tfD * 0.5 + 0.04);
      shopGrp.add(facM);

      // Traditional Japanese Pitched Kawara Tile Gable Roof + Lower Porch Eaves Overhang
      var roofPitch = 0.44;
      var roofSlopeGeo = new THREE.BoxGeometry(tfW + 2.0, 0.28, 5.2);
      var rFront = new THREE.Mesh(roofSlopeGeo, kawaraMat);
      rFront.position.set(0, tfH + 1.02, 2.22);
      rFront.rotation.x = roofPitch;
      rFront.castShadow = true;
      shopGrp.add(rFront);
      var rBack = new THREE.Mesh(roofSlopeGeo, kawaraMat);
      rBack.position.set(0, tfH + 1.02, -2.22);
      rBack.rotation.x = -roofPitch;
      rBack.castShadow = true;
      shopGrp.add(rBack);
      // Roof ridge beam
      var ridgeM = new THREE.Mesh(new THREE.BoxGeometry(tfW + 2.2, 0.42, 0.52), kawaraMat);
      ridgeM.position.set(0, tfH + 2.22, 0);
      shopGrp.add(ridgeM);
      // Lower storefront awning overhang
      var eavesM = new THREE.Mesh(new THREE.BoxGeometry(tfW + 0.8, 0.18, 1.55), kawaraMat);
      eavesM.position.set(0, 3.25, tfD * 0.5 + 0.68);
      eavesM.rotation.x = 0.34;
      eavesM.castShadow = true;
      shopGrp.add(eavesM);

      // Warm Sodium PointLight pouring golden light from `藤原喵豆腐店` onto the wet road!
      var shopLight = new THREE.PointLight(0xffb452, 16.0, 38.0, 1.55);
      shopLight.position.set(0, 4.6, tfD * 0.5 + 3.2);
      shopGrp.add(shopLight);

      worldGroup.add(shopGrp);
      // Tofu delivery crates beside shop
      placeSculta(
        THREE, worldGroup, localSculta, 'crates',
        tfFr.x - tfFr.rx * (tfFr.hw + 2.2) + tfFr.tx * 5.2, tfFr.y, tfFr.z - tfFr.rz * (tfFr.hw + 2.2) + tfFr.tz * 5.2,
        tfFr.yaw + 0.2, 0.95, 0.95, 0.95, true
      );
    })();

    // 5. HERO LANDMARK 2: Continuous Glowing Cat-Ear Mountain Highway Tunnel (`tunnelStartIndex..tunnelEndIndex`)!
    (function buildCatEarTunnel() {
      var tunIndices = [];
      var cur = tunStart;
      for (var guard = 0; guard < N; guard++) {
        tunIndices.push(cur);
        if (cur === tunEnd) break;
        cur = (cur + 1) % N;
      }
      if (tunIndices.length < 3) return;

      var archSegs = 12;
      var wallH = 2.6;
      var archH = 7.4; // total crown height = 10.0m above road!
      var shellThick = 1.65;
      var cInBot = [0.42, 0.44, 0.48];
      var cInTop = [0.68, 0.64, 0.58];
      var cOutMount = [0.16, 0.20, 0.22];

      function archPt(fr, ang, rAdd, yAdd) {
        var r = fr.hw + 0.75 + (rAdd || 0);
        var u = -Math.cos(ang) * r;
        var y = wallH + Math.sin(ang) * (archH + (yAdd || 0));
        return [fr.x + fr.rx * u, fr.y + y, fr.z + fr.rz * u];
      }

      for (var ti = 0; ti < tunIndices.length - 1; ti++) {
        var fr0 = samples[tunIndices[ti]];
        var fr1 = samples[tunIndices[ti + 1]];
        var tv0 = ti * 0.35;
        var tv1 = (ti + 1) * 0.35;

        // Vertical lower tunnel side walls (y: 0 -> wallH)
        for (var ws = -1; ws <= 1; ws += 2) {
          var r0 = fr0.hw + 0.75, r1 = fr1.hw + 0.75;
          var b0 = [fr0.x + fr0.rx * ws * r0, fr0.y - 0.3, fr0.z + fr0.rz * ws * r0];
          var b1 = [fr1.x + fr1.rx * ws * r1, fr1.y - 0.3, fr1.z + fr1.rz * ws * r1];
          var t0 = [fr0.x + fr0.rx * ws * r0, fr0.y + wallH, fr0.z + fr0.rz * ws * r0];
          var t1 = [fr1.x + fr1.rx * ws * r1, fr1.y + wallH, fr1.z + fr1.rz * ws * r1];
          if (ws < 0) {
            I.pushQuadBuilder(bTunnelIn, b0, b1, t1, t0, [0, tv0], [0, tv1], [0.2, tv1], [0.2, tv0], cInBot, cInBot, cInTop, cInTop);
          } else {
            I.pushQuadBuilder(bTunnelIn, b1, b0, t0, t1, [0, tv1], [0, tv0], [0.2, tv0], [0.2, tv1], cInBot, cInBot, cInTop, cInTop);
          }
          // Outer mountain shell walls
          var ob0 = [fr0.x + fr0.rx * ws * (r0 + shellThick), fr0.y - 3.0, fr0.z + fr0.rz * ws * (r0 + shellThick)];
          var ob1 = [fr1.x + fr1.rx * ws * (r1 + shellThick), fr1.y - 3.0, fr1.z + fr1.rz * ws * (r1 + shellThick)];
          var ot0 = [fr0.x + fr0.rx * ws * (r0 + shellThick), fr0.y + wallH, fr0.z + fr0.rz * ws * (r0 + shellThick)];
          var ot1 = [fr1.x + fr1.rx * ws * (r1 + shellThick), fr1.y + wallH, fr1.z + fr1.rz * ws * (r1 + shellThick)];
          if (ws < 0) {
            I.pushQuadBuilder(bColor, ob1, ob0, ot0, ot1, [0, 0], [1, 0], [1, 1], [0, 1], cOutMount, cOutMount, cOutMount, cOutMount);
          } else {
            I.pushQuadBuilder(bColor, ob0, ob1, ot1, ot0, [0, 0], [1, 0], [1, 1], [0, 1], cOutMount, cOutMount, cOutMount, cOutMount);
          }
        }

        // Curved semicircular concrete vault (inner face + outer mountain earth shell!)
        for (var as = 0; as < archSegs; as++) {
          var a0 = (as / archSegs) * Math.PI;
          var a1 = ((as + 1) / archSegs) * Math.PI;
          var p0 = archPt(fr0, a0, 0, 0);
          var p1 = archPt(fr1, a0, 0, 0);
          var p2 = archPt(fr1, a1, 0, 0);
          var p3 = archPt(fr0, a1, 0, 0);
          // Inward-facing vault quad
          I.pushQuadBuilder(bTunnelIn, p0, p1, p2, p3, [as / archSegs, tv0], [as / archSegs, tv1], [(as + 1) / archSegs, tv1], [(as + 1) / archSegs, tv0], cInTop, cInTop, cInTop, cInTop);

          // Outward-facing thick mountain/concrete shell
          var op0 = archPt(fr0, a0, shellThick, shellThick);
          var op1 = archPt(fr1, a0, shellThick, shellThick);
          var op2 = archPt(fr1, a1, shellThick, shellThick);
          var op3 = archPt(fr0, a1, shellThick, shellThick);
          I.pushQuadBuilder(bColor, op0, op3, op2, op1, [0, 0], [1, 0], [1, 1], [0, 1], cOutMount, cOutMount, cOutMount, cOutMount);
        }

        // Glowing Warm Sodium-Orange Overhead Tunnel Light Strips along ceiling!
        for (var lIdx = 0; lIdx < 2; lIdx++) {
          var la0 = lIdx === 0 ? Math.PI * 0.36 : Math.PI * 0.59;
          var la1 = la0 + Math.PI * 0.05;
          var lp0 = archPt(fr0, la0, -0.14, -0.14);
          var lp1 = archPt(fr1, la0, -0.14, -0.14);
          var lp2 = archPt(fr1, la1, -0.14, -0.14);
          var lp3 = archPt(fr0, la1, -0.14, -0.14);
          I.pushQuadBuilder(bTunnelGlow, lp0, lp1, lp2, lp3, [0, 0], [1, 0], [1, 1], [0, 1], [1.0, 0.72, 0.24], [1.0, 0.72, 0.24], [1.0, 0.72, 0.24], [1.0, 0.72, 0.24]);
        }
      }

      // 3 Warm Sodium PointLights illuminating tunnel interior & entrance/exit glow!
      var lightFracs = [0.16, 0.50, 0.84];
      for (var li = 0; li < lightFracs.length; li++) {
        var lfr = samples[tunIndices[Math.floor(tunIndices.length * lightFracs[li])]];
        var tl = new THREE.PointLight(0xffa438, 18.0, 44.0, 1.5);
        tl.position.set(lfr.x, lfr.y + 7.2, lfr.z);
        worldGroup.add(tl);
      }

      // Monumental Sculpted Concrete Cat-Ear Portals at Entrance & Exit (`concept_map3_akina` right!)
      var portalEnds = [
        { idx: tunIndices[0], flip: 0 },
        { idx: tunIndices[tunIndices.length - 1], flip: Math.PI },
      ];
      var earOutGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 2.75, 4.8), {
        depth: 1.55, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelSegments: 2,
      });
      earOutGeo.translate(0, 0, -0.78);
      var earInGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 1.65, 2.95), { depth: 1.66, bevelEnabled: false });
      earInGeo.translate(0, 0.42, -0.83);

      var wingWallGeo = new THREE.BoxGeometry(3.4, 11.4, 2.2);
      var archRimBoxGeo = new THREE.BoxGeometry(2.50, 1.35, 2.25);

      for (var pe = 0; pe < 2; pe++) {
        var pfr = samples[portalEnds[pe].idx];
        var pMat = new THREE.Matrix4().makeRotationY(-pfr.yaw + portalEnds[pe].flip);
        pMat.setPosition(pfr.x, pfr.y, pfr.z);
        var cPort = [0.58, 0.60, 0.64];
        var cPortIn = [0.34, 0.36, 0.42];
        var spanR = pfr.hw + 1.55;

        // Heavy concrete flanking portal piers
        for (var ps = -1; ps <= 1; ps += 2) {
          tmpM.copy(pMat).multiply(tmpS.makeTranslation(ps * (spanR + 1.0), 5.2, 0));
          appendColoredGeo(THREE, I, bColor, wingWallGeo, tmpM, cPort);
        }
        // Thick sculpted concrete portal arch brow ring (exact ellipse tangent alignment!)
        var archA = spanR + 0.25;
        var archB = archH + 0.85;
        for (var ar = 0; ar < 14; ar++) {
          var ang = (ar + 0.5) / 14 * Math.PI;
          var ax = -Math.cos(ang) * archA;
          var ay = wallH + Math.sin(ang) * archB;
          var tanAng = Math.atan2(Math.cos(ang) * archB, Math.sin(ang) * archA);
          tmpM.copy(pMat).multiply(tmpS.makeTranslation(ax, ay, 0)).multiply(tmpR.makeRotationZ(tanAng));
          appendColoredGeo(THREE, I, bColor, archRimBoxGeo, tmpM, cPort);
        }
        // Giant Sculpted Concrete Cat-Ears perched atop BOTH Tunnel Portals!
        for (var es = -1; es <= 1; es += 2) {
          tmpM.copy(pMat)
            .multiply(tmpS.makeTranslation(es * 5.8, wallH + archH - 0.15, 0))
            .multiply(tmpR.makeRotationZ(-es * 0.34));
          appendColoredGeo(THREE, I, bColor, earOutGeo, tmpM, [0.64, 0.66, 0.70]);
          appendColoredGeo(THREE, I, bColor, earInGeo, tmpM, cPortIn);
        }
      }
      earOutGeo.dispose(); earInGeo.dispose(); wingWallGeo.dispose(); archRimBoxGeo.dispose();
    })();

    // 6. Misty Dark-Emerald Japanese Cedar & Pine Forest + Mountain Ridges (strict `isClearOfTrack`!)
    (function buildCedarForest() {
      var trunkGeo = new THREE.CylinderGeometry(0.28, 0.46, 5.2, 6);
      var coneA = new THREE.ConeGeometry(3.2, 6.2, 7);
      var coneB = new THREE.ConeGeometry(2.5, 5.6, 7);
      var coneC = new THREE.ConeGeometry(1.75, 4.8, 7);

      function pushCedar(x, y, z, sc, darkVariant) {
        var bTarget = darkVariant ? bCedarDark : bCedarMid;
        var tint = darkVariant ? [0.10, 0.22, 0.19] : [0.14, 0.30, 0.23];
        tmpM.makeTranslation(x, y + 2.4 * sc, z).multiply(tmpS.makeScale(sc, sc, sc));
        appendColoredGeo(THREE, I, bTrunk, trunkGeo, tmpM, [0.22, 0.17, 0.14]);
        tmpM.makeTranslation(x, y + 6.2 * sc, z).multiply(tmpS.makeScale(sc, sc, sc));
        appendColoredGeo(THREE, I, bTarget, coneA, tmpM, tint);
        tmpM.makeTranslation(x, y + 9.6 * sc, z).multiply(tmpS.makeScale(sc, sc, sc));
        appendColoredGeo(THREE, I, bTarget, coneB, tmpM, [tint[0] * 1.12, tint[1] * 1.14, tint[2] * 1.12]);
        tmpM.makeTranslation(x, y + 12.6 * sc, z).multiply(tmpS.makeScale(sc, sc, sc));
        appendColoredGeo(THREE, I, bTarget, coneC, tmpM, [tint[0] * 1.24, tint[1] * 1.26, tint[2] * 1.24]);
      }

      for (var ti = 0; ti < N; ti += 3) {
        if (inTunnelRange(ti)) continue;
        var fr = samples[ti];
        for (var side = -1; side <= 1; side += 2) {
          if (side === -1 && circDist(ti, tofuIdx, N) <= 4) continue;
          var tSc = 0.85 + hash01(ti * 19 + side) * 0.72;
          var crownR = 3.2 * tSc;
          var isValleyOverlook = (fr.sec === 'akina_start' && side === 1) || (fr.sec === 'akina_valley' && side === -1);
          var dOff = fr.hw + Math.max(isValleyOverlook ? 9.5 : 6.5, crownR + 2.4) + hash01(ti * 13 + side * 7) * 14.0;
          var tx = fr.x + fr.rx * side * dOff;
          var tz = fr.z + fr.rz * side * dOff;
          if (!isClearOfTrackStrict(samples, tx, tz, crownR + 2.0)) continue;
          // Lower cedars slightly down the cliff drop-off side so valley city lights stay panoramic!
          var treeBaseY = isValleyOverlook ? (fr.y - 7.8) : (fr.y - 1.2);
          pushCedar(tx, treeBaseY, tz, tSc, (Math.floor(ti / 3) + (side > 0 ? 1 : 0)) % 2 === 0);
        }
      }

      // Organic Misty Rolling Japanese Mountain Ridges ringing the night horizon (guaranteed 0m track intrusion!)
      var peakGeo = new THREE.SphereGeometry(1.0, 16, 12, 0, TAU, 0, Math.PI * 0.56);
      var bnd = track.bounds || { minX: -240, maxX: 180, minZ: -260, maxZ: 200 };
      var cx = (bnd.minX + bnd.maxX) * 0.5;
      var cz = (bnd.minZ + bnd.maxZ) * 0.5;
      for (var pk = 0; pk < 18; pk++) {
        var ang = (pk / 18) * TAU + 0.15;
        var isVista = Math.cos(ang) > 0.3 && Math.sin(ang) > -0.4 && Math.sin(ang) < 0.6;
        var ph = (isVista ? 46 : 92) + hash01(pk * 23) * 52;
        var pr = 115 + hash01(pk * 29) * 65;
        var safePk = placeSafeHorizonDome(samples, cx, cz, ang, 330 + hash01(pk * 17) * 110, pr, pr, 80 + hash01(pk * 17) * 45, []);
        tmpM.makeTranslation(safePk.x, -28, safePk.z).multiply(new THREE.Matrix4().makeScale(pr, ph, pr * 0.88));
        appendColoredGeo(THREE, I, bColor, peakGeo, tmpM, [0.11, 0.17, 0.27]);
      }

      trunkGeo.dispose(); coneA.dispose(); coneB.dispose(); coneC.dispose();
      peakGeo.dispose(); rockGeo.dispose();
    })();

    // 7. Finalize Merged PBR Meshes
    var roadMat = new THREE.MeshStandardMaterial({
      color: 0x525864,
      map: mTex.akinaRoadTex,
      normalMap: mTex.akinaRoadNorm,
      normalScale: new THREE.Vector2(0.85, 0.85),
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.14,
      envMapIntensity: 0.62,
    });
    var startMat = new THREE.MeshStandardMaterial({
      color: 0x626874,
      map: mTex.akinaStartTex,
      normalMap: mTex.akinaRoadNorm,
      normalScale: new THREE.Vector2(0.75, 0.75),
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.14,
      envMapIntensity: 0.58,
    });
    var gutterMat = new THREE.MeshStandardMaterial({
      color: 0x868c96,
      map: mTex.akinaGutterTex,
      roughness: 0.86,
      metalness: 0.08,
      envMapIntensity: 0.26,
    });
    var colorMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.10,
      envMapIntensity: 0.30,
    });
    var tunnelInMat = new THREE.MeshStandardMaterial({
      color: 0x908a82,
      map: tex.roadConcTex,
      normalMap: tex.roadConcNorm,
      normalScale: new THREE.Vector2(0.75, 0.75),
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.05,
    });
    var tunnelGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffc668,
      emissive: new THREE.Color(0xffaa38),
      emissiveIntensity: 1.85,
      roughness: 0.20,
      metalness: 0.05,
      toneMapped: false,
    });
    var cedarDarkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.90, metalness: 0.02 });
    var cedarMidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 });
    var trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.02 });
    var chevLMat = new THREE.MeshStandardMaterial({
      map: mTex.chevronLeftTex,
      emissiveMap: mTex.chevronLeftTex,
      emissive: new THREE.Color(0xffc824),
      emissiveIntensity: 1.25,
      roughness: 0.36,
      metalness: 0.12,
    });
    var chevRMat = new THREE.MeshStandardMaterial({
      map: mTex.chevronRightTex,
      emissiveMap: mTex.chevronRightTex,
      emissive: new THREE.Color(0xffc824),
      emissiveIntensity: 1.25,
      roughness: 0.36,
      metalness: 0.12,
    });
    var valleyMat = new THREE.MeshStandardMaterial({
      map: mTex.akinaValleyTex,
      emissiveMap: mTex.akinaValleyTex,
      emissive: new THREE.Color(0xffd088),
      emissiveIntensity: 1.15,
      roughness: 0.95,
      metalness: 0.0,
    });

    function addBuilt(b, mat, cs, rs) {
      var m = I.finalizeBuilderMesh(THREE, b, mat, cs, rs);
      if (m) worldGroup.add(m);
    }
    addBuilt(bRoad, roadMat, false, true);
    addBuilt(bStart, startMat, false, true);
    addBuilt(bGutter, gutterMat, false, true);
    addBuilt(bColor, colorMat, true, true);
    addBuilt(bTunnelIn, tunnelInMat, false, true);
    addBuilt(bTunnelGlow, tunnelGlowMat, false, false);
    addBuilt(bCedarDark, cedarDarkMat, true, true);
    addBuilt(bCedarMid, cedarMidMat, true, true);
    addBuilt(bTrunk, trunkMat, true, true);
    addBuilt(bChevL, chevLMat, false, false);
    addBuilt(bChevR, chevRMat, false, false);
    addBuilt(bValley, valleyMat, false, false);

    var pulsePhase = 0.0;
    return {
      group: worldGroup,
      theme: {
        skyKey: 'skyNight',
        bgHex: 0x0f1a36,
        bgIntensity: 0.92,
        envIntensity: 0.44,
        fogHex: 0x1a274a,
        fogDensity: 0.00068,
        hemiSky: 0x4262a8,
        hemiGround: 0x1a2238,
        hemiIntensity: 0.56,
        sunHex: 0xa4c8ff,
        sunIntensity: 2.25,
        sunDir: [-0.42, 0.72, -0.55],
        exposure: 1.02,
        bloomStrength: 0.22,
        bloomRadius: 0.26,
        bloomThreshold: 1.22,
      },
      animate: function (dt) {
        pulsePhase = (pulsePhase + dt * 2.6) % TAU;
        var glow = 1.18 + Math.sin(pulsePhase) * 0.22;
        chevLMat.emissiveIntensity = glow;
        chevRMat.emissiveIntensity = glow;
      },
    };
  }

  /* --------------------------------------------------- MAP 3: 《秋之喵语》 (autumn-meow) */

  function buildAutumnMeow(THREE, scene, track, tex, localSculta, mTex, I) {
    var worldGroup = new THREE.Group();
    scene.add(worldGroup);

    var samples = track.samples;
    var N = track.sampleCount;
    var startIdx = normIndex(typeof track.startIndex === 'number' ? track.startIndex : 18, N);
    var wmIdx = normIndex(typeof track.windmillIndex === 'number' ? track.windmillIndex : Math.floor(N * 0.48), N);
    var jumpIdx = typeof track.jumpIndex === 'number' ? normIndex(track.jumpIndex, N) : -1;

    var brInfo = track.coveredBridgeInfo || { startIndex: Math.floor(N * 0.21), endIndex: Math.floor(N * 0.34), x: 180, y: 2.8, z: -246, yaw: Math.PI * 0.5, len: 150 };
    var brStart = normIndex(brInfo.startIndex, N);
    var brEnd = normIndex(brInfo.endIndex, N);
    function inBridge(idx) {
      if (brStart <= brEnd) return idx >= brStart && idx <= brEnd;
      return idx >= brStart || idx <= brEnd;
    }

    var bRoad = I.createGeoBuilder();
    var bStart = I.createGeoBuilder();
    var bWoodDeck = I.createGeoBuilder();
    var bShingle = I.createGeoBuilder();
    var bAutumnFacade = I.createGeoBuilder();
    var bTerraRoof = I.createGeoBuilder();
    var bColor = I.createGeoBuilder();
    var bMapleRed = I.createGeoBuilder();
    var bMapleOrange = I.createGeoBuilder();
    var bGinkgoGold = I.createGeoBuilder();
    var bWater = I.createGeoBuilder();

    // 1. Extrude Stone-Paved Leaf-Dusted Avenue + Wooden Plank Covered Bridge Deck!
    extrudeRoadRibbon(I, samples, N, startIdx, bRoad, bStart, 0.16, function (idx) {
      return inBridge(idx) ? bWoodDeck : bRoad;
    });

    // 2. Sparkling Turquoise-Amber Mountain Lake (`lakeInfo`) + Rolling Golden Autumn Meadow Ground
    var lake = track.lakeInfo || { x: 192, y: -0.6, z: -184, radiusX: 148, radiusZ: 108 };
    var lakeY = typeof lake.y === 'number' ? lake.y : -0.6;
    var lRx = (lake.radiusX || 148) * 1.15;
    var lRz = (lake.radiusZ || 108) * 1.25;
    I.pushQuadBuilder(
      bWater,
      [lake.x - lRx, lakeY, lake.z + lRz],
      [lake.x + lRx, lakeY, lake.z + lRz],
      [lake.x + lRx, lakeY, lake.z - lRz],
      [lake.x - lRx, lakeY, lake.z - lRz],
      [0, 0], [1.6, 0], [1.6, 1.4], [0, 1.4],
      [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1],
      [0, 1, 0]
    );
    // Warm sunlit golden-meadow ground beneath everything outside the lake depression
    I.pushQuadBuilder(
      bColor,
      [-580, lakeY - 1.6, 720], [820, lakeY - 1.6, 720], [820, lakeY - 1.6, -640], [-580, lakeY - 1.6, -640],
      [0, 0], [1, 0], [1, 1], [0, 1],
      [0.68, 0.50, 0.24], [0.68, 0.50, 0.24], [0.68, 0.50, 0.24], [0.68, 0.50, 0.24],
      [0, 1, 0]
    );

    // 3. Rustic Wooden Post-and-Rail Fences + Meadow Embankment Skirts + Jump Ramp Timber Markers!
    var cOak = [0.46, 0.30, 0.18];
    var cOakHi = [0.56, 0.38, 0.24];
    var cMeadowTop = [0.76, 0.56, 0.25];
    var cMeadowBot = [0.58, 0.42, 0.19];

    for (var i = 0; i < N; i++) {
      var fr0 = samples[i];
      var fr1 = samples[(i + 1) % N];
      var onBr = inBridge(i);

      if (!onBr) {
        // Gentle grassy autumn meadow shoulders sloping down from road edge
        for (var mSide = -1; mSide <= 1; mSide += 2) {
          var e0 = slicePoint(fr0, mSide);
          var e1 = slicePoint(fr1, mSide);
          var sh0 = [e0[0] + fr0.rx * mSide * 4.5, e0[1] - 0.14, e0[2] + fr0.rz * mSide * 4.5];
          var sh1 = [e1[0] + fr1.rx * mSide * 4.5, e1[1] - 0.14, e1[2] + fr1.rz * mSide * 4.5];
          var sl0 = [sh0[0] + fr0.rx * mSide * 10.0, lakeY - 1.6, sh0[2] + fr0.rz * mSide * 10.0];
          var sl1 = [sh1[0] + fr1.rx * mSide * 10.0, lakeY - 1.6, sh1[2] + fr1.rz * mSide * 10.0];
          if (mSide < 0) {
            I.pushQuadBuilder(bColor, sh0, e0, e1, sh1, [0, 0], [1, 0], [1, 1], [0, 1], cMeadowTop, cMeadowTop, cMeadowTop, cMeadowTop, [0, 1, 0]);
            I.pushQuadBuilder(bColor, sl0, sh0, sh1, sl1, [0, 0], [1, 0], [1, 1], [0, 1], cMeadowBot, cMeadowTop, cMeadowTop, cMeadowBot);
          } else {
            I.pushQuadBuilder(bColor, e0, sh0, sh1, e1, [0, 0], [1, 0], [1, 1], [0, 1], cMeadowTop, cMeadowTop, cMeadowTop, cMeadowTop, [0, 1, 0]);
            I.pushQuadBuilder(bColor, sh0, sl0, sl1, sh1, [0, 0], [1, 0], [1, 1], [0, 1], cMeadowTop, cMeadowBot, cMeadowBot, cMeadowTop);
          }

          // Rustic wooden post-and-rail roadside fence (open cleanly at inner shortcut portals!)
          if (!isScOpen(track, i, mSide)) {
            var fOff0 = fr0.hw + 0.72;
            var fOff1 = fr1.hw + 0.72;
            var fx0 = fr0.x + fr0.rx * mSide * fOff0, fz0 = fr0.z + fr0.rz * mSide * fOff0;
            var fCapS = inBridge((i + N - 1) % N) || isScOpen(track, (i + N - 1) % N, mSide);
            var fCapE = inBridge((i + 1) % N) || isScOpen(track, (i + 1) % N, mSide);
            pushSlopedStripBuilder(I, bColor, fr0, fr1, mSide * fOff0, mSide * fOff1, 1.00, 1.16, 0.14, cOakHi, fCapS, fCapE);
            pushSlopedStripBuilder(I, bColor, fr0, fr1, mSide * fOff0, mSide * fOff1, 0.49, 0.63, 0.12, cOak, fCapS, fCapE);
            if (i % 2 === 0) {
              I.pushOrientedBoxBuilder(bColor, fx0, fr0.y + 0.68, fz0, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.24, 1.42, 0.24, cOak, 1);
            }
          }
        }
      }

      // Highlighted golden-crimson jump ramp edge curbs strictly outside road edge at ginkgo forest jump!
      if (jumpIdx >= 0 && circDist(i, jumpIdx, N) <= 2) {
        var jCapS = circDist((i + N - 1) % N, jumpIdx, N) > 2;
        var jCapE = circDist((i + 1) % N, jumpIdx, N) > 2;
        var jCol = i % 2 === 0 ? [0.96, 0.72, 0.16] : [0.84, 0.22, 0.14];
        for (var jS = -1; jS <= 1; jS += 2) {
          pushSlopedStripBuilder(
            I, bColor, fr0, fr1,
            jS * (fr0.hw + 0.42), jS * (fr1.hw + 0.42),
            0.0, 0.28, 0.58, jCol, jCapS, jCapE
          );
        }
      }
    }

    // 4. HERO LANDMARK 1: Wooden Covered Cat-Ear Bridge (`coveredBridgeInfo`, matching `concept_map4_autumn`!)
    (function buildCoveredCatEarBridge() {
      var brIndices = [];
      var cur = brStart;
      for (var guard = 0; guard < N; guard++) {
        brIndices.push(cur);
        if (cur === brEnd) break;
        cur = (cur + 1) % N;
      }
      if (brIndices.length < 3) return;

      var eaveH = 7.4;
      var ridgeH = 11.8;
      var roofOver = 1.65;
      var cBeam = [0.42, 0.26, 0.15];
      var cTimber = [0.54, 0.35, 0.21];
      var cPierStone = [0.56, 0.52, 0.46];
      var tmpM = new THREE.Matrix4();
      var tmpS = new THREE.Matrix4();
      var tmpR = new THREE.Matrix4();

      for (var bi = 0; bi < brIndices.length - 1; bi++) {
        var fr0 = samples[brIndices[bi]];
        var fr1 = samples[brIndices[bi + 1]];
        var rv0 = bi * 0.32, rv1 = (bi + 1) * 0.32;
        var span0 = fr0.hw + 0.85, span1 = fr1.hw + 0.85;

        // Bridge underside wooden fascia beams & open wooden side railings
        for (var bs = -1; bs <= 1; bs += 2) {
          var bx0 = fr0.x + fr0.rx * bs * span0, bz0 = fr0.z + fr0.rz * bs * span0;
          var bx1 = fr1.x + fr1.rx * bs * span1, bz1 = fr1.z + fr1.rz * bs * span1;
          var mx = (bx0 + bx1) * 0.5, my = (fr0.y + fr1.y) * 0.5, mz = (bz0 + bz1) * 0.5;
          var segL = Math.hypot(bx1 - bx0, bz1 - bz0) + 0.10;
          // Deck stringer + lower railing + top eave purlin beam
          I.pushOrientedBoxBuilder(bColor, mx, my - 0.55, mz, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.58, 1.15, segL, cBeam, 1);
          I.pushOrientedBoxBuilder(bColor, mx, my + 1.15, mz, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.32, 0.24, segL, cTimber, 1);
          I.pushOrientedBoxBuilder(bColor, mx, my + 0.58, mz, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.24, 0.18, segL, cBeam, 1);
          I.pushOrientedBoxBuilder(bColor, mx, my + eaveH, mz, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.52, 0.56, segL, cBeam, 1);

          // Open Arched Wooden Side Frame Posts + Diagonal Knee Braces every 2 segments (~6m)!
          if (bi % 2 === 0) {
            I.pushOrientedBoxBuilder(bColor, bx0, fr0.y + eaveH * 0.5, bz0, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.48, eaveH, 0.48, cBeam, 1);
            // Diagonal wooden arch knee braces framing each lakeside window!
            for (var kd = -1; kd <= 1; kd += 2) {
              I.pushOrientedBoxBuilder(
                bColor,
                bx0 + fr0.tx * kd * 0.85, fr0.y + eaveH - 0.85, bz0 + fr0.tz * kd * 0.85,
                fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.34, 0.34, 1.65, cTimber, 1
              );
            }
          }
          // Stone & Timber Bridge Piers plunging into the amber-turquoise lake every 5 segments!
          if (bi % 5 === 1) {
            var pierH = (fr0.y - lakeY) + 2.4;
            I.pushOrientedBoxBuilder(bColor, bx0, fr0.y - pierH * 0.5 - 0.5, bz0, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 1.45, pierH, 2.2, cPierStone, 1);
          }
        }

        // Exposed Interior Overhead Timber Roof Tie-Beams every 3 segments!
        if (bi % 3 === 0) {
          I.pushOrientedBoxBuilder(bColor, fr0.x, fr0.y + eaveH + 0.15, fr0.z, fr0.rx, fr0.rz, fr0.tx, fr0.tz, span0 * 2 + 0.4, 0.44, 0.46, cBeam, 1);
          I.pushOrientedBoxBuilder(bColor, fr0.x, fr0.y + (eaveH + ridgeH) * 0.5, fr0.z, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.40, ridgeH - eaveH, 0.40, cTimber, 1);
        }

        // Continuous Pitched Cedar-Shingle Gable Roof (left & right slopes, both top & soffit!)
        var ridge0 = [fr0.x, fr0.y + ridgeH, fr0.z];
        var ridge1 = [fr1.x, fr1.y + ridgeH, fr1.z];
        var eaveL0 = [fr0.x - fr0.rx * (span0 + roofOver), fr0.y + eaveH - 0.45, fr0.z - fr0.rz * (span0 + roofOver)];
        var eaveL1 = [fr1.x - fr1.rx * (span1 + roofOver), fr1.y + eaveH - 0.45, fr1.z - fr1.rz * (span1 + roofOver)];
        var eaveR0 = [fr0.x + fr0.rx * (span0 + roofOver), fr0.y + eaveH - 0.45, fr0.z + fr0.rz * (span0 + roofOver)];
        var eaveR1 = [fr1.x + fr1.rx * (span1 + roofOver), fr1.y + eaveH - 0.45, fr1.z + fr1.rz * (span1 + roofOver)];
        // Exterior cedar shingle top slopes (outward upward CCW)
        I.pushQuadBuilder(bShingle, eaveL0, ridge0, ridge1, eaveL1, [0, rv0], [1, rv0], [1, rv1], [0, rv1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]);
        I.pushQuadBuilder(bShingle, ridge0, eaveR0, eaveR1, ridge1, [0, rv0], [1, rv0], [1, rv1], [0, rv1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]);
        // Interior warm dark-wood roof soffit underside (facing down toward racers!)
        I.pushQuadBuilder(bColor, eaveL0, eaveL1, ridge1, ridge0, [0, 0], [1, 0], [1, 1], [0, 1], cBeam, cBeam, cTimber, cTimber);
        I.pushQuadBuilder(bColor, ridge0, ridge1, eaveR1, eaveR0, [0, 0], [1, 0], [1, 1], [0, 1], cTimber, cTimber, cBeam, cBeam);
      }

      // Sculpted Wooden Gable Trusses + Iconic Wooden Cat-Ears crowning BOTH Entrance & Exit Gables!
      var earOutGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 2.65, 4.7), {
        depth: 0.95, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.14, bevelSegments: 2,
      });
      earOutGeo.translate(0, 0, -0.48);
      var earInGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 1.55, 2.85), { depth: 1.06, bevelEnabled: false });
      earInGeo.translate(0, 0.42, -0.53);

      var portalEnds = [
        { idx: brIndices[0], flip: 0 },
        { idx: brIndices[brIndices.length - 1], flip: Math.PI },
      ];
      var trussDiagGeo = new THREE.BoxGeometry(0.46, 5.2, 0.56);
      for (var pe = 0; pe < 2; pe++) {
        var pfr = samples[portalEnds[pe].idx];
        var pMat = new THREE.Matrix4().makeRotationY(-pfr.yaw + portalEnds[pe].flip);
        pMat.setPosition(pfr.x, pfr.y, pfr.z);
        var pSpan = pfr.hw + 0.9;
        // Exposed X/A timber gable trusses under roof peak
        for (var ts = -1; ts <= 1; ts += 2) {
          tmpM.copy(pMat)
            .multiply(tmpS.makeTranslation(ts * (pSpan * 0.42), eaveH + 1.85, 0))
            .multiply(tmpR.makeRotationZ(ts * 0.72));
          appendColoredGeo(THREE, I, bColor, trussDiagGeo, tmpM, cTimber);
        }
        // Sculpted Wooden Cat-Ears mounted proudly on both gable roof slopes! (`concept_map4_autumn`!)
        for (var es = -1; es <= 1; es += 2) {
          tmpM.copy(pMat)
            .multiply(tmpS.makeTranslation(es * 5.2, eaveH + 2.35, 0))
            .multiply(tmpR.makeRotationZ(-es * 0.34));
          appendColoredGeo(THREE, I, bColor, earOutGeo, tmpM, [0.58, 0.37, 0.22]);
          appendColoredGeo(THREE, I, bColor, earInGeo, tmpM, [0.76, 0.55, 0.36]);
        }
      }
      earOutGeo.dispose(); earInGeo.dispose(); trussDiagGeo.dispose();
    })();

    // 5. HERO LANDMARK 2: Spinning Crimson-Roofed Cat-Ear Windmill (`windmillIndex`, matching `concept_map4_autumn`!)
    var windmillSailGroup = null;
    var windmillPos = null;
    (function buildAutumnWindmill() {
      var wFr = samples[wmIdx];
      // Place on scenic lakeside hill beside `autumn_windmill`
      var wSide = 1;
      var wDist = wFr.hw + 18.0;
      var wx = wFr.x + wFr.rx * wSide * wDist;
      var wz = wFr.z + wFr.rz * wSide * wDist;
      if (!isClearOfTrackStrict(samples, wx, wz, 10.5)) {
        wSide = -1;
        wx = wFr.x + wFr.rx * wSide * wDist;
        wz = wFr.z + wFr.rz * wSide * wDist;
      }
      windmillPos = { x: wx, z: wz, r: 20 };
      var wy = wFr.y + 0.6;
      // Face toward approaching drivers along road
      var wyaw = wFr.yaw + (wSide < 0 ? -Math.PI * 0.35 : Math.PI * 0.35);

      var wmGrp = new THREE.Group();
      wmGrp.position.set(wx, wy, wz);
      wmGrp.rotation.order = 'YXZ';
      wmGrp.rotation.set(0, -wyaw, 0);

      var stoneBaseMat = new THREE.MeshStandardMaterial({ color: 0x8a8176, roughness: 0.90, metalness: 0.04 });
      var crimsonWoodMat = new THREE.MeshStandardMaterial({
        map: mTex.cedarShingleTex,
        normalMap: mTex.cedarShingleNorm,
        normalScale: new THREE.Vector2(0.85, 0.85),
        color: 0xc93a2b,
        roughness: 0.72,
        metalness: 0.06,
      });
      var oakMat = new THREE.MeshStandardMaterial({ color: 0x5c3a22, roughness: 0.82, metalness: 0.06 });
      var creamSailMat = new THREE.MeshStandardMaterial({ color: 0xf4e6c8, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide });
      var goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xebb640, roughness: 0.34, metalness: 0.68 });
      var winGlowMat = new THREE.MeshStandardMaterial({
        color: 0xffe49c,
        emissive: new THREE.Color(0xffb440),
        emissiveIntensity: 1.15,
        roughness: 0.30,
      });

      // Grassy mound + Stone cylindrical base + Crimson shingled octagonal tower!
      var moundM = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 10.6, 3.2, 12), new THREE.MeshStandardMaterial({ color: 0xaa7b36, roughness: 0.92 }));
      moundM.position.y = -1.6;
      moundM.receiveShadow = true;
      wmGrp.add(moundM);

      var baseM = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.1, 4.6, 10), stoneBaseMat);
      baseM.position.y = 2.3;
      baseM.castShadow = true;
      baseM.receiveShadow = true;
      wmGrp.add(baseM);

      var towerM = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 4.45, 11.4, 8), crimsonWoodMat);
      towerM.position.y = 10.2;
      towerM.castShadow = true;
      towerM.receiveShadow = true;
      wmGrp.add(towerM);

      // Wooden balcony deck ring
      var balcM = new THREE.Mesh(new THREE.CylinderGeometry(4.75, 4.75, 0.45, 10), oakMat);
      balcM.position.y = 4.6;
      balcM.castShadow = true;
      wmGrp.add(balcM);

      // Cozy glowing windmill windows & arched oak door
      var doorM = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.8, 0.5), oakMat);
      doorM.position.set(0, 1.4, 4.7);
      wmGrp.add(doorM);
      for (var wyi = 0; wyi < 2; wyi++) {
        var winM = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.45, 0.4), winGlowMat);
        winM.position.set(0, 7.6 + wyi * 3.8, 3.85 - wyi * 0.45);
        wmGrp.add(winM);
      }

      // Crimson Conical Cap + Sculpted Crimson & Gold Cat-Ears crowning the windmill!
      var capM = new THREE.Mesh(new THREE.ConeGeometry(3.8, 4.8, 8), crimsonWoodMat);
      capM.position.y = 18.2;
      capM.castShadow = true;
      wmGrp.add(capM);

      var wEarGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 1.25, 2.75), {
        depth: 0.56, bevelEnabled: true, bevelThickness: 0.10, bevelSize: 0.10, bevelSegments: 2,
      });
      wEarGeo.translate(0, 0, -0.28);
      var wEarInGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 0.72, 1.65), { depth: 0.62, bevelEnabled: false });
      wEarInGeo.translate(0, 0.28, -0.31);
      for (var es = -1; es <= 1; es += 2) {
        var eo = new THREE.Mesh(wEarGeo, crimsonWoodMat);
        eo.position.set(es * 1.9, 17.6, 0);
        eo.rotation.z = -es * 0.30;
        eo.castShadow = true;
        wmGrp.add(eo);
        var ei = new THREE.Mesh(wEarInGeo, goldTrimMat);
        ei.position.set(es * 1.9, 17.6, 0);
        ei.rotation.z = -es * 0.30;
        wmGrp.add(ei);
      }

      // Rotating 4-Blade Lattice Wooden Windmill Sails (strict phase accumulation in `animate(dt)`!)
      windmillSailGroup = new THREE.Group();
      windmillSailGroup.position.set(0, 14.6, 3.65);

      var hubM = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 1.2, 12), oakMat);
      hubM.rotation.x = Math.PI * 0.5;
      hubM.castShadow = true;
      windmillSailGroup.add(hubM);

      var armGeo = new THREE.BoxGeometry(0.32, 8.6, 0.24);
      var frameRimGeo = new THREE.BoxGeometry(0.14, 7.2, 0.12);
      var rungGeo = new THREE.BoxGeometry(1.85, 0.12, 0.10);
      var clothGeo = new THREE.PlaneGeometry(1.55, 6.8);

      for (var b = 0; b < 4; b++) {
        var bladeG = new THREE.Group();
        bladeG.rotation.z = (b * Math.PI * 0.5) + 0.38;

        var armM = new THREE.Mesh(armGeo, oakMat);
        armM.position.set(0, 4.3, 0.12);
        armM.castShadow = true;
        bladeG.add(armM);

        var rimL = new THREE.Mesh(frameRimGeo, oakMat);
        rimL.position.set(-0.92, 4.85, 0.12);
        bladeG.add(rimL);
        var rimR = new THREE.Mesh(frameRimGeo, oakMat);
        rimR.position.set(0.92, 4.85, 0.12);
        bladeG.add(rimR);

        for (var rg = 0; rg < 7; rg++) {
          var rungM = new THREE.Mesh(rungGeo, oakMat);
          rungM.position.set(0, 1.55 + rg * 1.12, 0.12);
          bladeG.add(rungM);
        }
        var clothM = new THREE.Mesh(clothGeo, creamSailMat);
        clothM.position.set(0.18, 4.85, 0.04);
        clothM.rotation.y = 0.12;
        clothM.castShadow = true;
        bladeG.add(clothM);

        windmillSailGroup.add(bladeG);
      }

      wmGrp.add(windmillSailGroup);
      worldGroup.add(wmGrp);
    })();

    // 6. Half-Timbered Autumn Manor Cottages (`facadeAutumn` + terracotta gable roofs!)
    (function buildManorCottages() {
      var cW = 11.0, cH = 8.2, cD = 7.6;
      var facGeo = new THREE.PlaneGeometry(cW, cH);
      var bodyGeo = new THREE.BoxGeometry(cW, cH, cD);
      var roofGeo = new THREE.BoxGeometry(cW + 1.4, 0.28, 5.4);
      var chimGeo = new THREE.BoxGeometry(1.25, 3.2, 1.25);
      var gableShape = new THREE.Shape();
      gableShape.moveTo(-cD * 0.5, 0);
      gableShape.lineTo(cD * 0.5, 0);
      gableShape.lineTo(0, 3.4);
      gableShape.closePath();
      var gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: cW, bevelEnabled: false });
      gableGeo.rotateY(Math.PI * 0.5);
      gableGeo.translate(-cW * 0.5, cH, 0);

      var pitch = Math.atan2(3.4, cD * 0.5);
      var tmpM = new THREE.Matrix4();
      var tmpS = new THREE.Matrix4();
      var tmpR = new THREE.Matrix4();

      function pushCottage(cx, cy, cz, yaw, sc) {
        var mBase = new THREE.Matrix4().makeRotationY(-yaw);
        mBase.setPosition(cx, cy, cz);
        mBase.multiply(new THREE.Matrix4().makeScale(sc, sc, sc));

        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, cH * 0.5, 0));
        appendColoredGeo(THREE, I, bColor, bodyGeo, tmpM, [0.84, 0.78, 0.66]);
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, cH * 0.5, cD * 0.5 + 0.04));
        I.appendGeoToBuilder(THREE, bAutumnFacade, facGeo, tmpM);
        appendColoredGeo(THREE, I, bColor, gableGeo, mBase, [0.84, 0.78, 0.66]);

        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, cH + 1.65, 2.08)).multiply(tmpR.makeRotationX(pitch));
        I.appendGeoToBuilder(THREE, bTerraRoof, roofGeo, tmpM);
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, cH + 1.65, -2.08)).multiply(tmpR.makeRotationX(-pitch));
        I.appendGeoToBuilder(THREE, bTerraRoof, roofGeo, tmpM);

        tmpM.copy(mBase).multiply(tmpS.makeTranslation(3.2, cH + 2.6, -1.0));
        appendColoredGeo(THREE, I, bColor, chimGeo, tmpM, [0.64, 0.56, 0.48]);
      }

      for (var ci = 0; ci < N; ci += 9) {
        var fr = samples[ci];
        if (inBridge(ci)) continue;
        if (fr.sec !== 'autumn_start' && fr.sec !== 'autumn_windmill') continue;
        if (circDist(ci, wmIdx, N) <= 6) continue;
        var side = (ci % 18 === 0) ? 1 : -1;
        // Keep lake side open near windmill vista
        if (fr.sec === 'autumn_windmill') side = 1;
        var distOut = fr.hw + 10.6;
        var cx = fr.x + fr.rx * side * distOut;
        var cz = fr.z + fr.rz * side * distOut;
        if (!isClearOfTrackStrict(samples, cx, cz, 7.2)) continue;
        if (windmillPos && Math.hypot(cx - windmillPos.x, cz - windmillPos.z) < 18.0) continue;
        var cyaw = fr.yaw + (side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
        pushCottage(cx, fr.y - 0.15, cz, cyaw, 0.94 + (ci % 3) * 0.08);
      }

      facGeo.dispose(); bodyGeo.dispose(); roofGeo.dispose(); chimGeo.dispose(); gableGeo.dispose();
    })();

    // 7. Fiery Crimson Maple & Golden Ginkgo Forest (3 vivid foliage canopies batched into 3 draw calls!)
    (function buildAutumnForest() {
      var trunkGeo = new THREE.CylinderGeometry(0.32, 0.56, 4.6, 6);
      var puffGeo = new THREE.DodecahedronGeometry(1.0, 0);
      var tmpM = new THREE.Matrix4();
      var tmpS = new THREE.Matrix4();

      var palettes = [
        { target: bMapleRed,    base: [0.79, 0.16, 0.11], hi: [0.90, 0.25, 0.14] }, // #c92a1d crimson maple
        { target: bMapleOrange, base: [0.90, 0.41, 0.09], hi: [0.96, 0.54, 0.14] }, // #e66818 burnt orange
        { target: bGinkgoGold,  base: [0.95, 0.72, 0.09], hi: [0.99, 0.84, 0.22] }, // #f2b818 golden ginkgo
      ];

      function pushAutumnTree(x, y, z, sc, palIdx, seed) {
        var pal = palettes[palIdx % 3];
        tmpM.makeTranslation(x, y + 2.1 * sc, z).multiply(tmpS.makeScale(sc, sc, sc));
        appendColoredGeo(THREE, I, bColor, trunkGeo, tmpM, [0.34, 0.22, 0.14]);

        var puffs = [
          [0.0, 5.4, 0.0, 2.7, 2.2, 2.7, true],
          [-1.7, 4.5, 0.9, 2.1, 1.8, 2.1, false],
          [1.8, 4.7, -0.7, 2.2, 1.9, 2.1, false],
          [0.3, 6.7, 0.4, 1.9, 1.6, 1.9, true],
          [-0.9, 4.3, -1.4, 1.9, 1.6, 1.8, false],
        ];
        var rotY = hash01(seed * 13) * TAU;
        var cosR = Math.cos(rotY), sinR = Math.sin(rotY);
        for (var p = 0; p < puffs.length; p++) {
          var pf = puffs[p];
          var ox = (pf[0] * cosR - pf[2] * sinR) * sc;
          var oz = (pf[0] * sinR + pf[2] * cosR) * sc;
          tmpM.makeTranslation(x + ox, y + pf[1] * sc, z + oz)
            .multiply(tmpS.makeScale(pf[3] * sc, pf[4] * sc, pf[5] * sc));
          appendColoredGeo(THREE, I, pal.target, puffGeo, tmpM, pf[6] ? pal.hi : pal.base);
        }
      }

      for (var ti = 0; ti < N; ti += 3) {
        if (inBridge(ti)) continue;
        var fr = samples[ti];
        var tStep = Math.floor(ti / 3);
        for (var side = -1; side <= 1; side += 2) {
          var tSc = 0.98 + hash01(ti * 17 + side * 3) * 0.78;
          var crownR = 4.2 * tSc;
          var dOff = fr.hw + Math.max(5.8, crownR + 2.4) + hash01(ti * 11 + side * 5) * 14.5;
          var tx = fr.x + fr.rx * side * dOff;
          var tz = fr.z + fr.rz * side * dOff;
          // Don't plant trees inside the lake water (match actual rendered water quad bounds lRx/lRz)!
          var dlx = (tx - lake.x) / (lRx + 2.0);
          var dlz = (tz - lake.z) / (lRz + 2.0);
          if (dlx * dlx + dlz * dlz < 1.0) continue;
          // Keep wide clearance around the spinning windmill & sails!
          if (windmillPos && Math.hypot(tx - windmillPos.x, tz - windmillPos.z) < 17.5) continue;
          if (!isClearOfTrackStrict(samples, tx, tz, crownR + 2.0)) continue;
          var palIdx = fr.sec === 'autumn_forest'
            ? ((tStep + (side > 0 ? 1 : 0)) % 3 === 0 ? 0 : 2)
            : (tStep + (side > 0 ? 1 : 0)) % 3;
          pushAutumnTree(tx, fr.y - 0.35, tz, tSc, palIdx, ti * 7 + side);
        }
      }

      // Distant soft autumn forested hill ridges around perimeter (guaranteed 0m track/lake/windmill intrusion!)
      var hillGeo = new THREE.SphereGeometry(1.0, 10, 8);
      var bnd = track.bounds || { minX: -40, maxX: 460, minZ: -260, maxZ: 270 };
      var mcx = (bnd.minX + bnd.maxX) * 0.5;
      var mcz = (bnd.minZ + bnd.maxZ) * 0.5;
      var hillCols = [[0.76, 0.36, 0.14], [0.84, 0.56, 0.16], [0.68, 0.24, 0.13]];
      var hillObstacles = [{ x: lake.x, z: lake.z, r: Math.max(lRx, lRz) + 12 }];
      if (windmillPos) hillObstacles.push(windmillPos);
      for (var h = 0; h < 16; h++) {
        var ang = (h / 16) * TAU + 0.18;
        var hs = 72 + hash01(h * 29) * 58;
        var hRx = hs * 1.6;
        var hRz = hs * 1.4;
        var safeH = placeSafeHorizonDome(samples, mcx, mcz, ang, 380 + hash01(h * 19) * 90, hRx, hRz, 85 + hash01(h * 19) * 40, hillObstacles);
        tmpM.makeTranslation(safeH.x, lakeY + hs * 0.18, safeH.z).multiply(tmpS.makeScale(hRx, hs * 0.65, hRz));
        appendColoredGeo(THREE, I, bColor, hillGeo, tmpM, hillCols[h % 3]);
      }

      trunkGeo.dispose(); puffGeo.dispose(); hillGeo.dispose();
    })();

    // 8. 72 Animated 3D Tumbling Crimson & Gold Maple Leaves (`InstancedMesh`, 1 draw call!)
    var leafCount = 72;
    var leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0.36);
    leafShape.lineTo(0.14, 0.12);
    leafShape.lineTo(0.36, 0.08);
    leafShape.lineTo(0.16, -0.08);
    leafShape.lineTo(0.24, -0.32);
    leafShape.lineTo(0, -0.18);
    leafShape.lineTo(-0.24, -0.32);
    leafShape.lineTo(-0.16, -0.08);
    leafShape.lineTo(-0.36, 0.08);
    leafShape.lineTo(-0.14, 0.12);
    leafShape.closePath();
    var leafGeo = new THREE.ShapeGeometry(leafShape);
    var leafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    var leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
    leafMesh.castShadow = false;
    leafMesh.receiveShadow = false;

    var leafData = [];
    var leafColors = [new THREE.Color(0xd92c1c), new THREE.Color(0xef6c18), new THREE.Color(0xf8c220)];
    var leafDummy = new THREE.Object3D();
    for (var lf = 0; lf < leafCount; lf++) {
      var sIdx = Math.floor((lf / leafCount) * N) % N;
      var lfr = samples[sIdx];
      var lat = (hash01(lf * 13 + 1) * 2 - 1) * (lfr.hw * 0.95);
      var bx = lfr.x + lfr.rx * lat;
      var bz = lfr.z + lfr.rz * lat;
      var by = lfr.y + 0.6;
      leafData.push({
        bx: bx,
        by: by,
        bz: bz,
        rx: lfr.rx,
        rz: lfr.rz,
        tx: lfr.tx,
        tz: lfr.tz,
        phaseOff: hash01(lf * 17 + 2) * TAU,
        dropOff: hash01(lf * 19 + 3),
        swayAmp: 1.4 + hash01(lf * 23 + 4) * 2.4,
        scale: 0.72 + hash01(lf * 29 + 5) * 0.72,
      });
      leafMesh.setColorAt(lf, leafColors[lf % 3]);
    }
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    worldGroup.add(leafMesh);

    // 9. Finalize Merged Static World PBR Meshes
    var roadMat = new THREE.MeshStandardMaterial({
      color: 0xa29684,
      map: mTex.autumnRoadTex,
      normalMap: mTex.autumnRoadNorm,
      normalScale: new THREE.Vector2(0.90, 0.90),
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.04,
      envMapIntensity: 0.30,
    });
    var startMat = new THREE.MeshStandardMaterial({
      color: 0xb0a492,
      map: mTex.autumnStartTex,
      normalMap: mTex.autumnRoadNorm,
      normalScale: new THREE.Vector2(0.76, 0.76),
      vertexColors: true,
      roughness: 0.80,
      metalness: 0.04,
      envMapIntensity: 0.30,
    });
    var woodDeckMat = new THREE.MeshStandardMaterial({
      color: 0x9c7652,
      map: mTex.woodDeckTex,
      normalMap: mTex.woodDeckNorm,
      normalScale: new THREE.Vector2(0.95, 0.95),
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.24,
    });
    var shingleMat = new THREE.MeshStandardMaterial({
      color: 0xa4744e,
      map: mTex.cedarShingleTex,
      normalMap: mTex.cedarShingleNorm,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughness: 0.82,
      metalness: 0.04,
    });
    var autumnFacadeMat = new THREE.MeshStandardMaterial({
      map: mTex.facadeAutumn.map,
      normalMap: mTex.facadeAutumn.normalMap,
      normalScale: new THREE.Vector2(0.88, 0.88),
      emissiveMap: mTex.facadeAutumn.emissiveMap,
      emissive: new THREE.Color(0xffbe56),
      emissiveIntensity: 0.95,
      roughness: 0.80,
      metalness: 0.04,
    });
    var terraRoofMat = new THREE.MeshStandardMaterial({
      color: 0xb4482a,
      map: tex.roofTex,
      normalMap: tex.roofNorm,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughness: 0.76,
      metalness: 0.04,
    });
    var colorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.03 });
    var mapleRedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 });
    var mapleOrgMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 });
    var ginkgoMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.80, metalness: 0.02 });
    var waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x2c9ca8,
      map: tex.waterDiffTex,
      normalMap: tex.waterNormalTex,
      normalScale: new THREE.Vector2(0.90, 0.90),
      roughness: 0.18,
      metalness: 0.06,
      clearcoat: 0.42,
      clearcoatRoughness: 0.20,
      envMapIntensity: 0.56,
    });

    function addBuilt(b, mat, cs, rs) {
      var m = I.finalizeBuilderMesh(THREE, b, mat, cs, rs);
      if (m) worldGroup.add(m);
    }
    addBuilt(bRoad, roadMat, false, true);
    addBuilt(bStart, startMat, false, true);
    addBuilt(bWoodDeck, woodDeckMat, false, true);
    addBuilt(bShingle, shingleMat, true, true);
    addBuilt(bAutumnFacade, autumnFacadeMat, false, true);
    addBuilt(bTerraRoof, terraRoofMat, true, true);
    addBuilt(bColor, colorMat, true, true);
    addBuilt(bMapleRed, mapleRedMat, true, true);
    addBuilt(bMapleOrange, mapleOrgMat, true, true);
    addBuilt(bGinkgoGold, ginkgoMat, true, true);
    addBuilt(bWater, waterMat, false, true);

    // Strict phase accumulation state for windmill rotation & 72 drifting 3D maple leaves!
    var windmillPhase = 0.0;
    var leafFallPhase = 0.0;
    var leafSwayPhase = 0.0;

    function updateLeaves() {
      for (var k = 0; k < leafCount; k++) {
        var d = leafData[k];
        var fallT = (d.dropOff + leafFallPhase) % 1.0;
        var h = 9.2 * (1.0 - fallT);
        var ph = leafSwayPhase + d.phaseOff;
        var latShift = Math.sin(ph) * d.swayAmp;
        var fwdShift = Math.cos(ph * 0.7) * (d.swayAmp * 0.65);
        leafDummy.position.set(
          d.bx + d.rx * latShift + d.tx * fwdShift,
          d.by + h,
          d.bz + d.rz * latShift + d.tz * fwdShift
        );
        leafDummy.rotation.set(ph * 1.15, ph * 0.85, Math.sin(ph * 1.4) * 1.2);
        leafDummy.scale.set(d.scale, d.scale, d.scale);
        leafDummy.updateMatrix();
        leafMesh.setMatrixAt(k, leafDummy.matrix);
      }
      leafMesh.instanceMatrix.needsUpdate = true;
    }
    updateLeaves();

    return {
      group: worldGroup,
      theme: {
        skyKey: 'skyAutumn',
        bgHex: 0xdcb886,
        bgIntensity: 0.98,
        envIntensity: 0.50,
        fogHex: 0xd9b98c,
        fogDensity: 0.00046,
        hemiSky: 0x86c2fa,
        hemiGround: 0x7e4620,
        hemiIntensity: 0.48,
        sunHex: 0xffe09e,
        sunIntensity: 3.15,
        sunDir: [-0.52, 0.64, -0.56],
        exposure: 0.96,
        bloomStrength: 0.17,
        bloomRadius: 0.24,
        bloomThreshold: 1.38,
      },
      animate: function (dt) {
        windmillPhase = (windmillPhase + dt * 0.68) % TAU;
        leafFallPhase = (leafFallPhase + dt * 0.11) % 1.0;
        leafSwayPhase = (leafSwayPhase + dt * 1.55) % TAU;
        if (windmillSailGroup) {
          windmillSailGroup.rotation.z = -windmillPhase;
        }
        updateLeaves();
      },
    };
  }

  /* --------------------------------------------------- MAP 4: 《喵华城》 (meow-china) */

  function buildMeowChina(THREE, scene, track, tex, localSculta, mTex, I) {
    var worldGroup = new THREE.Group();
    scene.add(worldGroup);

    var samples = track.samples;
    var N = track.sampleCount;
    var startIdx = normIndex(typeof track.startIndex === 'number' ? track.startIndex : 18, N);
    var pf1Idx = normIndex(typeof track.paifangIndex === 'number' ? track.paifangIndex : 30, N);
    var pf2Idx = normIndex(typeof track.paifang2Index === 'number' ? track.paifang2Index : Math.floor(N * 0.66), N);
    var pagodaIdx = normIndex(typeof track.pagodaIndex === 'number' ? track.pagodaIndex : Math.floor(N * 0.53), N);
    var jumpIdx = typeof track.jumpIndex === 'number' ? normIndex(track.jumpIndex, N) : -1;

    var brInfo = track.marbleBridgeInfo || { startIndex: Math.floor(N * 0.20), endIndex: Math.floor(N * 0.34), x: 168, y: 2.8, z: -244, yaw: Math.PI * 0.5, len: 150 };
    var brStart = normIndex(brInfo.startIndex, N);
    var brEnd = normIndex(brInfo.endIndex, N);
    function inBridge(idx) {
      if (brStart <= brEnd) return idx >= brStart && idx <= brEnd;
      return idx >= brStart || idx <= brEnd;
    }

    var bRoad = I.createGeoBuilder();
    var bStart = I.createGeoBuilder();
    var bChinaFacade = I.createGeoBuilder();
    var bJadeRoof = I.createGeoBuilder();
    var bVermilion = I.createGeoBuilder();
    var bMarble = I.createGeoBuilder();
    var bGold = I.createGeoBuilder();
    var bFoliage = I.createGeoBuilder();
    var bLotusPink = I.createGeoBuilder();
    var bWater = I.createGeoBuilder();

    // 1. Extrude Imperial Carved Granite Stone Boulevard!
    extrudeRoadRibbon(I, samples, N, startIdx, bRoad, bStart, 0.15, null);

    // 2. Emerald Pink-Lotus Pond (`pondInfo`) + Imperial Courtyard Ground Plane
    var pond = track.pondInfo || { x: 168, y: -0.6, z: -244, radiusX: 82, radiusZ: 58 };
    var pondY = typeof pond.y === 'number' ? pond.y : -0.6;
    var pRx = (pond.radiusX || 82) * 1.35;
    var pRz = (pond.radiusZ || 58) * 1.45;
    I.pushQuadBuilder(
      bWater,
      [pond.x - pRx, pondY, pond.z + pRz],
      [pond.x + pRx, pondY, pond.z + pRz],
      [pond.x + pRx, pondY, pond.z - pRz],
      [pond.x - pRx, pondY, pond.z - pRz],
      [0, 0], [1.4, 0], [1.4, 1.1], [0, 1.1],
      [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1],
      [0, 1, 0]
    );
    // Broad imperial courtyard terrace ground below pond level
    I.pushQuadBuilder(
      bMarble,
      [-580, pondY - 1.6, 720], [820, pondY - 1.6, 720], [820, pondY - 1.6, -640], [-580, pondY - 1.6, -640],
      [0, 0], [1, 0], [1, 1], [0, 1],
      [0.64, 0.62, 0.56], [0.64, 0.62, 0.56], [0.64, 0.62, 0.56], [0.64, 0.62, 0.56],
      [0, 1, 0]
    );

    // 3. Carved White Marble Balustrades, Lotus Bridge Arches, Street Lotus Channels & Guardian Lion-Cats (`石喵`)!
    var tmpM = new THREE.Matrix4();
    var tmpM2 = new THREE.Matrix4();
    var tmpS = new THREE.Matrix4();
    var tmpR = new THREE.Matrix4();

    var postGeo = new THREE.BoxGeometry(0.56, 1.48, 0.56);
    var finialSphGeo = new THREE.IcosahedronGeometry(0.28, 0);
    var finialEarGeo = new THREE.ConeGeometry(0.11, 0.24, 5);
    var padGeo = new THREE.CylinderGeometry(1.15, 1.15, 0.08, 9);
    var petalGeo = new THREE.ConeGeometry(0.24, 0.62, 4);
    var lotusCoreGeo = new THREE.IcosahedronGeometry(0.18, 0);

    function pushLotusCluster(lx, ly, lz, seed) {
      var sc = 0.78 + hash01(seed * 13) * 0.55;
      tmpM.makeTranslation(lx, ly + 0.05, lz).multiply(tmpS.makeScale(sc, 1.0, sc));
      appendColoredGeo(THREE, I, bFoliage, padGeo, tmpM, [0.16, 0.56, 0.30]);
      // Second smaller lily pad nearby
      var a2 = hash01(seed * 17) * TAU;
      tmpM.makeTranslation(lx + Math.cos(a2) * 1.45 * sc, ly + 0.05, lz + Math.sin(a2) * 1.45 * sc).multiply(tmpS.makeScale(sc * 0.72, 1.0, sc * 0.72));
      appendColoredGeo(THREE, I, bFoliage, padGeo, tmpM, [0.20, 0.62, 0.34]);
      // Blooming multi-petal 3D pink lotus flower!
      if (hash01(seed * 23) > 0.28) {
        var bx = lx + 0.15, bz = lz - 0.12;
        for (var pt = 0; pt < 6; pt++) {
          var pa = (pt / 6) * TAU + seed;
          tmpM.makeTranslation(bx + Math.cos(pa) * 0.26 * sc, ly + 0.34 * sc, bz + Math.sin(pa) * 0.26 * sc)
            .multiply(new THREE.Matrix4().makeRotationY(-pa))
            .multiply(new THREE.Matrix4().makeRotationZ(-0.52))
            .multiply(tmpS.makeScale(sc, sc, sc));
          appendColoredGeo(THREE, I, bLotusPink, petalGeo, tmpM, pt % 2 === 0 ? [0.98, 0.56, 0.72] : [1.0, 0.72, 0.82]);
        }
        tmpM.makeTranslation(bx, ly + 0.32 * sc, bz).multiply(tmpS.makeScale(sc, sc, sc));
        appendColoredGeo(THREE, I, bGold, lotusCoreGeo, tmpM, [1.0, 0.84, 0.24]);
      }
    }

    // Populate emerald lotus pond around the marble bridge with dozens of lily pads & blooming pink lotuses!
    for (var lp = 0; lp < 56; lp++) {
      var la = (lp / 56) * TAU + hash01(lp * 11) * 0.3;
      var lr = 0.22 + Math.sqrt(hash01(lp * 19 + 3)) * 0.76;
      var lx = pond.x + Math.cos(la) * pRx * lr;
      var lz = pond.z + Math.sin(la) * pRz * lr;
      // Avoid putting lotus right under solid piers
      if (Math.abs(lz - pond.z) < 11.5 && Math.abs(lx - pond.x) < 70) continue;
      pushLotusCluster(lx, pondY, lz, lp + 1);
    }

    // Guardian Stone Lion-Cat (`石喵`) Helper!
    var lionPlinthGeo = new THREE.BoxGeometry(1.75, 1.45, 1.75);
    var lionBodyGeo = new THREE.SphereGeometry(0.62, 8, 6);
    var lionHeadGeo = new THREE.SphereGeometry(0.46, 8, 6);
    var lionManeGeo = new THREE.TorusGeometry(0.42, 0.16, 6, 10);
    var lionEarGeo = new THREE.ConeGeometry(0.16, 0.34, 5);
    var lionBallGeo = new THREE.IcosahedronGeometry(0.24, 0);

    function pushGuardianLionCat(x, y, z, yaw) {
      var m = new THREE.Matrix4().makeRotationY(-yaw);
      m.setPosition(x, y, z);
      var mCol = [0.90, 0.88, 0.83];
      var mDark = [0.78, 0.76, 0.71];

      tmpM2.copy(m).multiply(tmpS.makeTranslation(0, 0.72, 0));
      appendColoredGeo(THREE, I, bMarble, lionPlinthGeo, tmpM2, mDark);
      tmpM2.copy(m).multiply(tmpS.makeTranslation(0, 2.02, -0.08)).multiply(tmpR.makeScale(0.92, 1.15, 1.12));
      appendColoredGeo(THREE, I, bMarble, lionBodyGeo, tmpM2, mCol);
      tmpM2.copy(m).multiply(tmpS.makeTranslation(0, 2.74, 0.14));
      appendColoredGeo(THREE, I, bMarble, lionHeadGeo, tmpM2, mCol);
      tmpM2.copy(m).multiply(tmpS.makeTranslation(0, 2.74, 0.04));
      appendColoredGeo(THREE, I, bMarble, lionManeGeo, tmpM2, mDark);
      for (var es = -1; es <= 1; es += 2) {
        tmpM2.copy(m).multiply(tmpS.makeTranslation(es * 0.25, 3.22, 0.16)).multiply(tmpR.makeRotationZ(-es * 0.22));
        appendColoredGeo(THREE, I, bMarble, lionEarGeo, tmpM2, mCol);
      }
      // Auspicious pearl ball beneath front paw
      tmpM2.copy(m).multiply(tmpS.makeTranslation(0.24, 1.66, 0.44));
      appendColoredGeo(THREE, I, bGold, lionBallGeo, tmpM2, [0.94, 0.74, 0.26]);
    }

    var cMarbleTop = [0.92, 0.90, 0.85];
    var cMarbleBot = [0.74, 0.72, 0.67];
    var cPalWall = [0.64, 0.16, 0.12];

    for (var i = 0; i < N; i++) {
      var fr0 = samples[i];
      var fr1 = samples[(i + 1) % N];
      var onBr = inBridge(i);
      var sec0 = fr0.sec || 'china_start';

      for (var side = -1; side <= 1; side += 2) {
        var e0 = slicePoint(fr0, side);
        var e1 = slicePoint(fr1, side);

        // Ornate Carved White Marble Balustrades + Golden Cat-Paw Finial Posts!
        var balDist = fr0.hw + 0.55;
        var balDist1 = fr1.hw + 0.55;
        var bx0 = fr0.x + fr0.rx * side * balDist, bz0 = fr0.z + fr0.rz * side * balDist;
        var bx1 = fr1.x + fr1.rx * side * balDist1, bz1 = fr1.z + fr1.rz * side * balDist1;
        var mx = (bx0 + bx1) * 0.5, my = (fr0.y + fr1.y) * 0.5, mz = (bz0 + bz1) * 0.5;
        var segL = Math.hypot(bx1 - bx0, bz1 - bz0) + 0.08;

        var skipPf = circDist(i, pf1Idx, N) <= 2 || circDist(i, pf2Idx, N) <= 2 || isScOpen(track, i, side);
        if (!skipPf) {
          var iNextC = (i + 1) % N;
          var iPrevC = (i + N - 1) % N;
          var bCapS = circDist(iPrevC, pf1Idx, N) <= 2 || circDist(iPrevC, pf2Idx, N) <= 2 || isScOpen(track, iPrevC, side);
          var bCapE = circDist(iNextC, pf1Idx, N) <= 2 || circDist(iNextC, pf2Idx, N) <= 2 || isScOpen(track, iNextC, side);
          // Continuous sloped carved marble base curb + balustrade panel + top handrail (smooth across arched bridge & jump!)
          pushSlopedStripBuilder(I, bMarble, fr0, fr1, side * balDist, side * balDist1, 0.0, 0.48, 0.56, cMarbleBot, bCapS, bCapE);
          pushSlopedStripBuilder(I, bMarble, fr0, fr1, side * balDist, side * balDist1, 0.47, 1.09, 0.26, cMarbleTop, bCapS, bCapE);
          pushSlopedStripBuilder(I, bMarble, fr0, fr1, side * balDist, side * balDist1, 1.07, 1.29, 0.48, cMarbleTop, bCapS, bCapE);

          // Finial pillar with sculpted golden cat-ear sphere cap every 3 segments!
          if (i % 3 === 0) {
            tmpM.makeRotationY(-fr0.yaw);
            tmpM.setPosition(bx0, fr0.y, bz0);
            tmpM2.copy(tmpM).multiply(tmpS.makeTranslation(0, 0.74, 0));
            appendColoredGeo(THREE, I, bMarble, postGeo, tmpM2, cMarbleTop);
            tmpM2.copy(tmpM).multiply(tmpS.makeTranslation(0, 1.68, 0));
            appendColoredGeo(THREE, I, bGold, finialSphGeo, tmpM2, [0.96, 0.76, 0.28]);
            for (var fe = -1; fe <= 1; fe += 2) {
              tmpM2.copy(tmpM).multiply(tmpS.makeTranslation(fe * 0.16, 1.94, 0)).multiply(tmpR.makeRotationZ(-fe * 0.25));
              appendColoredGeo(THREE, I, bGold, finialEarGeo, tmpM2, [0.96, 0.76, 0.28]);
            }
          }
        }

        // Marble Bridge Arched Side Stone Fascia + Piers plunging into Emerald Lotus Pond!
        if (onBr) {
          var dropY = pondY - 1.2;
          var bb0 = [bx0, dropY, bz0], bb1 = [bx1, dropY, bz1];
          var bt0 = [bx0, fr0.y - 0.15, bz0], bt1 = [bx1, fr1.y - 0.15, bz1];
          // Only drop solid abutments near ends and piers every 5 segments so arch openings stay visible!
          if (i % 6 === 0 || i === brStart || i === brEnd) {
            I.pushOrientedBoxBuilder(bMarble, bx0, (fr0.y + dropY) * 0.5, bz0, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 1.35, Math.max(1.8, fr0.y - dropY), 2.1, cMarbleBot, 1);
          }
          // Thin arched stone deck fascia rib
          I.pushOrientedBoxBuilder(bMarble, mx, my - 0.52, mz, fr0.rx, fr0.rz, fr0.tx, fr0.tz, 0.75, 1.05, segL, cMarbleTop, 1);
          void bb0; void bb1; void bt0; void bt1;
        } else {
          // Street-side Ornamental Lotus Water Channels along `china_start` (just like concept_map5_chinatown!)
          if (sec0 === 'china_start') {
            var chIn0 = [bx0 + fr0.rx * side * 0.35, pondY + 0.3, bz0 + fr0.rz * side * 0.35];
            var chIn1 = [bx1 + fr1.rx * side * 0.35, pondY + 0.3, bz1 + fr1.rz * side * 0.35];
            var chOut0 = [bx0 + fr0.rx * side * 4.4, pondY + 0.3, bz0 + fr0.rz * side * 4.4];
            var chOut1 = [bx1 + fr1.rx * side * 4.4, pondY + 0.3, bz1 + fr1.rz * side * 4.4];
            if (side < 0) {
              I.pushQuadBuilder(bWater, chOut0, chIn0, chIn1, chOut1, [0, i * 0.15], [0.3, i * 0.15], [0.3, (i + 1) * 0.15], [0, (i + 1) * 0.15], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0, 1, 0]);
            } else {
              I.pushQuadBuilder(bWater, chIn0, chOut0, chOut1, chIn1, [0, i * 0.15], [0.3, i * 0.15], [0.3, (i + 1) * 0.15], [0, (i + 1) * 0.15], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0, 1, 0]);
            }
            if (i % 4 === 1) {
              pushLotusCluster(bx0 + fr0.rx * side * 2.2, pondY + 0.3, bz0 + fr0.rz * side * 2.2, i * 5 + side);
            }
          }
          // Stone retaining skirt beneath elevated palace sections
          if (fr0.y > 0.35 || fr1.y > 0.35) {
            var sk0 = [e0[0] + fr0.rx * side * 0.85, fr0.y, e0[2] + fr0.rz * side * 0.85];
            var sk1 = [e1[0] + fr1.rx * side * 0.85, fr1.y, e1[2] + fr1.rz * side * 0.85];
            var sb0 = [sk0[0], pondY - 1.6, sk0[2]];
            var sb1 = [sk1[0], pondY - 1.6, sk1[2]];
            if (side < 0) I.pushQuadBuilder(bVermilion, sb1, sb0, sk0, sk1, [0, 0], [1, 0], [1, 1], [0, 1], cPalWall, cPalWall, cPalWall, cPalWall);
            else I.pushQuadBuilder(bVermilion, sb0, sb1, sk1, sk0, [0, 0], [1, 0], [1, 1], [0, 1], cPalWall, cPalWall, cPalWall, cPalWall);
          }
        }
      }

      // Guardian Stone Lion-Cats (`石喵`) flanking `china_start` & `china_palace`!
      if (!onBr && (sec0 === 'china_start' || sec0 === 'china_palace') && i % 10 === 2 && circDist(i, pf1Idx, N) > 2 && circDist(i, pf2Idx, N) > 2) {
        for (var ls = -1; ls <= 1; ls += 2) {
          var lDist = fr0.hw + 2.3;
          var lx = fr0.x + fr0.rx * ls * lDist;
          var lz = fr0.z + fr0.rz * ls * lDist;
          if (!isClearOfTrack(samples, lx, lz, 1.2, i, 4)) continue;
          pushGuardianLionCat(lx, fr0.y, lz, fr0.yaw + (ls < 0 ? -Math.PI * 0.5 : Math.PI * 0.5));
        }
      }

      // Jump ramp vermilion-gold launch borders strictly outside road edge (flush with marble balustrade!)
      if (jumpIdx >= 0 && circDist(i, jumpIdx, N) <= 2) {
        var cCapS = circDist((i + N - 1) % N, jumpIdx, N) > 2;
        var cCapE = circDist((i + 1) % N, jumpIdx, N) > 2;
        var cJCol = i % 2 === 0 ? [0.96, 0.78, 0.24] : [0.82, 0.16, 0.12];
        for (var jS = -1; jS <= 1; jS += 2) {
          pushSlopedStripBuilder(
            I, bGold, fr0, fr1,
            jS * (fr0.hw + 0.42), jS * (fr1.hw + 0.42),
            0.0, 0.30, 0.52, cJCol, cCapS, cCapE
          );
        }
      }
    }

    postGeo.dispose(); finialSphGeo.dispose(); finialEarGeo.dispose();
    padGeo.dispose(); petalGeo.dispose(); lotusCoreGeo.dispose();
    lionPlinthGeo.dispose(); lionBodyGeo.dispose(); lionHeadGeo.dispose();
    lionManeGeo.dispose(); lionEarGeo.dispose(); lionBallGeo.dispose();

    // 4. HERO LANDMARK 1 & 2: Two Soaring Vermilion & Emerald-Tile Cat-Ear Paifang Archways (`paifangIndex` & `paifang2Index`)!
    (function buildCatEarPaifangs() {
      var pfIndices = [pf1Idx, pf2Idx];
      var pillarGeo = new THREE.CylinderGeometry(0.68, 0.76, 11.4, 12);
      var sidePillarGeo = new THREE.CylinderGeometry(0.56, 0.64, 9.2, 12);
      var plinthGeo = new THREE.BoxGeometry(2.1, 1.35, 2.1);
      var earOutGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 1.65, 3.2), {
        depth: 0.72, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2,
      });
      earOutGeo.translate(0, 0, -0.36);
      var earInGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 0.95, 1.9), { depth: 0.80, bevelEnabled: false });
      earInGeo.translate(0, 0.30, -0.40);

      var bMatChina = new THREE.MeshStandardMaterial({
        map: mTex.bannerChina,
        emissiveMap: mTex.bannerChina,
        emissive: new THREE.Color(0xffca68),
        emissiveIntensity: 0.32,
        roughness: 0.42,
        metalness: 0.16,
      });
      var plaquePlaneGeo = new THREE.PlaneGeometry(9.6, 5.1);

      function addCurvedChineseRoof(baseMat, lx, ly, lz, width, depth, ridgeH) {
        // Two main pitched jade-tile slopes + upturned flying eaves corner tips + golden ridge bar!
        var slopeW = width;
        var slopeD = depth * 0.58;
        var slopeGeo = new THREE.BoxGeometry(slopeW, 0.28, slopeD);
        var tipGeo = new THREE.BoxGeometry(1.85, 0.26, depth * 0.92);
        var ridgeGeo = new THREE.BoxGeometry(slopeW + 0.8, 0.46, 0.48);
        var pitch = Math.atan2(ridgeH, depth * 0.5);

        tmpM.copy(baseMat).multiply(tmpS.makeTranslation(lx, ly + ridgeH * 0.46, lz + depth * 0.24)).multiply(tmpR.makeRotationX(pitch));
        I.appendGeoToBuilder(THREE, bJadeRoof, slopeGeo, tmpM);
        tmpM.copy(baseMat).multiply(tmpS.makeTranslation(lx, ly + ridgeH * 0.46, lz - depth * 0.24)).multiply(tmpR.makeRotationX(-pitch));
        I.appendGeoToBuilder(THREE, bJadeRoof, slopeGeo, tmpM);
        // Upturned flying eave tips at left & right ends!
        for (var es = -1; es <= 1; es += 2) {
          tmpM.copy(baseMat)
            .multiply(tmpS.makeTranslation(lx + es * (slopeW * 0.5 + 0.45), ly + 0.45, lz))
            .multiply(tmpR.makeRotationZ(es * 0.36));
          I.appendGeoToBuilder(THREE, bJadeRoof, tipGeo, tmpM);
        }
        tmpM.copy(baseMat).multiply(tmpS.makeTranslation(lx, ly + ridgeH + 0.18, lz));
        appendColoredGeo(THREE, I, bGold, ridgeGeo, tmpM, [0.96, 0.78, 0.26]);

        slopeGeo.dispose(); tipGeo.dispose(); ridgeGeo.dispose();
      }

      var cVerm = [0.76, 0.14, 0.11];
      var cVermDark = [0.56, 0.10, 0.08];
      var cGold = [0.96, 0.78, 0.26];

      for (var p = 0; p < pfIndices.length; p++) {
        var pfr = samples[pfIndices[p]];
        var pfMat = new THREE.Matrix4().makeRotationY(-pfr.yaw);
        pfMat.setPosition(pfr.x, pfr.y, pfr.z);
        var mainX = pfr.hw + 1.42;
        var wingX = pfr.hw + 5.22;

        // 4 Heavy Vermilion Pillars seated on carved white marble plinths!
        for (var s = -1; s <= 1; s += 2) {
          tmpM.copy(pfMat).multiply(tmpS.makeTranslation(s * mainX, 0.68, 0));
          appendColoredGeo(THREE, I, bMarble, plinthGeo, tmpM, cMarbleTop);
          tmpM.copy(pfMat).multiply(tmpS.makeTranslation(s * mainX, 6.2, 0));
          appendColoredGeo(THREE, I, bVermilion, pillarGeo, tmpM, cVerm);

          tmpM.copy(pfMat).multiply(tmpS.makeTranslation(s * wingX, 0.68, 0));
          appendColoredGeo(THREE, I, bMarble, plinthGeo, tmpM, cMarbleTop);
          tmpM.copy(pfMat).multiply(tmpS.makeTranslation(s * wingX, 5.1, 0));
          appendColoredGeo(THREE, I, bVermilion, sidePillarGeo, tmpM, cVerm);
        }

        // Main Overhead Crossbeams + Ornate Dougong Brackets (clearance ~8.6m!)
        var mainBeamGeo = new THREE.BoxGeometry(mainX * 2 + 1.6, 1.15, 1.35);
        var topBeamGeo = new THREE.BoxGeometry(mainX * 2 + 1.2, 0.92, 1.15);
        var wingBeamGeo = new THREE.BoxGeometry(wingX - mainX + 1.2, 0.95, 1.15);
        var plaqueFrameGeo = new THREE.BoxGeometry(10.4, 5.7, 0.85);

        tmpM.copy(pfMat).multiply(tmpS.makeTranslation(0, 9.2, 0));
        appendColoredGeo(THREE, I, bVermilion, mainBeamGeo, tmpM, cVermDark);
        tmpM.copy(pfMat).multiply(tmpS.makeTranslation(0, 14.8, 0));
        appendColoredGeo(THREE, I, bVermilion, topBeamGeo, tmpM, cVerm);
        tmpM.copy(pfMat).multiply(tmpS.makeTranslation(0, 12.1, 0));
        appendColoredGeo(THREE, I, bGold, plaqueFrameGeo, tmpM, cGold);

        for (var ws = -1; ws <= 1; ws += 2) {
          tmpM.copy(pfMat).multiply(tmpS.makeTranslation(ws * (mainX + wingX) * 0.5, 8.8, 0));
          appendColoredGeo(THREE, I, bVermilion, wingBeamGeo, tmpM, cVermDark);
        }

        mainBeamGeo.dispose(); topBeamGeo.dispose(); wingBeamGeo.dispose(); plaqueFrameGeo.dispose();

        // Multi-Tier Upturned Emerald-Jade Glazed Tile Roofs!
        addCurvedChineseRoof(pfMat, 0, 15.2, 0, mainX * 1.45, 4.4, 2.5);
        addCurvedChineseRoof(pfMat, 0, 17.8, 0, mainX * 1.05, 3.6, 2.2);
        for (var rs = -1; rs <= 1; rs += 2) {
          addCurvedChineseRoof(pfMat, rs * (mainX + wingX) * 0.5, 9.8, 0, 6.2, 3.8, 1.9);
        }

        // Sculpted 3D Golden Cat-Ears crowning the Paifang Top Roof Ridge (`concept_map5_chinatown`!)
        for (var es = -1; es <= 1; es += 2) {
          tmpM.copy(pfMat)
            .multiply(tmpS.makeTranslation(es * 2.65, 19.6, 0))
            .multiply(tmpR.makeRotationZ(-es * 0.24));
          appendColoredGeo(THREE, I, bGold, earOutGeo, tmpM, cGold);
          appendColoredGeo(THREE, I, bVermilion, earInGeo, tmpM, cVerm);
        }

        // Double-Sided Nano Banana `bannerChina` Imperial Dragon-Cat Festival Plaque!
        var plaqueGrp = new THREE.Group();
        plaqueGrp.position.set(pfr.x, pfr.y, pfr.z);
        plaqueGrp.rotation.order = 'YXZ';
        plaqueGrp.rotation.set(0, -pfr.yaw, 0);
        var pfFront = new THREE.Mesh(plaquePlaneGeo, bMatChina);
        pfFront.position.set(0, 12.1, 0.48);
        plaqueGrp.add(pfFront);
        var pfBack = new THREE.Mesh(plaquePlaneGeo, bMatChina);
        pfBack.position.set(0, 12.1, -0.48);
        pfBack.rotation.y = Math.PI;
        plaqueGrp.add(pfBack);
        worldGroup.add(plaqueGrp);
      }

      pillarGeo.dispose(); sidePillarGeo.dispose(); plinthGeo.dispose();
      earOutGeo.dispose(); earInGeo.dispose();
    })();

    // Pre-compute 5-Story Pagoda world position BEFORE placing pavilions so zero pavilion ever clips the pagoda!
    var pgFr0 = samples[pagodaIdx];
    var pagodaX = pgFr0.x + pgFr0.rx * (pgFr0.hw + 19.0);
    var pagodaZ = pgFr0.z + pgFr0.rz * (pgFr0.hw + 19.0);
    var pagodaY = pgFr0.y - 0.5;
    (function resolvePagodaSpot() {
      var candDists = [19.0, 23.0, 27.0];
      var candSides = [1, -1];
      for (var di = 0; di < candDists.length; di++) {
        for (var si = 0; si < candSides.length; si++) {
          var dist = pgFr0.hw + candDists[di];
          var cx = pgFr0.x + pgFr0.rx * candSides[si] * dist;
          var cz = pgFr0.z + pgFr0.rz * candSides[si] * dist;
          if (isClearOfTrackStrict(samples, cx, cz, 11.5)) {
            pagodaX = cx;
            pagodaZ = cz;
            return;
          }
        }
      }
    })();

    // 5. Vermilion Chinese Timber Pavilions & Teahouses (`facadeChina` + curled emerald-jade upturned eaves!)
    (function buildChinesePavilions() {
      var pW = 12.2, pH = 10.2, pD = 8.0;
      var facGeo = new THREE.PlaneGeometry(pW, pH);
      var bodyGeo = new THREE.BoxGeometry(pW, pH, pD);
      var eaveMidGeo = new THREE.BoxGeometry(pW + 2.2, 0.24, 2.2);
      var roofSlopeGeo = new THREE.BoxGeometry(pW + 2.6, 0.26, 5.6);
      var tipGeo = new THREE.BoxGeometry(1.4, 0.24, pD + 1.8);
      var ridgeGeo = new THREE.BoxGeometry(pW + 3.0, 0.44, 0.48);
      var pitch = 0.56;

      function pushPavilion(cx, cy, cz, yaw, hScale) {
        var mBase = new THREE.Matrix4().makeRotationY(-yaw);
        mBase.setPosition(cx, cy, cz);
        mBase.multiply(new THREE.Matrix4().makeScale(1.0, hScale || 1.0, 1.0));

        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, pH * 0.5, 0));
        appendColoredGeo(THREE, I, bVermilion, bodyGeo, tmpM, [0.68, 0.14, 0.11]);
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, pH * 0.5, pD * 0.5 + 0.04));
        I.appendGeoToBuilder(THREE, bChinaFacade, facGeo, tmpM);

        // Mid-floor emerald-jade tiled veranda eaves overhanging the street!
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, pH * 0.52, pD * 0.5 + 0.95)).multiply(tmpR.makeRotationX(0.42));
        I.appendGeoToBuilder(THREE, bJadeRoof, eaveMidGeo, tmpM);

        // Upper Sweeping Emerald-Jade Tile Gable Roof + Upturned Flying Corner Eaves + Golden Ridge!
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, pH + 1.4, 2.2)).multiply(tmpR.makeRotationX(pitch));
        I.appendGeoToBuilder(THREE, bJadeRoof, roofSlopeGeo, tmpM);
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, pH + 1.4, -2.2)).multiply(tmpR.makeRotationX(-pitch));
        I.appendGeoToBuilder(THREE, bJadeRoof, roofSlopeGeo, tmpM);
        for (var es = -1; es <= 1; es += 2) {
          tmpM.copy(mBase).multiply(tmpS.makeTranslation(es * (pW * 0.5 + 1.35), pH + 0.65, 0)).multiply(tmpR.makeRotationZ(es * 0.34));
          I.appendGeoToBuilder(THREE, bJadeRoof, tipGeo, tmpM);
        }
        tmpM.copy(mBase).multiply(tmpS.makeTranslation(0, pH + 2.85, 0));
        appendColoredGeo(THREE, I, bGold, ridgeGeo, tmpM, [0.96, 0.78, 0.26]);
      }

      for (var bi = 0; bi < N; bi += 5) {
        if (inBridge(bi)) continue;
        if (circDist(bi, pf1Idx, N) <= 4 || circDist(bi, pf2Idx, N) <= 4 || circDist(bi, pagodaIdx, N) <= 6) continue;
        var bfr = samples[bi];
        for (var side = -1; side <= 1; side += 2) {
          var dOff = bfr.hw + (bfr.sec === 'china_start' ? 9.4 : 8.6);
          var bx = bfr.x + bfr.rx * side * dOff;
          var bz = bfr.z + bfr.rz * side * dOff;
          if (Math.hypot(bx - pagodaX, bz - pagodaZ) < 28.5) continue;
          if (!isClearOfTrackStrict(samples, bx, bz, 6.2)) continue;
          var byaw = bfr.yaw + (side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
          pushPavilion(bx, bfr.y - 0.1, bz, byaw, 0.94 + ((bi + (side > 0 ? 1 : 0)) % 3) * 0.11);
        }
      }

      facGeo.dispose(); bodyGeo.dispose(); eaveMidGeo.dispose();
      roofSlopeGeo.dispose(); tipGeo.dispose(); ridgeGeo.dispose();
    })();

    // 6. HERO LANDMARK 3: Dramatic 5-Story Octagonal Vermilion & Gold Cat-Ear Pagoda (`pagodaIndex`, `concept_map5_chinatown`!)
    (function buildCatEarPagoda() {
      var pgMat = new THREE.Matrix4().makeTranslation(pagodaX, pagodaY, pagodaZ);

      // Tiered White Marble Octagonal Terrace Base
      var base1 = new THREE.CylinderGeometry(9.6, 10.6, 2.2, 8);
      var base2 = new THREE.CylinderGeometry(8.2, 8.8, 1.6, 8);
      tmpM.copy(pgMat).multiply(tmpS.makeTranslation(0, 1.1, 0));
      appendColoredGeo(THREE, I, bMarble, base1, tmpM, cMarbleTop);
      tmpM.copy(pgMat).multiply(tmpS.makeTranslation(0, 2.8, 0));
      appendColoredGeo(THREE, I, bMarble, base2, tmpM, cMarbleTop);
      base1.dispose(); base2.dispose();

      // 5 Tapering Octagonal Stories with Glowing Lattice Trim & Upturned Emerald-Jade Eaves!
      var curY = 3.6;
      for (var tier = 0; tier < 5; tier++) {
        var rWall = 6.4 - tier * 0.78;
        var hTier = 5.4 - tier * 0.35;
        var rRoof = rWall + 2.85 - tier * 0.20;
        var wallGeo = new THREE.CylinderGeometry(rWall * 0.96, rWall, hTier, 8);
        var goldRingGeo = new THREE.CylinderGeometry(rWall + 0.16, rWall + 0.16, 0.55, 8);
        var roofConeGeo = new THREE.ConeGeometry(rRoof, 2.7, 8);

        tmpM.copy(pgMat).multiply(tmpS.makeTranslation(0, curY + hTier * 0.5, 0));
        appendColoredGeo(THREE, I, bVermilion, wallGeo, tmpM, [0.76, 0.15, 0.11]);
        tmpM.copy(pgMat).multiply(tmpS.makeTranslation(0, curY + hTier * 0.5, 0));
        appendColoredGeo(THREE, I, bGold, goldRingGeo, tmpM, [0.98, 0.80, 0.30]);
        tmpM.copy(pgMat).multiply(tmpS.makeTranslation(0, curY + hTier + 0.95, 0));
        I.appendGeoToBuilder(THREE, bJadeRoof, roofConeGeo, tmpM);

        wallGeo.dispose(); goldRingGeo.dispose(); roofConeGeo.dispose();
        curY += hTier + 1.45;
      }

      // Golden Pagoda Finial Spire + Sculpted Golden Cat-Ears crowning the summit (~41m high!)
      var spireGeo = new THREE.ConeGeometry(0.65, 6.2, 8);
      var earOutGeo = new THREE.ExtrudeGeometry(makeCatEarShape(THREE, 1.35, 2.85), {
        depth: 0.56, bevelEnabled: true, bevelThickness: 0.10, bevelSize: 0.10, bevelSegments: 2,
      });
      earOutGeo.translate(0, 0, -0.28);
      tmpM.copy(pgMat).multiply(tmpS.makeTranslation(0, curY + 2.8, 0));
      appendColoredGeo(THREE, I, bGold, spireGeo, tmpM, [0.98, 0.80, 0.28]);
      for (var es = -1; es <= 1; es += 2) {
        tmpM.copy(pgMat)
          .multiply(tmpS.makeTranslation(es * 1.75, curY + 0.1, 0))
          .multiply(tmpR.makeRotationZ(-es * 0.24));
        appendColoredGeo(THREE, I, bGold, earOutGeo, tmpM, [0.98, 0.80, 0.28]);
      }
      spireGeo.dispose(); earOutGeo.dispose();
    })();

    // 7. Overhead Festive Rows of Swaying Glowing Red Cat-Face Silk Lanterns (`红猫灯笼阵`, 1 InstancedMesh!)
    var lanternInstances = [];
    (function buildLanternStrings() {
      var cordGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.0, 5);
      var poleGeo = new THREE.CylinderGeometry(0.16, 0.20, 9.5, 8);
      for (var i = 4; i < N; i += 7) {
        var fr = samples[i];
        if (inBridge(i)) continue;
        if (circDist(i, pf1Idx, N) <= 3 || circDist(i, pf2Idx, N) <= 3) continue;
        if (fr.sec !== 'china_start' && fr.sec !== 'china_lanterns' && i % 14 !== 4) continue;

        // On `china_start`, water channels occupy hw + 0.90..4.95 -> seat poles neatly on dry marble coping (hw + 0.65)!
        var span = fr.sec === 'china_start' ? (fr.hw + 0.65) : (fr.hw + 2.4);
        var baseH = fr.y + 8.9;
        var pLx = fr.x - fr.rx * span, pLz = fr.z - fr.rz * span;
        var pRx2 = fr.x + fr.rx * span, pRz2 = fr.z + fr.rz * span;
        if (!isClearOfTrackStrict(samples, pLx, pLz, 0.35) || !isClearOfTrackStrict(samples, pRx2, pRz2, 0.35)) continue;
        // Side vermilion support poles for lantern string (overhead lowest tassel >= 5.79m clear!)
        for (var ps = -1; ps <= 1; ps += 2) {
          tmpM.makeTranslation(fr.x + fr.rx * ps * span, fr.y + 4.65, fr.z + fr.rz * ps * span);
          appendColoredGeo(THREE, I, bVermilion, poleGeo, tmpM, [0.72, 0.14, 0.11]);
        }
        // Sagging festive cord segments + 7 hanging glowing cat-face lanterns per row!
        var numL = 7;
        for (var li = 0; li < numL; li++) {
          var u = -0.82 + (li / (numL - 1)) * 1.64;
          var sag = (1.0 - u * u) * 1.25;
          var lx = fr.x + fr.rx * (u * span);
          var ly = baseH - sag;
          var lz = fr.z + fr.rz * (u * span);
          lanternInstances.push({
            x: lx,
            y: ly,
            z: lz,
            yaw: fr.yaw,
            phaseOff: i * 0.45 + li * 0.72,
          });
        }
        // Simple cord bar across road
        I.pushOrientedBoxBuilder(bVermilion, fr.x, baseH - 0.55, fr.z, fr.rx, fr.rz, fr.tx, fr.tz, span * 2.0, 0.08, 0.08, [0.36, 0.12, 0.10], 1);
      }
      cordGeo.dispose(); poleGeo.dispose();
    })();

    // Build custom Cat-Ear Lantern merged single-mesh geometry for InstancedMesh!
    var lanternBodyGeo = (function makeCatLanternGeo() {
      var bL = I.createGeoBuilder();
      var body = new THREE.SphereGeometry(0.68, 12, 10);
      body.scale(1.06, 0.90, 1.06);
      body.translate(0, -0.72, 0);
      I.appendGeoToBuilder(THREE, bL, body, new THREE.Matrix4());
      // Cute cat ears perched atop every red lantern!
      var earG = new THREE.ConeGeometry(0.22, 0.42, 6);
      for (var es = -1; es <= 1; es += 2) {
        var em = new THREE.Matrix4().makeTranslation(es * 0.42, -0.16, 0).multiply(new THREE.Matrix4().makeRotationZ(-es * 0.28));
        I.appendGeoToBuilder(THREE, bL, earG, em);
      }
      // Hanging silk tassel below lantern
      var tasG = new THREE.ConeGeometry(0.11, 0.55, 6);
      tasG.translate(0, -1.58, 0);
      I.appendGeoToBuilder(THREE, bL, tasG, new THREE.Matrix4());
      body.dispose(); earG.dispose(); tasG.dispose();

      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(bL.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(bL.norm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(bL.uv, 2));
      g.computeBoundingSphere();
      return g;
    })();

    var lanternMat = new THREE.MeshStandardMaterial({
      map: mTex.catLanternTex,
      emissiveMap: mTex.catLanternTex,
      emissive: new THREE.Color(0xff521c),
      emissiveIntensity: 1.32,
      roughness: 0.46,
      metalness: 0.08,
    });
    var lanternMesh = null;
    var lanternDummy = new THREE.Object3D();
    if (lanternInstances.length > 0) {
      lanternMesh = new THREE.InstancedMesh(lanternBodyGeo, lanternMat, lanternInstances.length);
      lanternMesh.castShadow = false;
      lanternMesh.receiveShadow = false;
      worldGroup.add(lanternMesh);
    } else {
      lanternBodyGeo.dispose();
    }

    // 8. Distant Misty Emerald Karst Mountains + Lush Willow & Courtyard Trees (`concept_map5_chinatown`!)
    (function buildKarstAndTrees() {
      // Painterly Rounded Guilin Karst Mountain Hills ringing the sunlit horizon (guaranteed clear of track & lotus pond!)
      var peakGeo = new THREE.SphereGeometry(1.0, 16, 12, 0, TAU, 0, Math.PI * 0.58);
      var bnd = track.bounds || { minX: -40, maxX: 430, minZ: -260, maxZ: 270 };
      var mcx = (bnd.minX + bnd.maxX) * 0.5;
      var mcz = (bnd.minZ + bnd.maxZ) * 0.5;
      var karstObstacles = [
        { x: pond.x, z: pond.z, r: Math.max(pRx, pRz) + 12 },
        { x: pagodaX, z: pagodaZ, r: 20 },
      ];
      for (var k = 0; k < 16; k++) {
        var ang = (k / 16) * TAU + 0.14;
        var kh = 68 + hash01(k * 17) * 56;
        var kr = 76 + hash01(k * 23) * 48;
        var safeK = placeSafeHorizonDome(samples, mcx, mcz, ang, 365 + hash01(k * 13) * 95, kr, kr * 0.90, 75 + hash01(k * 13) * 40, karstObstacles);
        tmpM.makeTranslation(safeK.x, pondY - 6, safeK.z).multiply(new THREE.Matrix4().makeScale(kr, kh, kr * 0.90));
        appendColoredGeo(THREE, I, bFoliage, peakGeo, tmpM, k % 2 === 0 ? [0.24, 0.52, 0.39] : [0.30, 0.58, 0.45]);
      }
      peakGeo.dispose();

      // Lush courtyard trees flanking palace & pond shore
      for (var ti = 0; ti < N; ti += 7) {
        if (inBridge(ti)) continue;
        var tfr = samples[ti];
        var tSide = ti % 14 === 0 ? -1 : 1;
        var tDist = tfr.hw + 16.5;
        var tx = tfr.x + tfr.rx * tSide * tDist;
        var tz = tfr.z + tfr.rz * tSide * tDist;
        if (Math.hypot(tx - pagodaX, tz - pagodaZ) < 18.0) continue;
        if (!isClearOfTrackStrict(samples, tx, tz, 6.2)) continue;
        var tSc = 1.35 + (ti % 4) * 0.18;
        placeSculta(THREE, worldGroup, localSculta, 'tree', tx, tfr.y - 0.2, tz, ti * 0.9, tSc, tSc, tSc, true);
      }
    })();

    // 9. Finalize Merged Static World PBR Meshes
    var roadMat = new THREE.MeshStandardMaterial({
      color: 0xa8a096,
      map: mTex.chinaRoadTex,
      normalMap: mTex.chinaRoadNorm,
      normalScale: new THREE.Vector2(0.90, 0.90),
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.05,
      envMapIntensity: 0.32,
    });
    var startMat = new THREE.MeshStandardMaterial({
      color: 0xb2aaa0,
      map: mTex.chinaStartTex,
      normalMap: mTex.chinaRoadNorm,
      normalScale: new THREE.Vector2(0.76, 0.76),
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.05,
      envMapIntensity: 0.32,
    });
    var chinaFacadeMat = new THREE.MeshStandardMaterial({
      map: mTex.facadeChina.map,
      normalMap: mTex.facadeChina.normalMap,
      normalScale: new THREE.Vector2(0.90, 0.90),
      emissiveMap: mTex.facadeChina.emissiveMap,
      emissive: new THREE.Color(0xffc662),
      emissiveIntensity: 0.95,
      roughness: 0.74,
      metalness: 0.08,
    });
    var jadeRoofMat = new THREE.MeshStandardMaterial({
      map: mTex.jadeTileTex,
      normalMap: mTex.jadeTileNorm,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.42,
      metalness: 0.18,
      envMapIntensity: 0.65,
    });
    var vermilionMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.12,
      envMapIntensity: 0.45,
    });
    var marbleMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.04,
      envMapIntensity: 0.36,
    });
    var goldMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.26,
      metalness: 0.80,
      emissive: new THREE.Color(0x885210),
      emissiveIntensity: 0.22,
      envMapIntensity: 0.85,
    });
    var foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 });
    var lotusPinkMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: new THREE.Color(0x52182c),
      emissiveIntensity: 0.22,
      roughness: 0.65,
      metalness: 0.02,
    });
    var waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x1c8a72,
      map: tex.waterDiffTex,
      normalMap: tex.waterNormalTex,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughness: 0.16,
      metalness: 0.06,
      clearcoat: 0.46,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.58,
    });

    function addBuilt(b, mat, cs, rs) {
      var m = I.finalizeBuilderMesh(THREE, b, mat, cs, rs);
      if (m) worldGroup.add(m);
    }
    addBuilt(bRoad, roadMat, false, true);
    addBuilt(bStart, startMat, false, true);
    addBuilt(bChinaFacade, chinaFacadeMat, false, true);
    addBuilt(bJadeRoof, jadeRoofMat, true, true);
    addBuilt(bVermilion, vermilionMat, true, true);
    addBuilt(bMarble, marbleMat, true, true);
    addBuilt(bGold, goldMat, true, true);
    addBuilt(bFoliage, foliageMat, true, true);
    addBuilt(bLotusPink, lotusPinkMat, false, true);
    addBuilt(bWater, waterMat, false, true);

    // Strict phase accumulation for gently swaying overhead red cat-face lanterns!
    var lanternPhase = 0.0;
    function updateLanterns() {
      if (!lanternMesh) return;
      for (var k = 0; k < lanternInstances.length; k++) {
        var inst = lanternInstances[k];
        var ph = lanternPhase + inst.phaseOff;
        lanternDummy.position.set(inst.x, inst.y, inst.z);
        lanternDummy.rotation.order = 'YXZ';
        lanternDummy.rotation.set(Math.sin(ph * 0.8) * 0.08, -inst.yaw, Math.sin(ph) * 0.14);
        lanternDummy.scale.set(1, 1, 1);
        lanternDummy.updateMatrix();
        lanternMesh.setMatrixAt(k, lanternDummy.matrix);
      }
      lanternMesh.instanceMatrix.needsUpdate = true;
    }
    updateLanterns();

    return {
      group: worldGroup,
      theme: {
        skyKey: 'skyChina',
        bgHex: 0x76b8ec,
        bgIntensity: 0.98,
        envIntensity: 0.50,
        fogHex: 0x9ccff2,
        fogDensity: 0.00046,
        hemiSky: 0x76c2fc,
        hemiGround: 0x72402c,
        hemiIntensity: 0.48,
        sunHex: 0xfff0c8,
        sunIntensity: 3.20,
        sunDir: [-0.46, 0.72, -0.52],
        exposure: 0.96,
        bloomStrength: 0.18,
        bloomRadius: 0.24,
        bloomThreshold: 1.36,
      },
      animate: function (dt) {
        lanternPhase = (lanternPhase + dt * 1.65) % TAU;
        updateLanterns();
      },
    };
  }

  /* --------------------------------------------------- Public Entry Point */

  function buildMap(THREE, scene, track, tex, scultaStatic, maxAniso, I) {
    if (!THREE || !scene || !track || !I) return null;
    var mapId = track.mapId || (track.map && track.map.id) || '';
    if (
      mapId !== 'city-11' &&
      mapId !== 'akina-meow' &&
      mapId !== 'autumn-meow' &&
      mapId !== 'meow-china'
    ) {
      return null;
    }

    var localSculta = makeLocalScultaPool(scultaStatic);
    var mTex = getMapTextureSuite(THREE, maxAniso || 4, I);

    if (mapId === 'city-11') {
      return buildCity11(THREE, scene, track, tex, localSculta, mTex, I);
    }
    if (mapId === 'akina-meow') {
      return buildAkinaMeow(THREE, scene, track, tex, localSculta, mTex, I);
    }
    if (mapId === 'autumn-meow') {
      return buildAutumnMeow(THREE, scene, track, tex, localSculta, mTex, I);
    }
    if (mapId === 'meow-china') {
      return buildMeowChina(THREE, scene, track, tex, localSculta, mTex, I);
    }
    return null;
  }

  return { buildMap: buildMap };
});
