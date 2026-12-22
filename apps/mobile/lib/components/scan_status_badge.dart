import 'package:flutter/material.dart';
import 'badges.dart';

/// The scan verdict of an EA artifact, rendered as a status pill.
///
/// The EA library, the dashboard's EA tab and the EA details screen each grew
/// their own copy of this switch and drifted apart: `rejected` was styled
/// neutral grey — the same inert grey as `pending` — so a security rejection was
/// indistinguishable from "nothing has happened yet", and the real
/// `malicious`/`deleted` states were missing entirely and fell through to a
/// branch that printed the raw lowercase enum. One widget keeps the mapping
/// honest in all three places.
///
/// The domain is the client-side vocabulary produced by
/// `RealApiService._mapArtifactStatus`: pending, scanning, clean, malicious,
/// rejected, deleted.
class RuachScanStatusBadge extends StatelessWidget {
  const RuachScanStatusBadge({super.key, required this.scanStatus});

  final String scanStatus;

  @override
  Widget build(BuildContext context) {
    final (label, status) = _describe(scanStatus);
    return RuachStatusBadge(label: label, status: status);
  }

  static (String, RuachStatus) _describe(String scanStatus) {
    switch (scanStatus) {
      case 'clean':
        return ('Clean', RuachStatus.success);
      case 'scanning':
        return ('Scanning', RuachStatus.warning);
      case 'pending':
        return ('Pending', RuachStatus.neutral);
      // A security rejection is a refusal, not an inert state.
      case 'rejected':
        return ('Rejected', RuachStatus.error);
      case 'malicious':
      case 'quarantined':
        return ('Threat', RuachStatus.error);
      case 'deleted':
        return ('Deleted', RuachStatus.neutral);
      case 'error':
        return ('Scan error', RuachStatus.error);
      default:
        // Never surface a raw enum to the user.
        return ('Status unknown', RuachStatus.neutral);
    }
  }
}
