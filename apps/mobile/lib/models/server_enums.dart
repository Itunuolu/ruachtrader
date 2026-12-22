/// The API sends every enumeration as an upper-case name (`RUNNING`,
/// `ONLINE`, `CRITICAL`). The app's models and screens use lower-case, so each
/// one is normalised here, once, where the server's data enters the app.
///
/// Without this the screens compared `'running'` with `'RUNNING'`: every
/// terminal read as offline, a running EA could not be stopped from the app,
/// and an open incident was shown in the colour reserved for a resolved one.
String? serverEnum(Object? value) =>
    value is String ? value.toLowerCase() : null;

/// Account state in the words the app uses: the API's `ACTIVE` is an account
/// that is connected and usable, and `PENDING` one still being set up.
String accountStatusFromServer(Object? value) => switch (value) {
  'ACTIVE' => 'connected',
  'PENDING' => 'connecting',
  _ => serverEnum(value) ?? 'pending',
};
