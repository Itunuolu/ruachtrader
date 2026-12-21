import 'dart:async';

import 'package:flutter/foundation.dart';
import '../models/deployment.dart';
import '../models/deployment_command.dart';
import '../models/deployment_log.dart';
import '../services/api_service.dart';

class DeploymentsProvider extends ChangeNotifier {
  final ApiService _api;
  List<Deployment> _deployments = [];
  Deployment? _selected;
  List<DeploymentCommand> _commands = [];
  List<Position> _positions = [];
  List<Order> _orders = [];
  List<TradeHistoryItem> _tradeHistory = [];
  List<DeploymentLog> _logs = [];
  bool _loading = false;
  String? _error;

  final Map<String, TrackedCommand> _tracked = {};
  final Map<String, Timer> _pollTimers = {};
  final Map<String, int> _readsLeft = {};
  bool _disposed = false;

  /// How often a followed command is read back, and how many times the app
  /// reads it before it reports that the outcome is not confirmed.
  final Duration commandPollInterval;
  final int commandReadLimit;

  DeploymentsProvider(
    this._api, {
    this.commandPollInterval = const Duration(seconds: 2),
    this.commandReadLimit = 30,
  });

  List<Deployment> get deployments => _deployments;
  Deployment? get selected => _selected;

  /// The server's commands for the deployment whose commands were loaded
  /// last, newest first.
  List<DeploymentCommand> get commands => _commands;

  List<Position> get positions => _positions;
  List<Order> get orders => _orders;
  List<TradeHistoryItem> get tradeHistory => _tradeHistory;
  List<DeploymentLog> get logs => _logs;
  bool get loading => _loading;
  String? get error => _error;

  /// The command the app is following for [deploymentId], if any. It is not
  /// settled until the server reports a final state, or the app gives up
  /// waiting for one.
  TrackedCommand? trackedCommand(String deploymentId) => _tracked[deploymentId];

  /// Forgets a command whose outcome was already shown.
  void dismissTrackedCommand(String deploymentId) {
    if (_tracked.remove(deploymentId) != null) _notify();
  }

  Future<void> loadDeployments() async {
    _loading = true;
    _error = null;
    _notify();
    try {
      _deployments = await _api.getDeployments();
    } catch (e) {
      _error = e.toString();
    }
    _loading = false;
    _notify();
  }

  /// Loads the deployment and picks up any command the server still has open
  /// for it, so a request made before this screen was opened — or before the
  /// app restarted — is followed to its outcome too. A command whose outcome
  /// was already shown is forgotten.
  Future<void> selectDeployment(String id) async {
    await _refreshSelected(id);
    final tracked = _tracked[id];
    if (tracked != null && tracked.isSettled) _tracked.remove(id);
    await _adoptOpenCommand(id);
    _notify();
  }

  Future<void> _refreshSelected(String id) async {
    try {
      _selected = await _api.getDeployment(id);
    } catch (e) {
      _error = e.toString();
    }
    _notify();
  }

  Future<void> _adoptOpenCommand(String id) async {
    final tracked = _tracked[id];
    if (tracked != null && !tracked.isSettled) return;
    try {
      final open = (await _api.getCommands(
        id,
      )).where((command) => !command.isFinal).firstOrNull;
      if (open != null) _track(id, open);
    } catch (_) {
      // The deployment's own state is still shown; only the follow is lost.
    }
  }

  Future<Deployment?> createDeployment({
    required String accountId,
    required String artifactId,
    String? versionId,
    String? setFileName,
    required String symbol,
    required String timeframe,
  }) async {
    _loading = true;
    _error = null;
    _notify();
    try {
      final dep = await _api.createDeployment(
        accountId: accountId,
        artifactId: artifactId,
        versionId: versionId,
        setFileName: setFileName,
        symbol: symbol,
        timeframe: timeframe,
      );
      _deployments.add(dep);
      _loading = false;
      _notify();
      return dep;
    } catch (e) {
      _error = e.toString();
      _loading = false;
      _notify();
      return null;
    }
  }

  // Each control action admits one command and starts following it. The
  // result says only whether the server admitted the command; what the
  // terminal did with it is in [trackedCommand], once it is settled.
  Future<bool> startDeployment(String id) =>
      _issue(id, () => _api.startDeployment(id));

  Future<bool> stopDeployment(String id) =>
      _issue(id, () => _api.stopDeployment(id));

  Future<bool> restartTerminal(String id) =>
      _issue(id, () => _api.restartTerminal(id));

  Future<bool> disableAutomatedTrading(String id) =>
      _issue(id, () => _api.disableAutomatedTrading(id));

  Future<bool> closePosition(String deploymentId, String positionId) =>
      _issue(deploymentId, () => _api.closePosition(deploymentId, positionId));

  Future<bool> closeAllPositions(String deploymentId) =>
      _issue(deploymentId, () => _api.closeAllPositions(deploymentId));

  Future<bool> terminateDeployment(String id) =>
      _issue(id, () => _api.terminateDeployment(id));

  /// Admits a command for a deployment and starts following it. A refusal is
  /// left in [error] and nothing is followed.
  Future<bool> _issue(
    String deploymentId,
    Future<DeploymentCommand> Function() admit,
  ) async {
    _error = null;
    try {
      _track(deploymentId, await admit());
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
    return true;
  }

  void _track(String deploymentId, DeploymentCommand command) {
    // A newer command replaces the one being followed, with a fresh budget
    // of reads.
    _readsLeft.remove(deploymentId);
    _tracked[deploymentId] = TrackedCommand(command: command);
    _notify();
    _scheduleFollow(deploymentId);
  }

  void _scheduleFollow(String deploymentId) {
    _pollTimers.remove(deploymentId)?.cancel();
    final tracked = _tracked[deploymentId];
    if (_disposed || tracked == null || tracked.isSettled) return;

    final readsLeft = _readsLeft[deploymentId] ?? commandReadLimit;
    if (readsLeft <= 0) {
      _readsLeft.remove(deploymentId);
      _tracked[deploymentId] = tracked.withGaveUp();
      _notify();
      return;
    }
    _readsLeft[deploymentId] = readsLeft - 1;
    _pollTimers[deploymentId] = Timer(
      commandPollInterval,
      () => _poll(deploymentId),
    );
  }

  /// Reads the command back until the server reports a final state or the
  /// reads run out. Only the server's record says what happened; a read that
  /// fails says nothing about the command, so the app keeps following it.
  Future<void> _poll(String deploymentId) async {
    _pollTimers.remove(deploymentId);
    final followed = _tracked[deploymentId];
    if (_disposed || followed == null || followed.isSettled) return;

    DeploymentCommand? latest;
    try {
      latest = await _api.getCommand(deploymentId, followed.command.id);
    } catch (_) {
      // Keep following the command until the reads run out.
    }
    // Another command may have replaced it, or the trader dismissed it,
    // while the read was in flight.
    if (_disposed || !identical(_tracked[deploymentId], followed)) return;

    if (latest != null) {
      _tracked[deploymentId] = TrackedCommand(command: latest);
      _notify();
      if (latest.isFinal) {
        _readsLeft.remove(deploymentId);
        // The outcome is in the command; the deployment is re-read so the
        // screen shows the state the terminal reported alongside it.
        if (_selected?.id == deploymentId) await _refreshSelected(deploymentId);
        return;
      }
    }
    _scheduleFollow(deploymentId);
  }

  Future<void> loadPositions(String deploymentId) async {
    try {
      _positions = await _api.getPositions(deploymentId);
      _notify();
    } catch (e) {
      _error = e.toString();
      _notify();
    }
  }

  /// Reads the server's commands for a deployment, newest first. The
  /// deployment progress screen is built from these.
  Future<void> loadCommands(String deploymentId) async {
    try {
      _commands = await _api.getCommands(deploymentId);
      _notify();
    } catch (e) {
      _error = e.toString();
      _notify();
    }
  }

  Future<void> loadOrders(String deploymentId) async {
    try {
      _orders = await _api.getOrders(deploymentId);
      _notify();
    } catch (e) {
      _error = e.toString();
      _notify();
    }
  }

  Future<void> loadTradeHistory(String deploymentId) async {
    try {
      _tradeHistory = await _api.getTradeHistory(deploymentId);
      _notify();
    } catch (e) {
      _error = e.toString();
      _notify();
    }
  }

  Future<void> loadLogs(String deploymentId) async {
    try {
      _logs = await _api.getDeploymentLogs(deploymentId);
      _notify();
    } catch (e) {
      _error = e.toString();
      _notify();
    }
  }

  void clearError() {
    _error = null;
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    for (final timer in _pollTimers.values) {
      timer.cancel();
    }
    _pollTimers.clear();
    super.dispose();
  }
}
