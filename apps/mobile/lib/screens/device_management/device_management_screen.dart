import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../design_system.dart';
import '../../providers/devices_provider.dart';

class DeviceManagementScreen extends StatefulWidget {
  const DeviceManagementScreen({super.key});

  @override
  State<DeviceManagementScreen> createState() => _DeviceManagementScreenState();
}

class _DeviceManagementScreenState extends State<DeviceManagementScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DevicesProvider>().loadDevices();
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final prov = context.watch<DevicesProvider>();
    final devices = prov.devices;

    return Scaffold(
      appBar: AppBar(title: const Text('Device Management')),
      body: prov.loading
          ? const RuachLoadingState()
          : prov.error != null
          ? RuachErrorState(
              message: prov.error!,
              onRetry: () => prov.loadDevices(),
            )
          : ListView(
              padding: const EdgeInsets.all(RuachSpacing.screenHorizontal),
              children: [
                Text(
                  'Registered Devices',
                  style: RuachTypography.titleMedium(isDark),
                ),
                const SizedBox(height: RuachSpacing.sm),
                Text(
                  'Devices registered with your account for secure access.',
                  style: RuachTypography.bodyMedium(isDark),
                ),
                const SizedBox(height: RuachSpacing.lg),
                if (devices.isEmpty)
                  RuachEmptyState(
                    message: 'No devices registered',
                    icon: Icons.phone_android,
                  )
                else
                  ...devices.map(
                    (d) => RuachCard(
                      child: Row(
                        children: [
                          Icon(
                            Icons.phone_android,
                            color: isDark
                                ? RuachColors.warmGold
                                : RuachColors.midnightBlue,
                          ),
                          const SizedBox(width: RuachSpacing.md),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  d['name'] ?? '',
                                  style: RuachTypography.titleMedium(isDark),
                                ),
                                Text(
                                  '${d['platform'] ?? ''} · Last seen: ${d['lastSeen'] != null ? _formatTime(DateTime.parse(d['lastSeen']!)) : 'never'}',
                                  style: RuachTypography.bodySmall(isDark),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            icon: const Icon(
                              Icons.delete_outline,
                              color: RuachColors.error,
                            ),
                            onPressed: () async {
                              final confirmed = await showRuachConfirmation(
                                context: context,
                                title: 'Remove Device',
                                message:
                                    'Remove ${d['name'] ?? 'this device'} from your account?',
                                confirmLabel: 'Remove',
                                destructive: true,
                              );
                              if (confirmed == true && context.mounted) {
                                await prov.removeDevice(d['id'] ?? '');
                                if (context.mounted) prov.loadDevices();
                              }
                            },
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
    );
  }

  String _formatTime(DateTime dt) {
    final diff = DateTime.now().difference(dt);
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    if (diff.inDays < 7) return '${diff.inDays}d ago';
    return '${dt.day}/${dt.month}/${dt.year}';
  }
}
