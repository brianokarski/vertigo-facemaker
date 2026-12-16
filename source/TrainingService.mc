import Toybox.Background;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;

// Runs in the background every Secrets.REFRESH_MINUTES (min 5). Asks the Garmin Connect
// phone app to fetch vertigorunning.com/api/watch and hands the JSON to the app
// (VertigoWatchFaceApp.onBackgroundData), which stores it.
// Response: {"d":"2026-12-15","wk":"3.0/29","tm":"6MI GA","rhr":51,"hrv":58,"hs":"BAL","atl":29}
(:background :web)
class TrainingService extends System.ServiceDelegate {

    function initialize() {
        ServiceDelegate.initialize();
    }

    function onTemporalEvent() as Void {
        Communications.makeWebRequest(
            Secrets.WATCH_URL,
            null,
            {
                :method => Communications.HTTP_REQUEST_METHOD_GET,
                :headers => { "Authorization" => "Bearer " + Secrets.WATCH_TOKEN },
                :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
            },
            method(:onResponse)
        );
    }

    function onResponse(code as Number, data as Dictionary or String or Null) as Void {
        if (code == 200 && data instanceof Dictionary) {
            Background.exit(data);
        } else {
            Background.exit({ "err" => code });
        }
    }
}
