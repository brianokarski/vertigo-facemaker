import Toybox.Application;
import Toybox.Background;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// Two versions of the app class; the jungle keeps one (base.excludeAnnotations = noweb | web).
//   :web   = personal build: background fetch of training data (needs the Background permission)
//   :noweb = public build: Garmin data only, no background code, no internet

(:background :web)
class VertigoWatchFaceApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() as [Views] or [Views, InputDelegates] {
        if (Layout.USES_WEB && !Secrets.WATCH_URL.equals("")) {
            scheduleFetch(Application.Storage.getValue("train") == null);
        }
        return [new VertigoWatchFaceView()];
    }

    function getServiceDelegate() as [System.ServiceDelegate] {
        return [new TrainingService()];
    }

    // Called in the foreground with whatever TrainingService passed to Background.exit().
    function onBackgroundData(data as Application.PersistableType) as Void {
        if (data instanceof Dictionary && data["d"] != null) {
            Application.Storage.setValue("train", data);
        }
        scheduleFetch(false);
        WatchUi.requestUpdate();
    }

    // soon=true: one fetch as soon as allowed (first install). Otherwise: every REFRESH_MINUTES.
    private function scheduleFetch(soon as Boolean) as Void {
        if (!(Toybox has :Background)) {
            return;
        }
        if (soon) {
            var now = Time.now().value();
            var last = Background.getLastTemporalEventTime();
            var at = now;
            if (last != null && last.value() + 300 > now) {
                at = last.value() + 300; // background events must be 5+ min apart
            }
            Background.registerForTemporalEvent(new Time.Moment(at));
        } else {
            Background.registerForTemporalEvent(new Time.Duration(Secrets.REFRESH_MINUTES * 60));
        }
    }

    function onSettingsChanged() as Void {
        WatchUi.requestUpdate();
    }
}

(:noweb)
class VertigoWatchFaceApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() as [Views] or [Views, InputDelegates] {
        return [new VertigoWatchFaceView()];
    }

    function onSettingsChanged() as Void {
        WatchUi.requestUpdate();
    }
}

function getApp() as VertigoWatchFaceApp {
    return Application.getApp() as VertigoWatchFaceApp;
}
