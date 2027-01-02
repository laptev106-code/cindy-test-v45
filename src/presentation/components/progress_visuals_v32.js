(function (global) {
  'use strict';

  function dayKeyFromDate(date) {
    if (!date || !Number.isFinite(date.getTime())) return '';
    return (
      date.getFullYear() +
      '-' +
      String(date.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(date.getDate()).padStart(2, '0')
    );
  }

  function recordDayKey(record) {
    if (!record || typeof record !== 'object') return '';
    if (typeof record.localDayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.localDayKey)) {
      return record.localDayKey;
    }
    if (record.completedAt) {
      var parsed = new Date(record.completedAt);
      if (Number.isFinite(parsed.getTime())) return dayKeyFromDate(parsed);
    }
    return '';
  }

  function formatShortDate(record, isEn) {
    if (record && record.completedAt) {
      var d = new Date(record.completedAt);
      if (Number.isFinite(d.getTime())) {
        return d.toLocaleDateString(isEn ? 'en-US' : 'ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
      }
    }
    return '';
  }

  function createSvgElement(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, String(attrs[k]));
      });
    }
    return el;
  }

  function renderProgressVisualCard(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var allRecords = Array.isArray(opts.records) ? opts.records : [];
    var isEn = opts.language === 'en';

    var card = document.createElement('article');
    card.className = 'card progress-visual-card';

    var head = document.createElement('div');
    head.className = 'progress-visual-head';
    var eyebrow = document.createElement('span');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = isEn ? 'ROUNDS TREND' : 'ДИНАМИКА КРУГОВ';
    var badge = document.createElement('small');
    var recent = allRecords
      .filter(function (r) { return r && Number(r.rounds) > 0; })
      .slice(0, 10)
      .sort(function (a, b) {
        var ta = a.completedAt ? Date.parse(a.completedAt) || 0 : 0;
        var tb = b.completedAt ? Date.parse(b.completedAt) || 0 : 0;
        return ta - tb;
      });
    badge.textContent = recent.length
      ? (isEn ? 'Last ' + recent.length : 'Последние ' + recent.length)
      : (isEn ? 'No data yet' : 'Нет данных');
    head.append(eyebrow, badge);
    card.append(head);

    if (!recent.length) {
      var empty = document.createElement('p');
      empty.className = 'progress-visual-empty';
      empty.textContent = isEn
        ? 'Complete your first workout to see your rounds trend and 28-day activity.'
        : 'После первой завершённой тренировки здесь появится график кругов и календарь за 28 дней.';
      card.append(empty);
    } else {
      var width = 320;
      var height = 118;
      var padX = 12;
      var padTop = 18;
      var padBottom = 22;
      var plotH = height - padTop - padBottom;
      var plotW = width - padX * 2;
      var maxRounds = Math.max.apply(
        null,
        recent.map(function (r) { return Math.max(1, Number(r.rounds) || 1); })
      );
      var maxScale = Math.max(maxRounds, 4);

      var svg = createSvgElement('svg', {
        class: 'progress-trend-svg',
        viewBox: '0 0 ' + width + ' ' + height,
        role: 'img',
        'aria-label': isEn ? 'Rounds trend bar chart' : 'График кругов по тренировкам'
      });

      [0.25, 0.5, 0.75, 1].forEach(function (ratio) {
        var y = Math.round((padTop + plotH * (1 - ratio)) * 10) / 10;
        svg.appendChild(
          createSvgElement('line', {
            x1: padX,
            y1: y,
            x2: width - padX,
            y2: y,
            class: 'progress-trend-grid'
          })
        );
      });

      var count = recent.length;
      var step = plotW / Math.max(1, count);
      var barW = Math.min(26, Math.max(10, Math.floor(step * 0.58)));

      recent.forEach(function (rec, idx) {
        var val = Math.max(0, Number(rec.rounds) || 0);
        var h = Math.max(6, (val / maxScale) * plotH);
        var x = padX + step * idx + (step - barW) / 2;
        var y = padTop + plotH - h;
        var isPeak = val === maxRounds && val > 0;

        svg.appendChild(
          createSvgElement('rect', {
            x: x.toFixed(1),
            y: y.toFixed(1),
            width: barW.toFixed(1),
            height: h.toFixed(1),
            rx: 5,
            class: 'progress-trend-bar' + (isPeak ? ' is-peak' : '')
          })
        );

        var valText = createSvgElement('text', {
          x: (x + barW / 2).toFixed(1),
          y: Math.max(11, y - 5).toFixed(1),
          'text-anchor': 'middle',
          class: 'progress-trend-val' + (isPeak ? ' is-peak' : '')
        });
        valText.textContent = String(val);
        svg.appendChild(valText);

        if (idx === 0 || idx === count - 1 || count <= 5) {
          var dateStr = formatShortDate(rec, isEn) || String(idx + 1);
          var lbl = createSvgElement('text', {
            x: (x + barW / 2).toFixed(1),
            y: height - 4,
            'text-anchor': 'middle',
            class: 'progress-trend-axis'
          });
          lbl.textContent = dateStr;
          svg.appendChild(lbl);
        }
      });

      card.append(svg);
    }

    var activeDaysMap = Object.create(null);
    allRecords.forEach(function (rec) {
      var k = recordDayKey(rec);
      if (k) activeDaysMap[k] = (activeDaysMap[k] || 0) + 1;
    });

    var streakWrap = document.createElement('div');
    streakWrap.className = 'progress-heatmap-wrap';
    var streakHead = document.createElement('div');
    streakHead.className = 'progress-visual-head';
    var streakTitle = document.createElement('span');
    streakTitle.className = 'eyebrow';
    streakTitle.textContent = isEn ? '28-DAY CONSISTENCY' : 'АКТИВНОСТЬ · 28 ДНЕЙ';
    var activeCount = 0;

    var cells = document.createElement('div');
    cells.className = 'progress-heatmap-grid';
    var today = new Date();
    today.setHours(0, 0, 0, 0);

    for (var offset = 27; offset >= 0; offset--) {
      var day = new Date(today.getTime() - offset * 86400000);
      var key = dayKeyFromDate(day);
      var hits = activeDaysMap[key] || 0;
      if (hits > 0) activeCount += 1;
      var cell = document.createElement('span');
      cell.className =
        'progress-heatmap-cell' +
        (hits >= 2 ? ' is-high' : hits === 1 ? ' is-active' : '') +
        (offset === 0 ? ' is-today' : '');
      cell.title = key + (hits ? ' (' + hits + ')' : '');
      cell.setAttribute('aria-label', key + ': ' + hits);
      cells.append(cell);
    }

    var streakSub = document.createElement('small');
    streakSub.textContent = isEn
      ? activeCount + ' / 28 days'
      : activeCount + ' из 28 дн.';
    streakHead.append(streakTitle, streakSub);
    streakWrap.append(streakHead, cells);
    card.append(streakWrap);

    return card;
  }

  function renderSharePosterBlob(options) {
    return new Promise(function (resolve) {
      try {
        var opts = options || {};
        var isEn = Boolean(opts.isEn);
        var rounds = Math.max(0, Number(opts.rounds) || 0);
        var durationText = String(opts.durationText || '0:00');
        var avgText = String(opts.avgText || '—');
        var bestText = String(opts.bestText || '—');
        var compText = String(opts.compositionText || '');

        var canvas = document.createElement('canvas');
        canvas.width = 1080;
        canvas.height = 1350;
        var ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        var grad = ctx.createLinearGradient(0, 0, 1080, 1350);
        grad.addColorStop(0, '#0e1c3e');
        grad.addColorStop(0.55, '#0a1430');
        grad.addColorStop(1, '#050b1b');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 1080, 1350);

        ctx.fillStyle = 'rgba(2, 151, 222, 0.16)';
        ctx.beginPath();
        ctx.arc(880, 210, 310, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(252, 115, 77, 0.14)';
        ctx.beginPath();
        ctx.arc(180, 1120, 260, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#38bdf8';
        ctx.font = '800 34px system-ui, -apple-system, sans-serif';
        var channel = (typeof global !== 'undefined' && global.CINDY_CHANNEL) || 'live';
        ctx.fillText(channel === 'test45' ? 'CINDY / COACH V4.5' : (channel === 'test' ? 'CINDY / COACH V4' : 'CINDY / COACH V3.5'), 88, 128);

        ctx.fillStyle = 'rgba(240, 247, 255, 0.65)';
        ctx.font = '700 26px system-ui, -apple-system, sans-serif';
        ctx.fillText(isEn ? 'WORKOUT COMPLETED' : 'ТРЕНИРОВКА ЗАВЕРШЕНА', 88, 220);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 184px system-ui, -apple-system, sans-serif';
        ctx.fillText(String(rounds), 84, 430);

        ctx.fillStyle = '#fc734d';
        ctx.font = '800 54px system-ui, -apple-system, sans-serif';
        ctx.fillText(String(opts.roundsLabel || (isEn ? 'ROUNDS' : 'КРУГОВ')).toUpperCase(), 88, 505);

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(88, 575);
        ctx.lineTo(992, 575);
        ctx.stroke();

        var stats = [
          [isEn ? 'DURATION' : 'ВРЕМЯ', durationText],
          [isEn ? 'AVG LAP' : 'СРЕДНИЙ КРУГ', avgText],
          [isEn ? 'BEST LAP' : 'ЛУЧШИЙ КРУГ', bestText]
        ];
        stats.forEach(function (pair, i) {
          var sx = 88 + i * 315;
          ctx.fillStyle = 'rgba(240, 247, 255, 0.6)';
          ctx.font = '700 24px system-ui, -apple-system, sans-serif';
          ctx.fillText(pair[0], sx, 650);
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 58px system-ui, -apple-system, sans-serif';
          ctx.fillText(pair[1], sx, 725);
        });

        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fillRect(88, 825, 904, 170);
        ctx.fillStyle = 'rgba(240, 247, 255, 0.6)';
        ctx.font = '700 22px system-ui, -apple-system, sans-serif';
        ctx.fillText(isEn ? 'ROUND STRUCTURE' : 'СОСТАВ КРУГА', 120, 880);
        ctx.fillStyle = '#f0f7ff';
        ctx.font = '600 34px system-ui, -apple-system, sans-serif';
        ctx.fillText(compText.slice(0, 44), 120, 945);

        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 30px system-ui, -apple-system, sans-serif';
        var botHandle = channel === 'test45' ? '@cindy_test_v45_bot' : (channel === 'test' ? '@cindy_test_v4_bot' : '@cindy_coach_v3_bot');
        ctx.fillText(botHandle, 88, 1245);

        canvas.toBlob(function (blob) {
          resolve(blob || null);
        }, 'image/png');
      } catch (_) {
        resolve(null);
      }
    });
  }

  function medianNum(values) {
    var clean = values.filter(function (v) { return Number.isFinite(v) && v >= 0; }).sort(function (a, b) { return a - b; });
    if (!clean.length) return null;
    var mid = Math.floor(clean.length / 2);
    return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  }

  function formatDurationShort(sec, isEn) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (h > 0) return h + (isEn ? 'h ' : ' ч ') + m + (isEn ? 'm' : ' мин');
    if (m > 0) return m + (isEn ? ' min' : ' мин');
    return s + (isEn ? ' s' : ' с');
  }

  function formatLapShort(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var rem = s % 60;
    return m + ':' + String(rem).padStart(2, '0');
  }

  function computeAthleticTier(allRecords, profile, isEn) {
    var valid = (Array.isArray(allRecords) ? allRecords : []).filter(function (r) { return r && Number(r.rounds) > 0; });
    var sessions = valid.length;
    var medRounds = medianNum(valid.map(function (r) { return Number(r.rounds) || 0; })) || 0;
    var bestRounds = valid.length ? Math.max.apply(null, valid.map(function (r) { return Number(r.rounds) || 0; })) : 0;
    var totalRounds = valid.reduce(function (sum, r) { return sum + (Number(r.rounds) || 0); }, 0);
    var weightKg = Number(profile && profile.weightKg);
    var bwFactor = (Number.isFinite(weightKg) && weightKg >= 40 && weightKg <= 200) ? Math.pow(weightKg / 75, 0.35) : 1.0;

    // 28-day consistency bonus
    var nowMs = Date.now();
    var recentDays = Object.create(null);
    valid.forEach(function (r) {
      var ts = r.completedAt ? Date.parse(r.completedAt) : 0;
      if (ts && nowMs - ts <= 28 * 86400000) {
        var dk = recordDayKey(r);
        if (dk) recentDays[dk] = true;
      }
    });
    var active28 = Object.keys(recentDays).length;
    var score = Math.round(sessions * 12 + totalRounds * 2.2 * bwFactor + medRounds * 14 * bwFactor + active28 * 18);

    var tiers = isEn
      ? [
          { min: 0, title: 'Start', hint: 'Complete 3 workouts to build your baseline' },
          { min: 80, title: 'Base', hint: 'Steady volume and clean reps' },
          { min: 220, title: 'Rhythm', hint: 'Repeatable weekly training habit' },
          { min: 450, title: 'Solid', hint: 'Strong work capacity across rounds' },
          { min: 800, title: 'Advanced', hint: 'High density and consistent pace' },
          { min: 1300, title: 'Cindy Master', hint: 'Proven long-term athletic output' }
        ]
      : [
          { min: 0, title: 'Старт', hint: 'Закройте 3 тренировки для базовой оценки' },
          { min: 80, title: 'База', hint: 'Закладывается рабочий объём' },
          { min: 220, title: 'Ритм', hint: 'Формируется устойчивая привычка' },
          { min: 450, title: 'Стабильность', hint: 'Уверенный темп на дистанции' },
          { min: 800, title: 'Продвинутый', hint: 'Высокая плотность и запас сил' },
          { min: 1300, title: 'Мастер Cindy', hint: 'Доказанный атлетический уровень' }
        ];

    var idx = 0;
    for (var i = 0; i < tiers.length; i++) {
      if (score >= tiers[i].min) idx = i;
    }
    var current = tiers[idx];
    var next = tiers[idx + 1] || null;
    var pct = next ? Math.max(0, Math.min(1, (score - current.min) / Math.max(1, next.min - current.min))) : 1;

    return {
      score: score,
      sessions: sessions,
      medRounds: Math.round(medRounds * 10) / 10,
      bestRounds: bestRounds,
      active28: active28,
      title: current.title,
      hint: current.hint,
      nextTitle: next ? next.title : null,
      nextMin: next ? next.min : current.min,
      remaining: next ? Math.max(0, next.min - score) : 0,
      ratio: pct,
      levelNumber: idx + 1,
      maxLevel: tiers.length
    };
  }

  function formatFatigueLabel(argon, isEn) {
    if (!argon || !argon.valid) return null;
    if (argon.state === 'MUSCULAR_WALL') {
      return {
        tone: 'warn',
        badge: isEn ? 'Wall · Rd ' + (argon.wallRound || '?') : 'Стенка · круг ' + (argon.wallRound || '?'),
        note: isEn
          ? 'Sharp slowdown detected (FI ' + argon.fatigueIndex + ', spike ' + argon.spikeIndex + '×). Trim reps slightly next session.'
          : 'Резкий спад скорости (FI ' + argon.fatigueIndex + ', скачок ' + argon.spikeIndex + '×). Тренер учтёт это при подборе.'
      };
    }
    if (argon.state === 'METABOLIC_DRIFT') {
      return {
        tone: 'calm',
        badge: isEn ? 'Drift · FI ' + argon.fatigueIndex : 'Закисление · FI ' + argon.fatigueIndex,
        note: isEn
          ? 'Gradual fade across the session. Keep movement difficulty steady and pace early rounds.'
          : 'Плавная просадка темпа к финишу. Лучше чуть ровнее начать первые круги.'
      };
    }
    if (argon.state === 'UNDERLOAD') {
      return {
        tone: 'up',
        badge: isEn ? 'Headroom · ' + Math.round(argon.averageSeconds) + 's/rd' : 'Запас · ' + Math.round(argon.averageSeconds) + ' с/круг',
        note: isEn
          ? 'Fast steady rounds under 45s. Room to step up difficulty or add reps.'
          : 'Быстрый ровный круг короче 45 с. Есть запас для усложнения.'
      };
    }
    return {
      tone: 'good',
      badge: isEn ? 'Optimal · FI ' + argon.fatigueIndex : 'Ровный темп · FI ' + argon.fatigueIndex,
      note: isEn
        ? 'Solid pace control inside the target working window.'
        : 'Хороший контроль темпа в рабочем коридоре.'
    };
  }

  function renderAthleticProgressionCard(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var allRecords = Array.isArray(opts.records) ? opts.records : [];
    var isEn = opts.language === 'en';
    var coreApi = opts.coreApi || global.CindyAdaptiveCoachV3;
    var achievements = opts.achievements || null;
    var tier = computeAthleticTier(allRecords, opts.profile, isEn);

    var card = document.createElement('article');
    card.className = 'card progress-tier-card';

    var head = document.createElement('div');
    head.className = 'progress-tier-head';
    var titleWrap = document.createElement('div');
    titleWrap.className = 'progress-tier-title';
    var kicker = document.createElement('span');
    kicker.className = 'eyebrow';
    kicker.textContent = isEn ? 'ATHLETIC LEVEL' : 'УРОВЕНЬ ПОДГОТОВКИ';
    var name = document.createElement('b');
    name.textContent = tier.title;
    titleWrap.append(kicker, name);

    var pill = document.createElement('span');
    pill.className = 'progress-tier-pill';
    pill.textContent = tier.levelNumber + ' / ' + tier.maxLevel + ' · ' + tier.score;
    head.append(titleWrap, pill);

    var barWrap = document.createElement('div');
    barWrap.className = 'progress-tier-rail';
    var barFill = document.createElement('i');
    barFill.style.transform = 'scaleX(' + tier.ratio.toFixed(4) + ')';
    barWrap.append(barFill);

    var meta = document.createElement('small');
    meta.className = 'progress-tier-meta';
    meta.textContent = tier.nextTitle
      ? (isEn
          ? tier.remaining + ' pts to ' + tier.nextTitle + ' · ' + tier.hint
          : 'До «' + tier.nextTitle + '»: ' + tier.remaining + ' очк. · ' + tier.hint)
      : tier.hint;

    card.append(head, barWrap, meta);

    // Last session pacing insight from Argon FI/SI
    if (coreApi && typeof coreApi.computeArgonFatigueMetrics === 'function' && allRecords.length) {
      var latestWithLaps = allRecords.find(function (r) { return r && Array.isArray(r.laps) && r.laps.length >= 3; });
      if (latestWithLaps) {
        var fatigue = coreApi.computeArgonFatigueMetrics(latestWithLaps.laps);
        var info = formatFatigueLabel(fatigue, isEn);
        if (info) {
          var paceBox = document.createElement('div');
          paceBox.className = 'progress-pacing-box is-' + info.tone;
          var pHead = document.createElement('div');
          pHead.className = 'progress-pacing-head';
          var pTitle = document.createElement('span');
          pTitle.textContent = isEn ? 'LAST SESSION PACING' : 'ТЕМП ПРОШЛОЙ ТРЕНИРОВКИ';
          var pBadge = document.createElement('strong');
          pBadge.textContent = info.badge;
          pHead.append(pTitle, pBadge);
          var pNote = document.createElement('small');
          pNote.textContent = info.note;
          paceBox.append(pHead, pNote);
          card.append(paceBox);
        }
      }
    }

    // Closest upcoming milestone highlight (without opening full drawer)
    if (achievements && Array.isArray(achievements.lines)) {
      var pending = achievements.lines
        .filter(function (line) { return line && !line.complete && line.nextMilestone !== null; })
        .sort(function (a, b) { return (b.progressRatio || 0) - (a.progressRatio || 0); });
      if (pending.length) {
        var top = pending[0];
        var ms = document.createElement('div');
        ms.className = 'progress-milestone-preview';
        var msHead = document.createElement('div');
        var msLabel = document.createElement('span');
        var enMap = { sessions: 'Workouts', duration: 'Training time', rounds: 'Rounds', repetitions: 'Repetitions', rhythm: 'Rhythm' };
        msLabel.textContent = (isEn ? 'Next goal · ' : 'Ближайшая цель · ') + (isEn ? (enMap[top.id] || top.label) : top.label);
        var msPct = document.createElement('strong');
        msPct.textContent = Math.round((top.progressRatio || 0) * 100) + '%';
        msHead.append(msLabel, msPct);
        var msRail = document.createElement('div');
        msRail.className = 'progress-milestone-rail';
        var msFill = document.createElement('i');
        msFill.style.transform = 'scaleX(' + Math.max(0.02, Math.min(1, top.progressRatio || 0)).toFixed(4) + ')';
        msRail.append(msFill);
        ms.append(msHead, msRail);
        card.append(ms);
      }
    }

    return card;
  }

  function renderMuscleBalanceCard(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var allRecords = Array.isArray(opts.records) ? opts.records : [];
    var isEn = opts.language === 'en';
    var coreApi = opts.coreApi || global.CindyAdaptiveCoachV3;
    if (!coreApi || typeof coreApi.computeArgonMuscleStimulus !== 'function' || !allRecords.length) return null;

    var stim = coreApi.computeArgonMuscleStimulus(allRecords, opts.matrix || null, new Date().toISOString());
    var defs = isEn
      ? [
          { id: 'pull', label: 'Pull' },
          { id: 'push', label: 'Push' },
          { id: 'squat', label: 'Squats' },
          { id: 'abs', label: 'Core' },
          { id: 'dip', label: 'Dips' }
        ]
      : [
          { id: 'pull', label: 'Тяга' },
          { id: 'push', label: 'Жим' },
          { id: 'squat', label: 'Приседания' },
          { id: 'abs', label: 'Кор' },
          { id: 'dip', label: 'Брусья' }
        ];

    var rows = defs.filter(function (d) { return d.id !== 'dip' || (stim.stimulus.dip || 0) > 0; });
    var maxVal = Math.max.apply(null, rows.map(function (d) { return stim.stimulus[d.id] || 0; }).concat([10]));

    var card = document.createElement('article');
    card.className = 'card progress-muscle-card';
    var head = document.createElement('div');
    head.className = 'progress-visual-head';
    var eyebrow = document.createElement('span');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = isEn ? 'MUSCLE BALANCE · 7D DECAY' : 'БАЛАНС НАГРУЗКИ · 7 ДН.';
    var note = document.createElement('small');
    note.textContent = isEn ? 'Half-life 3d' : 'Полураспад 3 дн.';
    head.append(eyebrow, note);
    card.append(head);

    var list = document.createElement('div');
    list.className = 'progress-muscle-list';
    rows.forEach(function (d) {
      var val = stim.stimulus[d.id] || 0;
      var days = stim.lastSeenDays[d.id];
      var ratio = maxVal > 0 ? Math.max(0, Math.min(1, val / maxVal)) : 0;
      var status = '';
      if (days === null || days === undefined) status = isEn ? 'idle' : 'не было';
      else if (days <= 1) status = isEn ? 'active' : 'в работе';
      else if (days <= 4) status = isEn ? days + 'd ago' : days + ' дн. назад';
      else status = isEn ? 'ready · ' + days + 'd' : 'свежие · ' + days + ' дн.';

      var row = document.createElement('div');
      row.className = 'progress-muscle-row' + (days === null || days >= 5 ? ' is-due' : '');
      var top = document.createElement('div');
      top.className = 'progress-muscle-top';
      var lbl = document.createElement('b');
      lbl.textContent = d.label;
      var meta = document.createElement('small');
      meta.textContent = status;
      top.append(lbl, meta);

      var rail = document.createElement('div');
      rail.className = 'progress-muscle-rail';
      var fill = document.createElement('i');
      fill.style.transform = 'scaleX(' + (val > 0 ? Math.max(0.04, ratio) : 0).toFixed(4) + ')';
      rail.append(fill);

      row.append(top, rail);
      list.append(row);
    });
    card.append(list);

    if (stim.coreDue) {
      var tip = document.createElement('p');
      tip.className = 'progress-muscle-tip';
      tip.textContent = isEn
        ? 'Core has low recent stimulus — add it as slot 4 in Plan when ready.'
        : 'Кор давно без прямой нагрузки — при желании добавьте его 4-м слотом в Плане.';
      card.append(tip);
    }

    return card;
  }

  function renderPersonalRecordsCard(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var pr = opts.achievements && opts.achievements.personalRecords;
    if (!pr) return null;
    var isEn = opts.language === 'en';
    var hasAny = pr.bestRounds !== null || pr.longestDurationSeconds !== null || pr.highestSessionRepetitions !== null;
    if (!hasAny) return null;

    var card = document.createElement('article');
    card.className = 'card progress-records-card';
    var head = document.createElement('div');
    head.className = 'progress-visual-head';
    var eyebrow = document.createElement('span');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = isEn ? 'PERSONAL RECORDS' : 'ЛИЧНЫЕ РЕКОРДЫ';
    var sub = document.createElement('small');
    sub.textContent = isEn ? 'Verified log' : 'По истории';
    head.append(eyebrow, sub);

    var grid = document.createElement('div');
    grid.className = 'progress-records-grid';
    var items = [
      {
        label: isEn ? 'BEST ROUNDS' : 'МАКС. КРУГОВ',
        value: pr.bestRounds !== null ? String(pr.bestRounds) : '—'
      },
      {
        label: isEn ? 'BEST LAP*' : 'БЫСТРЫЙ КРУГ*',
        value: pr.fastestLapSeconds !== null ? formatLapShort(pr.fastestLapSeconds) : '—'
      },
      {
        label: isEn ? 'MAX REPS' : 'МАКС. ПОВТ.',
        value: pr.highestSessionRepetitions !== null ? String(pr.highestSessionRepetitions) : '—'
      },
      {
        label: isEn ? 'BEST STREAK' : 'ЛУЧШАЯ СЕРИЯ',
        value: pr.maximumConsecutiveTrainingDays > 0 ? (pr.maximumConsecutiveTrainingDays + (isEn ? ' d' : ' дн.')) : '—'
      },
      {
        label: isEn ? 'LONGEST' : 'МАКС. ВРЕМЯ',
        value: pr.longestDurationSeconds !== null ? formatDurationShort(pr.longestDurationSeconds, isEn) : '—'
      }
    ];
    items.forEach(function (it) {
      var cell = document.createElement('div');
      cell.className = 'progress-record-tile';
      var lbl = document.createElement('span');
      lbl.textContent = it.label;
      var val = document.createElement('b');
      val.textContent = it.value;
      cell.append(lbl, val);
      grid.append(cell);
    });

    var footnote = document.createElement('small');
    footnote.className = 'progress-records-note';
    footnote.textContent = isEn
      ? '* Fastest lap unlocks after 3 comparable workouts.'
      : '* Быстрый круг считается после 3 сопоставимых тренировок.';

    card.append(head, grid, footnote);
    return card;
  }

  global.CINDYProgressVisualsV32 = Object.freeze({
    renderProgressVisualCard: renderProgressVisualCard,
    renderAthleticProgressionCard: renderAthleticProgressionCard,
    renderMuscleBalanceCard: renderMuscleBalanceCard,
    renderPersonalRecordsCard: renderPersonalRecordsCard,
    computeAthleticTier: computeAthleticTier,
    renderSharePosterBlob: renderSharePosterBlob
  });
})(typeof window !== 'undefined' ? window : globalThis);
