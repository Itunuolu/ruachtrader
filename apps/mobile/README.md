# RuachTrader mobile

Android-only Flutter app for the RuachTrader demo-account MVP.

The app is wired to the real API through `RealApiService`: passwordless
device-workspace sign-in, Deriv-Demo account registration, EA upload and scan
status, the deployment wizard (which creates the deployment and then its risk
policy, and offers an EA's settings file only once the server has verified
it), deployment controls, account metrics, positions, orders, trade history,
risk incidents, notifications and the AI chart scanner. Every control answers
with the command the server admitted; the app reads each one back until the
server reports its outcome, and says so plainly when it stops waiting. The
server's enumerations are normalised once, in `lib/models/server_enums.dart`,
where its data enters the app. `MockApiService` in `lib/services/api_service.dart`
is an in-memory fake used only by tests.

Not finished: the deployment progress screen advances on timers rather than on
server events, and the websocket and notification services are local stand-ins.
Starting an EA is refused by the server's M7 activation gate.

Run `flutter pub get --enforce-lockfile`, `flutter analyze` and `flutter test`
from this directory. On a device or emulator the app reaches the local API
through `adb reverse tcp:3001 tcp:3001`; override the API base URL with
`--dart-define=API_BASE_URL=...`.
