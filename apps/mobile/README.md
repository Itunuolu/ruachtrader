# RuachTrader mobile

Android-only Flutter app for the RuachTrader demo-account MVP.

The app is wired to the real API through `RealApiService`: passwordless
device-workspace sign-in, Deriv-Demo account registration, EA upload and scan
status, the deployment wizard (which creates the deployment and then its risk
policy, and offers an EA's settings file only once the server has verified
it), deployment progress and controls, account metrics, positions, orders,
trade history, risk incidents, notifications and the AI chart scanner. Every
control answers with the command the server admitted; the app reads each one
back until the server reports its outcome, and says so plainly when it stops
waiting. The progress screen is built the same way, from the deployment's
state and its commands, and never starts an EA itself. The API offers no push
channel, so screens that must stay current are re-read from the server while
they are shown. The server's enumerations are normalised once, in
`lib/models/server_enums.dart`, where its data enters the app.
`MockApiService` in `lib/services/api_service.dart` is an in-memory fake used
only by tests.

Starting an EA is refused by the server's M7 activation gate until that gate
is approved.

Run `flutter pub get --enforce-lockfile`, `flutter analyze` and `flutter test`
from this directory. On a device or emulator the app reaches the local API
through `adb reverse tcp:3001 tcp:3001`; override the API base URL with
`--dart-define=API_BASE_URL=...`.
