import Toybox.Activity;
import Toybox.ActivityMonitor;
import Toybox.Application;
import Toybox.Complications;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.Time.Gregorian;
import Toybox.UserProfile;
import Toybox.WatchUi;
import Toybox.Weather;

// Draws whatever the Figma design describes. Positions, fonts and colors live in the
// generated source/Layout.mc (`npm run sync`). This file only knows how to turn a
// layer key (:time, :steps, ...) into a value.
class VertigoWatchFaceView extends WatchUi.WatchFace {

    private var _bg as BitmapResource?;
    private var _aodBg as BitmapResource?; // loaded only while in always-on
    private var _active as Array<Dictionary> = [] as Array<Dictionary>;
    private var _aod as Array<Dictionary> = [] as Array<Dictionary>;
    private var _fonts as Dictionary = {};
    private var _bitmaps as Dictionary = {};
    private var _ranAt as Number = 0; // when _ran was last checked (epoch seconds)
    private var _ran as Boolean = false; // a run was recorded today (watch activity history)
    private var _sleeping as Boolean = false;
    private var _train as Dictionary? = null; // from vertigorunning.com/api/watch, via TrainingService

    function initialize() {
        WatchFace.initialize();
    }

    function onLayout(dc as Dc) as Void {
        _bg = WatchUi.loadResource(Rez.Drawables.Background) as BitmapResource;
        _active = Layout.active();
        _aod = Layout.aod();
    }

    function onUpdate(dc as Dc) as Void {
        if (dc has :setAntiAlias) {
            dc.setAntiAlias(true);
        }
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        if (Layout.USES_WEB) {
            _train = Application.Storage.getValue("train") as Dictionary?;
        }

        if (_sleeping && System.getDeviceSettings().requiresBurnInProtection) {
            // Always-on (AMOLED): no background, few lit pixels, nudge everything each minute.
            var m = System.getClockTime().min;
            var dx = (m % 5) * 2 - 4;
            var dy = ((m / 5) % 5) * 2 - 4;
            if (_aodBg != null) {
                dc.drawBitmap(dx, dy, _aodBg);
            }
            drawElements(dc, _aod, dx, dy);
        } else {
            if (_bg != null) {
                dc.drawBitmap(0, 0, _bg);
            }
            drawElements(dc, _active, 0, 0);
        }
    }

    private function drawElements(dc as Dc, els as Array<Dictionary>, dx as Number, dy as Number) as Void {
        for (var i = 0; i < els.size(); i++) {
            var el = els[i];
            if (el[:when] != null && !flagOn(el[:when])) {
                continue;
            }
            if (el[:kind] == :icon) {
                dc.drawBitmap((el[:x] as Number) + dx, (el[:y] as Number) + dy, bitmapFor(el[:bmp]));
            } else if (el[:kind] == :arc) {
                drawArc(dc, el, dx, dy);
            } else if (el[:kind] == :segs) {
                drawSegments(dc, el, dx, dy);
            } else {
                var text = textFor(el);
                dc.setColor(el[:color] as Number, Graphics.COLOR_TRANSPARENT);
                dc.drawText((el[:x] as Number) + dx, (el[:y] as Number) + dy, fontFor(el[:font]), text, el[:just] as Number);
            }
        }
    }

    private function bitmapFor(id) as BitmapResource {
        var b = _bitmaps[id];
        if (b == null) {
            b = WatchUi.loadResource(id);
            _bitmaps[id] = b;
        }
        return b as BitmapResource;
    }

    // Conditional layers (todayDone / todayPending in Figma)
    private function flagOn(flag) as Boolean {
        if (flag == :todayDone) {
            return ranToday();
        } else if (flag == :todayPending) {
            var t = todayWorkout();
            return !t.equals("--") && !t.equals("REST") && !ranToday();
        }
        return false;
    }

    // Ran today? The watch's own activity history (instant, right after you save a run), or the
    // website (Intervals.icu) as a backup. Checked at most every 2 minutes.
    private function ranToday() as Boolean {
        if (_train != null && todayStr().equals(_train["d"]) && _train["td"] == 1) {
            return true;
        }
        var now = Time.now().value();
        if (now - _ranAt < 120) {
            return _ran;
        }
        _ranAt = now;
        _ran = false;
        if (UserProfile has :getUserActivityHistory) {
            var midnight = Time.today().value();
            var it = UserProfile.getUserActivityHistory();
            var a = it.next();
            while (a != null) {
                if (a.type == Activity.SPORT_RUNNING && a.startTime != null && a.startTime.value() >= midnight) {
                    _ran = true;
                    break;
                }
                a = it.next();
            }
        }
        return _ran;
    }

    // Today's planned workout from the website, only if that data is from today
    private function todayWorkout() as String {
        return (_train != null && todayStr().equals(_train["d"])) ? train("ty") : "--";
    }

    private function fontFor(id) as FontResource {
        var f = _fonts[id];
        if (f == null) {
            f = WatchUi.loadResource(id);
            _fonts[id] = f;
        }
        return f as FontResource;
    }

    private function drawArc(dc as Dc, el as Dictionary, dx as Number, dy as Number) as Void {
        var p = progressFor(el[:key]);
        var sweep = el[:sweep] as Number;
        var deg = (p * sweep).toNumber();
        if (deg <= 0) {
            return;
        }
        var x = (el[:x] as Number) + dx;
        var y = (el[:y] as Number) + dy;
        var r = el[:r] as Number;
        dc.setColor(el[:color] as Number, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(el[:w] as Number);
        if (deg >= 360) {
            dc.drawCircle(x, y, r);
        } else {
            var start = el[:start] as Number;
            var end = (start - deg + 360) % 360;
            dc.drawArc(x, y, r, Graphics.ARC_CLOCKWISE, start, end);
        }
        dc.setPenWidth(1);
    }

    // Segmented gauge: segments light up in order, rounded to the nearest segment.
    private function drawSegments(dc as Dc, el as Dictionary, dx as Number, dy as Number) as Void {
        var segs = el[:segs] as Array;
        var n = segs.size();
        var lit = (progressFor(el[:key]) * n + 0.5f).toNumber();
        for (var i = 0; i < n; i++) {
            var s = segs[i] as Array<Number>;
            dc.setColor((i < lit ? el[:on] : el[:off]) as Number, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(s[3]);
            dc.drawArc(s[0] + dx, s[1] + dy, s[2], Graphics.ARC_CLOCKWISE, s[4], s[5]);
        }
        dc.setPenWidth(1);
    }

    private function progressFor(key) as Float {
        var p = 0.0f;
        if (key == :stepsRing || key == :stepsBar) {
            var info = ActivityMonitor.getInfo();
            var goal = info.stepGoal;
            if (info.steps != null && goal != null && goal > 0) {
                p = info.steps.toFloat() / goal.toFloat();
            }
        } else if (key == :batteryRing || key == :batteryBar) {
            p = System.getSystemStats().battery / 100.0f;
        } else if (key == :bodyBatteryRing || key == :bodyBatteryBar) {
            var bb = comp(Complications.COMPLICATION_TYPE_BODY_BATTERY);
            p = bb instanceof Number || bb instanceof Float ? bb.toFloat() / 100.0f : 0.0f;
        }
        if (p > 1.0f) {
            p = 1.0f;
        }
        return p;
    }

    private function textFor(el as Dictionary) as String {
        var fmt = el[:fmt];
        var s = fmt != null ? formatDate(fmt as Array) : (el[:pre] as String) + valueFor(el[:key]) + (el[:suf] as String);
        if (el[:case] == :upper) {
            s = s.toUpper();
        } else if (el[:case] == :lower) {
            s = s.toLower();
        }
        return s;
    }

    // Gregorian.info only gives short names ("Wed", "Mar"), even with FORMAT_LONG. App is English-only (manifest).
    private const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    private const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

    // fmt comes from the Figma placeholder, e.g. "OCT. 15" -> [:mo, ". ", :d]
    private function formatDate(fmt as Array) as String {
        var d = Gregorian.info(Time.now(), Time.FORMAT_SHORT); // numbers: day_of_week 1 = Sunday, month 1 = January
        var dayName = DAYS[(d.day_of_week as Number) - 1];
        var monthName = MONTHS[(d.month as Number) - 1];
        var out = "";
        var noDot = false;
        for (var i = 0; i < fmt.size(); i++) {
            var p = fmt[i];
            if (p instanceof String) {
                // "MAY. 15" -> "MAY 15": no abbreviation dot when the month name is already short
                if (noDot && p.length() > 0 && p.substring(0, 1).equals(".")) {
                    p = p.substring(1, p.length());
                }
                out += p;
            } else if (p == :wd) {
                out += dayName.substring(0, 3);
            } else if (p == :wdl) {
                out += dayName;
            } else if (p == :mo) {
                out += monthName.substring(0, 3);
            } else if (p == :mol) {
                out += monthName;
            } else if (p == :d) {
                out += d.day.toString();
            } else if (p == :y) {
                out += d.year.toString();
            }
            noDot = (p == :mo) && monthName.length() <= 3;
        }
        return out;
    }

    // Training values from the website. "--" until the first fetch succeeds.
    private function train(k as String) as String {
        if (_train == null || _train[k] == null) {
            return "--";
        }
        return _train[k].toString();
    }

    private function todayStr() as String {
        var d = Gregorian.info(Time.now(), Time.FORMAT_SHORT);
        return d.year.format("%04d") + "-" + (d.month as Number).format("%02d") + "-" + d.day.format("%02d");
    }

    private function valueFor(key) as String {
        var settings = System.getDeviceSettings();
        if (key == :time || key == :hour || key == :minute || key == :seconds || key == :ampm) {
            var c = System.getClockTime();
            var h = c.hour;
            if (!settings.is24Hour) {
                h = h % 12;
                if (h == 0) {
                    h = 12;
                }
            }
            var hs = settings.is24Hour ? h.format("%02d") : h.toString();
            if (key == :time) {
                return hs + ":" + c.min.format("%02d");
            } else if (key == :hour) {
                return hs;
            } else if (key == :minute) {
                return c.min.format("%02d");
            } else if (key == :seconds) {
                return c.sec.format("%02d");
            }
            return settings.is24Hour ? "" : (c.hour < 12 ? "AM" : "PM");
        }
        if (key == :flag) {
            return ""; // flag text layers draw their placeholder (in :pre) as-is
        } else if (key == :today) {
            return todayWorkout();
        }
        if (key == :weeklyMi) {
            return (_train != null && _train["wk"] != null) ? train("wk") : weeklyRunText();
        } else if (key == :tomorrow) {
            // only valid for the day it was fetched; otherwise it'd show the wrong day's workout
            return (_train != null && todayStr().equals(_train["d"])) ? train("tm") : "--";
        } else if (key == :restingHr) {
            if (_train != null && _train["rhr"] != null) {
                return train("rhr");
            }
            var prof = UserProfile.getProfile();
            return (prof has :averageRestingHeartRate) && prof.averageRestingHeartRate != null ? prof.averageRestingHeartRate.toString() : "--";
        } else if (key == :load) {
            return train("atl");
        } else if (key == :hrv) {
            var h = train("hrv");
            return h.equals("--") ? h : h + "/" + train("hs");
        }
        if (key == :battery) {
            return System.getSystemStats().battery.toNumber().toString();
        }
        if (key == :temp) {
            var cc = Weather.getCurrentConditions();
            if (cc == null || cc.temperature == null) {
                return "--";
            }
            var t = cc.temperature.toFloat();
            if (settings.temperatureUnits == System.UNIT_STATUTE) {
                t = t * 9.0f / 5.0f + 32.0f;
            }
            return Math.round(t).toNumber().toString();
        }
        if (key == :hr) {
            var ai = Activity.getActivityInfo();
            if (ai != null && ai.currentHeartRate != null) {
                return ai.currentHeartRate.toString();
            }
            return "--";
        }
        var c = complicationText(key, settings);
        if (c != null) {
            return c;
        }
        var info = ActivityMonitor.getInfo();
        if (key == :steps) {
            return info.steps != null ? group(info.steps) : "--";
        } else if (key == :stepsK) {
            return info.steps != null ? (info.steps / 1000.0f).format("%.1f") : "--";
        } else if (key == :cal) {
            return info.calories != null ? group(info.calories) : "--";
        } else if (key == :distance) {
            if (info.distance == null) {
                return "--";
            }
            var div = settings.distanceUnits == System.UNIT_STATUTE ? 160934.4f : 100000.0f; // cm per mi / km
            return (info.distance / div).format("%.1f");
        }
        return "";
    }

    // Garmin's own metrics. null = not a complication key.
    private function complicationText(key, settings as System.DeviceSettings) as String? {
        var t = null;
        if (key == :bodyBattery) { t = Complications.COMPLICATION_TYPE_BODY_BATTERY; }
        else if (key == :stress) { t = Complications.COMPLICATION_TYPE_STRESS; }
        else if (key == :vo2max) { t = Complications.COMPLICATION_TYPE_VO2MAX_RUN; }
        else if (key == :intensityMin) { t = Complications.COMPLICATION_TYPE_INTENSITY_MINUTES; }
        else if (key == :floors) { t = Complications.COMPLICATION_TYPE_FLOORS_CLIMBED; }
        else if (key == :pulseOx) { t = Complications.COMPLICATION_TYPE_PULSE_OX; }
        else if (key == :respiration) { t = Complications.COMPLICATION_TYPE_RESPIRATION_RATE; }
        else if (key == :notifications) { t = Complications.COMPLICATION_TYPE_NOTIFICATION_COUNT; }
        else if (key == :sleepScore) { t = 42 as Complications.Type; } // COMPLICATION_TYPE_SLEEP_SCORE, API 6.0.2
        if (t != null) {
            var v = comp(t);
            return (v instanceof Number || v instanceof Float) ? v.toNumber().toString() : "--";
        }
        if (key == :recovery) {
            var v = comp(Complications.COMPLICATION_TYPE_RECOVERY_TIME); // minutes
            return (v instanceof Number || v instanceof Float) ? ((v.toNumber() + 59) / 60).toString() : "--";
        } else if (key == :trainingStatus) {
            var v = comp(Complications.COMPLICATION_TYPE_TRAINING_STATUS);
            return v != null ? v.toString() : "--";
        } else if (key == :weeklyRun) {
            return weeklyRunText();
        } else if (key == :sunrise || key == :sunset) {
            var v = comp(key == :sunrise ? Complications.COMPLICATION_TYPE_SUNRISE : Complications.COMPLICATION_TYPE_SUNSET);
            if (!(v instanceof Number)) {
                return "--";
            }
            var h = v / 3600;
            var m = (v % 3600) / 60;
            if (!settings.is24Hour) {
                h = h % 12;
                if (h == 0) {
                    h = 12;
                }
            }
            return h.toString() + ":" + m.format("%02d");
        } else if (key == :race5k || key == :race10k || key == :raceHalf || key == :raceMarathon) {
            var type = key == :race5k ? Complications.COMPLICATION_TYPE_RACE_PREDICTOR_5K
                : key == :race10k ? Complications.COMPLICATION_TYPE_RACE_PREDICTOR_10K
                : key == :raceHalf ? Complications.COMPLICATION_TYPE_RACE_PREDICTOR_HALF_MARATHON
                : Complications.COMPLICATION_TYPE_RACE_PREDICTOR_MARATHON;
            var v = comp(type); // seconds
            if (!(v instanceof Number || v instanceof Float)) {
                return "--";
            }
            var sec = v.toNumber();
            var hh = sec / 3600;
            var mm = (sec % 3600) / 60;
            var ss = sec % 60;
            return hh > 0 ? hh.toString() + ":" + mm.format("%02d") + ":" + ss.format("%02d") : mm.toString() + ":" + ss.format("%02d");
        }
        return null;
    }

    // Run distance this week (watch's own number), in mi or km per watch settings
    private function weeklyRunText() as String {
        var v = comp(Complications.COMPLICATION_TYPE_WEEKLY_RUN_DISTANCE); // meters
        if (!(v instanceof Number || v instanceof Float)) {
            return "--";
        }
        var div = System.getDeviceSettings().distanceUnits == System.UNIT_STATUTE ? 1609.344f : 1000.0f;
        return (v.toFloat() / div).format("%.1f");
    }

    // Current value of a native complication, or null (older watches, or no data yet)
    private function comp(type) {
        if (!(Toybox has :Complications)) {
            return null;
        }
        try {
            var c = Complications.getComplication(new Complications.Id(type as Complications.Type));
            return c != null ? c.value : null;
        } catch (e) {
            return null;
        }
    }

    // 8432 -> "8,432"
    private function group(n as Number) as String {
        var s = n.toString();
        var out = "";
        var len = s.length();
        for (var i = 0; i < len; i++) {
            if (i > 0 && (len - i) % 3 == 0) {
                out += ",";
            }
            out += s.substring(i, i + 1);
        }
        return out;
    }

    function onShow() as Void {
    }

    function onHide() as Void {
    }

    function onExitSleep() as Void {
        _sleeping = false;
        _ranAt = 0; // re-check activity history when you look at the watch
        _aodBg = null;
        WatchUi.requestUpdate();
    }

    function onEnterSleep() as Void {
        _sleeping = true;
        var id = Layout.aodBackground();
        if (id != null && System.getDeviceSettings().requiresBurnInProtection) {
            _aodBg = WatchUi.loadResource(id) as BitmapResource;
        }
        WatchUi.requestUpdate();
    }
}
